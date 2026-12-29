# 证据与业务变更单：从单文件脚本到分层代码

> 读前须知：Pydantic 语法见 `目标2.md`；采购决策的分层见 `2.采购流程分层重构.md`。
> 本文只讲一件事：**一个文件混了 5 种职责，怎么按依赖方向拆开。**
> 每一步都对应仓库里一个真实文件，照着顺序读即可。

## 0. 先看结论

原来的 `app/schemas/evidence.py` 一个文件里塞了 5 样东西：

| 原文件里的东西 | 真正的职责 | 该待的层 |
| --- | --- | --- |
| `EvidenceRef` / `BusinessPatch` / `Operation` | 跨边界数据长什么样 | `schemas` |
| 状态流转、风险分级、要不要审批 | 业务规则 | `models` |
| `print(schema[...])` | 演示 / 调试 | 脚本，不进包 |
| `patch_id` 让调用方填 | 发号（基础设施） | `repositories` |
| 模块级 `model_validate` + `print` | import 就执行 | 全部删掉 |

后果很直接：**改校验要动业务文件，改存取要动业务文件，加接口还要动业务文件。**

## 1. 原文件的 8 个具体问题

按"上生产会被谁打回"排序：

| # | 问题 | 后果 | 违反的原则 |
| --- | --- | --- | --- |
| 1 | 模块级就 `print` / `model_validate` | 被 import 立刻执行，服务起不来 | 包内模块不能有副作用 |
| 2 | 契约、规则、演示写在一个文件 | 谁都找不到规则在哪 | 关注点分离 |
| 3 | `unit_price: float` | `0.1 + 0.2 != 0.3`，金额算错 | 金额必须用 `Decimal` |
| 4 | `approval_required` 由调用方填 | 等于让模型自己声明"我不用审批" | 合规判断必须系统算 |
| 5 | `target_system`/`target_object` 是 `str \| None` | 关键字段传 `None` 也能过 | 必填的字段就别加默认值 |
| 6 | `status` 没有任何流转校验 | 可以从 `written` 直接改回 `drafted` | 状态机要显式声明 |
| 7 | `patch_id` 要求调用方提供 | 重复、碰撞、可伪造 | 单号由系统发 |
| 8 | `padding_approval` | 拼写错误，写进库里就再也改不掉 | 枚举值也要 review |

> 第 8 条最容易忽略：**枚举值一旦落库/落日志，就是对外契约**，事后再改要写数据迁移。

## 2. 目标结构

```text
HTTP 请求
   │
   ▼
app/api/evidence.py            ← 只认 HTTP：收 JSON、翻译异常、给状态码
   │  PatchDraftIn（已校验）
   ▼
app/services/evidence_service.py   ← 只做编排：算风险 → 算审批 → 发号 → 组装 → 存
   │  需要规则时向下要
   ▼
app/models/evidence.py         ← 只做规则：状态机、风险分档、幂等键（纯函数）
   │
   ▼
app/repositories/evidence_repository.py  ← 只认存储：存、取、发号

横向支撑：
app/schemas/evidence.py   边界契约（入参 + 完整对象 + 枚举词汇表）
```

依赖方向：**api → services → models / repositories → schemas**。
`schemas` 在最底层，谁都可以 import 它，它不 import 任何人。

## 3. 五层职责对照（附前端类比）

| 文件 | 只干这件事 | 不该出现 | 前端类比 |
| --- | --- | --- | --- |
| `schemas/evidence.py` | 描述数据形状、枚举取值 | 业务 if、算金额、print | `types/api.d.ts` |
| `models/evidence.py` | 规则判断，纯函数 | HTTP、数据库、IO | 纯函数工具库 |
| `repositories/evidence_repository.py` | 存取、发号 | 业务规则 | `services/api.ts` |
| `services/evidence_service.py` | 串联流程、组装对象 | HTTPException、print | 状态管理里的 action |
| `api/evidence.py` | 收请求、调 service、给状态码 | 规则、查数据 | 路由组件（只做编排） |

## 4. 分步改造

### 第 1 步：`schemas/evidence.py` —— 只留契约

**为什么**：校验只该发生在边界，一处集中；业务层拿到的都是已经合法的对象。

```python
EvidenceSourceType = Literal["inventory", "contract", "budget", "document", "metric"]

class Operation(str, Enum):
    CREATE = "create"
    UPDATE = "update"
    CLOSE = "close"
```

四个要点：

- <span style="color:#d63384">`Literal` 还是 `Enum`</span>：只在一个字段上用、不需要导入 → `Literal`；多处复用、要能 `import Operation` → `Enum`。同一个文件里两种都出现是正常的，关键是**别用裸 `str`**。
- <span style="color:#d63384">`Decimal` 代替 `float`</span>：`unit_price` 是金额，`float` 做乘法会积累误差。Pydantic 的 JSON 输出里 `Decimal` 会自动变成字符串 `"2850"`，正是为了保护精度。
- <span style="color:#d63384">入参和完整对象分开</span>：`PatchDraftIn` 只能传"业务意图"，`patch_id`、`risk_level`、`approval_required`、`status` 全部由系统填。这样调用方**连声明"我不需要审批"的机会都没有**（传了会 422）。
- <span style="color:#d63384">`extra` 的严格程度按来源决定</span>：自己的入参用 `forbid`（多传字段 = 客户端写错了，要报错）；外部系统给的数据用 `ignore`（对方加字段不该让我们整体失败）。

派生值不要存成字段，用属性算：

```python
@property
def total_amount(self) -> Decimal:
    return self.unit_price * self.quantity
```

**存一份、算一份，早晚会不一致。**

### 第 2 步：`models/evidence.py` —— 只留规则

**为什么**：规则要能被单独测试，所以必须是纯函数。

```python
TRANSITIONS: dict[PatchStatus, frozenset[PatchStatus]] = {
    PatchStatus.DRAFTED: frozenset({PatchStatus.PENDING_APPROVAL, PatchStatus.REJECTED}),
    PatchStatus.APPROVED: frozenset({PatchStatus.WRITTEN, PatchStatus.FAILED}),
    PatchStatus.WRITTEN: frozenset(),          # 终态
}
```

三个要点：

- <span style="color:#d63384">状态机写成一张表</span>：允许什么、禁止什么一目了然，加新状态只改表。如果写成 `if/elif` 嵌套，三个月后没人敢改。
- <span style="color:#d63384">领域异常 `InvalidTransition`</span>：这里是 `ValueError` 的子类，不认识 HTTP。翻译成 409 是 `api` 层的事——**领域层不该 `import fastapi`**。
- <span style="color:#d63384">幂等键由业务意图推导</span>：`sha256(操作|物料|供应商|数量|日期)`。超时重试得到同一个键；"明天再买 10 个"得到不同键。

```python
def compute_risk_level(change) -> RiskLevel:      # 纯函数：金额分档
def approval_required_for(risk) -> bool:          # 纯函数：风险 → 要不要审批
def build_idempotency_key(change, operation) -> str
```

### 第 3 步：`repositories/evidence_repository.py` —— 只认存储

**为什么**：换数据库只改这一层，业务代码一行不动。

```python
def next_patch_id() -> str:
    return f"patch-{date.today():%Y%m%d}-{next(_sequence):04d}"
```

- 发号属于**基础设施职责**（真实项目是数据库序列或单号服务），不属于业务判断。
- 模块级 `_patches` 是进程内状态：重启归零，正好对上 Demo 不持久化的口径。

### 第 4 步：`services/evidence_service.py` —— 编排

**为什么**：把"算风险、算审批、发号、组装"串起来，但自己不实现规则。

```python
def draft_patch(payload: PatchDraftIn) -> BusinessPatch:
    risk = compute_risk_level(payload.proposed_change)
    patch = BusinessPatch(
        patch_id=evidence_repository.next_patch_id(),
        risk_level=risk,
        approval_required=approval_required_for(risk),
        idempotency_key=build_idempotency_key(payload.proposed_change, payload.operation),
        created_at=datetime.now(),
        ...
    )
    return evidence_repository.save(patch)
```

三个要点：

- <span style="color:#d63384">service 不 `print`、不抛 `HTTPException`</span>：它只认识领域异常，不知道自己在 Web 进程里。
- <span style="color:#d63384">`model_copy(update=...)`</span>：状态流转时生成新对象，不原地改，避免"传着传着被谁改掉"。
- <span style="color:#d63384">先校验再落库</span>：`ensure_transition` 在 `save` 之前，非法流转不会留下脏数据。

### 第 5 步：`api/evidence.py` + 挂载 —— 只做 HTTP

**为什么**：路由层是"翻译官"，把 HTTP 翻译成 service 调用，把异常翻译成状态码。

```python
@router.post("/patches", response_model=BusinessPatch, status_code=201)
def create_patch(payload: PatchDraftIn):
    return evidence_service.draft_patch(payload)

except InvalidTransition as exc:
    raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from exc
```

三个要点：

- 路由函数都很短，**逻辑全在 service**。
- `response_model` 双保险：service 多返回的字段不会泄漏到响应里。
- 在 `app/main.py` 里 `include_router`，Swagger 自动出现三个接口。

## 5. 六个值得记住的设计决策

### 5.1 为什么 `approval_required` 不接受调用方自报

如果入参能填这个字段，AI 或前端就能把"高风险写回"标成"无需审批"。
**合规判断必须由系统算**，实测传这个字段会直接 422：

```text
self-reported approval -> 422
```

### 5.2 为什么 `patch_id` 系统生成

调用方发号 = 重复、碰撞、可伪造。序列表在仓储层，业务层只管用。

### 5.3 为什么幂等键绑定业务意图

用随机 UUID 做幂等键等于没做：重试时换了 UUID，还是建两张单。
绑定"物料 + 供应商 + 数量 + 操作 + 当天"，才能做到**重试安全**。

### 5.4 为什么金额在 JSON 里是字符串

`Decimal("2850")` 经 `model_dump(mode="json")` 变成 `"2850"`。
因为 JSON 数字是浮点语义，一旦用数字传输，精度就丢了。
前端拿到字符串后按需转 `Number` 展示，计算则交给后端。

### 5.5 为什么领域异常和 HTTPException 要分开

| 层 | 抛什么 | 谁翻译 |
| --- | --- | --- |
| `models` / `services` | `InvalidTransition`、`PatchNotFound` | 不翻译，也不认识 HTTP |
| `api` | `HTTPException(409 / 404)` | 路由层 |

好处：同一套规则明天换成 CLI 或定时任务，异常照样可用，只是换一层翻译。

### 5.6 为什么 `BusinessPatch` 用 Pydantic，采购的领域对象用 dataclass

| 位置 | 用什么 | 原因 |
| --- | --- | --- |
| `schemas/evidence.py` 的 `BusinessPatch` | Pydantic | 它天生要跨系统传输、要存档、要生成 OpenAPI |
| `models/purchase.py` 的 `Inventory` | dataclass | 只在内存里参与判断，不解析外部 JSON |

**判断标准不是"是不是业务对象"，而是"要不要序列化出进程"。**

## 6. 验证

```powershell
.\.venv\Scripts\python.exe -c "import app.main; print('app.main OK')"
```

启动服务后访问 http://127.0.0.1:8000/docs ，三个接口都在 `/evidence` 下。
实测输出（用 TestClient 打真实请求）：

```text
POST /patches      -> 201
{'patch_id': 'patch-20261224-0001', 'operation': 'create', 'unit_price': '2850',
 'risk_level': 'medium', 'approval_required': True,
 'idempotency_key': '962ee0ff3980588f3440371c39499e5c', 'status': 'drafted'}
submit 1           -> 200
submit 2           -> 409   ← 状态机拦住了重复提交
get 404            -> 404
no evidence        -> 422   ← evidence_refs 至少一条
self-reported approval -> 422  ← 入参不允许自带审批标记
```

验收要点：

1. `patch_id` 是**系统生成**的，不是请求里传的。
2. `risk_level`/`approval_required` 是**算出来的**（28500 元 → medium → 需审批）。
3. 重复 `submit` 返回 **409** 而不是悄悄成功。
4. `evidence_refs` 为空直接 **422**，没证据进不了审批。

## 7. 前端同学最容易踩的 5 个坑

| 坑 | 错误写法 | 正确做法 |
| --- | --- | --- |
| 把枚举写成裸字符串 | `operation: str` | `Operation` / `Literal`，拼错立刻报错 |
| 入参和出参共用一个模型 | 复用一个 `BusinessPatch` | 入参 `PatchDraftIn`、出参 `BusinessPatch`，系统字段不进入参 |
| 金额用 float | `unit_price: float` | `Decimal`，JSON 里是字符串 |
| 规则写在 API 函数里 | 路由里 `if 金额 > 10000` | 规则进 `models`，路由只翻译 |
| 用状态当普通字段 | 直接 `patch.status = "approved"` | 走状态机 `ensure_transition` |

## 8. 文件落点速查

| 文件 | 状态 | 职责 |
| --- | --- | --- |
| `app/schemas/evidence.py` | 重写 | 契约 + 枚举词汇表 |
| `app/models/evidence.py` | 新增 | 状态机、风险、审批、幂等键 |
| `app/repositories/evidence_repository.py` | 新增 | 存取与发号 |
| `app/services/evidence_service.py` | 新增 | 编排与领域异常 |
| `app/api/evidence.py` | 新增 | 三个 HTTP 接口 |
| `app/main.py` | 修改 | 挂载 `/evidence` 路由 |

## 9. 前端对照工程（web/）

后端分层讲完，再看一眼"同一个契约在前端长什么样"。
`web/` 是一个可运行的最小工程（Vite + React + TypeScript），只做三件事：起草、查看、提交审批。

| 前端文件 | 对应后端 | 职责 |
| --- | --- | --- |
| `src/types.ts` | `app/schemas/evidence.py` | 类型契约：`Literal`/`Enum` → 联合类型 |
| `src/api.ts` | `app/api/evidence.py` | 三个请求 + 错误体解析 |
| `src/App.tsx` | 页面 | 表单 → 调 api → 渲染状态 |

运行方式（两个终端）：

```powershell
# 终端 1：后端
.\.venv\Scripts\python.exe -m uvicorn app.main:app --port 8000

# 终端 2：前端
cd web
npm install
npm run dev          # http://localhost:5173
```

四个和前面对得上的点：

- <span style="color:#d63384">类型就是契约</span>：`type PatchStatus = "drafted" | "pending_approval" | ...` 和后端枚举一一对应，写错编译期就报错，不用等运行时 422。
- <span style="color:#d63384">代理代替 CORS</span>：`vite.config.ts` 把 `/api` 转发到 `127.0.0.1:8000`，浏览器同源，后端不用加中间件。
- <span style="color:#d63384">入参只传业务意图</span>：`buildPayload()` 里没有 `patch_id`、`risk_level`、`approval_required`——传了会 422，这正是 5.1 的落地。
- <span style="color:#d63384">错误体有两种形状</span>：422 是 `{detail: [{loc, msg}]}`，404/409 是 `{detail: "文案"}`，`formatDetail()` 两种都要处理。

实测（浏览器点完三步）：起草 → 状态"草稿"，`patch-20261224-0001`；提交审批 → 状态"待审批"，按钮随即禁用；全程无红色错误卡片。

## 10. 下一步能演进什么

以下是**已知取舍，不是 Bug**：

- 幂等键没有真正用来去重：现在是"生成了但没查重"，真正实现要按 key 建唯一索引。
- `permission_tags` 只是声明：还没有任何地方按标签拦截访问，权限控制属于下一层（鉴权）。
- `proposed_change` 只支持采购：真实项目按 `target_object` 分派不同的 payload 模型，用 Union 或注册表。
- 审批只是状态位：没有审批人、审批意见、审批时间线，这些是独立的一张表。
- `CLOSE` 操作仍要求数量和单价：语义上不该如此，需要按 `operation` 区分 payload 形状。
