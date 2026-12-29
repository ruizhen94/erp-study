# 19. OPA 策略网关：从单文件 opa.py 到分层服务（重构记录 + 教学版/实战版实现路线）

> 目标：拿到这个仓库（或只有这篇笔记），能按顺序把 <span style="color:#d63384">OPA 后端 5 条接口、教学版与实战版、前端 1 个专页 + 学习站第 7 个模块</span> 重新实现一遍。
>
> 阅读顺序：第一、二节看「改了什么、为什么改」；第三节是目标架构；第四节照做后端；第五节理解教学版与实战版的边界；第六节照做前端；第七、八节是前端难点与验证清单；第九节是上线前必须补的东西。
>
> 配套学习文档：[20.OPA完整学习教程.md](./20.OPA完整学习教程.md)（OPA / Rego 全链路知识点 + 20 道面试题）。

---

## 一、结论先行：这次重构做了什么

| 维度 | 改之前（`app/models/opa.py` 单文件 197 行） | 改之后 |
| --- | --- | --- |
| 文件结构 | 示例 JSON、Rego 文本、dataclass、路由函数、`print` 全堆在一个模块 | <span style="color:#0b7285">`schemas` 契约 / `models` 领域 / `repositories` 策略与记录 / `services` 编排与教学 / `api` 路由 / `opa_app` 入口</span> 六层 |
| 能否运行 | <span style="color:#d63384">第 2 行 `from _typeshed import IdentityFunction`，本机实测 `ModuleNotFoundError: No module named '_typeshed'`</span> | 不装 OPA、不联网、无依赖也能跑：`python -m app.models.opa` |
| 风险判定 | Rego 信任调用方自报的 `input.tool.risk_level` | 风险只来自服务端 `ToolContract`，契约里根本没有这个入参 |
| 角色 | `required_roles` 定义了，但从未被任何代码使用 | 角色进 `PolicyScope`，`role_allowed` 是一条真实规则 |
| 决策 | `decision` / `next_step` / 路由函数三处各写一套映射 | 一张映射表：`decision → next_step → route` |
| 审计 | `policy_version`、`input_hash` 写死成 demo 字符串 | 由身份 + 申请规范化哈希派生，`decision_id` 同源 |
| 审批 | 顶层实例化两个对象，ID 还对不上 | 审批单落仓储，状态机 pending → approved / rejected，通过才签发 grant |
| 写回 | `erp.post(...)` 未定义；无幂等 | 先查幂等键再写；三态 `written / idempotent_hit / failed`，失败可重试 |
| 字段拼写 | `decsion_id`、`idepontent_hit` 两处错拼 | 契约统一为 `decision_id`、`idempotent_hit`，前后端字面量一致 |
| 前端 | 无 | `/opa.html` 专页 + 学习站「OPA 策略」模块 |

<span style="color:#d63384">面试高频：为什么策略要外置成 OPA，而不是在写回接口里写 if？</span>

因为「谁能写、要不要审批」是<b>会变的业务规则</b>，不是接口实现。写进 if：改规则要发版、无法单独测试、无法回答「上周是谁允许了这笔写回」。外置后策略可评审、可版本化（`policy_version`）、可复现（`input_hash`），而写回、审批流、幂等仍留在业务系统——<span style="color:#0b7285">策略引擎只判断，不执行</span>，这个边界是整篇文档的主线。

---

## 二、原文件的问题清单（16 条，先修再重构）

### 2.1 实测失败链路

```powershell
# 在 erp-study 目录
.\.venv\Scripts\python.exe -m app.models.opa
```

```text
ModuleNotFoundError: No module named '_typeshed'
```

`_typeshed` 是类型检查器（mypy / pyright）用的内部包，<span style="color:#d63384">运行时 CPython 根本没有这个模块</span>，而且 `IdentityFunction` 在这份代码里一次都没用到。仅这一行，整个文件就无法 import，更谈不上对外提供接口。

### 2.2 完整问题表

| # | 位置 | 现象 | 后果 | 改法 |
| --- | --- | --- | --- | --- |
| 1 | L2 | `from _typeshed import IdentityFunction` | <span style="color:#d63384">运行时 ModuleNotFoundError，文件无法 import</span> | 删除；领域层只依赖标准库 + 项目内契约 |
| 2 | L3 | `from math import fabs` 从未使用 | 噪音，读者以为有浮点计算 | 删除 |
| 3 | L6–27 | 顶层裸 `{...}` 字典表达式 | 求值后丢弃；示例数据当代码写 | 示例进教学服务，模块顶层零副作用 |
| 4 | L30–52 | Rego 文本塞在 `.py` 里，与 Python 逻辑各写一份 | 不是可执行策略，也没有任何一致性校验 | Rego 原文进策略仓储，Python 评估器与之同语义，文档里逐条对照 |
| 5 | L36–38 | `allow` 只覆盖 `risk_level == "read"` | 低 / 中风险写工具没有任何规则，静默落到 default deny 且 <span style="color:#0b7285">deny_reason 为空，无法归因</span> | 每条分支都给显式结论；拒绝必须带 reason 码 |
| 6 | L40–44 | `approval_required` 信任 `input.tool.risk_level` | <span style="color:#d63384">调用方把写工具标成 read 就能绕过审批</span> | 风险从服务端 `ToolContract` 读，入参删除该字段 |
| 7 | L45–52 | `deny_reason` 只检查证据与幂等键 | 越权角色也能拿到审批单；`required_roles` 形同虚设 | 增加 `role_not_allowed` 与 `tool_blocked` |
| 8 | L59 | 字段名 `decsion_id` | 对外契约拼错，前端 `decision.decision_id` 取不到 | 统一 `decision_id` |
| 9 | L80 | `decsion_id="pd_motor42_001"` 写死 | 所有请求拿到同一个决策 ID，审计无法区分 | 由 `input_hash` 派生 |
| 10 | L83–84 | `policy_version`、`input_hash` 写死 | 策略升级无法追溯；审计字段是装饰 | 版本从仓储读；哈希按规范化输入计算 |
| 11 | L110–142 | 顶层实例化 `ApprovalRequest` / `ApprovalGrant` | import 即有副作用；且 L136 的 `appr_motor42_001` 与 L112 的 `ar_motor42_001` 对不上 | 审批单由服务在需要时创建，ID 由仓储序列分配 |
| 12 | L146–151 | `erp.post(...)` 中 `erp` 未定义 | 调用即 NameError；也没有幂等处理 | 写回下沉仓储，先查幂等键再模拟外部系统 |
| 13 | L175–176 | 参数顺序 `(material_id, task_id, supplier_id)`，输出顺序 `{task}:{material}:{supplier}` | 按位置传参必然错位，幂等键每天都不一样 | 参数与输出同序，调用方用关键字参数 |
| 14 | L183 | 顶层 `print(key)`，没有 `if __name__ == "__main__"` | import 就打印，污染服务日志 | 自检放进 `__main__` |
| 15 | L195 | `idepontent_hit` 拼写错误；`status` 无 failed 分支 | 前端按枚举判断永远不命中；失败无归因 | 三态枚举 + `error_type` |
| 16 | 全文件 | 无 HTTP 层、无入参校验、无租户隔离 | 不能给前端用，也无法回归 | Pydantic 契约 + 路由头身份 + 领域纯函数 |

<span style="color:#0b7285">共性：原作者在「写入门示例」。示例的写法是一条直线跑到底；服务的写法是每一步都能单独替换、单独测试。</span>这次重构保留示例的教学价值，但把直线切成可替换的段，并给每段补上契约与错误语义。

---

## 三、目标架构：六层，四条硬规则

```text
浏览器 /api/opa/*          web/opa.html、学习站「OPA 策略」模块
        │
        ▼
app/api/opa.py             HTTP：读 X-Opa-Tenant / X-Opa-Role；422 / 403 / 404 / 409 映射
        │
        ├─→ app/services/opa_teaching_service.py   教学版：5 个固定样例 + 5 步 + 概念 + 规则
        │
        ▼
app/services/opa_service.py        编排：评估 → 决策 → 路由 → 审批 / 写回
        │
        ├─→ app/models/opa.py                       领域：PolicyScope / ToolAttempt / ToolContract
        │        evaluate_attempt / canonical_input_hash / route_after_decision（纯函数）
        │
        ├─→ app/repositories/opa_policy_repository.py    策略：Rego 原文 + 版本 + 工具契约（只读）
        │
        └─→ app/repositories/opa_record_repository.py    记录：审批单 / 授权 / 幂等写回（内存）
        │
        ▼
app/opa_app.py             入口：mcp_app + /rag + /opa，一个进程跑全站
```

四条硬规则（违反任意一条，分层就白做）：

1. <span style="color:#d63384">领域层不 import HTTP、不 import OPA SDK、不碰数据库</span>：`models/opa.py` 只有标准库和项目契约；
2. <span style="color:#d63384">风险等级只能来自服务端契约</span>：`PolicyAttemptIn` 里没有 `risk_level` 字段；
3. <span style="color:#0b7285">deny / approval_required / allow 都是 200</span>：业务结论不走异常；
4. <span style="color:#0b7285">写回必须先查幂等键</span>：先写再查，等于每次重放都真的插一条单。

---

## 四、后端实现步骤（14 步，照做即可）

### 第 1 步：契约层词汇表 — `app/schemas/opa.py`

把「固定取值」全部定成 `Literal`，前端 TypeScript 直接拿字面量联合类型：

```python
OpaRole = Literal["viewer", "buyer", "purchase_manager", "admin"]
OpaToolName = Literal["erp.purchase.create_request", "erp.purchase.cancel",
                      "erp.inventory.read", "erp.purchase.bulk_write"]
PolicyAction = Literal["allow", "approval_required", "deny"]
PolicyNextStep = Literal["run_tool", "request_approval", "finish_denied"]
WorkflowNode = Literal["write_back_erp", "request_approval", "finish_denied"]
WriteBackStatus = Literal["written", "idempotent_hit", "failed"]
DenyReason = Literal["tool_blocked", "role_not_allowed",
                     "missing_evidence", "missing_idempotency_key"]
```

<span style="color:#0b7285">为什么不用 Enum：</span>Enum 序列化后前端拿到的是一个需要映射的字符串，而 `Literal` 与 TS 的 `"allow" | "approval_required" | "deny"` 完全同构，零映射层。

### 第 2 步：入参契约 + 跨字段校验

```python
class PolicyAttemptIn(BaseModel):
    model_config = ConfigDict(extra="forbid")      # 多传字段直接 422
    task_id: str = Field(min_length=3, max_length=64)
    tool_name: OpaToolName                          # 工具名写错在门口就拦下
    material_id: str | None = None
    supplier_id: str | None = None
    quantity: int | None = Field(default=None, gt=0, le=1_000)
    evidence_refs: list[str] = Field(default_factory=list, max_length=20)  # 允许空
    idempotency_key: str = Field(default="", max_length=200)               # 允许空

    @model_validator(mode="after")
    def _write_tool_needs_business_fields(self):
        if self.tool_name in ("erp.purchase.create_request", "erp.purchase.cancel"):
            missing = [n for n in ("material_id", "supplier_id", "quantity")
                       if getattr(self, n) in (None, "")]
            if missing:
                raise ValueError(f"写回工具必须提供 {', '.join(missing)}")
        return self
```

两个「允许为空」是刻意的：<span style="color:#d63384">空证据、空幂等键本身就是 deny 的触发条件</span>；如果契约层直接挡掉，就永远看不到 `missing_evidence` 这条规则，前端也没法演示拒绝分支。

### 第 3 步：出参契约（决策 / 执行 / 审批 / 教学）

- `PolicyDecisionOut`：`decision_id / decision / next_step / route / policy_version / input_hash / deny_reasons / rule_hits / message`；
- `PolicyExecutionOut`：`decision + write_back? + approval? + message`；
- `ApprovalDecisionOut`：`approval + grant? + write_back? + message`；
- 教学契约：`OpaStep / OpaConcept / OpaRule / OpaCase / OpaTeachingDemoOut`。

<span style="color:#0b7285">`rule_hits` 必须返回：</span>只说 deny 不说哪条规则没过，排障的人只能去读 Rego；把 4 条规则的通过情况带出来，前端一张表就能解释结论。

### 第 4 步：领域值对象 — `app/models/opa.py`

```python
@dataclass(frozen=True, slots=True)
class PolicyScope:
    tenant_id: str
    role: OpaRole

@dataclass(frozen=True, slots=True)
class ToolAttempt:          # 相当于 OPA 的 input，但没有 risk_level
    task_id: str
    tool_name: str
    target_system: str
    operation: str
    material_id: str | None
    supplier_id: str | None
    quantity: int | None
    evidence_refs: tuple[str, ...]
    idempotency_key: str
```

`frozen=True` 保证身份与申请一旦构造就不能被下游改写；`slots=True` 让对象没有 `__dict__`，顺手堵住「随手加个属性」的写法。

### 第 5 步：规则评估（默认拒绝） — `evaluate_attempt()`

顺序固定：`tool_blocked → role_allowed → evidence_present → idempotency_key_present`。

```python
deny_reasons: list[DenyReason] = []
if contract.risk_level == "blocked":
    deny_reasons.append("tool_blocked")
if role not in contract.required_roles:
    deny_reasons.append("role_not_allowed")
if contract.requires_evidence and not attempt.has_evidence:
    deny_reasons.append("missing_evidence")
if contract.requires_idempotency_key and not attempt.has_idempotency_key:
    deny_reasons.append("missing_idempotency_key")

if deny_reasons:
    decision = "deny"
elif contract.requires_approval:
    decision = "approval_required"
else:
    decision = "allow"
```

<span style="color:#d63384">先角色后审批</span>：如果先判审批再判角色，越权的人会先拿到一张审批单，中间态本身就是风险。

### 第 6 步：决策映射与审计哈希

```python
def route_after_decision(decision: PolicyAction) -> WorkflowNode:
    return {"allow": "write_back_erp",
            "approval_required": "request_approval",
            "deny": "finish_denied"}[decision]
```

```python
def canonical_input_hash(attempt, scope) -> str:
    payload = {"tenant": scope.tenant_id, "role": scope.role,
               "attempt": {...全部业务字段...}}
    encoded = json.dumps(payload, ensure_ascii=False, sort_keys=True,
                         separators=(",", ":"))
    return "sha256:" + hashlib.sha256(encoded.encode("utf-8")).hexdigest()
```

`sort_keys=True` + 固定分隔符，保证同一输入在任何机器上得到同一哈希；`decision_id = "pd_" + hash[:12]`，重放时 ID 不变，<span style="color:#0b7285">这就是「审批通过后写回的是当时那一次申请」的证据</span>。

### 第 7 步：策略仓储 — `app/repositories/opa_policy_repository.py`

两样东西：`REGO_SOURCE`（策略原文）与 `TOOL_CONTRACTS`（工具注册表）。

```python
"erp.purchase.create_request": ToolContract(
    tool_name="erp.purchase.create_request", mode="write", risk_level="high",
    requires_approval=True, requires_idempotency_key=True, requires_evidence=True,
    required_roles=("buyer", "purchase_manager"), description="创建采购申请：高风险写回",
)
```

四个工具刚好覆盖三条决策路径 + blocked：`create_request`（审批）、`cancel`（直接写）、`inventory.read`（只读）、`bulk_write`（永久拒绝）。

### 第 8 步：审批记录仓储（状态机 + 授权）

```python
def create_grant(record, approved_by) -> ApprovalGrant:
    return ApprovalGrant(
        grant_id=f"grant_{record.approval_id.removeprefix('ar_')}",
        approval_id=record.approval_id,
        decision_id=record.decision_id,
        tool_name=record.tool_name,
        approved_by=approved_by,
        token_ref=f"secret://approval/{record.approval_id}",   # 只存指针，不存密钥
        issued_at=utc_now(),
    )
```

审批单必须保存当次 `ToolAttempt` 快照：审批通过后写回的是「当时申请的那一次」，不是「此刻重新拼出来的一次」。

### 第 9 步：幂等写回 — 先查后写

```python
def _write_back(attempt, decision_id):
    existing = record_repository.find_write_back(attempt.idempotency_key)
    if existing is not None:
        return record_repository.mark_idempotent_hit(existing)   # 同一外部单号
    result = record_repository.simulate_write(attempt, decision_id)
    return record_repository.save_write_back(result)
```

三条约定：

1. <span style="color:#d63384">只缓存 `written`</span>：超时是「结果未知」，允许用同一键重试；
2. `idempotent_hit` 只改本次返回值，不改历史记录——历史记录代表真实发生过的那一次；
3. 真实项目把 `idempotency_key` 建成数据库唯一索引：应用层 `find → 不存在 → 写` 在多进程下挡不住并发。

### 第 10 步：编排 — `evaluate` / `execute`

`execute` 的顺序很重要：

```text
评估 → deny 直接返回
     → 查写回缓存，命中则 idempotent_hit（不再建单）
     → 需审批：查同租户同幂等键的 pending 单，有就复用
     → 否则建审批单
     → allow：写回
```

<span style="color:#0b7285">为什么「查写回缓存」要放在建审批单之前：</span>审批通过并写回后，用户再点一次执行，如果不查缓存，就会生成第二张审批单——重复建单和重复写回一样，都是幂等要解决的问题。

### 第 11 步：审批状态机 — `decide()`

```python
record = get_approval(approval_id)
if record is None or record.tenant_id != scope.tenant_id:
    raise ApprovalNotFound(...)        # 跨租户按不存在处理，避免探测他人数据
if scope.role not in APPROVER_ROLES:
    raise ApprovalForbidden(...)
if record.status != "pending":
    raise ApprovalConflict(...)
```

- `reject`：状态改 rejected，不签发 grant、不写回；
- `approve`：签发 grant → 写回 → 状态改 approved（写回失败也保持 approved，提示可用同一键重试）。

### 第 12 步：教学版 — `app/services/opa_teaching_service.py`

五个固定样例（都在真实调用 `opa_service.evaluate`）：高风险走审批、中风险直接写、缺证据拒绝、越权角色拒绝、blocked 永久拒绝。

```python
for index, (label, note, payload) in enumerate(CASES):
    decision = opa_service.evaluate(payload, _case_scope(index))
```

<span style="color:#d63384">教学版的结论不能写死文案</span>：一旦写死，策略改了页面还在讲旧结论，教学页会变成最不可信的文档。

### 第 13 步：路由层 — `app/api/opa.py`

```python
@router.post("/evaluate", response_model=PolicyDecisionOut)
def evaluate(
    payload: PolicyAttemptIn,
    tenant_id: Annotated[str, Header(alias="X-Opa-Tenant")],   # 没有默认值
    role: Annotated[OpaRole, Header(alias="X-Opa-Role")],
):
    return opa_service.evaluate(payload, PolicyScope(tenant_id=tenant_id, role=role))
```

审批接口把领域异常映射成 HTTP：

```python
except opa_service.ApprovalNotFound as exc:
    raise HTTPException(status_code=404, detail=str(exc))
except opa_service.ApprovalForbidden as exc:
    raise HTTPException(status_code=403, detail=str(exc))
except opa_service.ApprovalConflict as exc:
    raise HTTPException(status_code=409, detail=str(exc))
```

### 第 14 步：独立入口 — `app/opa_app.py`

```python
from app.api.opa import router as opa_router
from app.api.rag import router as rag_router
from app.mcp_app import app

app.include_router(rag_router)
app.include_router(opa_router)
```

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.opa_app:app --reload --port 8000
```

不修改 `main.py` / `mcp_app.py` / `rag_app.py`：原有任务、采购、证据、工作流、LLM、MCP、RAG 全部保留，撤销 OPA 只删 OPA 相关文件。

---

## 五、教学版与实战版的边界

| 维度 | 教学版 `/opa/teaching-demo` | 实战版 `/opa/evaluate` + `/opa/execute` + 审批 |
| --- | --- | --- |
| 输入 | 5 个固定样例 | 页面表单，可改身份 / 工具 / 证据 / 幂等键 |
| 是否写数据 | 否（只评估） | 是：写内存中的审批单与写回记录 |
| 讲什么 | 5 步链路、6 个概念、6 条规则、3 种结论 | 真实状态流转：pending → approved / rejected |
| 共用代码 | `opa_service.evaluate()` | 同一个 `evaluate()` + `execute()` + `decide()` |
| 适合谁 | 第一次接触 OPA 的读者 | 想验证 403 / 409 / 幂等重放的开发者 |

<span style="color:#0b7285">判据：两份实现如果结论不一致，一定是有人复制了一份逻辑。</span>教学版只允许「固定输入 + 额外讲解」，不允许另写一套规则。

---

## 六、前端实现步骤（9 步，照做即可）

### 第 1 步：新建页面 `web/opa.html`

```html
<div id="root"></div>
<script type="module" src="/src/opa-main.tsx"></script>
```

与 `rag.html` / `mcp.html` 同级，不改 `index.html` 的入口脚本。

### 第 2 步：类型 `web/src/opa-types.ts`

逐字对齐后端 `Literal`：`OpaRole`、`OpaToolName`、`PolicyAction`、`WorkflowNode`、`WriteBackStatus`、`DenyReason`，再定义 `PolicyDecision` / `PolicyExecution` / `Approval` / `ApprovalGrant` / `WriteBack` / `OpaTeachingDemo`。

<span style="color:#d63384">不要用 `string` 兜底</span>：后端新增一个决策档位时，`PolicyAction` 联合类型会让 TS 立刻报「没处理的分支」，这比运行到线上才发现强得多。

### 第 3 步：请求层 `web/src/opa-api.ts`

```typescript
function identityHeaders(identity: OpaIdentity): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "X-Opa-Tenant": identity.tenantId,
    "X-Opa-Role": identity.role,
  };
}
```

`describeOpaError` 按状态码分开：404 提示路由 / 审批单不存在，403 提示换审批角色，409 提示只能处理一次，422 展示字段错误，其余才是网络异常。

### 第 4 步：教学面板 `OpaTeachingPanel.tsx`

- `useEffect` 依赖只放 `reloadKey`；
- 清理函数 `cancelled = true`，卸载后回来的响应直接丢弃；
- 五个案例逐个渲染：决策徽章 + `next_step → route` + 规则表 + 结论文本；
- 策略目录表 + `<details>` 展示 Rego 原文。

### 第 5 步：实战面板 `OpaConsolePanel.tsx`（核心）

三块状态分开存：

```typescript
const [decision, setDecision] = useState<PolicyDecision | null>(null);
const [execution, setExecution] = useState<PolicyExecution | null>(null);
const [approvalResult, setApprovalResult] = useState<ApprovalDecision | null>(null);
```

任何输入变化都调用 `clearResults()`：

```typescript
function clearResults() {
  setDecision(null);
  setExecution(null);
  setApprovalResult(null);
  setError(null);
}
```

审批按钮只在 `approval.status === "pending" && approvalResult === null` 时出现；审批结果用 `approvalResult` 渲染，<span style="color:#d63384">不要回头改 `execution.approval`</span>。

### 第 6 步：样式 `web/src/opa-panel.css`

只加 `opa-` 前缀类；补齐 `select` 的基础样式（`styles.css` 只给了 `input`）；决策 / 写回 / 审批三组徽章各三档颜色。

### 第 7 步：独立入口 `web/src/opa-main.tsx`

页面结构：`教学版 → 实战版 → 开发与学习注意事项`；`NOTES` 数组写 7 条前端难点与面试点，用 `RichText` 渲染 `**红字**` / `__青字__`。

### 第 8 步：学习站注册第 7 个模块

1. `learn-content.ts`：`ModuleKey` 加 `"opa"`，`MODULES` 末尾追加模块（5 个小节：解决什么问题 / 五步链路 / 默认拒绝 / 幂等与授权 / 前端坑与面试点）；
2. `learn-main.tsx`：import 两个面板，`Demo` 里加 `if (moduleKey === "opa")` 分支，页头改「七模块」，补 `/opa.html` 链接；
3. `web/index.html` 标题改「七模块」。

### 第 9 步：构建与手工验证

```powershell
cd web
npm run build        # tsc --noEmit + vite build，必须 0 错误
```

浏览器打开 `http://localhost:5173/opa.html`，按第八节的清单逐条点。

---

## 七、前端难点（React + HTTP）

| 难点 | 错误写法 | 正确做法 |
| --- | --- | --- |
| 200 的语义 | `if (!response.ok) throw` 之后只处理 allow | 200 后还要判 `decision`，deny 是正常业务结论 |
| 身份 | 把 role 放 body 或省略 | 两个请求头都必填，漏传是 422，不是空结果 |
| 审批后的状态 | 直接改 `execution.approval.status = "approved"` | 单独存 `approvalResult`，用返回值渲染 grant 与写回 |
| 换身份 | 只改 select，不清旧结论 | 任何输入变化都 `clearResults()` |
| 幂等键 | `Date.now()` / 随机数 | 由 `task_id + material_id + supplier_id` 派生，和重试保持一致 |
| 错误码 | 403 / 409 / 422 统一显示「网络异常」 | 按码分文案：403 换角色、409 刷新状态、422 看字段 |
| 规则表 key | `key={index}` | `key={hit.name}`，规则增减时行状态不错位 |
| 枚举展示 | 自己写一套中文映射却漏了新档位 | `Record<PolicyAction, string>` 让 TS 强制穷举 |

<span style="color:#d63384">面试常问：为什么 deny 不返回 4xx？</span>因为「策略不允许」是系统正常工作的结果，和「请求写错了」是两类事。混用会让监控把正常拒绝算成故障率，也会让前端把业务结论丢进 catch。

---

## 八、验证清单（可复制执行）

### 8.1 领域自检（不启服务）

```powershell
.\.venv\Scripts\python.exe -m app.models.opa
```

期望输出四组结论，覆盖 `approval_required` / `deny(missing_evidence)` / `deny(role_not_allowed)` / `allow`，并且每次打印的 `input_hash` 稳定不变。

### 8.2 接口自检（PowerShell）

```powershell
$headers = @{ "X-Opa-Tenant" = "hy-equipment"; "X-Opa-Role" = "buyer" }
$body = @{
  task_id = "task_motor42_001"; tool_name = "erp.purchase.create_request"
  material_id = "MOTOR-42"; supplier_id = "SUP-ACME"; quantity = 12
  evidence_refs = @("ev_inventory", "ev_contract")
  idempotency_key = "purchase:task_motor42_001:MOTOR-42:SUP-ACME"
} | ConvertTo-Json

Invoke-RestMethod http://127.0.0.1:8000/opa/evaluate -Method Post -Headers $headers `
  -ContentType "application/json" -Body ([Text.Encoding]::UTF8.GetBytes($body))
```

断言：

| 场景 | 期望 |
| --- | --- |
| 不带身份头调用 `/opa/evaluate` | 422 |
| 上面的请求 | 200，`decision=approval_required`，`route=request_approval` |
| `POST /opa/execute` 同一 body | 200，`approval.status=pending`，记下 `approval_id` |
| 用 `buyer` 调 `/opa/approvals/{id}/decide` | 403 |
| 用 `purchase_manager` 批准 | 200，`grant.token_ref` 以 `secret://approval/` 开头，`write_back.status=written` |
| 再批准同一张单 | 409 |
| 批准后再次 `execute` 同一体 | 200，`write_back.status=idempotent_hit`，外部单号不变 |
| `erp.purchase.bulk_write` + admin | 200，`decision=deny`，`deny_reasons=["tool_blocked"]` |

### 8.3 前端

```powershell
cd web
npm run build
```

浏览器 `http://localhost:5173/opa.html`：

1. 教学版打开即加载，五个案例分别显示 `allow / approval_required / deny`；
2. 实战版切到 `viewer` 执行写回 → 决策 `deny`，原因是 `role_not_allowed`；
3. 去掉「带证据」→ `missing_evidence`；
4. 切回 `buyer` 执行高风险写回 → 出现审批单；用 `buyer` 批准 → 403 文案；切 `purchase_manager` 批准 → grant + written；
5. 再次执行同一表单 → 命中幂等缓存；连点两次执行（新任务）→ 同一张待审批单。

---

## 九、上线前必须补的东西（本仓库刻意留白）

1. <span style="color:#d63384">接真实 OPA</span>：`evaluate_attempt()` 换成 `POST http://opa:8181/v1/data/agentos/purchase`，策略从 bundle / ConfigMap 加载，不再把 Rego 放 Python 字符串；
2. <span style="color:#d63384">幂等落库</span>：`write_back` 表对 `idempotency_key` 建唯一索引，插入冲突即返回已有记录；
3. 审批表：`approval_id` 主键、`status` 有检查约束、`grant` 对 `approval_id` 唯一；
4. 授权 token：`token_ref` 指向 KMS / Vault，真实凭证不进响应体与日志；
5. 决策日志：每次评估追加 `input_hash / policy_version / decision / 规则命中`，用于事后审计；
6. 多租户：`tenant_id` 进策略输入与所有查询条件，跨租户一律按「不存在」处理；
7. 失败语义：写回超时 / 5xx 可重试，4xx 不可重试；重试必须复用同一幂等键。

---

## 十、一页速查

```text
契约：schemas/opa.py       Literal + extra=forbid + 跨字段校验
领域：models/opa.py        PolicyScope / ToolAttempt / ToolContract / evaluate_attempt（纯函数）
策略：opa_policy_repository.py   Rego 原文 + 版本 + 工具契约（只读）
记录：opa_record_repository.py   审批单 / grant / 幂等写回（内存，线上换库）
编排：opa_service.py       evaluate / execute / decide
教学：opa_teaching_service.py    5 个固定样例 + 5 步 + 6 概念 + 6 规则
路由：api/opa.py           头身份；422 / 403 / 404 / 409
入口：opa_app.py           mcp_app + /rag + /opa

前端：opa.html → opa-main.tsx → OpaTeachingPanel + OpaConsolePanel
      opa-types.ts 对齐 Literal；opa-api.ts 统一身份头与错误文案
      学习站：learn-content.ts 加 "opa"，learn-main.tsx 加分支
```
