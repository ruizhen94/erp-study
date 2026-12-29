# LLM 实际开发教程：只新增文件，把网关做成页面可点

> 前置阅读：
>
> | 文档 | 作用 |
> | --- | --- |
> | [9.LLM网关分层重构.md](9.LLM网关分层重构.md) | 为什么这样分层、路由规则怎么来 |
> | [10.LLM详细教程.md](10.LLM详细教程.md) | Messages / Token / LiteLLM / 安全 / 面试题 |
>
> 本文的硬约束：**不修改任何现有文件，只新增文件**。
> 因此接口挂在独立入口，页面是独立 HTML，样式与类型也各自新增一份。

## 0. 这次交付了什么

全部是新增文件，原有 `app/main.py`、`App.tsx`、`api.ts`、`types.ts`、`styles.css` 一行未改。

| 层 | 新增文件 | 只干这件事 |
| --- | --- | --- |
| 契约 | [app/schemas/llm_summary.py](../app/schemas/llm_summary.py) | 实战版入参校验、固定出参 |
| 编排 | [app/services/llm_summary_service.py](../app/services/llm_summary_service.py) | 翻译数据、调用网关 |
| 路由 | [app/api/llm.py](../app/api/llm.py) | `POST /llm/purchase-summary` |
| 教学契约 | [app/schemas/llm_teaching.py](../app/schemas/llm_teaching.py) | 分层、规则、演示出参 |
| 教学编排 | [app/services/llm_teaching_service.py](../app/services/llm_teaching_service.py) | 固定样例 + 5 层说明 + 6 条规则 |
| 教学路由 | [app/api/llm_teaching.py](../app/api/llm_teaching.py) | `GET /llm/teaching-demo` |
| 独立入口 | [app/llm_app.py](../app/llm_app.py) | 在原应用上挂载两个 LLM 路由 |
| 页面骨架 | [web/llm.html](../web/llm.html) | 独立 HTML，直接可访问 |
| 页面入口 | [web/src/llm-main.tsx](../web/src/llm-main.tsx) | 统一外壳，串起教学版与实战版 |
| 类型 | [web/src/llm-types.ts](../web/src/llm-types.ts) | 与 Pydantic 对齐，含教学版类型 |
| 请求 | [web/src/llm-api.ts](../web/src/llm-api.ts) | 只封装两个 LLM 接口 |
| 文案 | [web/src/llm-labels.ts](../web/src/llm-labels.ts) | 状态文案唯一来源 |
| 组件 | [web/src/LlmSummaryPanel.tsx](../web/src/LlmSummaryPanel.tsx) | 实战版表单与结果卡片 |
| 组件 | [web/src/LlmTeachingPanel.tsx](../web/src/LlmTeachingPanel.tsx) | 教学版讲解与固定样例结果 |
| 样式 | [web/src/llm-panel.css](../web/src/llm-panel.css) | 补 select / textarea / 列表 / 新状态色 |

调用链（两个面板共用同一个网关）：

```text
http://localhost:5174/llm.html
        │
        ├─ LlmTeachingPanel 打开即自动加载
        │     web/src/llm-api.ts        GET /api/llm/teaching-demo
        │     app/llm_app.py            GET /llm/teaching-demo
        │     app/services/llm_teaching_service.py   demo() → summarize(TEACHING_SAMPLE)
        │
        └─ LlmSummaryPanel 点按钮提交
              web/src/llm-api.ts        POST /api/llm/purchase-summary
              app/llm_app.py            POST /llm/purchase-summary
              app/services/llm_summary_service.py
              app/models/llm.py         ModelRouter → LLMGateway → DryRunModelClient
```

<span style="color:#d63384">重点：独立入口不是“另一套服务”。它先导入原有 FastAPI 应用，再追加一条路由，所以原有接口全部保留，只是多了一个启动方式。</span>

---

## 1. 为什么选“只新增文件”

| 做法 | 优点 | 代价 |
| --- | --- | --- |
| 直接改 main.py / App.tsx | 路径最短，生产常见 | 与现有功能耦合，回滚要动多处 |
| 新增独立入口和独立页面 | 可单独演示、单独删除，不影响旧功能 | 多一个启动命令、多一份样式与类型的重复 |

本项目的实际选择是第二种，原因很具体：

1. 这是一次教学/试验性功能，先验证链路，再决定是否并入主干。
2. 原页面已经有采购、工作流、变更单三块，塞进新卡片会拉长页面。
3. 万一网关方案要推翻，只删新增文件即可，不留下改到一半的旧文件。

<span style="color:#0b7285">常用判断：功能还没定型时，用“新增 + 独立入口”隔离；功能稳定、确定长期保留时，再合并进主入口，并消除重复。</span>

---

## 2. 动手之前先定四个决策

### 2.1 路径：`POST /llm/purchase-summary`

- `/llm` 是能力域，不是供应商名；换模型厂商时路径不变。
- `/purchase-summary` 是动作资源，一眼看出做什么。
- 用 `POST`：请求要带证据文本，且每次调用可能产生费用，不适合放 URL 参数。

### 2.2 状态码：blocked 和 approval_required 返回 200

| 方案 | 优点 | 问题 |
| --- | --- | --- |
| 200 + `status` 字段 | 三种结果都是业务正常返回，前端只按一个字段分支 | 前端必须记得看 `status` |
| 用 4xx/5xx 表示拒绝 | HTTP 语义看起来更严格 | 业务结论混进故障告警，前端要分别处理错误体 |
| 用异常或空值 | 代码短 | 无法区分“没调用”和“调用失败”，审计困难 |

```text
HTTP 200
  status = completed          → 有摘要、有成本
  status = approval_required  → 有路由结论，无摘要、无成本
  status = blocked            → 有拦截原因，无摘要、无成本
```

<span style="color:#d63384">重点：业务拒绝不是系统故障。用 500 表示“预算不足”会污染监控；用空字符串表示“待审批”会让前端猜状态。</span>

### 2.3 金额：JSON 里是字符串

后端用 `Decimal` 计算，Pydantic 序列化到 JSON 时输出字符串：

```json
{ "estimated_cost": "0.00768000", "cost": "0.00316000" }
```

前端类型写 `string`，不要写 `number`：

```ts
estimated_cost: string;
cost: string;
```

### 2.4 词表：复用领域 Literal，不另写一套

`app/schemas/llm_summary.py` 直接从 `app/models/llm.py` 导入：

```python
from app.models.llm import QualityTier, RiskLevel, RouteStatus, Sensitivity, SummaryStatus
```

如果 schemas 再写一份 `Literal["allowed", ...]`，将来路由新增状态时两处会漂移。
<span style="color:#d63384">依赖方向固定为 schemas → models；接口可以复用领域词表，领域不能反过来依赖 schemas。</span>

---

## 3. 第 1 步：写边界契约（新增 schemas）

**新增** [app/schemas/llm_summary.py](../app/schemas/llm_summary.py)。

入参核心：

```python
class PurchaseSummaryIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    task_id: str = Field(min_length=1, max_length=64)
    tenant_id: str = Field(min_length=1, max_length=64)
    data_sensitivity: Sensitivity = "internal"
    evidence_text: str = Field(min_length=1, max_length=8_000)
    context_tokens: int = Field(default=2_048, gt=0, le=200_000)
    expected_output_tokens: int = Field(default=256, gt=0, le=4_096)
    budget_limit: Decimal = Field(default=Decimal("0.05"), gt=0)
    minimum_quality: QualityTier = "standard"
    allowed_quality_degradation: bool = False
    risk_level: RiskLevel = "high"
```

出参拆成三个模型：

| 模型 | 内容 | 为什么拆 |
| --- | --- | --- |
| `RouteDecisionOut` | 状态、模型、原因、预估成本、质量 | 前端要解释“为什么这样选” |
| `CostTagOut` | Token、实际成本、路由状态 | 只有完成调用才有 |
| `PurchaseSummaryOut` | 上面两个 + 内容 + 摘要状态 | 一次响应给全，前端不用二次请求 |

几个细节：

- <span style="color:#d63384">`extra="forbid"`</span>：多传 `model_alias`、`api_key` 直接 422。**模型选择权必须在后端**。
- <span style="color:#d63384">不设 `scenario` / `task_type` 入参</span>：由后端固定为 `purchase_exception` 和 `evidence_summary`，避免两套口径。
- <span style="color:#d63384">`evidence_text` 有长度上限</span>：这是接口保护，不是 Token 精确值。
- `budget_limit`、`estimated_cost` 用 `Decimal`，响应里自动变字符串。

**验收**：启动独立入口后，打开 `http://127.0.0.1:8000/openapi.json`，搜索 `purchase-summary`，确认：

- 路径存在；
- `data_sensitivity` 枚举有四个值；
- `budget_limit` 接受数字或字符串；
- `model_alias` 不在入参字段里。

---

## 4. 第 2 步：写应用服务（新增 service）

**新增** [app/services/llm_summary_service.py](../app/services/llm_summary_service.py)。

### 4.1 懒加载单例，不在 import 时连模型

```python
_gateway: LLMGateway | None = None

def get_gateway() -> LLMGateway:
    global _gateway
    if _gateway is None:
        dry_run = os.getenv("LLM_DRY_RUN", "true").strip().lower() != "false"
        _gateway = build_gateway(dry_run=dry_run)
    return _gateway
```

三个理由：

1. **导入无副作用**：`from app.services import llm_summary_service` 不建连接、不读密钥。
2. **只构造一次**：LiteLLM Router 初始化有成本，不能每个请求新建。
3. **默认 dry-run**：没配 `LLM_DRY_RUN=false` 时，误调接口也不会产生真实费用。

<span style="color:#d63384">不要在请求处理函数里读环境变量并重建客户端；那是“配置漂移 + 性能损耗 + 难测试”的组合。</span>

### 4.2 入参只做翻译，不重写业务规则

```python
result = get_gateway().summarize(
    SummaryRequest(
        route=RouteRequest(
            task_id=payload.task_id,
            tenant_id=payload.tenant_id,
            scenario="purchase_exception",
            task_type="evidence_summary",
            risk_level=payload.risk_level,
            data_sensitivity=payload.data_sensitivity,
            context_tokens=payload.context_tokens,
            expected_output_tokens=payload.expected_output_tokens,
            budget_limit=payload.budget_limit,
            minimum_quality=payload.minimum_quality,
            allowed_quality_degradation=payload.allowed_quality_degradation,
        ),
        evidence_text=payload.evidence_text,
    )
)
```

这里没有 `if 敏感级别 == ...`，也没有算成本。规则都在 `ModelRouter` 和 `LLMGateway`，service 只负责“契约字段 → 领域对象”。

### 4.3 出参也只做翻译

```python
return PurchaseSummaryOut(
    status=result.status,
    decision=_to_decision_out(result.decision),
    content=result.content,
    cost_tag=_to_cost_tag_out(result.cost_tag) if result.cost_tag else None,
)
```

为什么不直接返回 dataclass：出参字段集中在 schemas，OpenAPI 才有准确结构；以后改领域对象不会无意改变接口。

### 4.4 不要加“永远成立”的断言

曾写过 `assert result.status in {"completed", "approval_required", "blocked"}`。
`SummaryStatus` 本来就只有这三个值，这个断言不提供任何保护，只增加噪音。

<span style="color:#0b7285">常用判断：校验只在系统边界（外部 JSON、第三方响应）做。内部类型已保证的事，不要重复防御。</span>

---

## 5. 第 3 步：写路由，并用独立入口挂载

**新增** [app/api/llm.py](../app/api/llm.py)：

```python
router = APIRouter(prefix="/llm", tags=["llm"])

@router.post("/purchase-summary", response_model=PurchaseSummaryOut)
def summarize_purchase_evidence(payload: PurchaseSummaryIn):
    return llm_summary_service.summarize(payload)
```

**不改 `app/main.py`**，改为新增 [app/llm_app.py](../app/llm_app.py)：

```python
from app.api.llm import router as llm_router
from app.api.llm_teaching import router as llm_teaching_router
from app.main import app

app.include_router(llm_router)
app.include_router(llm_teaching_router)
```

启动方式：

```powershell
cd c:\Users\Administrator\Desktop\menghan\1study\erp-study
.\.venv\Scripts\python.exe -m uvicorn app.llm_app:app --reload --port 8000
```

它做了什么：

1. 导入 `app.main`，拿到原有的 FastAPI 实例和全部旧接口。
2. 在同一个实例上追加 `/llm` 路由。
3. `uvicorn` 用 `app.llm_app:app` 启动，旧接口和新接口一起生效。

<span style="color:#d63384">重要区别：`uvicorn app.main:app` 没有新接口，因为 main.py 没被改；本功能必须用 `app.llm_app:app` 启动。</span>

**验收**：`/docs` 里出现 `llm` 分组；`/health`、`/tasks`、`/workflows/...` 等旧接口仍可用。

### 5.1 这个入口的边界

| 能做 | 不能做 |
| --- | --- |
| 保留全部旧路由 | 让 `app.main:app` 自动拥有新路由 |
| 单独删除、单独回滚 | 替代生产环境的正式路由注册 |
| 作为教学/试验入口 | 自动进入前端生产构建 |

<span style="color:#0b7285">合并时机：功能确认长期保留后，把 `include_router` 挪进 `app/main.py`，删除 `app/llm_app.py`，启动命令回到原来的 `app.main:app`。</span>

---

## 5.5 教学版后端：让规则可讲解

教学版不是第二套业务，而是"固定输入 + 讲解数据"的薄壳。

### 5.5.1 出参契约：`app/schemas/llm_teaching.py`

```python
class TeachingLayer(BaseModel):
    order: int
    name: str
    responsibility: str
    anchor: str


class TeachingRule(BaseModel):
    order: int
    name: str
    question: str
    failure: str


class TeachingDemoOut(BaseModel):
    title: str
    story: str
    layers: list[TeachingLayer]
    rules: list[TeachingRule]
    sample: PurchaseSummaryIn
    result: PurchaseSummaryOut
```

三个设计决定：

| 决定 | 原因 |
| --- | --- |
| `sample` 直接用 `PurchaseSummaryIn` | 固定样例也走一遍校验，样例本身不可能非法 |
| `result` 直接用 `PurchaseSummaryOut` | 与实战版同一套出参，前端渲染逻辑可复用 |
| 讲解用结构化数组，不用 Markdown 字符串 | 前端能排版、能高亮；文案改写不影响结构 |

### 5.5.2 讲解数据与运行：`app/services/llm_teaching_service.py`

```python
TEACHING_SAMPLE = PurchaseSummaryIn(
    task_id="task_motor_42001",
    tenant_id="tenant_motor_42001",
    data_sensitivity="internal",
    evidence_text=(
        "MOTOR-42 可用库存 2 台，安全库存 10 台；"
        "供应商合同仍在有效期，近 30 天无延期交付记录。"
    ),
    context_tokens=2048,
    expected_output_tokens=256,
    budget_limit="0.05",
    minimum_quality="standard",
    allowed_quality_degradation=False,
    risk_level="high",
)

LAYERS = [...]  # 5 条：领域契约 / 路由策略 / 应用网关 / 基础设施 / 组合入口
RULES = [...]   # 6 条：敏感级别 / 上下文容量 / 预算 / 质量与降级 / 审批 / 稳定选择


def demo() -> TeachingDemoOut:
    return TeachingDemoOut(
        title="教学版：单文件五段分层",
        story="固定样例：MOTOR-42 库存低于安全线，需要生成采购摘要；数据为 internal，预算 0.05 USD。",
        layers=LAYERS,
        rules=RULES,
        sample=TEACHING_SAMPLE,
        result=llm_summary_service.summarize(TEACHING_SAMPLE),
    )
```

<span style="color:#d63384">`demo()` 里没有一行路由逻辑</span>：所有判断都发生在 `summarize` → `ModelRouter` 内部。这就是教学版不会和实战版分叉的原因。

### 5.5.3 路由与挂载：`app/api/llm_teaching.py`

```python
router = APIRouter(prefix="/llm", tags=["llm"])


@router.get("/teaching-demo", response_model=TeachingDemoOut)
def teaching_demo():
    """运行教学版固定样例，返回五层说明、六条规则和真实路由结论。"""
    return llm_teaching_service.demo()
```

`app/llm_app.py` 里再挂一个 router（见第 5 节的完整代码）。用 `GET`：演示数据固定、无副作用，浏览器可以直接打开。

**验收**：

```powershell
.\.venv\Scripts\python.exe -c "import json,urllib.request; d=json.load(urllib.request.urlopen('http://127.0.0.1:8000/llm/teaching-demo')); print(d['title'], len(d['layers']), len(d['rules']), d['result']['status'])"
```

预期输出：`教学版：单文件五段分层 5 6 completed`。

---

## 6. 第 4 步：后端四分支联调

保持后端运行，另开一个 PowerShell 窗口。

### 6.1 正常完成（completed）

```powershell
$body = @{
  task_id = "task_motor_42001"
  tenant_id = "tenant_motor_42001"
  data_sensitivity = "internal"
  evidence_text = "MOTOR-42 可用库存 2 台，安全库存 10 台，供应商合同有效"
  context_tokens = 2048
  expected_output_tokens = 256
  budget_limit = "0.05"
} | ConvertTo-Json

$result = Invoke-RestMethod -Method Post `
  -Uri http://127.0.0.1:8000/llm/purchase-summary `
  -ContentType "application/json" `
  -Body $body

$result.status
$result.decision
$result.cost_tag
```

预期：

```text
status              : completed
decision.status     : allowed
model_alias         : purchase-summary-standard
quality_degraded    : False
estimated_cost      : 0.00768000
cost_tag.total      : 1006
cost_tag.cost       : 0.00316000
```

### 6.2 需要审批（approval_required）

```powershell
$body2 = @{
  task_id = "task_motor_42001"
  tenant_id = "tenant_motor_42001"
  data_sensitivity = "restricted"
  evidence_text = "受限合同条款，仅限私有部署处理"
  budget_limit = "0.50"
} | ConvertTo-Json

Invoke-RestMethod -Method Post `
  -Uri http://127.0.0.1:8000/llm/purchase-summary `
  -ContentType "application/json" `
  -Body $body2
```

预期：HTTP 200，`status` 与 `decision.status` 都是 `approval_required`，
模型是 `purchase-summary-regulated`，`content` 与 `cost_tag` 都是 `null`。

<span style="color:#d63384">关键验收：这一步不能有摘要，也不能有成本。高风险 + 需审批模型在调用前就被拦下了。</span>

### 6.3 路由拦截（blocked）

```powershell
$body3 = @{
  task_id = "task_budget"
  tenant_id = "tenant_motor_42001"
  data_sensitivity = "internal"
  evidence_text = "预算极低的调用"
  budget_limit = "0.00001"
} | ConvertTo-Json

Invoke-RestMethod -Method Post `
  -Uri http://127.0.0.1:8000/llm/purchase-summary `
  -ContentType "application/json" `
  -Body $body3
```

预期：HTTP 200，`status = blocked`，`model_alias` 为 `null`，`reason` 类似：

```text
最低预估成本 0.00046080 USD 超过预算 0.00001 USD
```

### 6.4 字段校验失败（422）

```powershell
$bad = @{
  task_id = "task_x"
  tenant_id = "tenant_x"
  data_sensitivity = "internal"
  evidence_text = "证据"
  context_tokens = 0
  model_alias = "hack-model"
} | ConvertTo-Json

Invoke-RestMethod -Method Post `
  -Uri http://127.0.0.1:8000/llm/purchase-summary `
  -ContentType "application/json" `
  -Body $bad
```

预期：422，`detail` 指出 `context_tokens` 必须大于 0，`model_alias` 是多余字段。

<span style="color:#0b7285">四个用例覆盖：能调用、要审批、被拦截、请求非法。少于四个，接口不算验证过。</span>

### 6.5 教学版接口验收

```python
from fastapi.testclient import TestClient

from app.llm_app import app

client = TestClient(app)
demo = client.get("/llm/teaching-demo").json()

assert len(demo["layers"]) == 5 and len(demo["rules"]) == 6
assert demo["result"]["status"] == "completed"
assert demo["result"]["decision"]["estimated_cost"] == "0.00768000"
assert demo["result"]["cost_tag"]["cost"] == "0.00316000"
print("教学版通过")
```

教学版和实战版必须得出相同结论，只是输入固定。<span style="color:#0b7285">如果两边结论不一致，先查教学版是不是偷偷复制了一份规则，而不是查网关。</span>

---

## 7. 第 5 步：前端新增独立页面

关键原则：**只新增，不 import 现有组件的内部实现，也不改现有入口**。

### 7.1 新增 HTML：`web/llm.html`

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>LLM 采购摘要：教学版、实战版与示例库</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/llm-main.tsx"></script>
  </body>
</html>
```

Vite 开发服务器可以直接访问根目录下的任意 HTML，所以访问 `/llm.html` 即可，不需要修改 `vite.config.ts` 增加多入口。

### 7.2 新增入口：`web/src/llm-main.tsx`

```tsx
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import LlmSummaryPanel from "./LlmSummaryPanel";
import LlmTeachingPanel from "./LlmTeachingPanel";
import "./styles.css";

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

`import "./styles.css"` 只是**读取**现有样式，拿到 `--border`、`.card`、`.badge` 等变量和类，不改文件内容。

<span style="color:#d63384">顺序是先教学版、后实战版</span>：先让读者看懂五层与六条规则，再让他动手提交，演示才有教学效果。

### 7.3 新增类型：`web/src/llm-types.ts`

```ts
import type { RiskLevel } from "./types";

export type LlmSensitivity = "public" | "internal" | "confidential" | "restricted";
export type LlmQualityTier = "fast" | "standard" | "high" | "regulated";
export type LlmRouteStatus = "allowed" | "degraded" | "approval_required" | "blocked";
export type LlmSummaryStatus = "completed" | "approval_required" | "blocked";

export interface PurchaseSummaryOut {
  status: LlmSummaryStatus;
  decision: {
    status: LlmRouteStatus;
    model_alias: string | null;
    reason: string;
    estimated_cost: string;
    requested_quality: LlmQualityTier;
    selected_quality: LlmQualityTier | null;
    quality_degraded: boolean;
  };
  content: string | null;
  cost_tag: {
    model_alias: string;
    route_status: LlmRouteStatus;
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    cost: string;
  } | null;
}
```

对齐原则：

- 后端 `str | None` → 前端 `string | null`，**不要写成可选 `?`**：可选表示“字段可能不存在”，`null` 表示“字段存在但没有值”。
- 后端 `Decimal` → 前端 `string`。
- 后端 `Literal` → 前端联合类型。

<span style="color:#d63384">`content: string | null` 很容易被误写成 `content?: string`，然后页面用 `!content` 判断“加载失败”。它实际只表示“没调用模型”。</span>

### 7.3.1 教学版类型：追加到同一个文件

```ts
export interface TeachingLayer {
  order: number;
  name: string;
  responsibility: string;
  anchor: string;
}

export interface TeachingRule {
  order: number;
  name: string;
  question: string;
  failure: string;
}

/** GET /llm/teaching-demo：讲解数据 + 固定样例 + 真实结论 */
export interface TeachingDemoOut {
  title: string;
  story: string;
  layers: TeachingLayer[];
  rules: TeachingRule[];
  sample: PurchaseSummaryIn;
  result: PurchaseSummaryOut;
}
```

<span style="color:#0b7285">教学版出参的关键设计：`result` 直接复用实战版的 `PurchaseSummaryOut`。</span>所以前端渲染"结论"的那段代码两个面板可以共用一套文案与字段，不需要为教学版再定义一套结果类型。

### 7.4 新增请求层：`web/src/llm-api.ts`

```ts
export async function summarizePurchase(
  payload: PurchaseSummaryIn,
): Promise<PurchaseSummaryOut> {
  const response = await fetch("/api/llm/purchase-summary", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new LlmApiError(response.status, formatDetail(body));
  }

  return (await response.json()) as PurchaseSummaryOut;
}
```

为什么要自己写一小段错误解析：现有 `api.ts` 的 `request()` 没有导出。
<span style="color:#d63384">这是一笔明确的重复成本。等允许改 `api.ts` 时，应把 `request()` 和 `formatDetail()` 导出复用，而不是让两个请求层各自演化。</span>

### 7.4.1 教学版请求：`fetchTeachingDemo`

```ts
export async function fetchTeachingDemo(): Promise<TeachingDemoOut> {
  const response = await fetch("/api/llm/teaching-demo");

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new LlmApiError(response.status, formatDetail(body));
  }

  return (await response.json()) as TeachingDemoOut;
}
```

GET 没有请求体，不需要 `headers`；错误处理与 POST 完全一致，共用 `LlmApiError` 与 `formatDetail`。

### 7.5 新增组件：`web/src/LlmSummaryPanel.tsx`

核心状态与提交：

```tsx
const [sensitivity, setSensitivity] = useState<LlmSensitivity>("internal");
const [budget, setBudget] = useState("0.05");
const [summary, setSummary] = useState<PurchaseSummaryOut | null>(null);

const result = await summarizePurchase({
  task_id: "task_motor_42001",
  tenant_id: "tenant-demo",
  data_sensitivity: sensitivity,
  evidence_text: evidence,
  context_tokens: 2048,
  expected_output_tokens: 256,
  budget_limit: budget,
  minimum_quality: "standard",
  allowed_quality_degradation: false,
});
```

注意 `budget_limit` 是字符串，不是数字。

渲染分支：

```tsx
{summary.content ? (
  <p><strong>摘要：</strong>{summary.content}</p>
) : (
  <p className="hint">本次约束下没有调用模型，因此没有摘要内容，也未产生费用。</p>
)}
```

三个原则：

1. 用 `summary.status` 决定文案，不用 `summary.content` 反推状态。
2. `cost_tag === null` 时显示“未调用模型”，不显示 `0 USD`。
3. `reason` 只展示给人看，不参与 `if`。

### 7.6 新增组件：`web/src/LlmTeachingPanel.tsx`

职责：打开页面自动拉一次固定样例，把讲解数据和真实结论一起渲染出来。

```tsx
const [demo, setDemo] = useState<TeachingDemoOut | null>(null);
const [pending, setPending] = useState(true);

const load = useCallback(async () => {
  setPending(true);
  setError(null);
  try {
    setDemo(await fetchTeachingDemo());
  } catch (exc) {
    setDemo(null);
    setError(
      exc instanceof LlmApiError
        ? `请求失败（${exc.status}）：${exc.message}`
        : "网络异常：确认后端用 app.llm_app:app 启动在 8000 端口。",
    );
  } finally {
    setPending(false);
  }
}, []);

useEffect(() => {
  void load();
}, [load]);
```

渲染顺序固定为：`story` → 五层结构 → 六条规则 → 固定样例 → 结果。

三条实现要点：

1. `useCallback` 包住 `load`，才能安全放进 `useEffect` 依赖，避免每次渲染都重新请求。
2. 五层用 `demo.layers`、六条规则用 `demo.rules` 渲染，<span style="color:#d63384">前端不解析任何说明文案来推导结构</span>。
3. 结果区复用 `SUMMARY_TEXT` / `ROUTE_TEXT`，与实战版显示同一套文案。

### 7.7 新增样式：`web/src/llm-panel.css`

```css
.field--wide {
  grid-column: 1 / -1;
}

select,
textarea {
  width: 100%;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 6px;
  font-size: 14px;
  font-family: inherit;
  color: var(--text);
  background: #fff;
}

.badge--approval_required {
  color: #9a6700;
  border-color: #d4a72c;
  background: #fff8c5;
}

.badge--blocked {
  color: var(--danger);
  border-color: #ff8182;
  background: #ffebe9;
}
```

`completed` 复用已有绿色样式，只补新增的两个状态。

---

## 8. 第 6 步：启动与页面验收

### 8.1 启动

终端 1（**必须用独立入口**）：

```powershell
cd c:\Users\Administrator\Desktop\menghan\1study\erp-study
.\.venv\Scripts\python.exe -m uvicorn app.llm_app:app --reload --port 8000
```

终端 2：

```powershell
cd c:\Users\Administrator\Desktop\menghan\1study\erp-study\web
npm run dev
```

打开终端 2 输出的地址加 `/llm.html`，例如：

```text
http://localhost:5173/llm.html
```

<span style="color:#0b7285">5173 被占用时 Vite 会自动换 5174，以终端实际输出为准；不要手工猜端口。</span>

### 8.2 五个页面用例

| 操作 | 预期页面 |
| --- | --- |
| 打开 `/llm.html`，不点按钮 | 教学版自动加载：5 条分层、6 条规则、`已生成摘要`、`purchase-summary-standard`、实际成本 `0.00316000` |
| 敏感级别 `internal`、预算 `0.05` → 生成 | 绿色“已生成摘要”；`purchase-summary-standard`；预估 `0.00768000`；Token `1006`；实际 `0.00316000`；显示摘要 |
| 敏感级别 `restricted`、预算 `0.05` → 生成 | 黄色“等待人工审批”；`purchase-summary-regulated`；内容与成本显示“未调用模型” |
| 敏感级别 `internal`、预算 `0.00001` → 生成 | 红色“路由拦截”；模型显示“未选择”；原因说明最低成本超过预算 |
| 预算清空或填 `0` → 生成 | 红色错误提示：`budget_limit: Input should be greater than 0` |

<span style="color:#d63384">一个功能至少要有“成功、业务拒绝、输入非法”三类证据。只有成功截图，不算验收完成。</span>

### 8.3 页面截图思路

验收时看五个位置：

1. 教学版是否自动出现 5 条分层、6 条规则，而不是空白或一直“运行中”；
2. `摘要状态` 的 badge 颜色与文案是否正确；
3. `模型别名` 是否与路由结论一致；
4. `Token 用量` 与 `实际成本` 是否同时为“未调用模型”；
5. 页面底部说明是否解释“为什么没有摘要”。

---

## 9. 出错时按这张表排查

| 现象 | 最可能的原因 | 先查什么 |
| --- | --- | --- |
| 页面 404 | 后端用了 `app.main:app` 启动 | 换成 `app.llm_app:app` |
| 教学版一直“运行中” | `/llm/teaching-demo` 请求失败但错误被吞 | 浏览器 Network 看该请求状态码 |
| 教学版层数为 0 | 后端 `LAYERS` 未导出或返回字段名写错 | 直接访问 `/llm/teaching-demo` 看 JSON |
| 页面请求 404 | 前后端路径不一致 | `/openapi.json` 搜 `purchase-summary` |
| 页面 500 | service 抛异常、网关构造失败 | 终端 1 的 traceback |
| 422 `extra_forbidden` | 前端多传字段 | 对比 `PurchaseSummaryIn` |
| 422 `greater_than` | 预算或上下文为 0/负数 | 输入是否为空字符串、0 |
| 金额变成 `0.00768` 丢零 | 前端当数字处理 | 类型应为 `string`，不要 `Number()` |
| 审批页显示“加载失败” | 用 `content` 为空判断错误 | 改为按 `status` 分支 |
| 拦截时显示 `0 USD` | 把 `null` 当成 0 | `cost_tag === null` 时显示“未调用模型” |
| `/llm.html` 打不开 | dev server 不在运行或端口不同 | 看终端 2 的实际 Local 地址 |
| 页面样式错乱 | 新入口没 import `styles.css` | `llm-main.tsx` 是否引入 |
| 生产构建后页面消失 | 多页面未配置构建入口 | 见第 11 节合并方案 |

<span style="color:#d63384">404 先查启动入口和路由表，422 先查契约，500 先看 traceback。不要一上来就怀疑代理——代理只转发，不补路由。</span>

---

## 10. 从 dry-run 切到真实模型

默认不需要任何配置。切 live 的步骤：

```powershell
cd c:\Users\Administrator\Desktop\menghan\1study\erp-study
.\.venv\Scripts\python.exe -m pip install litellm

$env:LLM_DRY_RUN = "false"
$env:LLM_PROVIDER_MODEL = "provider/model-name"
$env:LLM_API_KEY = "替换为你自己的密钥"
# 自建兼容网关才需要：
# $env:LLM_API_BASE = "https://your-gateway.example.com/v1"

.\.venv\Scripts\python.exe -m uvicorn app.llm_app:app --reload --port 8000
```

环境变量在进程启动时读取，改完必须重启后端。

| 项目 | dry-run | live |
| --- | --- | --- |
| 摘要文本 | 固定文案 | 真实模型输出 |
| Token 用量 | 固定 920 / 86 | Provider 返回的真实 usage |
| 实际成本 | 固定 0.00316000 | 按真实用量计算 |
| 是否需要密钥 | 否 | 是 |

<span style="color:#d63384">教学版对三个业务别名使用同一个 `LLM_PROVIDER_MODEL`，只用于演示部署映射。真实项目必须按别名分别配置，并核对每个模型的敏感级别、上下文和价格。</span>

---

## 11. 什么时候合并回主干

独立方案适合试验，不适合长期放着。功能确认保留后，按顺序合并：

### 11.1 后端合并

1. 把 `app/llm_app.py` 里的 `include_router(llm_router)` 移到 `app/main.py`。
2. 删除 `app/llm_app.py`。
3. 启动命令回到 `uvicorn app.main:app`。
4. 重新跑四分支联调。

### 11.2 前端合并

1. `types.ts` 合并 `llm-types.ts` 的类型。
2. `api.ts` 导出 `request()` / `formatDetail()`，`llm-api.ts` 改为复用后删除。
3. `App.tsx` 引入 `LlmSummaryPanel`，删除独立的 `llm.html` 与 `llm-main.tsx`。
4. `llm-panel.css` 的规则并入 `styles.css`，或保留单独文件但只被主入口引用。
5. 重新跑 `npm run build`。

### 11.3 合并前必须解决的问题

| 问题 | 现在 | 合并后 |
| --- | --- | --- |
| 路由注册 | 独立入口 | `main.py` 一处注册 |
| 请求层 | 两份错误解析 | 一份 `request()` |
| 类型 | 两套 Literal | 一套 |
| 构建入口 | dev 多页面 | 单页应用 |
| README | 未改 | 补接口与笔记索引 |

<span style="color:#0b7285">常用验收：合并后先跑 `git diff`，确认没有把试验代码的临时代码带进主干，再跑一次前后端联调。</span>

---

## 12. 上线前还要补什么

| 优先级 | 事项 | 原因 |
| --- | --- | --- |
| P0 | 租户从登录身份取，不信请求体 | 否则可以伪造 `tenant_id` 越权 |
| P0 | 接口鉴权与限流 | 防止额度被盗刷、单租户打满配额 |
| P0 | 证据文本脱敏与权限过滤 | 模型调用前就要决定数据能不能出内网 |
| P1 | 超时、重试、熔断 | Provider 慢或限流时不能拖垮接口 |
| P1 | 结构化日志与追踪 ID | 出事要能定位任务、模型、路由原因 |
| P1 | 成本落库与配额 | 内存里的 `CostTag` 只是返回值，不是账单 |
| P2 | 结果缓存与幂等 | 相同证据重复生成会重复付费 |
| P2 | 流式输出 | 摘要较长时改善首屏体验，需要独立协议设计 |
| P2 | 人工审批闭环 | 现在只返回 `approval_required`，还没有审批表和恢复入口 |

<span style="color:#d63384">面试里最容易失分的一句话是“接口通了就上线了”。高级后端会接着说：鉴权、租户隔离、限流、超时、成本归属、审计和失败补偿分别落在哪一层。</span>

---

## 13. 如果面试官问“这个功能你怎么设计”

按顺序回答，每条都能对应到代码：

1. **先定契约**：入参只给业务事实，状态用 Literal，金额用 Decimal；模型名、单价、审批结论不给前端。
2. **再定决策**：敏感级别 → 上下文 → 预算 → 质量/降级 → 审批，纯函数、可穷举测试。
3. **再定副作用边界**：blocked / approval_required 在调用前返回，不产生费用。
4. **再定适配层**：`ModelClient` 抽象 + dry-run + LiteLLM 实现，业务不读 `choices/usage`。
5. **再定接口语义**：业务状态走 200，输入非法走 422，资源不存在走 404，系统故障才 500。
6. **再定前端分支**：只认 `status`，`null` 不等于失败，成本为 `null` 不显示 0。
7. **最后讲生产化**：租户从身份取、鉴权限流、超时重试、成本落库、审计和评测。

<span style="color:#0b7285">常用表达：不要只说“我调了模型”，要说“我先判断能不能调，再决定用哪个模型，调用后记录真实成本，并保证拒绝分支不花钱”。</span>

---

## 14. 完成清单

- [ ] 新增文件齐全，`git status` 里没有对现有源码的修改。
- [ ] `app/schemas/llm_summary.py` 入参 `extra="forbid"`，出参状态用 Literal。
- [ ] 契约复用 `app/models/llm.py` 的词表，没有第二套枚举。
- [ ] service 懒加载网关，默认 dry-run，只做翻译。
- [ ] `app/llm_app.py` 启动后旧接口仍在，新接口可用。
- [ ] `/openapi.json` 能看到 `/llm/purchase-summary` 与 `/llm/teaching-demo`。
- [ ] 后端四分支通过：completed / approval_required / blocked / 422。
- [ ] 教学版返回 5 层、6 规则，结论与实战版同源（`demo()` 不写路由逻辑）。
- [ ] 前端 `llm-types.ts` 的 `null` 与 `string` 对齐后端，并含教学版三个类型。
- [ ] `llm-api.ts` 只封装两个 LLM 接口，错误体能读成中文提示。
- [ ] 状态文案只写在 `llm-labels.ts` 一处，两个面板共用。
- [ ] 页面按 `status` 分支，不解析 `reason`。
- [ ] 审批与拦截分支显示“未调用模型”，不显示 0 成本。
- [ ] `npx tsc --noEmit` 通过。
- [ ] 页面五个用例全部手动验证过（含教学版自动加载）。
- [ ] 已决定是否合并回主干，并记录合并清单。

---

## 15. 一句话复盘

这次新增的不是“一个会调模型的接口”，而是一条**可解释、可验证、可控成本**的链路：

```text
前端只提交业务事实
  → 后端校验契约
  → 路由决定能不能调、用哪个模型
  → 拒绝和审批不产生费用
  → 完成后返回内容、Token、成本和原因
  → 页面按状态分支展示
```

<span style="color:#d63384">“只新增文件”的价值是隔离风险：验证失败就删除，不影响旧功能；代价是重复的入口、类型和请求解析。什么时候合并，取决于功能是否已确定长期存在。</span>
