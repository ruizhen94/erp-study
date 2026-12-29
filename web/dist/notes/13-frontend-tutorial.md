# 13. 前端完整开发教程：采购 / 变更单 / 工作流 / LLM 分步实现

> 这篇是**前端主线**：从空目录到四个模块全部可用，按顺序照做即可。
> 前置：[5. React18 学习手册](5.React18学习手册.md)（组件、状态、副作用）、[4. 变更单前端工程](4.变更单前端工程.md)（表单与请求层雏形）。
> 本文所有代码片段都以仓库现有实现为准；30 条示例的请求体见 [12. 总览](12.LLM功能总览与实现路线.md) 与 `app/services/llm_examples_service.py`。

---

## 一、先看全局：前端要建什么

### 1.1 技术栈

| 项 | 选择 | 原因 |
| --- | --- | --- |
| 构建 | Vite 5 | 启动快，`/api` 代理一行配置 |
| 框架 | React 18 + TypeScript | 函数组件 + 严格类型，契约错了编译期就报 |
| 状态 | `useState` + 少量 `useCallback` | 页面级状态，不需要 Redux |
| 样式 | 原生 CSS + 变量 | 不引入 UI 库，重点在数据流 |

### 1.2 四个入口，各管一段

| 入口 | 文件 | 页面 | 内容 |
| --- | --- | --- | --- |
| 首页（学习站） | `index.html` → `src/learn-main.tsx` | `/` | 四模块菜单：演示案例 + 学习案例（重点红、难点青） |
| 业务操作台 | `app.html` → `src/main.tsx` → `src/App.tsx` | `/app.html` | 起草变更单、采购决策、工作流、变更单详情 |
| LLM 页 | `llm.html` → `src/llm-main.tsx` | `/llm.html` | 教学版、实战版、示例库（30 条） |
| 采购页 | `purchase.html` → `src/purchase-main.tsx` | `/purchase.html` | 采购表单 + 采购 7 条示例 |

<span style="color:#d63384">四个入口共享同一份 `styles.css` 与同一套请求约定，但不共享组件</span>——首页是"学习与演示"，`/app.html` 是"业务操作台"，两个专页用于单独讲解。首页用 `#purchase`、`#evidence`、`#langgraph`、`#llm` 四个锚点切换模块，可直接分享链接。

### 1.3 数据流（记住这一张图）

```text
用户操作
   │ 组件内 useState 收集表单
   ▼
src/api.ts / src/llm-api.ts      组装 payload、统一错误
   │ fetch("/api/...")
   ▼
Vite 代理去掉 /api → http://127.0.0.1:8000/...
   │
   ▼
FastAPI：契约校验 → service → 领域规则 → 响应
   │ JSON
   ▼
组件按 status / action 分支渲染卡片
```

<span style="color:#0b7285">前端永远不判断业务规则</span>：不判断"库存够不够"、不判断"要不要审批"、不判断"用哪个模型"。规则只有一份，在后端。

### 1.4 与后端的三个约定

1. **路径**：前端只写 `/api/xxx`，`vite.config.ts` 里 `rewrite` 去掉 `/api`，浏览器同源，不需要 CORS。
2. **错误体**：FastAPI 有两种形状，`{detail: "文案"}` 与 `{detail: [{loc, msg}]}`，必须统一解析。
3. **结论字段**：业务结论用 `status` / `action` / `risk_level`，<span style="color:#d63384">不解析 `reason` 文案</span>，文案随时会改。

---

## 二、第 1 步：工程与代理

### 2.1 建工程

```powershell
cd erp-study
npm create vite@latest web -- --template react-ts
cd web
npm install
```

### 2.2 目录结构（最终形态）

```text
web/
├─ index.html            # 首页入口（学习站：菜单 + 演示 + 教程）
├─ app.html              # 业务操作台入口（原主站）
├─ llm.html              # LLM 演示入口
├─ purchase.html         # 采购模块演示入口：表单 + 7 条示例
├─ vite.config.ts        # /api 代理
└─ src/
   ├─ main.tsx           # 主站挂载
   ├─ App.tsx            # 主站四区块
   ├─ types.ts           # 主站类型
   ├─ api.ts             # 主站请求
   ├─ styles.css         # 全局变量与组件类
   ├─ llm-main.tsx       # LLM 页挂载
   ├─ llm-types.ts       # LLM 类型
   ├─ llm-api.ts         # LLM 请求
   ├─ llm-labels.ts      # 状态文案唯一来源
   ├─ LlmSummaryPanel.tsx
   ├─ LlmTeachingPanel.tsx
   ├─ LlmExamplesPanel.tsx
   ├─ llm-panel.css
   ├─ purchase-main.tsx      # 采购演示页挂载
   ├─ PurchasePlayground.tsx # 采购表单（独立，不改 App.tsx）
   ├─ purchase-panel.css     # 采购演示页样式
   ├─ learn-main.tsx         # 学习站挂载：菜单 + 演示 + 教程
   ├─ learn-content.ts       # 四模块教程数据（纯数据）
   ├─ RichText.tsx           # **重点** 与 __难点__ 高亮渲染
   ├─ PatchPlayground.tsx    # 变更单演示：起草 → 提交（409）
   ├─ WorkflowPlayground.tsx # 工作流演示：run → approve
   └─ learn.css              # 菜单、演示表单、教程区样式
```

### 2.3 代理配置

```ts
// vite.config.ts
export default defineConfig({
  plugins: [react()],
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
});
```

**验收**：后端启动后访问 `http://localhost:5173/api/health` 能看到 `{"status":"ok"}`。

---

## 三、第 2 步：请求层与类型

### 3.1 类型分文件，不混在一起

| 文件 | 内容 | 对应后端 |
| --- | --- | --- |
| `types.ts` | 采购、变更单、工作流、`ApiError` 相关 | `schemas/purchase.py`、`schemas/evidence.py`、`schemas/workflow.py` |
| `llm-types.ts` | LLM 教学版、实战版、示例库 | `schemas/llm_summary.py`、`llm_teaching.py`、`llm_examples.py` |

<span style="color:#0b7285">类型是抄后端的契约，不是自己发明</span>：字段名、`Literal` 取值、`null` 与可选，都要逐字对齐。

### 3.2 错误统一成一个类

```ts
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
```

解析 FastAPI 的两种错误体：

```ts
function formatDetail(body: unknown): string {
  if (typeof body === "object" && body !== null && "detail" in body) {
    const detail = (body as { detail: unknown }).detail;
    if (typeof detail === "string") {
      return detail;
    }
    if (Array.isArray(detail)) {
      return detail
        .map((item) => {
          const loc = Array.isArray(item?.loc) ? item.loc.slice(1).join(".") : "";
          return loc ? `${loc}: ${item?.msg}` : String(item?.msg ?? "");
        })
        .join("；");
    }
  }
  return "请求失败";
}
```

### 3.3 一个 request，所有接口共用

```ts
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiError(response.status, formatDetail(body));
  }

  return (await response.json()) as T;
}
```

<span style="color:#d63384">为什么不在组件里直接 fetch？</span>因为错误解析、base 路径、JSON 序列化会重复 N 遍；重复的代码一定会分叉，最后有的地方报"请求失败"，有的地方报英文原文。

### 3.4 接口函数只做三件事

```ts
export function handlePurchase(payload: PurchaseRequestIn): Promise<PurchaseDecisionOut> {
  return request<PurchaseDecisionOut>("/purchases/agent/handle", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
```

签名里写清入参类型与返回类型，组件拿到的就是已解析对象。

**验收**：`npx tsc --noEmit` 零报错。

---

## 四、第 3 步：采购模块

### 4.1 接口与出参

`POST /purchases/agent/handle`，出参只有四个字段：

| 字段 | 说明 |
| --- | --- |
| `action` | `create_purchase_request` 或 `hold` |
| `reason` | 给人看的判断依据 |
| `purchase_no` | 只有建单时有值，否则 `null` |
| `total_amount` | 只有建单时有值，字符串金额 |

### 4.2 表单字段与约束对照

| 字段 | 前端控件 | 后端约束 |
| --- | --- | --- |
| `action` | 下拉，两个选项 | `Literal` 二选一 |
| `material_id` | 文本 | 1..64 |
| `supplier_id` | 文本 | 1..64 |
| `quantity` | 数字 | `gt=0, le=10000` |
| `requester` | 文本 | 1..64 |

前端可以加一层"空值提示"，但<span style="color:#d63384">真正的校验必须在后端</span>；前端只负责少发无效请求。

### 4.3 状态设计

```tsx
const [decision, setDecision] = useState<PurchaseDecisionOut | null>(null);
const [pending, setPending] = useState<Pending>(null);   // "agent" | "workflow" | "draft" | ...
const [error, setError] = useState<ErrorState | null>(null);
```

三个状态各管一件事：

| 状态 | 作用 | 常见错误 |
| --- | --- | --- |
| `decision` | 成功结果 | 用 `pending` 判断成功 |
| `pending` | 按钮禁用与文案 | 用布尔值，多个按钮会互相干扰 |
| `error` | 错误卡片 | 只 `console.log`，用户看不到 |

### 4.4 渲染按 action 分支

```tsx
{decision && (
  <section className="card">
    <h2>决策结果</h2>
    <p>{decision.action === "create_purchase_request" ? "已建单" : "已挂起"}</p>
    <p>{decision.reason}</p>
    {decision.purchase_no && <p>单号：{decision.purchase_no}</p>}
    {decision.total_amount && <p>金额：{decision.total_amount} USD</p>}
  </section>
)}
```

<span style="color:#0b7285">`purchase_no` / `total_amount` 是 `null` 而不是 `""`</span>，所以用 `&&` 渲染，不要用 `?? ""` 硬凑空字符串。

### 4.5 自测（对应示例库 7 条）

| 场景 | 结果 |
| --- | --- |
| 正常数量 10 | 建单，返回单号与 28500 |
| 数量 100 | 建单，金额 285000 |
| 数量 0 / 10001 | 422，错误卡片显示字段名 |
| 缺 `requester` | 422，提示字段缺失 |
| `action="approve"` | 422，提示取值不合法 |
| 多传字段 | 422，`extra_forbidden` |

**验收**：错误卡片能显示 `quantity: Input should be greater than 0` 这种"字段名 + 原因"。

### 4.6 采购示例放在哪：`/purchase.html`

主站只放表单，例子单独一个页面，地址 `http://localhost:5175/purchase.html`：

| 文件 | 作用 |
| --- | --- |
| `web/purchase.html` | 入口，`<script src="/src/purchase-main.tsx">` |
| `web/src/purchase-main.tsx` | 挂载 `<PurchasePlayground />` + `<LlmExamplesPanel category="purchase" />` |
| `web/src/PurchasePlayground.tsx` | 表单五字段，提交后按 `action` 渲染"已建单 / 已挂起" |
| `web/src/purchase-panel.css` | 只作用于此页的两列表单样式 |

三个设计点：

1. **复用示例库**：`LlmExamplesPanel` 增加两个可选参数 `category` 与 `title`，传入 `purchase` 后只显示采购 7 条，"全部运行"也只跑这 7 条；不传参数时仍是全部 30 条（`/llm.html` 用法不变）。
2. **不改主站**：新页面独立挂载，`index.html`、`App.tsx` 一行不动，符合"只新增文件"的约束。
3. **表单与示例互补**：表单用来改参数看真实出参（如把数量改成 0 看 422 文案）；示例库里 7 条是固定断言，用来回归。

页面结构：

```tsx
<main className="page">
  <header className="page__head">
    <h1>采购模块：表单与示例</h1>
  </header>
  <div className="stack">
    <PurchasePlayground />
    <LlmExamplesPanel category="purchase" title="采购示例：7 条可重放用例" />
  </div>
</main>
```

**验收**：页面上方提交默认表单得到单号；下方 7 条全部显示"通过"，且"共 7 条"（不是 30 条）。

---

## 五、第 4 步：变更单模块

### 5.1 三个接口与一条状态机

| 操作 | 接口 | 状态变化 |
| --- | --- | --- |
| 起草 | `POST /evidence/patches` | 无 → `drafted`（201） |
| 查询 | `GET /evidence/patches/{id}` | 不变 |
| 提交 | `POST /evidence/patches/{id}/submit` | `drafted → pending_approval`（重复提交 409） |

### 5.2 类型要对齐枚举

```ts
export type RiskLevel = "low" | "medium" | "high";
export type PatchStatus =
  | "drafted"
  | "pending_approval"
  | "approved"
  | "rejected"
  | "written"
  | "failed";
```

<span style="color:#d63384">后端用 `Enum`，前端用联合字面量</span>：运行时都是字符串，编译期都能穷举检查。

### 5.3 起草表单：证据至少一条

后端 `evidence_refs` 的约束是 `min_length=1`。前端做法：

```tsx
function buildPayload(): PatchDraftIn {
  return {
    target_system: "ERP",
    target_object: "purchase_request",
    operation: "create",
    proposed_change: {
      material_id: form.material_id,
      supplier_id: form.supplier_id,
      quantity: Number(form.quantity),
      unit_price: form.unit_price,
      budget_owner: form.budget_owner,
    },
    evidence_refs: [
      {
        evidence_id: "ev_inventory_motor42",
        source_system: "ERP",
        source_type: "inventory",
        summary: "可用库存 2 台，安全库存 10 台",
      },
    ],
    summary: form.title,
  };
}
```

### 5.4 提交后处理 409

```tsx
async function handleSubmit() {
  if (!patch) return;
  try {
    const updated = await submitPatch(patch.patch_id);
    setPatch(updated);
  } catch (exc) {
    setError({
      title: "提交失败",
      message: exc instanceof ApiError && exc.status === 409
        ? "这张变更单已经提交过了，不需要重复提交。"
        : String(exc),
    });
  }
}
```

<span style="color:#0b7285">409 要翻译成用户能懂的话</span>，直接把"Conflict"丢给用户等于没处理。

### 5.5 状态徽章映射

```tsx
const STATUS_TEXT: Record<PatchStatus, string> = {
  drafted: "草稿",
  pending_approval: "待审批",
  approved: "已通过",
  rejected: "已拒绝",
  written: "已写回",
  failed: "写回失败",
};
```

用 `Record<状态, string>`，后端新增状态时前端编译报错。

### 5.6 自测（示例库 7 条）

| 场景 | 结果 |
| --- | --- |
| 2 × 2850 | `low`，`approval_required=false` |
| 5 × 2850 | `medium`，需要审批 |
| 30 × 2850 | `high`，需要审批 |
| 起草后提交 | `pending_approval` |
| 再提交一次 | 409 |
| 证据空数组 | 422 |
| 数量 1001 | 422 |

---

## 六、第 5 步：工作流模块（LangGraph）

### 6.1 两个接口

| 操作 | 接口 | 说明 |
| --- | --- | --- |
| 启动 | `POST /workflows/purchase/run` | 可能直接 `completed`，也可能 `pending_approval` |
| 审批 | `POST /workflows/purchase/{run_id}/approve` | 传 `approved` / `rejected` |

### 6.2 出参里的关键字段

```ts
export interface WorkflowRunOut {
  run_id: string;
  status: string;        // completed / pending_approval / denied / rejected / failed
  node_path: string[];   // 走过哪些节点，排查用
  message: string;
}
```

<span style="color:#d63384">`node_path` 是排障入口</span>：出现意外结果时先看它，比猜日志快。

### 6.3 运行与审批的交互

```tsx
const [workflow, setWorkflow] = useState<WorkflowRunOut | null>(null);

async function handleWorkflow() {
  setPending("workflow");
  try {
    setWorkflow(await runPurchaseWorkflow(buildWorkflowPayload()));
  } catch (exc) {
    setError({ title: "启动失败", message: String(exc) });
  } finally {
    setPending(null);
  }
}

async function handleWorkflowDecision(next: WorkflowDecision) {
  if (!workflow) return;
  setPending("workflow");
  try {
    setWorkflow(await decidePurchaseWorkflow(workflow.run_id, next));
  } finally {
    setPending(null);
  }
}
```

### 6.4 挂起时才有审批按钮

```tsx
{workflow?.status === "pending_approval" && (
  <div className="actions">
    <button onClick={() => handleWorkflowDecision("approved")}>批准</button>
    <button onClick={() => handleWorkflowDecision("rejected")}>拒绝</button>
  </div>
)}
```

<span style="color:#0b7285">按钮的出现条件由状态决定</span>，不要用"跑过一次就显示"这种猜测式 UI。

### 6.5 自测（示例库 5 条）

| 场景 | 结果 |
| --- | --- |
| 数量 10 | `completed` |
| 数量 60 → 批准 | 先 `pending_approval`，再 `completed` |
| 数量 60 → 拒绝 | 先 `pending_approval`，再 `rejected` |
| `BLOCKED-MOTOR-42` | `denied` |
| `SUP-TIMEOUT` | `failed`（重试两次后） |

---

## 七、第 6 步：LLM 模块

### 7.1 三个面板，职责不重叠

| 面板 | 数据来源 | 交互 |
| --- | --- | --- |
| `LlmTeachingPanel` | `GET /llm/teaching-demo` | 打开即加载，可重新运行 |
| `LlmSummaryPanel` | `POST /llm/purchase-summary` | 表单提交 |
| `LlmExamplesPanel` | `GET /llm/examples` | 单条运行 / 全部运行 |

### 7.2 类型与后端逐字对齐

```ts
export type LlmSensitivity = "public" | "internal" | "confidential" | "restricted";
export type LlmQualityTier = "fast" | "standard" | "high" | "regulated";
export type LlmSummaryStatus = "completed" | "approval_required" | "blocked";
```

`content` 与 `cost_tag` 都是 `T | null`，<span style="color:#d63384">`null` 表示"没调用模型"，不是"加载失败"</span>。

### 7.3 实战版：表单 + 三状态分支

```tsx
{summary && (
  <section className="card">
    <span className={`badge badge--${summary.status}`}>{SUMMARY_TEXT[summary.status]}</span>
    <p>模型：{summary.decision.model_alias ?? "未选择"}</p>
    <p>实际成本：{summary.cost_tag ? `${summary.cost_tag.cost} USD` : "未调用模型"}</p>
    {summary.content && <p>{summary.content}</p>}
  </section>
)}
```

### 7.4 教学版：打开即加载

```tsx
const load = useCallback(async () => {
  setPending(true);
  try {
    setDemo(await fetchTeachingDemo());
  } catch {
    setDemo(null);
    setError("网络异常：确认后端用 app.llm_app:app 启动在 8000 端口。");
  } finally {
    setPending(false);
  }
}, []);

useEffect(() => {
  void load();
}, [load]);
```

`useCallback` 让 `load` 引用稳定，`useEffect` 才不会每次渲染都重新请求。

### 7.5 示例库：占位符 + 结论路径

```ts
const path = step.path.replace(/\{(\w+)\}/g, (_match: string, key: string) => {
  return context[key] ?? "missing";
});

const response = await fetch(`${BASE}${path}`, {
  method: step.method,
  headers: step.payload ? { "Content-Type": "application/json" } : undefined,
  body: step.payload ? JSON.stringify(step.payload) : undefined,
});
```

判定只认两条证据：HTTP 码等于 `expected_http`；`status_path` 取到的值等于 `expect_status`。

<span style="color:#0b7285">为什么用字段路径？</span>变更单的 `status` 是 `drafted`、风险在 `risk_level`；LLM 降级的 `status` 是 `completed`、路由结论在 `decision.status`。固定取 `status` 会把不同层混在一起。

### 7.6 文案集中在一个文件

```ts
export const SUMMARY_TEXT: Record<LlmSummaryStatus, string> = {
  completed: "已生成摘要",
  approval_required: "等待人工审批",
  blocked: "路由拦截",
};
```

两个面板共用一份，改文案只改一处。

### 7.7 自测（示例库 11 条）

| 场景 | 期望 |
| --- | --- |
| 教学版 | `completed`，5 层 6 规则 |
| internal + 0.05 | `completed`，standard |
| public + fast | `allowed`，fast |
| confidential | `allowed`，standard |
| restricted + 0.05 | `approval_required` |
| restricted + 低风险 + regulated | `allowed` |
| 预算 0.00001 | `blocked` |
| 上下文 200000 | `blocked` |
| regulated + 0.01 + 不允许降级 | `blocked` |
| regulated + 0.01 + 允许降级 | `degraded` |
| `context_tokens=0` | 422 |

---

## 八、第 7 步：样式与交互规范

### 8.1 只维护一套变量

```css
:root {
  --border: #d0d7de;
  --muted: #57606a;
  --danger: #cf222e;
}
```

所有面板复用 `.page`、`.card`、`.badge`、`.kv`、`.hint`，LLM 页只在 `llm-panel.css` 里补自己需要的类。

### 8.2 三种反馈必须有

| 场景 | 表现 |
| --- | --- |
| 请求中 | 按钮文案变"运行中…"并禁用 |
| 空状态 | 说明"还没有结果"，而不是空白 |
| 失败 | 红色提示 + 可操作原因（端口、状态码） |

### 8.3 不要用颜色单独表达含义

徽章同时有颜色与文字（`已生成摘要`、`路由拦截`），色弱用户也能分辨。

---

## 九、第 8 步：联调与验收

### 9.1 启动顺序

```powershell
# 1. 后端（LLM 与示例库需要独立入口）
.\.venv\Scripts\python.exe -m uvicorn app.llm_app:app --reload --port 8000

# 2. 前端
cd web
npm run dev
```

### 9.2 用示例库做回归

打开 `/llm.html` → 示例库 → 全部运行。30 条全绿说明：

- 四个模块的接口都活着；
- 契约（字段、约束、状态词表）没有被改坏；
- 前端 runner 的占位符与结论路径仍然有效。

只关心采购时，打开 `/purchase.html` 点"全部运行"，7 条全绿即采购模块无回归。

### 9.3 四类错误的定位表

| 现象 | 优先检查 |
| --- | --- |
| 页面 404 | 后端入口是否 `app.llm_app:app` |
| 接口 404 | 路径前缀：前端 `/api/x`，后端 `/x` |
| 422 | Network 里的 `detail[].loc`，看是哪个字段 |
| 500 | 后端终端 traceback，前端看不出原因 |

### 9.4 看 Network 的三个字段

1. `Status Code`：200 也可能业务失败（`blocked`），别只看状态码；
2. `Response`：业务结论字段；
3. `Payload`：实际发出去的 JSON，和类型定义对照。

---

## 十、按顺序开发的完整清单

| 步骤 | 产物 | 验收 |
| --- | --- | --- |
| 1 | Vite 工程 + `/api` 代理 | `/api/health` 返回 ok |
| 2 | `types.ts` / `api.ts` | `tsc --noEmit` 通过 |
| 3 | 采购表单 + 决策卡片 | 正常建单、422 有字段提示 |
| 4 | 变更单起草 + 提交 | 201、状态变 `pending_approval`、重复提交 409 有中文提示 |
| 5 | 工作流运行 + 审批 | 60 触发挂起，批准/拒绝都正确 |
| 6 | `llm-types.ts` / `llm-api.ts` / `llm-labels.ts` | 三个文件编译通过 |
| 7 | 实战版面板 | completed / approval_required / blocked 三态正确 |
| 8 | 教学版面板 | 打开即显示 5 层 6 规则 |
| 9 | 示例库面板 | 30 条全部通过 |
| 10 | `llm-main.tsx` 串页 + 样式 | 三个区块同页显示，间距正常 |
| 11 | 全量回归 | `tsc` 通过 + 示例库全绿 |
| 12 | 文档 | 12、13 两篇与实现一致 |
| 13 | 学习站菜单 + 教程数据 | 四个模块切换正常，重点红、难点青，刷新保持当前模块 |

<span style="color:#d63384">每一步都要有验收，别攒到最后一起调</span>：前端问题越晚发现，越难判断是契约错还是渲染错。

---

## 十一、常见问题

**1. 为什么 `useEffect` 里请求了两次？**
开发模式 `StrictMode` 会故意执行两次副作用，用于暴露清理问题。请求是幂等的 GET 才无所谓；POST 不要写在裸 `useEffect` 里。

**2. 表单数字为什么用 `Number()` 转换？**
`<input>` 的值永远是字符串，后端要 `int`。转换后再提交，422 会少很多。

**3. 提交成功后为什么还要用后端返回的对象覆盖本地状态？**
`patch_id`、`status`、`risk_level` 都是后端算的。用返回值覆盖，避免前端"猜"状态。

**4. 409 和 422 怎么区分展示？**
409 是状态机冲突（"已经提交过了"），422 是输入不合法（"quantity 必须大于 0"）。文案完全不同，用 `exc.status` 分支。

**5. `cost_tag` 为 `null` 是出错了吗？**
不是。`blocked` / `approval_required` 没调用模型，所以没有成本。只有 `completed` 才有。

**6. 为什么示例库有的样例是三步？**
变更单重复提交需要"起草 → 提交 → 再提交"。多步由前端按顺序执行，路径里的 `{patch_id}` 用上一步响应填充。

**7. 示例库某条变红怎么办？**
先看结果区的 HTTP 码与结论值，再对照 `llm_examples_service.py` 的 `expected_http` / `expect_status`。<span style="color:#0b7285">默认改代码而不是改断言</span>，除非行为确实是有意调整。

**8. `/llm.html` 在 `npm run build` 后打不开？**
Vite 默认只把 `index.html` 当入口。演示用 `npm run dev`；要发布需在 `build.rollupOptions.input` 里加 `llm.html`。

**9. 改了样式不生效？**
先看终端有没有编译错误。TypeScript 报错时 Vite 会保留旧页面，看起来像"样式没生效"。

**10. 500 错误前端能做什么？**
只能显示"服务端异常，看后端日志"。500 是后端 bug，前端不该猜原因。

---

## 十二、面试表达（六条）

1. <span style="color:#d63384">前端只做三件事：收集输入、发出请求、按结论渲染</span>。任何业务判断留在后端，规则才不会分叉。
2. <span style="color:#d63384">类型是契约的镜像</span>：`Literal` 对齐联合字面量，`Record<状态, 文案>` 让新增状态在编译期暴露。
3. <span style="color:#d63384">200 也可能是业务失败</span>：`blocked` / `approval_required` 都是 200，必须按 `status` 分支，不能只看 HTTP 码。
4. <span style="color:#0b7285">错误要翻译成用户语言</span>：409 → "已经提交过了"，422 → "哪个字段不对"，500 → "看后端日志"。
5. <span style="color:#0b7285">状态驱动 UI</span>：审批按钮只在 `pending_approval` 出现，空值用 `null` 判断，不靠布尔开关堆叠。
6. <span style="color:#0b7285">可执行的验收优于截图</span>：30 条示例库覆盖四个模块的成功、拒绝、非法输入，一条命令跑完就完成回归。

---

## 十三、重构前端的主要难点（复盘）

这一轮把"单页操作台"重构成"首页学习站 + 业务操作台 + 两个专页 + 示例库"。真正的难点不在业务代码，而在 <span style="color:#d63384">不破坏旧页面、让组件可复用、让断言可信</span>。先看总表，再逐条展开。

| # | 难点 | 典型现象 | 做法 |
| --- | --- | --- | --- |
| 1 | 多入口共用一个工程 | 新增页面要动 `index.html`，容易连累主站 | 一个入口一个 HTML + 一个 mount 文件，共享 `styles.css` |
| 2 | 组件复用不能改坏旧页 | 加过滤参数后 `/llm.html` 只剩 7 条 | props 可选 + 默认值，旧调用一行不改 |
| 3 | 断言路径不统一 | 有的看 `status`，有的看 `risk_level` | 契约里加 `status_path`，前端按路径取值 |
| 4 | 样式被全局 `button` 覆盖 | 菜单白底白字，看不见 | 组件类显式写 `color`，不靠继承 |
| 5 | 多页与 hash 路由 | 刷新回默认模块、删页后仍能打开 | `replaceState` + `hashchange` + 非法 hash 兜底 |
| 6 | 教程内容混在组件里 | 改一句文案要动 TSX，容易改坏逻辑 | 内容抽成 `learn-content.ts`，渲染只认数据 |
| 7 | 富文本高亮的安全与成本 | 引 markdown 库，或 `dangerouslySetInnerHTML` | 只支持三种标记，`split` 后渲染 `<span>` |
| 8 | 错误互相污染 | 一个演示报错，其他卡片跟着变红 | 每个 Playground 自己管 `error/pending` |
| 9 | 回归靠手点 | 改一处不知道坏了哪 | 30 条示例库 + `tsc` 双重回归 |

### 13.1 多入口：页面变多，工程还是一个

Vite 的多页不需要额外配置：`index.html`、`app.html`、`llm.html`、`purchase.html` 各自 `<script type="module" src="/src/xxx-main.tsx">`，访问哪个地址就加载哪个入口。

<span style="color:#d63384">每个入口文件只做一件事：`createRoot(...).render(<App />)`，业务逻辑全在组件里。</span>这样入口文件永远不会成为第二个"App.tsx"。

<span style="color:#0b7285">难点：把 `/` 改成学习站时，原主站会"消失"。</span>正确顺序是**先建 `app.html` 保住操作台，再把 `index.html` 指向学习站**，任何一步反了都会出现"主站打不开了"。共享 `styles.css` 是这次能低成本多入口的前提：四个页面同一套变量与组件类。

### 13.2 复用组件：加参数不能改坏旧用法

示例库面板要同时服务"全部 30 条"和"只看采购 7 条"，做法是加两个可选参数，而不是复制组件：

```tsx
interface LlmExamplesPanelProps {
  category?: ExampleCase["category"];
  title?: string;
}

export default function LlmExamplesPanel({
  category,
  title = "示例库：所有演示过的例子",
}: LlmExamplesPanelProps) {
  const visibleCases =
    catalog?.cases.filter((item) => !category || item.category === category) ?? [];
  ...
}
```

`/llm.html` 不传参数，行为和以前完全一样；学习站传 `category="purchase"` 只跑采购。

<span style="color:#0b7285">难点：计数文案也跟着过滤走。</span>原来显示 `catalog.total`（全局 30），过滤后必须换成 `visibleCases.length`，否则页面写"共 30 条"却只渲染 7 条，用户第一眼就不信。

### 13.3 断言路径：同一份断言要适配四种响应形状

30 条样例的结论不在同一个字段：

| 样例 | 结论字段 | 原因 |
| --- | --- | --- |
| 采购建单 | `action` | 顶层没有 status，结论是动作 |
| 变更单 | `risk_level` | 顶层 `status` 永远是 `drafted` |
| 工作流 | `status` | 顶层就是结论 |
| LLM 降级 | `decision.status` | 顶层是 `completed`，降级结论在内层 |
| 教学版 | `result.status` | 教学响应用 result 包了一层 |

所以在契约里加了 `status_path`（默认 `"status"`），前端 `readPath(body, path)` 按点号取值。<span style="color:#d63384">断言写死字段名，等于把"响应结构"焊死在代码里；路径化之后，样例是数据，不是代码。</span>

### 13.4 样式：覆盖按钮时，背景和文字要一起改

全局有一条 `button { background: #1f2328; color: #fff; }`。学习站菜单想要白底，只写了 `background: #fff`，于是变成白底白字。

<span style="color:#d63384">覆盖组件样式时，`background` 与 `color` 必须成对声明</span>；只改一半，就会出现"看起来没渲染"的假象。

<span style="color:#0b7285">难点：这类问题浏览器控制台没有报错。</span>排查顺序是"元素是否存在 → 计算样式里的 color → 是否被更高优先级规则覆盖"，而不是先怀疑 React。

### 13.5 路由：hash 切换的三个细节

学习站用 `#purchase / #evidence / #langgraph / #llm` 切模块，代码只有三行关键逻辑：

```tsx
const [active, setActive] = useState<ModuleKey>(readHash);

useEffect(() => {
  const onHashChange = () => setActive(readHash());
  window.addEventListener("hashchange", onHashChange);
  return () => window.removeEventListener("hashchange", onHashChange);
}, []);

function select(key: ModuleKey) {
  setActive(key);
  window.history.replaceState(null, "", `#${key}`);
}
```

1. 用 `replaceState` 而不是 `pushState`：切菜单不该在浏览器历史里堆记录，否则"后退"要按很多次；
2. 必须监听 `hashchange`：用户手动改地址或前进后退时，组件要跟着变；
3. `readHash` 要兜底：非法 hash 回默认模块，避免白屏。

<span style="color:#0b7285">难点：删掉 `learn.html` 后访问它仍然返回 200。</span>Vite dev 对未知 HTML 会回落到 `index.html`，看起来"文件还在"。判断文件是否真删除，要看构建产物或 `git status`，不能只看浏览器。

### 13.6 教程与渲染分离：内容不该长在组件里

四个模块的教程全部放在 `learn-content.ts`，每节就是 `title + paragraphs + table + code` 的纯数据；`learn-main.tsx` 只负责遍历渲染。

<span style="color:#d63384">好处是"改文案"和"改逻辑"彻底分开</span>：加一节教程只改数据文件，组件一行不动，也就不会顺手改坏交互。

高亮没用 markdown 库，也没用 `dangerouslySetInnerHTML`，而是三种标记 + 正则 `split`：

```tsx
const PATTERN = /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`)/g;

export function RichText({ text }: { text: string }) {
  return (
    <>
      {text.split(PATTERN).map((part, index) => {
        if (part.startsWith("**") && part.endsWith("**")) {
          return <span key={index} style={{ color: "#d63384" }}>{part.slice(2, -2)}</span>;
        }
        if (part.startsWith("__") && part.endsWith("__")) {
          return <span key={index} style={{ color: "#0b7285" }}>{part.slice(2, -2)}</span>;
        }
        ...
      })}
    </>
  );
}
```

<span style="color:#0b7285">难点：`dangerouslySetInnerHTML` 写起来最快，但把教程文本变成了 HTML 执行面；</span>用 `split` 渲染节点，既没有 XSS 面，也不引入依赖。

### 13.7 状态隔离与验收顺序

四个 Playground（采购、变更单、工作流、LLM 摘要）各自持有 `pending / error / result`，互不共享。<span style="color:#d63384">共享一个全局 error，会出现"改采购表单，变更单卡片也报错"的连锁反应。</span>

重构后的验收顺序固定为四步：

1. `npx tsc --noEmit`：类型先对齐，别让运行时错误掩盖契约错误；
2. 后端脚本重放 30 条样例：确认契约没被改坏；
3. 浏览器逐模块点：菜单切换、表单提交、审批按钮；
4. 示例库"全部运行"：30 条全绿才算完成。

<span style="color:#0b7285">难点：第 2 步和第 4 步缺一不可。</span>脚本只证明后端自洽，浏览器只证明某条路径能点；两边都过，才能说明"样例是数据驱动的，前端没有特判"。

### 13.8 如果重来一次，顺序这样排

1. 先定契约与类型（`status_path` 一开始就加，后面不用返工）；
2. 再做请求层与四个 Playground（每个独立状态）；
3. 然后做示例库（先 3 条跑通，再扩到 30 条）；
4. 接着做学习站壳（菜单 + hash + 兜底），最后填教程数据；
5. 最后处理入口迁移：先建 `app.html`，再改 `index.html`，删旧页，跑四步验收。

<span style="color:#d63384">一句话总结：重构前端最难的不是写新页面，而是让旧页面继续可用、让组件可复用、让断言可执行。</span>
