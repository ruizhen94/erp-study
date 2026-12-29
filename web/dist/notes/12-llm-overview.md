# 12. LLM 教学版 + 实战版：全量功能总览与实现路线

> 这篇是 **总览 + 路线图 + 索引**，不重复其他笔记的细节。
> 目标：拿到这个仓库（或只有这些笔记），能按顺序把 <span style="color:#d63384">后端全部接口、前端两个页面、LLM 教学版与实战版全部功能</span> 重新实现一遍。
>
> 阅读建议：先看第一、二节搞清楚"有哪些功能"；再按第三节实现后端、第四节实现前端；卡住时按第六节跳到对应笔记。

---

## 一、教学版和实战版，差在哪

两个版本 <span style="color:#0b7285">共用同一套路由内核和网关</span>，区别只在"输入是否固定"和"是否附带讲解数据"。

| 维度 | 教学版 | 实战版 |
| --- | --- | --- |
| 目的 | 讲清五层结构与六条路由规则 | 接收真实输入，产出可用的摘要与成本 |
| 后端接口 | `GET /llm/teaching-demo` | `POST /llm/purchase-summary` |
| 输入 | 服务端固定 `TEACHING_SAMPLE` | 前端表单提交 |
| 返回 | 讲解数据 `layers` / `rules` + 真实结论 `result` | 结论 `status` / `decision` / `content` / `cost_tag` |
| 是否调用模型 | dry-run 客户端（不联网、不计真实费用） | 同左；配置密钥后切真实客户端 |
| 前端组件 | `LlmTeachingPanel.tsx`（打开页面自动加载） | `LlmSummaryPanel.tsx`（点按钮提交） |
| 后端文件 | `schemas/llm_teaching.py`、`services/llm_teaching_service.py`、`api/llm_teaching.py` | `schemas/llm_summary.py`、`services/llm_summary_service.py`、`api/llm.py` |
| 共用部分 | `models/llm.py` 的 `ModelRouter` / `LLMGateway` / `ModelClient` / `build_gateway` | 同左 |

<span style="color:#d63384">面试高频：为什么教学版不另写一套规则？</span>

因为一旦另写，教学结论和线上结论就会分叉，学生学到的规则和实际跑出来的行为不一致。正确做法是让教学版变成"固定输入的薄壳"：

```python
# app/services/llm_teaching_service.py
def demo() -> TeachingDemoOut:
    return TeachingDemoOut(
        title="教学版：单文件五段分层",
        story="固定样例：MOTOR-42 库存低于安全线，需要生成采购摘要；数据为 internal，预算 0.05 USD。",
        layers=LAYERS,
        rules=RULES,
        sample=TEACHING_SAMPLE,
        result=llm_summary_service.summarize(TEACHING_SAMPLE),  # 复用实战链路
    )
```

固定样例的预期结论（可当验收断言）：

| 字段 | 期望值 |
| --- | --- |
| `result.status` | `completed` |
| `result.decision.status` | `allowed` |
| `result.decision.model_alias` | `purchase-summary-standard` |
| `result.decision.estimated_cost` | `0.00768000` |
| `result.cost_tag.cost` | `0.00316000` |
| `result.cost_tag.total_tokens` | `1006` |
| `len(layers)` / `len(rules)` | `5` / `6` |

---

## 二、全项目功能清单（先知道要做什么）

### 2.1 后端接口总表

| 方法 | 路径 | 状态码 | 作用 | 实现文件 |
| --- | --- | --- | --- | --- |
| GET | `/health` | 200 | 探活 | `app/main.py` |
| GET | `/tasks` | 200 | 任务列表 | `app/api/tasks.py` |
| POST | `/tasks` | 201 | 创建任务 | 同上 |
| GET | `/tasks/{task_id}` | 200 / 404 | 查单条 | 同上 |
| PATCH | `/tasks/{task_id}` | 200 / 404 | 改标题或完成态 | 同上 |
| DELETE | `/tasks/{task_id}` | 204 / 404 | 删除 | 同上 |
| POST | `/purchases/agent/handle` | 200 / 422 | 采购异常决策 | `app/api/purchases.py` |
| POST | `/evidence/patches` | 201 / 422 | 起草业务变更单 | `app/api/evidence.py` |
| GET | `/evidence/patches/{patch_id}` | 200 / 404 | 读变更单 | 同上 |
| POST | `/evidence/patches/{patch_id}/submit` | 200 / 404 / 409 | 提交审批（状态机） | 同上 |
| POST | `/workflows/purchase/run` | 201 / 422 | 启动 LangGraph 采购流程 | `app/api/workflows.py` |
| POST | `/workflows/purchase/{run_id}/approve` | 200 / 404 | 审批并继续流程 | 同上 |
| POST | `/llm/purchase-summary` | 200 / 422 | **实战版**摘要 | `app/api/llm.py` |
| GET | `/llm/teaching-demo` | 200 | **教学版**演示 | `app/api/llm_teaching.py` |
| GET | `/llm/examples` | 200 | **示例库**：30 条可重放样例 | `app/api/llm_examples.py` |

两条重要约定：

1. <span style="color:#d63384">`blocked` / `approval_required` 返回 HTTP 200</span>，因为请求本身合法、业务结论是"不调用"；422 只留给非法输入（如 `context_tokens=0`、`quantity=0`）。
2. 金额在 JSON 里是字符串（`Decimal` 序列化），如 `"0.00316000"`，避免浮点误差。

### 2.2 前端页面总表

| 页面 | 入口 | 区块 | 调用的接口 |
| --- | --- | --- | --- |
| 首页（学习站）`/` | `web/index.html` → `src/learn-main.tsx` | 四模块菜单：演示案例（表单 + 分组示例）+ 学习案例（重点红、难点青） | 四个模块接口 + `/llm/examples` |
| 业务操作台 `/app.html` | `web/app.html` → `src/main.tsx` → `src/App.tsx` | 起草变更单、采购决策、采购工作流（LangGraph）、变更单详情 | 第 2.1 节前 12 个 |
| LLM 演示 `/llm.html` | `web/llm.html` → `src/llm-main.tsx` | 教学版（自动加载）、实战版（表单提交）、示例库（30 条逐条运行） | `/llm/teaching-demo`、`/llm/purchase-summary`、`/llm/examples` |
| 采购演示 `/purchase.html` | `web/purchase.html` → `src/purchase-main.tsx` | 采购表单 + 采购 7 条示例（`LlmExamplesPanel category="purchase"`） | `/purchases/agent/handle`、`/llm/examples` |

前端文件职责：

| 文件 | 职责 |
| --- | --- |
| `src/types.ts` | 主站类型（采购、变更单、工作流、错误） |
| `src/api.ts` | 主站请求封装，统一抛 `ApiError` |
| `src/App.tsx` | 主站四个区块与交互 |
| `src/styles.css` | 全局样式变量与组件类（`.page` / `.card` / `.badge` …） |
| `src/llm-types.ts` | LLM 教学版 + 实战版类型 |
| `src/llm-api.ts` | `summarizePurchase`、`fetchTeachingDemo`、`LlmApiError` |
| `src/llm-labels.ts` | 状态文案唯一来源（`SUMMARY_TEXT` / `ROUTE_TEXT`） |
| `src/LlmSummaryPanel.tsx` | 实战版表单 + 结果卡片 |
| `src/LlmTeachingPanel.tsx` | 教学版讲解 + 固定样例结果 |
| `src/llm-main.tsx` | `/llm.html` 入口，统一 header，串起两个面板 |
| `src/LlmExamplesPanel.tsx` | 示例库：分组展示 30 条样例，可单条或全部运行 |
| `src/llm-panel.css` | 三个面板共用的补充样式 |

### 2.3 规则清单（这些才是"功能"的实质）

| 模块 | 规则数量 | 内容 |
| --- | --- | --- |
| 采购异常决策 | 4 类输出 | 自动补货 / 人工复核 / 拒绝 / 升级审批（见第 2 篇） |
| 变更单状态机 | 3 态 | `draft → pending → approved`，重复提交 409（见第 3 篇） |
| LangGraph 工作流 | 4 节点 | 取证 → 评估 → 决策 → 审批中断（见第 7、8 篇） |
| LLM 路由 | 6 条 | 敏感级别 → 上下文 → 预算 → 质量与降级 → 审批 → 稳定排序（见第 9 篇） |

---

## 三、后端实现路线（按依赖顺序，照做即可）

> 每一步都给"文件 / 做什么 / 验收"。验收命令都在项目根目录 `erp-study` 下执行，
> Python 用虚拟环境 `.\.venv\Scripts\python.exe`。

### 第 1 步：环境与依赖

```powershell
cd erp-study
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

如果需要 LLM 真实调用，再装可选依赖：

```powershell
.\.venv\Scripts\python.exe -m pip install litellm
```

验收：

```powershell
.\.venv\Scripts\python.exe -c "import fastapi, pydantic; print(fastapi.__version__, pydantic.VERSION)"
```

### 第 2 步：配置与数据库

| 文件 | 做什么 |
| --- | --- |
| `app/core/config.py` | 读环境变量（如 `LLM_DRY_RUN`、`LLM_MODEL_POLICY`），给默认值 |
| `app/db/database.py` | SQLite 连接 + `init_db()` 建表，产出 `tasks.db` |
| `app/models/task.py` | 任务行模型 |
| `app/repositories/task_repository.py` | 只写 SQL，不写业务 |

验收：`python -c "from app.db.database import init_db; init_db(); print('ok')"`

### 第 3 步：任务 CRUD（分层样板）

`api → service → repository → db` 四层每层只做一件事。验收：

```powershell
.\.venv\Scripts\python.exe -c "from fastapi.testclient import TestClient; from app.main import app; c=TestClient(app); print(c.post('/tasks', json={'title':'demo'}).status_code, c.get('/tasks').json())"
```

### 第 4 步：采购异常决策

| 文件 | 做什么 |
| --- | --- |
| `app/schemas/purchase.py` | `PurchaseRequestIn` / `PurchaseDecisionOut`，`quantity` 必须 > 0 |
| `app/models/purchase.py` | 不可变领域对象与决策枚举 |
| `app/services/purchase_service.py` | 纯函数式判断，不碰数据库 |
| `app/api/purchases.py` | `POST /purchases/agent/handle` |

验收：`quantity=0` 返回 422；正常入参返回决策与理由。

### 第 5 步：证据与业务变更单（状态机）

| 文件 | 做什么 |
| --- | --- |
| `app/schemas/evidence.py` | `BusinessPatch` 出入参，状态用 `Literal` |
| `app/models/evidence.py` | 状态机常量与合法迁移 |
| `app/repositories/evidence_repository.py` | 持久化 |
| `app/services/evidence_service.py` | 起草、读取、提交；非法迁移抛冲突 |
| `app/api/evidence.py` | 201 创建、404 不存在、409 重复提交 |

<span style="color:#0b7285">状态机是"业务错误用业务码"的典型：重复提交不该静默成功。</span>

### 第 6 步：LangGraph 采购工作流

| 文件 | 做什么 |
| --- | --- |
| `app/schemas/workflow.py` | `WorkflowRunIn` / `WorkflowRunOut` / `WorkflowApprovalIn` |
| `app/graphs/purchase_graph.py` | 节点与条件边，高风险节点 `interrupt` 挂起 |
| `app/services/purchase_workflow_service.py` | 启动、按 `run_id` 恢复、审批 |
| `app/api/workflows.py` | `run` 201、`approve` 200 / 404 |

验收：高风险入参得到 `pending_approval`，再审批得到完成态。

### 第 7 步：LLM 领域契约（`app/models/llm.py`，五段）

这是整个 LLM 部分的地基，<span style="color:#d63384">面试高频：分层不是为了好看，是为了"策略可测、副作用可控"</span>。

| 段 | 内容 | 关键点 |
| --- | --- | --- |
| 1 | `Sensitivity`、`QualityTier`、`RouteStatus`、`RouteRequest`、`RouteDecision`、`CostTag` | `frozen=True, slots=True`；金额 `Decimal`；派生值用 `@property`（`total_tokens`、`quality_degraded`） |
| 2 | `ModelRouter.route()` | 只判断、不发请求、不读环境变量；六条规则顺序固定 |
| 3 | `LLMGateway.summarize()` | 先路由；`blocked` / `approval_required` 提前返回，不产生费用；`completed` 才调用并记账 |
| 4 | `ModelClient` Protocol + `DryRunModelClient` + `LiteLLMModelClient` | SDK 只在真实客户端里懒导入 |
| 5 | `build_gateway()` + `_demo()` | 组合入口读配置；演示代码只放 `__main__` |

验收（默认演示）：

```powershell
.\.venv\Scripts\python.exe -m app.models.llm
```

期望输出包含 `completed` / `allowed`、预估 `0.00768000 USD`、实际 `0.00316000 USD`、`total=1006`。

### 第 8 步：LLM 边界契约

`app/schemas/llm_summary.py`：

| 字段 | 约束 |
| --- | --- |
| `task_id` / `tenant_id` | 非空字符串 |
| `data_sensitivity` | `Literal["public","internal","confidential","restricted"]`，默认 `internal` |
| `evidence_text` | 长度 1..8000 |
| `context_tokens` | 1..200000，默认 `2048` |
| `expected_output_tokens` | 1..4096，默认 `256` |
| `budget_limit` | `Decimal > 0`，默认 `0.05` |
| `minimum_quality` | `Literal["fast","standard","high","regulated"]`，默认 `standard` |
| `allowed_quality_degradation` | 布尔，默认 `False` |
| `risk_level` | `Literal["low","medium","high"]` |

出参三个：`RouteDecisionOut`、`CostTagOut`、`PurchaseSummaryOut`。`extra="forbid"` 保证前端多传字段直接 422。

### 第 9 步：LLM 服务与路由（实战版）

| 文件 | 做什么 |
| --- | --- |
| `app/services/llm_summary_service.py` | `get_gateway()` 懒加载单例；`summarize()` 固定 `scenario` / `task_type`，把领域对象转成出参 |
| `app/api/llm.py` | `POST /llm/purchase-summary` |

<span style="color:#0b7285">服务层只做"翻译 + 编排"，路由结论全部由 `ModelRouter` 给出，服务层不许再写 if 判断敏感级别。</span>

### 第 10 步：LLM 教学版

| 文件 | 做什么 |
| --- | --- |
| `app/schemas/llm_teaching.py` | `TeachingLayer`、`TeachingRule`、`TeachingDemoOut` |
| `app/services/llm_teaching_service.py` | `TEACHING_SAMPLE`、`LAYERS`（5 条）、`RULES`（6 条）、`demo()` |
| `app/api/llm_teaching.py` | `GET /llm/teaching-demo` |

讲解数据由后端返回结构化字段，<span style="color:#d63384">前端不解析 `reason` 文案</span>——文案会改，字段不会。

### 第 11 步：组合入口（不改 `app/main.py`）

`app/llm_app.py` 只做一件事：拿现有 app 再挂两个 LLM 路由。

```python
from app.api.llm import router as llm_router
from app.api.llm_teaching import router as llm_teaching_router
from app.main import app

app.include_router(llm_router)
app.include_router(llm_teaching_router)
```

启动：

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.llm_app:app --reload --port 8000
```

<span style="color:#d63384">注意：用 `app.main:app` 启动时 `/llm/*` 是 404</span>，因为 `main.py` 没有挂 LLM 路由。演示必须用 `app.llm_app:app`。

### 第 12 步：后端验收脚本

把四分支 + 教学版一次跑完：

```python
# 保存为 tmp_check.py 后执行，验证完可删
from fastapi.testclient import TestClient

from app.llm_app import app

with TestClient(app) as client:
    demo = client.get("/llm/teaching-demo").json()
    assert len(demo["layers"]) == 5 and len(demo["rules"]) == 6
    assert demo["result"]["status"] == "completed"
    assert demo["result"]["decision"]["estimated_cost"] == "0.00768000"
    assert demo["result"]["cost_tag"]["cost"] == "0.00316000"

    base = {
        "task_id": "task_motor_42001",
        "tenant_id": "tenant_motor_42001",
        "data_sensitivity": "internal",
        "evidence_text": "MOTOR-42 可用库存 2 台",
        "budget_limit": "0.05",
    }
    assert client.post("/llm/purchase-summary", json=base).json()["status"] == "completed"
    restricted = {**base, "data_sensitivity": "restricted"}
    assert client.post("/llm/purchase-summary", json=restricted).json()["status"] == "approval_required"
    poor = {**base, "budget_limit": "0.00001"}
    assert client.post("/llm/purchase-summary", json=poor).json()["status"] == "blocked"
    assert client.post("/llm/purchase-summary", json={**base, "context_tokens": 0}).status_code == 422

print("全部通过")
```

---

## 四、前端实现路线（照做即可）

### 第 1 步：工程与代理

`web/package.json` 已有 `react`、`react-dom`、`vite`、`typescript`。代理写在 `web/vite.config.ts`：

```ts
server: {
  port: 5173,
  proxy: {
    "/api": {
      target: "http://127.0.0.1:8000",
      changeOrigin: true,
      rewrite: (path) => path.replace(/^\/api/, ""),
    },
  },
},
```

所以前端一律请求 `/api/llm/purchase-summary`，由代理去掉 `/api` 转发到后端，<span style="color:#0b7285">浏览器同源，不需要后端配 CORS</span>。

### 第 2 步：主站类型与请求层

`src/types.ts` 定义采购、变更单、工作流、`ApiError` 类型；`src/api.ts` 每个函数对应一个接口，非 2xx 统一抛错：

```ts
if (!response.ok) {
  const body = await response.json().catch(() => null);
  throw new ApiError(response.status, formatDetail(body));
}
```

### 第 3 步：主站页面

`src/App.tsx` 四个区块：起草变更单、采购决策、采购工作流（LangGraph）、变更单详情。
要点：<span style="color:#d63384">按后端返回的 `status` 分支渲染，不解析提示文案</span>；提交成功后把新对象塞回列表，避免整页刷新。

### 第 4 步：LLM 独立页面入口

不改 `index.html` 和 `main.tsx`，新增两个文件即可多一个页面：

`web/llm.html`

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <title>LLM 采购摘要：教学版与实战版</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/llm-main.tsx"></script>
  </body>
</html>
```

`src/llm-main.tsx` 负责统一外壳，把两个面板串起来：

```tsx
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <main className="page">
      <header className="page__head">
        <h1>LLM 采购摘要：教学版与实战版</h1>
        <p>同一套网关，两种用法：教学版讲规则，实战版跑你自己的输入。默认 dry-run。</p>
      </header>
      <div className="stack">
        <LlmTeachingPanel />
        <LlmSummaryPanel />
      </div>
    </main>
  </StrictMode>,
);
```

<span style="color:#d63384">顺序很重要：教学版在上，先讲规则；实战版在下，再让你动手。</span>

### 第 5 步：LLM 类型、请求与文案

- `src/llm-types.ts`：`LlmSensitivity`、`LlmQualityTier`、`LlmRouteStatus`、`LlmSummaryStatus`、`PurchaseSummaryIn`、`LlmRouteDecision`、`LlmCostTag`、`PurchaseSummaryOut`、`TeachingLayer`、`TeachingRule`、`TeachingDemoOut`。
- `src/llm-api.ts`：`summarizePurchase()`（POST）、`fetchTeachingDemo()`（GET）、`LlmApiError`。
- `src/llm-labels.ts`：状态文案唯一来源。

```ts
export const SUMMARY_TEXT: Record<LlmSummaryStatus, string> = {
  completed: "已生成摘要",
  approval_required: "等待人工审批",
  blocked: "路由拦截",
};
```

用 `Record<状态, string>` 的好处：<span style="color:#0b7285">后端新增状态时前端直接编译报错</span>，不会静默显示空白。

### 第 6 步：实战版面板

`src/LlmSummaryPanel.tsx`：

1. 表单三项：证据原文、数据敏感级别、预算；
2. 提交时补齐固定字段（`context_tokens=2048`、`expected_output_tokens=256`、`minimum_quality=standard` 等）；
3. 结果卡片按 `status` 分支：`completed` 显示摘要与成本；`approval_required` / `blocked` 显示原因；
4. `cost_tag === null` 时显示"未调用模型"，<span style="color:#d63384">不要把它当成加载失败</span>。

### 第 7 步：教学版面板

`src/LlmTeachingPanel.tsx`：

1. `useEffect` 首次加载 `fetchTeachingDemo()`，提供"重新运行"按钮；
2. 依次渲染 `story` → 五层结构 → 六条规则 → 固定样例 → 结果；
3. 失败提示要指向真正原因：`网络异常：确认后端用 app.llm_app:app 启动在 8000 端口`。

关键片段：

```tsx
const load = useCallback(async () => {
  setPending(true);
  setError(null);
  try {
    setDemo(await fetchTeachingDemo());
  } catch (exc) {
    setDemo(null);
    setError(exc instanceof LlmApiError ? `请求失败（${exc.status}）：${exc.message}` : "网络异常：…");
  } finally {
    setPending(false);
  }
}, []);
```

### 第 8 步：样式与联调

`src/llm-panel.css` 只补 LLM 页面需要的东西，其余复用 `styles.css`：

```css
.stack { display: flex; flex-direction: column; gap: 20px; }
.card__head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.plain-list { margin: 8px 0; padding-left: 22px; line-height: 1.8; }
.hint-inline { display: block; color: var(--muted); font-size: 12px; }
```

类型检查：

```powershell
cd web
npx tsc --noEmit
```

### 第 9 步：示例库面板（把示例变成可执行验收）

示例库把笔记里出现过的请求固化成数据，前端只负责"运行 + 对比"：

| 后端 | 内容 |
| --- | --- |
| `app/schemas/llm_examples.py` | `ExampleStep` / `ExampleCase` / `ExampleCatalogOut` |
| `app/services/llm_examples_service.py` | 30 条样例（采购 7 / 变更单 7 / 工作流 5 / LLM 11） |
| `app/api/llm_examples.py` | `GET /llm/examples` |

`ExampleCase` 的关键字段：

```python
steps: list[ExampleStep]      # 1~3 步，path 可含 {patch_id} / {run_id}
expected_http: int            # 最后一步的期望状态码
status_path: str = "status"   # 结论字段路径，支持 decision.status
expect_status: str            # 期望结论
```

前端只做三件事：

```ts
// 1. 占位符替换：{patch_id} 用上一步响应填充
const path = step.path.replace(/\{(\w+)\}/g, (_match: string, key: string) => context[key] ?? "missing");

// 2. 真实调用接口，不造假数据
const response = await fetch(`/api${path}`, { method: step.method });

// 3. 按 status_path 取结论，与 expect_status 对比
results.push({ http: response.status, body, value: readPath(body, example.status_path) });
```

<span style="color:#d63384">为什么结论用"字段路径"而不是固定 `status`？</span>
变更单顶层 `status` 是 `drafted`，风险在 `risk_level`；LLM 降级顶层 `status` 是 `completed`，路由结论在 `decision.status`。字段路径让每条样例精确断言自己关心的那一层。

验收：打开 `/llm.html`，示例库显示 30 条，点"全部运行"后 30 条全绿；任何一条变红，说明接口行为与笔记断言不一致。

---

## 五、启动与验收（三组命令）

### A. 只看 LLM 演示页

```powershell
# 终端 1
cd erp-study
.\.venv\Scripts\python.exe -m uvicorn app.llm_app:app --reload --port 8000

# 终端 2
cd erp-study\web
npm install
npm run dev
```

打开 `http://localhost:5173/llm.html`（5173 被占用时看终端打印的实际端口）。

验收三条：

| 位置 | 期望 |
| --- | --- |
| 页面标题 | `LLM 采购摘要：教学版、实战版与示例库` |
| 教学版区块 | 五层结构、六条规则、`已生成摘要`、`purchase-summary-standard`、实际成本 `0.00316000 USD` |
| 实战版区块 | 点"生成证据摘要"后出现 `路由与成本`，状态 `已生成摘要` |
| 示例库区块 | 显示共 30 条；点"全部运行"后 30 条全部通过 |

### B. 完整项目（主站）

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

打开 `http://localhost:5173/`，依次操作：起草变更单 → 提交审批 → 跑采购决策 → 跑工作流 → 高风险审批。

<span style="color:#d63384">主站不包含 LLM 路由</span>，这是刻意的：演示用独立入口，避免动 `main.py`。

### C. 纯命令行验收

```powershell
# LLM 领域演示
.\.venv\Scripts\python.exe -m app.models.llm

# 接口四分支 + 教学版（用第三节第 12 步的脚本）
.\.venv\Scripts\python.exe tmp_check.py

# 前端类型
cd web; npx tsc --noEmit
```

---

## 六、笔记地图（15 篇怎么读）

| 编号 | 主题 | 主线 | 前置 | 读完能做什么 |
| --- | --- | --- | --- | --- |
| [目标1](目标1.md) | 学习目标与验收标准 | 通用 | 无 | 知道这个项目最终要跑出什么 |
| [目标2](目标2.md) | Pydantic v2 基础 | 后端 | 目标1 | 写出带约束的请求/响应模型 |
| [1. 项目初始化](1.项目初始化.md) | 目录、依赖、启动 | 后端 | 目标2 | 从空目录跑起 FastAPI |
| [2. 采购流程分层重构](2.采购流程分层重构.md) | api/service/repository 分层 | 后端 | 1 | 实现采购异常决策 |
| [3. 证据与变更单分层重构](3.证据与变更单分层重构.md) | 状态机与业务错误码 | 后端 | 2 | 实现变更单起草/提交/409 |
| [4. 变更单前端工程](4.变更单前端工程.md) | React 表单与请求层 | 前端 | 3 | 实现主站变更单区块 |
| [5. React18 学习手册](5.React18学习手册.md) | 组件、状态、副作用 | 前端 | 无 | 看懂 `App.tsx` 与两个面板 |
| [6. 最小业务流程总结](6.最小业务流程总结.md) | 端到端串讲 | 通用 | 2、3、4 | 把前后端按业务流程串起来 |
| [7. LangGraph 教程与重构记录](7.langGraph教程与重构记录.md) | 图、节点、条件边 | 后端 | 3 | 实现采购工作流 |
| [8. LangGraph 详细讲解](8.langGraph详细讲解.md) | 中断、恢复、审批 | 后端 | 7 | 实现 `pending_approval` 与审批 |
| [9. LLM 网关分层重构](9.LLM网关分层重构.md) | 五段分层与六条规则 | LLM | 3、7 | 写出 `models/llm.py` |
| [10. LLM 详细教程](10.LLM详细教程.md) | 概念 + 30 道面试题 | LLM | 9 | 讲清为什么这样分层 |
| [11. LLM 实际开发教程](11.LLM实际开发教程.md) | 接口、服务、独立页面 | LLM + 前端 | 9、10 | 实现教学版与实战版全链路 |
| 12. 本篇 | 总览、路线、示例库、索引 | 通用 | 全部 | 按图施工，检查有没有漏 |
| [13. 前端完整开发教程](13.前端完整开发教程.md) | 四个模块前端分步实现 + 30 条示例对照 + 重构难点复盘 | 前端 | 4、5 | 按步骤写出采购/变更单/工作流/LLM 全部前端功能 |

三条推荐路线：

```text
后端线：目标2 → 1 → 2 → 3 → 7 → 8 → 9
前端线：5 → 4 → 13 → 11（第 4~7 步）
LLM 线：9 → 10 → 11 → 12（第三节 + 第四节）
```

---

## 七、从零复现检查清单

环境：

- [ ] `.venv` 建好，`fastapi` / `pydantic` / `uvicorn` 可导入
- [ ] `web/node_modules` 安装完成，`npx tsc --noEmit` 零报错
- [ ] 8000 与 5173 未被占用（被占用时看终端实际端口）

后端：

- [ ] `app/main.py` 四个路由可访问，`/health` 返回 `{"status":"ok"}`
- [ ] `POST /tasks` 返回 201，`GET /tasks/{id}` 不存在时 404
- [ ] `POST /purchases/agent/handle` 正常入参 200，`quantity=0` 422
- [ ] `POST /evidence/patches` 返回 201；重复 `submit` 返回 409
- [ ] `POST /workflows/purchase/run` 高风险返回 `pending_approval`；`approve` 后可完成
- [ ] `python -m app.models.llm` 输出 `completed` / `allowed` / `0.00316000 USD` / `total=1006`
- [ ] `app.llm_app:app` 下 `/llm/purchase-summary` 四分支正确（completed / approval_required / blocked / 422）
- [ ] `/llm/teaching-demo` 返回 `5` 层、`6` 规则、`estimated_cost="0.00768000"`

前端：

- [ ] `/llm.html` 打开即显示教学版五层与六规则
- [ ] 教学版结果状态为 `已生成摘要`，模型 `purchase-summary-standard`
- [ ] 实战版默认 `internal` 提交得到 `已生成摘要` 与实际成本
- [ ] 实战版切 `restricted` 得到 `等待人工审批`，成本显示"未调用模型"
- [ ] 实战版预算改 `0.00001` 得到 `路由拦截`
- [ ] 示例库显示 30 条，点"全部运行"后 30 条全部通过
- [ ] 主站 `/` 四个区块可交互，错误时显示后端 `detail`

文档：

- [ ] 第 9~12 篇代码块可复制、路径正确
- [ ] 所有相对链接可打开

---

## 八、常见问题

**1. `/llm/teaching-demo` 返回 404？**
用了 `app.main:app` 启动。改用 `app.llm_app:app`。

**2. 页面报"网络异常"？**
后端没起，或不是 8000。前端只认 `/api` 代理到 `127.0.0.1:8000`。

**3. `npm run build` 之后 `/llm.html` 打不开？**
Vite 默认只把 `index.html` 当入口，`llm.html` 属于开发期演示页。<span style="color:#0b7285">演示一律用 `npm run dev`</span>；要发布再看第九节。

**4. 为什么 `blocked` 是 200 而不是 403？**
请求与身份都合法，业务结论是"不调用模型"。用 403 会让前端无法区分"没权限"和"策略拦截"。

**5. 为什么金额是字符串？**
`Decimal` 序列化为字符串，前端原样展示，避免 `0.1+0.2` 这类浮点误差。

**6. dry-run 的成本是真的吗？**
`DryRunModelClient` 按固定 token 数估算，用于联调和演示；接真实 Provider 后由返回的 usage 结算。

**7. 教学版和实战版会不会跑出不同结论？**
不会。两者都走 `llm_summary_service.summarize`，同一 `ModelRouter`。教学版只是把输入固定。

**8. 前端为什么要有 `llm-labels.ts`？**
两个面板都要显示状态文案。复制两份必然分叉，抽成唯一来源，新增状态时编译期就能发现遗漏。

**9. `tsc` 报 `noUnusedLocals`？**
删掉未使用的 import 或变量，不要用 `any` 绕过。这条配置是故意开的。

**10. 变更单重复提交为什么是 409？**
状态机 `draft → pending` 只允许一次。重复提交返回冲突，让调用方知道"已经提交过了"，而不是假装成功。

**11. 工作流审批 404？**
`run_id` 不存在或流程已结束。`approve` 只对挂起中的流程有效。

**12. 改了样式没生效？**
Vite 会热更新；如果页面白屏，先看浏览器控制台与 `npx tsc --noEmit`，多数是类型错误导致编译失败。

**13. 示例库显示"请求失败（404）"？**
`/llm/examples` 和 `/llm/purchase-summary` 一样，只在 `app.llm_app:app` 下有。用 README 的 `app.main:app` 启动会 404；`--reload` 也不会自动补路由，必须换入口重启。

**14. 示例库某一条显示"不一致"？**
说明接口行为和样例断言分叉了。先看该条的结果区：HTTP 码与 `status_path` 的值是什么，再对照 `app/services/llm_examples_service.py` 里的 `expected_http` / `expect_status`。改代码而不是改断言，除非行为确实是有意调整。

**15. 采购决策接口返回 500？**
`app/models/purchase.py` 的 `Evidence` 增加 `quantity` 字段后，`collect_evidence()` 必须同步传 `quantity=payload.quantity`，否则构造对象时报 `TypeError`。这个坑是示例库跑第一条采购样例时暴露的，已修。

---

## 九、把 LLM 页面并进主站（可选）

当前实现刻意做成"只新增文件"，所以主站与 LLM 页面是两个入口。要合并时改三处（这一步会动现有文件，非必须）：

1. `app/main.py`：`from app.api.llm import router as llm_router` 并 `include_router`，教学路由同理；
2. `web/src/App.tsx`：在页面底部挂 `<LlmSummaryPanel />` 与 `<LlmTeachingPanel />`；
3. `web/vite.config.ts`：若要打包发布，加 `build.rollupOptions.input` 指向 `index.html` 与 `llm.html`。

<span style="color:#d63384">合并前先确认独立入口的验收全过</span>，否则出问题时分不清是新代码还是挂载方式。

---

## 十、复盘：五个能直接说出口的结论

1. <span style="color:#d63384">路由与网关分离</span>：路由是纯函数，能单测；网关管副作用，能保证"拦截时零成本"。
2. <span style="color:#d63384">业务结论用 200，非法输入用 422</span>：让前端按 `status` 分支，而不是猜 HTTP 码。
3. <span style="color:#d63384">教学版复用实战链路</span>：讲解与运行同源，规则不会分叉。
4. <span style="color:#0b7285">契约先行</span>：`Literal` + `Record` 两侧配合，新增状态时前后端一起编译报错。
5. <span style="color:#0b7285">只新增文件也能交付完整演示</span>：独立入口 + 独立页面，先跑通，再决定要不要合并。
6. <span style="color:#0b7285">示例库让笔记里的例子变成可执行验收</span>：请求定义与断言都存在后端，前端只负责运行和对比；例子跑不动，就是文档或代码有一边过期了。
