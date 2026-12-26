# 采购工作流：从 LangGraph 教学脚本到可联调的前端功能

> 配套代码（按阅读顺序）：
>
> | 角色 | 文件 |
> | --- | --- |
> | 教学稿（逐行注释） | `app/models/langGraph.py` |
> | 生产图（接口在用） | `app/graphs/purchase_graph.py` |
> | 边界契约 | `app/schemas/workflow.py` |
> | 编排（跑图 / 恢复审批） | `app/services/purchase_workflow_service.py` |
> | HTTP | `app/api/workflows.py` |
> | 前端 | `web/src/types.ts` → `web/src/api.ts` → `web/src/App.tsx` |
>
> 本文记录「从那个跑不起来的脚本，到页面上真的能点」的完整重构过程。
> 纯概念讲解见 `8.langGraph详细讲解.md`。

## 0. 本章地图（先看这一张）

```text
原稿 app/models/langGraph.py（一次 import 就跑流程、多处 API 写错）
        │
        │  ① 修结构：能编译、能运行、无副作用
        ▼
教学稿 app/models/langGraph.py（保留完整注释，python -m 可跑）
        │
        │  ② 抽生产版：去掉教学注释，编译成模块级单例
        ▼
app/graphs/purchase_graph.py
        │
        │  ③ 加边界：入参校验 + 出参结构（status 用 Literal 收口）
        ▼
app/schemas/workflow.py
        │
        │  ④ 加编排：启动 / 审批恢复，图状态 → 接口出参
        ▼
app/services/purchase_workflow_service.py
        │
        │  ⑤ 加路由：POST /workflows/purchase/run 与 /{run_id}/approve
        ▼
app/api/workflows.py  ──include_router──▶  app/main.py
        │
        │  ⑥ 前端：契约 → 请求 → 页面
        ▼
web/src/types.ts → api.ts → App.tsx（运行工作流 / 批准 / 驳回 / 看节点路径）
```

读图记三句话：

- <span style="color:#d63384">图属于「应用编排」，不属于 models</span>：`models` 只放纯领域数据，图和流程单独一层。
- <span style="color:#d63384">教材与实现分离</span>：`models/langGraph.py` 保留讲解，`graphs/purchase_graph.py` 只留代码。
- <span style="color:#d63384">前端只认 `status` 与 `node_path`</span>：不解析后端文案，不猜流程走到哪一步。

## 1. 原文件到底哪里跑不起来

先做一次「代码体检」。下面每一条都是原稿真实存在的问题，按「会不会直接报错」排序：

| # | 原稿写法 | 现象 | 根因 | 修法 |
| --- | --- | --- | --- | --- |
| 1 | `from langgraph.graph import End` | `ImportError` | 新版本只有 `END`（全大写） | 统一用 `END` |
| 2 | `from langgraph.checkpointer.memory import MemorySaver` | `ModuleNotFoundError` | 模块名是 `langgraph.checkpoint`（checkpoint 不是 checkpointer） | 改导入路径 |
| 3 | `graph.add_condition_edge(...)` | `AttributeError` | 正确 API 是 `add_conditional_edges`（复数） | 改名并补 `path_map` |
| 4 | `graph.compile()` 没赋值 | 后续 `graph.invoke` 失败 | 调用的是未编译的 `StateGraph` | `app = graph.compile()` |
| 5 | `graph.add_edge("policy_check", "router_after_policy")` | 编译期报「未知节点」 | 路由函数不是节点，应走 `add_conditional_edges` | 条件边挂在 `policy_check` 上 |
| 6 | `graph.add_edge("request_approval", "request_approval")` | 无限自环，直到递归上限 | 审批节点没有出口 | 审批后用条件边分流 |
| 7 | `router_after_writeback`（函数名少下划线） | `NameError` | 定义叫 `router_after_write_back` | 命名统一 |
| 8 | 路由返回 `{"human_review"}` | 条件边报错 | 返回值必须是字符串（或节点名列表），set 不合法 | 直接 `return "human_review"` |
| 9 | `policy_decision = {"approval_status": "required"}`，路由读 `decision["status"]` | `KeyError: 'status'` | 写入字段和读取字段不是同一个 key | 统一成 `{"status": ...}` |
| 10 | State 里叫 `evidence_ref`，节点返回 `evidence_refs` | 证据永远为空 | TypedDict 不做运行时校验，多出来的 key 会被静默接受 | 字段名统一，初始状态补齐 |
| 11 | `rentry_count` / `corrent_node` | 拼写错，读不到值 | 同上，运行时不报错，只有类型检查能发现 | 改 `retry_count`，删掉派生字段 |
| 12 | `ReviewState` 没声明 `review_status`，节点却返回它 | 类型检查报错 | State 必须声明所有会被写入的 key | 补进 TypedDict |
| 13 | `TypedDict` 里写 `Field(description=...)` | 没有校验、也没有 OpenAPI | TypedDict 只是类型标注，不是 Pydantic 模型 | 说明放注释；要校验就去 `schemas` |
| 14 | 模块顶层直接 `invoke` + `print` | 一 import 就跑流程、打日志 | 脚本代码没有收进 `__main__` | 全部收进 `if __name__ == "__main__":` |
| 15 | 第一次调用就 `Command(resume=...)` | 没有暂停点可恢复 | resume 之前必须先有一次真正跑到 `interrupt` 的执行 | 先 `invoke` 初始状态，再 resume |
| 16 | `from this import d` | 能跑但毫无意义 | Python 彩蛋，不是业务依赖 | 删除 |

<span style="color:#d63384">第 10～13 条最值得记住：TypedDict 不做运行时校验，字段名错了不会报错，只会「静默取到空值」。</span>
这正是它和 Pydantic 的分水岭——Pydantic 管边界，TypedDict 管类型提示。

## 2. 重构思路：为什么拆成「教学稿 + 生产稿」

一个文件同时承担「讲清楚」和「给接口用」两个目标，会互相拖累：

| 目标 | 教学稿需要 | 生产稿需要 |
| --- | --- | --- |
| 注释 | 多，逐行解释 | 少，只留约束 |
| 入口 | `__main__` 演示 | 模块级单例给 service 用 |
| 节点规则 | 固定数据、可观察 | 与接口语义一致 |
| 改动频率 | 跟随学习进度 | 跟随业务规则 |

所以拆成两份：<span style="color:#0b7285">`models/langGraph.py` 负责「看懂」，`graphs/purchase_graph.py` 负责「运行」</span>。
两份逻辑一致，改规则时先改生产稿，再同步回教学稿——这是教学项目里可接受的重复，代价写在文档里，而不是藏起来。

为什么图不放在 `models/`？

| 放 `models/` 的问题 | 放 `graphs/` 的好处 |
| --- | --- |
| models 应该是纯数据、零依赖 | 图依赖 langgraph、依赖外部系统 |
| 模型层一旦 import 图，依赖方向就乱了 | `api → service → graph`，方向单一 |
| 领域对象无法脱离 langgraph 复用 | 领域对象仍然可以单独测试 |

## 3. 分步重构（主线六步）

### 第 1 步：先定 State —— 想清楚「哪些数据要在节点之间流动」

**做什么**：把输入、过程产物、终态各自声明清楚。
**为什么**：State 是图唯一的沟通渠道，节点之间不直接传参。

```python
class PurchaseWorkflowState(TypedDict):
    task_id: str
    material_id: str
    supplier_id: str
    quantity: int

    evidence_refs: list[dict]
    business_patch: dict | None
    policy_decision: dict | None
    approval_status: ApprovalStatus
    writeback_result: dict | None
    retry_count: int
    node_path: Annotated[list[str], operator.add]
```

三条设计纪律：

- <span style="color:#d63384">所有会被写入的 key 都要声明</span>，否则「写进去了但读不到」的 bug 只能靠肉眼发现。
- <span style="color:#d63384">派生值不落地</span>：原稿有 `current_node`，其实 `node_path[-1]` 就是当前节点，多存一份只会忘记同步。
- <span style="color:#d63384">需要「追加」而不是「覆盖」的字段，必须给 reducer</span>：`Annotated[list[str], operator.add]`。

前端类比：State 就是组件里的一个状态对象，节点是处理它的纯函数；`operator.add` 相当于 `setPath((prev) => [...prev, next])`。

### 第 2 步：再拆节点 —— 每个节点只做一件事，返回「增量」

**做什么**：一个节点 = 一次判断或一次外部调用。
**为什么**：节点是图里唯一能写业务代码的地方，粒度粗了就退化成「大函数」。

```python
def policy_check(state: PurchaseWorkflowState) -> dict:
    if state["material_id"].upper().startswith("BLOCKED"):
        decision = {"status": "denied", "reason": "物料在黑名单，禁止采购"}
        approval_status = "not_required"
    elif state["quantity"] >= APPROVAL_QUANTITY_THRESHOLD:
        decision = {"status": "approval_required", "reason": "数量达到审批阈值，需要人工审批"}
        approval_status = "pending"
    else:
        decision = {"status": "allowed", "reason": "低风险采购，可直接写回"}
        approval_status = "not_required"

    return {
        "policy_decision": decision,
        "approval_status": approval_status,
        "node_path": ["policy_check"],
    }
```

要点：

- <span style="color:#d63384">返回值是增量 dict</span>，只写要改的 key，没写的自动保留。
- <span style="color:#d63384">判断与动作分开</span>：`policy_check` 只给结论，审批和写回各自是独立节点。
- 每个节点都往 `node_path` 里追加自己的名字，最终形成可观测的执行轨迹（前端直接渲染这个数组）。

节点速查：

| 节点 | 只做一件事 | 读 | 写 |
| --- | --- | --- | --- |
| `collect_evidence` | 取齐证据 | `task_id` | `evidence_refs` |
| `draft_business_patch` | 生成变更单草稿 | `material_id` 等 | `business_patch` |
| `policy_check` | 给策略结论 | `quantity`、`material_id` | `policy_decision`、`approval_status` |
| `request_approval` | 挂起等审批 | `business_patch` | `approval_status` |
| `write_back_erp` | 写回 ERP | `business_patch`、`retry_count` | `writeback_result`、`retry_count` |
| `record_audit` | 追加审计 | — | — |
| `finish_*` | 三种终点 | — | — |

### 第 3 步：连边 —— 普通边定顺序，条件边定分支

**做什么**：把「顺序」画成边，把「分支」画成条件边。
**为什么**：控制流显式化之后，流程改动只需要改图，不用翻函数。

```python
graph.add_edge(START, "collect_evidence")
graph.add_edge("collect_evidence", "draft_business_patch")
graph.add_edge("draft_business_patch", "policy_check")

graph.add_conditional_edges(
    "policy_check",
    route_after_policy,
    {
        "request_approval": "request_approval",
        "write_back_erp": "write_back_erp",
        "finish_denied": "finish_denied",
    },
)
```

- 条件边三件套：<span style="color:#d63384">源节点 + 路由函数 + 映射表</span>。
- 路由函数只返回字符串，<span style="color:#d63384">返回值必须是映射表的 key</span>，否则运行时直接报错。
- 三处条件边对应三处业务分叉：策略后、审批后、写回后。

### 第 4 步：编译 —— `compile()` 的返回值才是可执行对象

```python
def build_purchase_workflow():
    graph = StateGraph(PurchaseWorkflowState)
    # add_node / add_edge ...
    return graph.compile(checkpointer=MemorySaver())
```

- `compile()` 会做结构检查：孤立节点、指向不存在节点的边都会在这一步暴露。
- <span style="color:#d63384">`checkpointer` 是 interrupt 的前提</span>：没有它，图能暂停，但没有地方存暂停点，也就无法恢复。
- `MemorySaver` 是进程内存储，<span style="color:#0b7285">重启即丢</span>——教学 Demo 够用，生产要换 SQLite / Postgres 版 checkpointer。

### 第 5 步：生产化 —— 契约、编排、路由三层

**① 契约 `app/schemas/workflow.py`**

```python
WorkflowStatus = Literal["pending_approval", "completed", "denied", "rejected", "failed"]
WorkflowDecision = Literal["approved", "rejected"]

class WorkflowRunIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    task_id: str = Field(min_length=1, max_length=64)
    material_id: str = Field(min_length=1, max_length=64)
    supplier_id: str = Field(min_length=1, max_length=64)
    quantity: int = Field(gt=0, le=10_000)
```

<span style="color:#d63384">`status` 用 Literal 收口</span>：前端据此写联合类型，后端新增状态时两边都会「编译期报错」，而不是运行时渲染 `undefined`。

**② 编排 `app/services/purchase_workflow_service.py`**

```python
def start(payload: WorkflowRunIn) -> WorkflowRunOut:
    run_id = f"wf-{uuid4().hex}"
    state = purchase_workflow.invoke(initial, config={"configurable": {"thread_id": run_id}})
    return _to_out(run_id, state)


def resume(run_id: str, decision: WorkflowDecision) -> WorkflowRunOut:
    config = {"configurable": {"thread_id": run_id}}
    snapshot = purchase_workflow.get_state(config)

    if not snapshot.values:
        raise LookupError(f"工作流 {run_id} 不存在或已过期，请重新启动")
    if not snapshot.next:
        raise LookupError(f"工作流 {run_id} 已结束，无需再次审批")

    state = purchase_workflow.invoke(Command(resume={"status": decision}), config=config)
    return _to_out(run_id, state)
```

两个关键判断，对应两个真实故障：

| 判断 | 拦截的故障 | 返回 |
| --- | --- | --- |
| `not snapshot.values` | `run_id` 拼错 / 后端重启丢了 MemorySaver | 404 |
| `not snapshot.next` | 流程已结束，用户重复点「批准」 | 404 |

**③ 状态翻译 `_to_out`**

```python
_TERMINAL_STATUS = {
    "finish_denied": "denied",
    "finish_rejected": "rejected",
    "finish_failed": "failed",
}

def _to_out(run_id: str, state: dict) -> WorkflowRunOut:
    node_path = list(state.get("node_path") or [])
    interrupts = state.get("__interrupt__") or ()

    if interrupts:
        status = "pending_approval"
        approval_payload = interrupts[0].value
    else:
        status = _TERMINAL_STATUS.get(node_path[-1] if node_path else "", "completed")
        approval_payload = None

    return WorkflowRunOut(
        run_id=run_id,
        task_id=state["task_id"],
        status=status,
        node_path=node_path,
        approval_status=state.get("approval_status", "not_started"),
        approval_payload=approval_payload,
        writeback_result=state.get("writeback_result"),
    )
```

<span style="color:#d63384">判断「是否暂停」只看一个信号：state 里有没有 `__interrupt__`</span>。
这比「猜最后一个节点是谁」可靠得多——后者在节点改名后会静默失效。

**④ 路由 `app/api/workflows.py`**

```python
@router.post("/purchase/run", response_model=WorkflowRunOut, status_code=201)
def run_purchase_workflow(payload: WorkflowRunIn) -> WorkflowRunOut:
    return purchase_workflow_service.start(payload)


@router.post("/purchase/{run_id}/approve", response_model=WorkflowRunOut)
def approve_purchase_workflow(run_id: str, payload: WorkflowApprovalIn) -> WorkflowRunOut:
    try:
        return purchase_workflow_service.resume(run_id, payload.decision)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
```

- 路由只做 HTTP 翻译：service 抛 `LookupError`，路由翻成 404。
- 在 `app/main.py` 里 `app.include_router(workflows_router)` 之后，Swagger 自动出现两个新接口。

### 第 6 步：前端接入 —— 契约 → 请求 → 页面

详见第 5 节，核心只有一句话：<span style="color:#d63384">前端不实现流程，只渲染后端返回的 `status` 和 `node_path`</span>。

## 4. 生产结构与依赖规则

```text
POST /workflows/purchase/run          POST /workflows/purchase/{id}/approve
              │                                      │
              ▼                                      ▼
app/api/workflows.py                  ← 只认 HTTP：收 JSON、翻译 404
              │
              ▼
app/services/purchase_workflow_service.py  ← 只做编排：start / resume / _to_out
              │
              ▼
app/graphs/purchase_graph.py          ← 只描述流程：State + 节点 + 路由 + compile
              │
              ▼
外部系统（本 Demo 用固定数据模拟）

横向支撑（谁都可以 import，它们不 import 上层）：
app/schemas/workflow.py   ← 边界契约（入参校验 + 出参结构 + status 取值）
app/models/langGraph.py   ← 教学稿（只在本地 python -m 运行，不被接口依赖）
```

| 层 | 只干这件事 | 不该出现 | 前端类比 |
| --- | --- | --- | --- |
| `schemas/workflow.py` | 描述边界数据 | 图、规则、IO | `types.ts` |
| `graphs/purchase_graph.py` | 描述流程与节点 | HTTP、Pydantic 出参 | 状态机 / 流程配置 |
| `services/purchase_workflow_service.py` | 跑图、翻译状态 | HTTPException、业务规则 | 状态管理里的异步 action |
| `api/workflows.py` | 收请求、给状态码 | 图、规则 | 路由组件 |

## 5. 前端实现（可以照着复刻）

三份文件、一条依赖链：<span style="color:#d63384">`types.ts`（契约）→ `api.ts`（请求）→ `App.tsx`（页面）</span>。

### 5.1 `web/src/types.ts`：把后端契约抄成类型

```ts
/** 工作流整体状态：前端据此决定渲染「审批按钮」还是「结果卡片」 */
export type WorkflowStatus =
  | "pending_approval"
  | "completed"
  | "denied"
  | "rejected"
  | "failed";

/** 审批动作：与后端 WorkflowDecision 一一对应 */
export type WorkflowDecision = "approved" | "rejected";

export type WorkflowApprovalStatus =
  | "not_started"
  | "pending"
  | "not_required"
  | "approved"
  | "rejected";

export interface WorkflowRunIn {
  task_id: string;
  material_id: string;
  supplier_id: string;
  quantity: number;
}

export interface WorkflowApprovalPayload {
  task_id: string;
  title: string;
  patch: {
    target_system: string;
    operation: string;
    material_id: string;
    supplier_id: string;
    quantity: number;
    idempotency_key: string;
  };
}

export interface WorkflowWritebackResult {
  status: "success" | "timeout";
  external_id?: string;
  idempotency_key: string;
}

export interface WorkflowRunOut {
  run_id: string;
  task_id: string;
  status: WorkflowStatus;
  node_path: string[];
  approval_status: WorkflowApprovalStatus;
  approval_payload: WorkflowApprovalPayload | null;
  writeback_result: WorkflowWritebackResult | null;
}
```

为什么要抄两遍（Python + TS）？<span style="color:#d63384">类型不能跨语言共享，只能靠契约对齐</span>。
好处是：后端把 `denied` 改成 `reject_denied`，前端 `WorkflowStatus` 立刻编译报错，而不是页面上出现空白徽章。

### 5.2 `web/src/api.ts`：两个请求，复用同一个 `request()`

```ts
/** 启动采购工作流（LangGraph）：可能直接跑完，也可能停在人工审批 */
export function runPurchaseWorkflow(payload: WorkflowRunIn): Promise<WorkflowRunOut> {
  return request<WorkflowRunOut>("/workflows/purchase/run", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/** 审批暂停中的工作流：run_id 过期或流程已结束会返回 404 */
export function decidePurchaseWorkflow(
  runId: string,
  decision: WorkflowDecision,
): Promise<WorkflowRunOut> {
  return request<WorkflowRunOut>(`/workflows/purchase/${runId}/approve`, {
    method: "POST",
    body: JSON.stringify({ decision }),
  });
}
```

两个细节：

- 路径写 `/api` 前缀吗？<span style="color:#d63384">不写</span>。`request()` 内部统一拼 `BASE = "/api"`，再由 Vite 代理去掉 `/api` 转发到 8000。
- 审批把 `run_id` 放在 **URL 路径**里，把决定放在 **body** 里：路径标识资源，body 表示本次动作。

### 5.3 `web/src/App.tsx`：状态与渲染

**① 状态：两个新变量就够**

```tsx
const [workflow, setWorkflow] = useState<WorkflowRunOut | null>(null);
const [error, setError] = useState<ErrorState | null>(null); // 复用已有的错误卡片
type Pending = "draft" | "submit" | "refresh" | "agent" | "workflow" | "approve";
```

`Pending` 加两个值，是为了做「逐按钮」的 loading 文案，而不是一个笼统的 `loading`。

**② 入参：只给业务意图**

```tsx
function buildWorkflowPayload(): WorkflowRunIn {
  return {
    task_id: `task-${form.material_id}`,
    material_id: form.material_id,
    supplier_id: form.supplier_id,
    quantity: Number(form.quantity),
  };
}
```

<span style="color:#d63384">不要传 `status`、`node_path`、`run_id`</span>：这些是后端产物，传了也会被 `extra="forbid"` 拦成 422。

**③ 两个动作，复用已有的 `run()` 统一错误处理**

```tsx
async function handleWorkflow() {
  if (!checkInput()) return;
  await run("workflow", () => runPurchaseWorkflow(buildWorkflowPayload()), setWorkflow);
}

async function handleWorkflowDecision(next: WorkflowDecision) {
  if (!workflow) return;
  await run("approve", () => decidePurchaseWorkflow(workflow.run_id, next), setWorkflow);
}
```

`run()` 负责三件事：置 `pending`、把 `ApiError` 转成错误卡片、`finally` 复位。新增功能不用重复写 try/catch。

**④ 渲染：状态徽章 + 节点时间线 + 审批按钮**

```tsx
const WORKFLOW_TEXT: Record<WorkflowStatus, string> = {
  pending_approval: "等待人工审批",
  completed: "已完成",
  denied: "策略拒绝",
  rejected: "审批驳回",
  failed: "写回失败",
};

const NODE_TEXT: Record<string, string> = {
  collect_evidence: "收集证据",
  draft_business_patch: "生成变更单草稿",
  policy_check: "策略判断",
  request_approval: "人工审批",
  write_back_erp: "写回 ERP",
  record_audit: "记录审计",
  finish_denied: "结束：拒绝",
  finish_rejected: "结束：驳回",
  finish_failed: "结束：失败",
};
```

```tsx
{workflow && (
  <>
    <dl className="kv">
      <dt>状态</dt>
      <dd>
        <span className={`badge badge--${workflow.status}`}>
          {WORKFLOW_TEXT[workflow.status]}
        </span>
      </dd>
      <dt>run_id</dt>
      <dd className="mono">{workflow.run_id}</dd>
      <dt>审批结果</dt>
      <dd>{workflow.approval_status}</dd>
    </dl>

    <ol className="path">
      {workflow.node_path.map((node, index) => (
        <li key={`${node}-${index}`}>{NODE_TEXT[node] ?? node}</li>
      ))}
    </ol>

    {workflow.status === "pending_approval" && (
      <div className="actions">
        <button onClick={() => handleWorkflowDecision("approved")} disabled={busy}>批准</button>
        <button onClick={() => handleWorkflowDecision("rejected")} disabled={busy}>驳回</button>
      </div>
    )}
  </>
)}
```

三个实现要点：

| 要点 | 写法 | 理由 |
| --- | --- | --- |
| 穷尽性检查 | `Record<WorkflowStatus, string>` | 后端加状态，这里不补就编译报错 |
| 节点兜底 | `NODE_TEXT[node] ?? node` | 节点名集合是开放的，未登记也不能渲染成空 |
| key 用 `index` | `` key={`${node}-${index}`} `` | 重试回路会让同名节点出现多次，必须带序号 |

### 5.4 `web/src/styles.css`：只加两段

```css
.badge--completed {
  color: var(--ok);
  border-color: #4ac26b;
  background: #dafbe1;
}

.badge--denied {
  color: var(--danger);
  border-color: #ff8182;
  background: #ffebe9;
}

.path {
  margin: 16px 0 0;
  padding-left: 22px;
  font-size: 13px;
  color: var(--muted);
}
```

### 5.5 联调与验收

启动：

```powershell
# 终端 1：后端（PowerShell / cmd）
.\.venv\Scripts\python.exe -m uvicorn app.main:app --port 8000

# 终端 2：前端
cd web
npm run dev      # http://localhost:5173
```

同一件事在 bash / Git Bash 下要把路径换成正斜杠（`\` 在 bash 里是转义符）：

```bash
./.venv/Scripts/python.exe -m uvicorn app.main:app --port 8000
```

| shell | 直接调用解释器 | 激活虚拟环境 |
| --- | --- | --- |
| PowerShell / cmd | `.\.venv\Scripts\python.exe` | `.\.venv\Scripts\Activate.ps1` |
| bash / Git Bash / WSL | `./.venv/Scripts/python.exe` | `source .venv/Scripts/activate` |

六个场景，覆盖全部状态（数量走表单里的「采购数量」）：

| 场景 | 输入 | 预期 `status` | 预期 `node_path` 尾部 |
| --- | --- | --- | --- |
| 低风险直达 | 数量 10 | `completed` | `write_back_erp → record_audit` |
| 高风险审批 | 数量 100 | `pending_approval` | `policy_check` 停住 |
| 审批通过 | 上一步点「批准」 | `completed` | `request_approval → write_back_erp → record_audit` |
| 审批驳回 | 上一步点「驳回」 | `rejected` | `request_approval → finish_rejected` |
| 策略拒绝 | 物料 `BLOCKED-1` | `denied` | `policy_check → finish_denied` |
| 写回失败 | 供应商 `SUP-TIMEOUT` | `failed` | `write_back_erp` 出现 2 次后 `finish_failed` |

命令行自查（不用开页面）：

```powershell
curl.exe -X POST http://127.0.0.1:8000/workflows/purchase/run `
  -H "Content-Type: application/json" `
  -d "{\"task_id\":\"T1\",\"material_id\":\"MOTOR-42\",\"supplier_id\":\"SUP-1\",\"quantity\":100}"
```

<span style="color:#0b7285">联调点：契约一定稿（`schemas/workflow.py`）前端就能写类型和 mock；路由挂上后 `/docs` 可直连；代理生效后页面可点。</span>
三个阶段的地址分别是：

```text
GET  http://127.0.0.1:8000/health                                  ← 后端活着
POST http://127.0.0.1:8000/workflows/purchase/run                   ← 直连后端
POST http://localhost:5173/api/workflows/purchase/run               ← 走 Vite 代理，页面同源
```

## 6. 一次「运行工作流」的完整链路

```text
点「运行工作流」
   │  buildWorkflowPayload()：只给 task_id / material / supplier / quantity
   ▼
api.runPurchaseWorkflow()  →  POST /api/workflows/purchase/run
   │                                   │ Vite 代理去掉 /api
   │                                   ▼
   │                             POST :8000/workflows/purchase/run
   │                                   │ WorkflowRunIn 校验（quantity ≤ 0 → 422）
   │                                   ▼
   │                          service.start() → 生成 run_id
   │                                   │
   │                                   ▼
   │                          graph.invoke(initial, thread_id=run_id)
   │                                   │ collect → draft → policy
   │                                   │      └─ 高风险 → request_approval → interrupt()
   │                                   ▼
setWorkflow(WorkflowRunOut)  ←  201 + { status: "pending_approval", node_path, approval_payload }
   │
   ▼
页面渲染：红色「等待人工审批」徽章 + 三步时间线 + 批准 / 驳回按钮
   │
   ▼
点「批准」→ POST /workflows/purchase/{run_id}/approve { decision: "approved" }
   │                                   │ MemorySaver 按 thread_id 取回暂停点
   │                                   ▼
   │                          Command(resume={"status": "approved"}) 继续执行
   ▼                                   │ write_back → record_audit → END
setWorkflow(新结果)  ←  200 + { status: "completed", node_path: 6 个节点 }
```

## 7. 踩坑清单

| # | 坑 | 错误写法 | 正确做法 |
| --- | --- | --- | --- |
| 1 | 把路由函数当节点连边 | `add_edge("policy_check", "router")` | 用 `add_conditional_edges` |
| 2 | 条件边返回值不是字符串 | `return {"human_review"}` | `return "human_review"` |
| 3 | 条件边漏了映射 | 路由返回 `finish_denied`，map 里没有 | 三个分支全部写进 `path_map` |
| 4 | 忘接 `compile()` 的返回值 | `graph.compile()` | `app = graph.compile(...)` |
| 5 | 没 checkpointer 就想 resume | `compile()` 后直接 resume | `compile(checkpointer=MemorySaver())` |
| 6 | interrupt 之前写副作用 | 在中断前建单 / 扣库存 | 副作用放到 interrupt 之后 |
| 7 | thread_id 每次不同 | 随机生成后再 resume | 同一次运行共用 `run_id` |
| 8 | 字段名前后不一致 | `evidence_ref` / `evidence_refs` | 统一命名，初始状态补齐 |
| 9 | 前端提交派生字段 | 把 `status` 一起传给后端 | 入参只放业务意图 |
| 10 | 节点列表用下标当 key | `key={index}` | 带节点名：`${node}-${index}` |
| 11 | 用文案判断分支 | `if reason.includes("黑名单")` | 用 `status` 联合类型 |

## 8. 已知取舍

按 `目标1.md` 的口径，下面这些是**取舍，不是 Bug**：

- 进程内存档：`MemorySaver` 重启即丢，刷新页面后旧的 `run_id` 会 404，需要重新运行。
- 单进程：多 worker 部署时每个进程有各自的 MemorySaver，审批请求可能落到没有存档的进程。
- 未做登录鉴权：任何人拿到 `run_id` 都能审批。
- 未接真实 ERP：写回是固定返回，`SUP-TIMEOUT` 是演示超时用的开关。
- 规则固定：黑名单 / 审批阈值 / 重试次数都是常量，没有配置中心。
- 教学稿与生产稿重复：两份逻辑一致，靠文档约束同步方向（先改生产稿）。

## 9. 文件落点速查

| 文件 | 状态 | 关注点 |
| --- | --- | --- |
| `app/models/langGraph.py` | 重写 | 三处演示收进 `__main__`、API 名称纠正、字段统一 |
| `app/graphs/purchase_graph.py` | 新增 | State / 节点 / 三处条件边 / `compile(checkpointer=...)` |
| `app/schemas/workflow.py` | 新增 | `WorkflowStatus` 联合类型、`extra="forbid"` |
| `app/services/purchase_workflow_service.py` | 新增 | `start` / `resume` / `_to_out`，LookupError 语义 |
| `app/api/workflows.py` | 新增 | 两个路由，404 翻译 |
| `app/main.py` | 修改 | `include_router(workflows_router)` |
| `requirements.txt` | 修改 | 增加 `langgraph==1.3.6` |
| `web/src/types.ts` | 修改 | `WorkflowStatus` 等 7 个类型 |
| `web/src/api.ts` | 修改 | 两个请求函数 |
| `web/src/App.tsx` | 修改 | `workflow` 状态、时间线、审批按钮 |
| `web/src/styles.css` | 修改 | `badge--completed` / `badge--denied` / `.path` |

本地运行教学稿：

```powershell
.\.venv\Scripts\python.exe -m app.models.langGraph
```

预期看到：审核图的 `stream` 事件流、采购图停在 `request_approval`、`Command(resume=...)` 之后补全 6 个节点。
