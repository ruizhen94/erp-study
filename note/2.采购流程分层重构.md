# 采购异常处理：从单文件脚本到分层代码

> 读前须知：本文只讲"为什么这样拆"，不重复 Pydantic 语法（语法见 `目标2.md`）。
> 每一节都对应仓库里真实存在的文件，按顺序读即可。

## 0. 流程主线（先看这一张）

原来 `app/models/purchase.py` 一个文件塞了 5 件事；拆完后一次请求的完整路径是这样：

```text
            请求 JSON
               │
               ▼
app/api/purchases.py              ← 只认 HTTP：收 JSON、给状态码（1 行逻辑）
               │  PurchaseRequestIn（已校验）
               ▼
app/services/purchase_service.py  ← 只做规则：collect_evidence → decide → 组装决策
               │  需要数据时向下要
               ▼
app/repositories/purchase_repository.py  ← 只认数据源：库存 / 合同 / 预算 / 单号
               │
               ▼
        外部系统（本 Demo 用固定数据模拟）

横向支撑（谁都可以 import 它们，它们不 import 任何人）：
app/schemas/purchase.py   边界契约（入参校验 + 出参结构 + action 取值）
app/models/purchase.py    领域对象（库存、合同、预算、证据）
```

读图记三句话：

- <span style="color:#d63384">纵向一条线：api → service → repository → 外部系统</span>，数据往下要，结果往上返。
- <span style="color:#d63384">横向两个底座：schemas 与 models</span>，纯数据，不依赖任何上层。
- 边界只有两处要校验：进 service 前（Pydantic），出 service 后（`response_model`）。

## 1. 原代码的问题与搬迁去向

原文件把 5 类东西混在一起，各自的正确落点：

| 原文件里的东西 | 真正的职责 | 该待的层 |
| --- | --- | --- |
| `@dataclass PurchaseRequest` | 入参数据结构 | `schemas` |
| `query_inventory / query_contract / query_budget` | 查外部系统 | `repositories` |
| `call_llm` 里的 if 判断 | 业务规则 | `services` |
| `print("准备调用ERP...")` | 交付结果的方式 | `api`（返回 JSON） |
| `handle_purchase_exception` | 把上面几件事串起来 | `services` |

后果按"上生产会被谁打回"排序：

| # | 问题 | 后果 | 违反的原则 |
| --- | --- | --- | --- |
| 1 | `dataclass` 当入参，没有校验 | `quantity=-5`、`material_id=""` 都能进流程 | 边界必须校验 |
| 2 | 取数和判断写在同一层 | 库存改走 HTTP，业务规则也得跟着改 | 关注点分离 |
| 3 | `print` 代替返回值 | 前端拿不到结果，只能读控制台 | 函数要有返回值 |
| 4 | `if "建议创建采购申请" in answer` | 文案改一个字，判断立刻失效 | 别用自然语言当契约 |
| 5 | 函数叫 `call_llm`，实际是 if 规则 | 维护者以为要接大模型 | 命名即文档 |
| 6 | 全部代码放在 `models/` | 依赖方向反了：模型层反过来调外部系统 | 依赖只能由外向内 |

> 第 4 条最典型：**用文案做判断**，等价于前端用 `innerText` 做业务判断，改个标点就崩。

## 2. 五层职责与依赖规则

| 文件 | 只干这件事 | 不该出现 | 前端类比 |
| --- | --- | --- | --- |
| `schemas/purchase.py` | 描述边界数据长什么样 | 业务 if、查数据 | `types/api.d.ts` |
| `models/purchase.py` | 描述业务概念和它自己的判断 | 校验、JSON、SQL | 领域类型 + 类方法 |
| `repositories/purchase_repository.py` | 拿到数据、生成单号 | 业务规则 | `services/api.ts` 的封装 |
| `services/purchase_service.py` | 规则判断、串联流程 | HTTP、print、SQL | 状态管理里的业务逻辑 |
| `api/purchases.py` | 收请求、调 service、给出参 | 规则、查数据 | 路由组件（只做编排） |

<span style="color:#d63384">依赖只能由外向内：`models` 和 `schemas` 不 import 任何上层东西。</span>

### 为什么必须这样

`models` 和 `schemas` 是最底层的纯数据模块，被上面三层同时依赖。方向一反，代价是：

| 代价 | 具体表现 |
| --- | --- |
| 循环依赖 | `repositories` import `models`，`models` 又 import `repositories` → `ImportError`，或绕过后变递归 |
| 不可单独测试 | `Inventory(3, 10)` 本来是纯值；绑了 repository 就变成"一创建就发请求"，测 `decide()` 必须 mock 网络 |
| 复用受限 | 纯对象能被 CLI、定时任务、Agent 复用；绑了 FastAPI/仓储就只能活在 Web 进程里 |
| 变更放大 | 换数据源本该只改仓储层，方向反了会沿 import 链传播到全项目 |

反例：

```python
# app/models/purchase.py  反例
from app.repositories import purchase_repository   # 下层反过来 import 上层

@dataclass
class Inventory:
    available: int
    safety_stock: int

    @property
    def live_available(self) -> int:
        return purchase_repository.get_inventory("MOTOR-42").available
```

正确姿势：**上层把数据取好，作为参数传进下层**——`collect_evidence()` 干的就是这件事。

## 3. 横向支撑里装了什么

**`app/schemas/purchase.py`：边界契约（Pydantic）**

| 定义 | 内容 | 作用 |
| --- | --- | --- |
| `ActionName` | `Literal["create_purchase_request", "hold"]` | 动作只有两种取值，service 与出参共用同一份定义 |
| `PurchaseRequestIn` | `material_id`、`supplier_id`、`requester`（各 1–64 字符）、`quantity`（1–10000） | 入参校验，`extra="forbid"` 挡住多余字段 |
| `PurchaseDecisionOut` | `action`、`reason`、`purchase_no`、`total_amount` | 出参结构，不建单时后两个是 `None` |

只干两件事：<span style="color:#d63384">把外部 JSON 解析成可信对象</span>、<span style="color:#d63384">把结果序列化成响应</span>。所以校验只写在 `Field(...)` 上——不写 `if`，不查数据，不调 service。

**`app/models/purchase.py`：领域对象（`@dataclass(frozen=True)`）**

| 对象 | 字段 | 自带判断 |
| --- | --- | --- |
| `Inventory` | `available`、`safety_stock` | `below_safety` |
| `Contract` | `valid`、`unit_price`（`Decimal`） | — |
| `Budget` | `available`、`owner` | — |
| `Evidence` | `material_id` + 上面三个快照 | — |

只干两件事：<span style="color:#d63384">给业务概念一个类型</span>、<span style="color:#d63384">收住"只读自己字段"的判断</span>。所以不 import 上层、不校验外部 JSON、不碰 IO。

一句话区分：**schemas 管"数据合不合法"，models 管"业务是什么意思"。** 前者被 FastAPI 直接接管、校验失败自动 422；后者与框架无关，单测里直接 `Inventory(3, 10)` 就够。

> 前端类比：`schemas` 是 `zod` 的 `parse`（守入口），`models` 是 `interface` + `computed`（描述概念、派生值不落地）。

## 4. 分步改造（主线五步）

顺序不能乱：先有底座（models、schemas），再补数据源，最后才是规则和路由。

### 第 1 步：`models/purchase.py` —— 只留领域对象

**做什么**：把 `dict` 换成有名字的类型，并收住"只读自己字段"的判断。
**为什么**：业务概念应该有自己的类型，否则到处是 `evidence["inventory"]["available"]`。

```python
@dataclass(frozen=True)
class Inventory:
    available: int
    safety_stock: int

    @property
    def below_safety(self) -> bool:
        return self.available < self.safety_stock
```

- <span style="color:#d63384">`frozen=True`</span>：创建后不可改，等价 TS 的 `readonly`，避免"传着传着被某层改掉"。
- <span style="color:#d63384">`below_safety` 用 `@property`，不存字段</span>：它是派生值，不进 `__init__`、不参与相等比较。存成字段就会出现"改了 `available` 忘改 `below_safety`"。
- 这里**不用 Pydantic**：领域对象不为"解析 JSON"服务，标准库 dataclass 更轻。
- 前端类比：`@property` 就是 `computed` / `useMemo`——派生状态不落地，用的时候算。

**判断放哪，只看它依赖什么**：

| 判断依赖什么 | 放哪 | 例子 |
| --- | --- | --- |
| 只用对象自己的字段 | 领域对象（`@property`） | `below_safety` |
| 需要多个对象凑一起 | service | 库存 + 合同 + 预算的组合决策 |
| 需要外部数据或 IO | service + repository | "是否该补货"要查历史消耗 |
| 阈值来自配置或策略 | service + 配置 | 安全库存系数、审批额度 |

真正的决策是 `decide()` 里三条 if 组合出来的；`below_safety` 只是"数据的含义"。

### 第 2 步：`schemas/purchase.py` —— 边界契约

**做什么**：把校验集中到入口，把出参结构固定下来。
**为什么**：校验只该发生在系统边界，一处集中。

```python
ActionName = Literal["create_purchase_request", "hold"]

class PurchaseRequestIn(BaseModel):
    quantity: int = Field(gt=0, le=10_000)
```

- <span style="color:#d63384">`Literal`</span>：动作只有两种取值，写成类型后 service 和出参共用同一份定义，拼写错误在校验期就被挡住。
- 出参 `purchase_no`、`total_amount` 默认 `None`：**不建单就不返回这两个字段的值**，而不是返回空字符串。
- 命名用 `In / Out` 后缀：一眼看出方向，避免 `PurchaseCreate` 这类"到底谁创建谁"的歧义。

<span style="color:#0b7285">**联调点 A：契约写完就能并行**</span>。字段名、类型、`action` 取值一定稿，前端就能照它写 TS 类型和 mock，不用等后端写完 service——但此时联的是**假接口**。

### 第 3 步：`repositories/purchase_repository.py` —— 数据来源

**做什么**：把"数据从哪来"和"单号从哪来"收进一个文件。
**为什么**：将来换成 HTTP 或数据库，只改这一个文件，上面两层不动。

```python
_order_seq = count(1)

def next_purchase_no() -> str:
    return f"PR-{next(_order_seq):04d}"
```

- <span style="color:#d63384">单号生成放仓储层</span>：真实项目是数据库序列或外部单号服务，属于基础设施职责，不是业务判断。
- 模块级 `count` 就是"进程内状态"：重启回到 `PR-0001`，正好对上需求里"不持久化"的口径。

### 第 4 步：`services/purchase_service.py` —— 规则与编排
+

**做什么**：`collect_evidence` 取齐数据，`decide` 做纯判断，`handle` 把三步串起来。
**为什么**：业务规则要能单独测试，所以必须是纯函数。

```python
def decide(evidence: Evidence) -> tuple[ActionName, str]:
    if not evidence.inventory.below_safety:
        return ACTION_HOLD, f"可用库存 {evidence.inventory.available} 不低于安全库存 {evidence.inventory.safety_stock}，无需采购"
    if not evidence.contract.valid:
        return ACTION_HOLD, "合同已失效，不能下单"
    if not evidence.budget.available:
        return ACTION_HOLD, f"预算不足，预算归属 {evidence.budget.owner}"
    return ACTION_CREATE, "库存低于安全库存，合同有效，预算可用"
```

- <span style="color:#d63384">`decide` 没有副作用</span>：不写库、不 print、不发请求。同样输入永远同样输出 → 单测不用连数据库、不用 mock 网络。
- 规则顺序即优先级：先库存、再合同、最后预算，`reason` 直接告诉前端卡在哪一条。
- 只有 `action == ACTION_CREATE` 时才取单号，**副作用时机被显式控制**，不会出现"判断失败但单号已占用"。

### 第 5 步：`api/purchases.py` + 挂载路由 —— 只做 HTTP

**做什么**：一行转发 + `include_router`。
**为什么**：路由层是"翻译官"，把 HTTP 请求翻成 service 调用，把结果翻成响应。

```python
@router.post("/agent/handle", response_model=PurchaseDecisionOut)
def handle_purchase(payload: PurchaseRequestIn):
    return purchase_service.handle(payload)
```

- 路由函数只有 1 行：**行数越少越好**，逻辑都在 service。
- `response_model` 双保险：即使 service 多返回了字段，也不会泄漏到响应里。
- 在 `app/main.py` 里 `include_router`，Swagger 自动出现新接口，不用手写文档。

<span style="color:#0b7285">**联调点 B：路由挂上就能直连**</span>。`include_router` 之后、`uvicorn` 跑在 8000 时，`/docs` 里就能点 "Try it out" 发真实请求，前端可以把 mock 换成真接口——**这才是真正的接口联调**。

## 5. 什么时候可以跟前端联调

| 节点 | 时机（落在哪一步） | 前端能做什么 | 后端必须已经具备 |
| --- | --- | --- | --- |
| <span style="color:#0b7285">A 契约联调</span> | 第 2 步 `schemas` 定稿 | 照契约写 TS 类型 + mock，页面先跑通 | 字段名、类型、`action` 取值不再改 |
| <span style="color:#0b7285">B 接口联调</span> | 第 5 步 `include_router` 之后 | `/docs` 试请求，或 `fetch` 直连 8000 | 路由已挂、`uvicorn --port 8000` 在跑 |
| <span style="color:#0b7285">C 页面联调</span> | `vite.config.ts` 的 `/api` 代理生效 | 真实页面点按钮，看 200 / 422 / 单号递增 | 前后端同时启动，代理指向 `127.0.0.1:8000` |

两条边界：联调点A 之前联调没意义**（契约会改，两边返工）；<span style="color:#0b7285">联调点A → 联调点B 之间联的是 mock</span>，能对齐字段却验不了真实分支。

三个地址对应三个阶段：

```text
GET  http://127.0.0.1:8000/health                      ← 后端活着（B 的前提）
POST http://127.0.0.1:8000/purchases/agent/handle      ← B：直连后端
POST http://localhost:5173/api/purchases/agent/handle  ← C：走 Vite 代理，前端同源
```

## 6. 三个值得记住的设计决策

### 6.1 Pydantic 只放在边界

| 位置 | 用什么 | 原因 |
| --- | --- | --- |
| 入参 / 出参 | Pydantic `BaseModel` | 要解析外部 JSON、要生成 OpenAPI |
| 内部领域对象 | 标准库 `dataclass` | 不解析外部数据，没必要背校验开销和框架依赖 |

好处：**业务层换掉 FastAPI 也不用改**。反过来，domain 也用 Pydantic，业务代码就被框架绑死了。

### 6.2 规则写成纯函数

- 可测：喂一个 `Evidence` 就能断言，不用起服务。
- 可解释：返回 `(action, reason)`，reason 直接给人看。
- 可演进：将来真接 LLM，只替换 `decide` 内部实现，`handle` 和路由都不用动。

### 6.3 金额用 `Decimal`，响应里是字符串

`Decimal("2850") * 10` 是精确的 `28500`；`float` 会有 `0.1 + 0.2 != 0.3` 这类误差，金额场景不能接受。

响应里 `total_amount` 是 `"28500"`（字符串）——Pydantic v2 保护精度的默认做法：**JSON 数字是浮点语义，金额就转成字符串传输**。

## 7. 验证

后端启动后，用 Swagger 或下面这段代码验证（不需要起服务）：

```python
from fastapi.testclient import TestClient
from app.main import app

with TestClient(app) as client:
    body = {
        "material_id": "MOTOR-42",
        "supplier_id": "sup-acme",
        "quantity": 10,
        "requester": "user1",
    }
    print(client.post("/purchases/agent/handle", json=body).json())
    print(client.post("/purchases/agent/handle", json=body).json())
    print(client.post("/purchases/agent/handle", json={**body, "quantity": 0}).status_code)
```

预期输出：

```text
{'action': 'create_purchase_request', 'reason': '库存低于安全库存，合同有效，预算可用', 'purchase_no': 'PR-0001', 'total_amount': '28500'}
{'action': 'create_purchase_request', 'reason': '库存低于安全库存，合同有效，预算可用', 'purchase_no': 'PR-0002', 'total_amount': '28500'}
422
```

三条验收：<span style="color:#d63384">两次单号连续</span>（写回生效）、<span style="color:#d63384">`quantity=0` 得 422</span>（校验在业务之前）、<span style="color:#d63384">`action` 字段存在</span>（前端只依赖结构化字段，不解析文案）。

## 8. 坑与已知取舍

| 坑 | 错误写法 | 正确做法 |
| --- | --- | --- |
| 用输出代替返回 | `print(result)` | `return result`，让调用方决定怎么展示 |
| 用文案当契约 | `if "建议创建采购申请" in answer` | 用 `Literal` / 枚举当契约 |
| 到处传 `dict` | `evidence["inventory"]["available"]` | 有类型的对象，写错字段名立刻报错 |
| 把分层理解成"文件多" | 每个类一个文件就算分层 | 分层是**依赖方向**：谁可以 import 谁 |
| 过度设计 | 给 3 个函数加一个 `abstract class` | 先跑通再抽象，抽象要由第 2 个实现驱动 |

按 `目标1.md` 里"不做什么"的口径，下面这些是**已知取舍，不是 Bug**：

- 单号持久化：现在重启归零，将来落库或走外部单号服务。
- 幂等与并发：重复请求会重复建单，将来加请求指纹或唯一约束。
- 真实写回 ERP：现在只返回决策，`create_purchase_request` 的真正调用留给下一个迭代。
- 合同有效期、价格波动、供应商资质：当前只校验 `valid` 一个布尔值。

## 9. 文件落点速查

| 文件 | 状态 |
| --- | --- |
| `app/models/purchase.py` | 重写：改为领域对象 |
| `app/schemas/purchase.py` | 新增 |
| `app/repositories/purchase_repository.py` | 新增 |
| `app/services/purchase_service.py` | 新增 |
| `app/api/purchases.py` | 新增 |
| `app/main.py` | 挂载 `/purchases` 路由 |
