# 17. RAG 检索：从单文件 llamaInde_Rag.py 到分层服务（重构记录 + 教学版/实战版实现路线）

> 目标：拿到这个仓库（或只有这篇笔记），能按顺序把 <span style="color:#d63384">RAG 后端 3 条接口、教学版与实战版、前端 1 个专页 + 学习站第 6 个模块</span> 重新实现一遍。
>
> 阅读顺序：第一、二节看「改了什么、为什么改」；第三节是目标架构；第四节照做后端；第五节理解教学版与实战版的边界；第六节照做前端；第七、八节是前端难点与验证清单。
>
> 配套学习文档：[18.RAG完整学习教程.md](./18.RAG完整学习教程.md)（RAG 全链路知识点 + 20 道面试题）。

---

## 一、结论先行：这次重构做了什么

| 维度 | 改之前（`app/api/llamaInde_Rag.py` 单文件） | 改之后 |
| --- | --- | --- |
| 文件结构 | 一个文件混着 SDK 导入、建索引、模型调用、证据转换、报告拼装 | <span style="color:#0b7285">`schemas` 契约 / `models` 领域 / `repositories` 语料 / `services` 编排 / `api` 路由 / `rag_app` 入口</span> 六层 |
| 能否运行 | import 即执行；<span style="color:#d63384">本机实测直接 `ModuleNotFoundError: No module named 'llama_index'`</span> | 不装 SDK、不联网、无密钥也能跑：`python -m app.api.llamaInde_Rag` |
| 成本 | 每次 import / 运行都真实调用模型 | 默认模板合成，离线零成本；接真实模型只需替换 `_synthesize()` |
| 契约 | 本文件自定义一份 `EvidenceRef`，与共享契约字段不一致 | 复用 `app/schemas/evidence.EvidenceRef`，只映射共享字段 |
| 权限 | 无：任何调用方都能检索全部资料 | 先按 `tenant:` / `role:` 标签裁剪，再打分；被裁数量写进响应体 |
| 风险等级 | 写死 `risk_level="medium"` | `decide_risk(证据数, 最高分)` 计算，阈值集中在 `models/rag.py` |
| 前端 | 无 | `/rag.html` 专页 + 学习站「RAG 检索」模块 |
| 可测试 | 只能 `print` 看结果 | 领域层是纯函数，可单测；`__main__` 自带三场景自检 |

<span style="color:#d63384">面试高频：为什么一定要把「检索」和「生成」分开？</span>

因为两者的失败模式完全不同：检索没召回，生成再强也只能编；生成了幻觉，换模型或改提示词就能缓解。混在一起时，线上一个「答案不对」的工单，你没法判断该调召回还是调模型。分层之后：召回看 `matched` / `score`，生成看 `answer` 与证据是否一致，排查路径一眼到底。

---

## 二、原文件的问题清单（11 条，先修再重构）

### 2.1 实测失败链路

```powershell
# 在 erp-study 目录
.\.venv\Scripts\python.exe -m app.api.llamaInde_Rag
```

```text
ModuleNotFoundError: No module named 'llama_index'
```

`requirements.txt` 里只有 fastapi / uvicorn / pytest / httpx / langgraph，没有 llama_index。
原文件第 2 行就是 `from llama_index.core import Document`，<span style="color:#d63384">所以这个文件在当前环境里连 import 都过不去</span>。

即使装上 SDK，后面还排着四类错误（按代码顺序推演，行号对照重构前的版本）：

```text
NameError: name 'load_text' is not defined            # L36，函数从未定义
AttributeError: 'dict' object has no attribute ...    # L29，metadata 是 dict，不是 node
TypeError: __init__() got an unexpected keyword ...   # L83，EvidenceRef 没有 source_uri
NameError: name 'MetricQueryPlan' is not defined      # L103，类体里实例化自己
```

### 2.2 完整问题表

| # | 位置 | 现象 | 后果 | 改法 |
| --- | --- | --- | --- | --- |
| 1 | L1–23 | 顶层建 `Document`、建索引、`query_engine.query()` | <span style="color:#d63384">import 即执行，装不上 SDK / 无密钥就整段崩</span> | 逻辑下沉到分层模块，模块顶层零副作用 |
| 2 | L29 | `source.node.metadata.get_content()` | `get_content()` 在 node 上，metadata 是纯 dict | 用 `chunk.text[:n]` 自己算摘要 |
| 3 | L36 | `load_text(...)` 未定义 | `NameError` | 语料放仓储层常量，不调用不存在的函数 |
| 4 | L42 vs L54 | metadata 写 `source_url`，`enrich_node_meta` 读 `source_uri` | <span style="color:#d63384">字段名不一致，运行到就 KeyError</span> | 统一为 `source_uri`，并在 `CorpusDoc` 里定成有类型的字段 |
| 5 | L73–90 | `EvidenceRef(... source_uri=...)`、`title`/`version` 硬取 | 共享契约没有这些字段 → `TypeError` 或 `KeyError` | RAG 扩展字段留在 `RagChunk`，转证据时只映射共享字段 |
| 6 | L61–70 | 本文件又定义一份 `EvidenceRef` | 两份契约字段不同，下游接不上 | 共享契约只留 `app/schemas/evidence.py` 一份 |
| 7 | L103–109 | `plan = MetricQueryPlan(...)` 写在类体里 | 类还没定义完就实例化 → `NameError` | 实例化放函数或 `__main__` |
| 8 | L103–109 | `tenant_id="hy-eqipment"` 硬编码，且拼错 equipment | 越权隐患 + 无法多租户 | 由路由层读请求头构造 `RetrievalScope` |
| 9 | L132–156 | 依赖 4 个未定义函数；docstring 说生成 `QueryEvidence`，实际传 `[]` | 注释与实现不符，读代码的人被误导 | 拆成 `build_scope / search / to_evidence / decide_risk` 四个真实函数 |
| 10 | L154–155 | `suggested_actions`、`risk_level="medium"` 写死 | 风险与证据无关，永远无法归因 | 由证据数与最高分计算，建议动作按风险档位映射 |
| 11 | 全文件 | 用 `print` 代替返回值；无空结果分支；无 `top_k` 上限；无权限裁剪 | 不能给前端用，也无法回归 | 返回 `RagAnswerOut`；空结果是正常返回；`top_k` 限制 1–5；先裁后算 |

<span style="color:#0b7285">共性：原作者在「写教学示例」。教学示例的写法是「一条直线跑到底」，而服务的写法是「每一步都能单独替换、单独测试」。</span>这次重构保留教学价值，但把每条直线切成可替换的段。

---

## 三、目标架构：六层，三条硬规则

```text
浏览器 /api/rag/*          web/rag.html、学习站「RAG 检索」模块
        │
        ▼
app/api/rag.py             HTTP：读 X-Rag-Tenant / X-Rag-Role，缺头 422
        │
        ├─→ app/services/rag_teaching_service.py    教学版：固定样例 + 四步拆解 + 概念 + 规则
        │
        ▼
app/services/rag_service.py          编排：检索 → 证据 → 风险 → 建议动作 → 组装回执
        │
        ├─→ app/models/rag.py                    领域：RetrievalScope / CorpusDoc / RagChunk / rank / decide_risk
        │        （纯函数，无 SDK、无 HTTP、无 IO）
        │
        ▼
app/repositories/rag_corpus_repository.py   数据：5 篇语料 + 权限裁剪 + 关键词召回
        │
        ▼
app/schemas/rag.py            契约：Literal + Pydantic + 复用 EvidenceRef（唯一来源）
```

三条硬规则，写代码时不能破：

1. <span style="color:#d63384">`schemas` / `models` / `services` 一行都不 import `llama_index`</span>；SDK 只允许出现在可选适配器里，且必须 `try/except ImportError` 降级。
2. <span style="color:#d63384">检索之前先做权限裁剪</span>：越权文档不参与打分，`skipped_by_permission` 如实上报。
3. <span style="color:#0b7285">「查不到资料」走正常返回（200 + `matched=0` + `risk_level=high`），只有输入不合法（缺身份头、`top_k` 越界、问题过短）才 422。</span>

---

## 四、后端实现路线（12 步，照做即可）

### 第 1 步：契约 `app/schemas/rag.py`

```python
RagRole = Literal["viewer", "buyer", "admin"]
RiskLevel = Literal["low", "medium", "high"]

class RagQuestionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")   # 多传字段直接 422
    question: str = Field(min_length=2, max_length=200)
    top_k: int = Field(default=3, ge=1, le=5)   # 上限写在契约里，业务层不再判
```

要点：

- <span style="color:#d63384">入参里没有 `tenant_id` / `role`</span>：身份属于传输层，放进 body 等于让调用方自报权限；
- `evidence: list[EvidenceRef]` 直接复用 `app/schemas/evidence.py`，不新造模型（问题 6 的修复）；
- `RagRetrievalOut` 把「命中几条、裁掉几篇、是否降级」一起返回，前端才能解释「为什么没查到」（问题 11 的修复）；
- 教学契约 `RagStep / RagConcept / RagRule / RagTeachingDemoOut` 也放这里，<span style="color:#0b7285">前端只认这一份字段</span>。

### 第 2 步：领域值对象 `app/models/rag.py` 第 1 段

```python
@dataclass(frozen=True, slots=True)
class RetrievalScope:
    tenant_id: str
    role: str

    @property
    def tenant_tag(self) -> str:
        return f"tenant:{self.tenant_id}"
```

不可变的三个理由：范围确定后不能被下游篡改；可以安全地在线程/协程间传递；日志里打印出来就能复现一次检索。

`CorpusDoc` 用有类型的字段替代 `Document(metadata={...})` 的 dict——<span style="color:#d63384">dict 的字段名拼错只在运行时暴露，dataclass 拼错在编辑器里就标红</span>。

### 第 3 步：切块与权限 `app/models/rag.py` 第 2 段

```python
def visible_to(self, scope: RetrievalScope) -> bool:
    if scope.tenant_tag not in self.permission_tags:
        return False
    role_tags = [tag for tag in self.permission_tags if tag.startswith("role:")]
    return not role_tags or scope.role_tag in role_tags
```

切块按「标点断句 → 装箱」而不是字符硬切：硬切会把「建议在本周内补货」切成「建议在本周内」，摘要读起来像 Bug。

### 第 4 步：打分与召回 `app/models/rag.py` 第 3 段

```python
def rank(question, chunks, top_k):
    terms = extract_terms(question)          # 中文取二元组：库存够吗 → 库存/存够/够吗
    scored = (chunk.with_score(score_chunk(terms, chunk)) for chunk in chunks)
    hits = [c for c in scored if c.score > 0]
    hits.sort(key=lambda c: (-c.score, c.chunk_id))   # 第二排序键保证顺序稳定
    return tuple(hits[:top_k])
```

<span style="color:#0b7285">第二排序键 `chunk_id` 不是洁癖：同分时如果顺序随哈希种子变化，回归测试和前端 diff 都会抖。</span>

### 第 5 步：风险规则 `app/models/rag.py` 第 4 段

```python
LOW_RISK_SCORE = 2.5      # Top1 ≥ 2.5：证据充分
MEDIUM_RISK_SCORE = 1.0   # 1.0 ~ 2.5：需人工复核
def decide_risk(evidence_count: int, top_score: float) -> RiskLevel:
    if evidence_count == 0:
        return "high"
    if top_score >= LOW_RISK_SCORE:
        return "low"
    return "medium" if top_score >= MEDIUM_RISK_SCORE else "high"
```

阈值属于业务规则，<span style="color:#d63384">集中一处</span>才能被评审、被测试、被解释（问题 10 的修复）。

### 第 6 步：语料仓储 `app/repositories/rag_corpus_repository.py`

五篇语料，与采购/证据模块的数据口径一致（库存 2 台 / 安全库存 10 台 / 合同单价 2850 USD）：

| doc_id | 版本 | 权限标签 | 用途 |
| --- | --- | --- | --- |
| `erp-inventory-MOTOR-42` | 2026.05.28 | tenant + buyer + admin | 正常命中 |
| `erp-contract-SUPPLIER-123` | v2026.04 | tenant + buyer | 正常命中 |
| `manual-HY-CNC-900` | v2026.04 | tenant + buyer + viewer | 只读账号也能查 |
| `erp-metric-price-diff` | 2026.05 | tenant + buyer | 多片段命中 |
| `erp-budget-Q3` | 2026.Q3 | tenant + admin | <span style="color:#d63384">只给 admin：演示越权裁剪</span> |

```python
def search(scope, question, top_k) -> tuple[tuple[RagChunk, ...], int]:
    visible = tuple(doc for doc in CORPUS if doc.visible_to(scope))
    skipped = len(CORPUS) - len(visible)
    chunks = tuple(chunk for doc in visible for chunk in doc.chunks())
    return rank(question, chunks, top_k), skipped
```

第二个返回值就是前端看到的 `skipped_by_permission`：<span style="color:#0b7285">0 条命中 + 裁掉 4 篇 = 权限问题；0 条命中 + 裁掉 0 篇 = 知识库真没有。</span>

### 第 7 步：编排 `app/services/rag_service.py`

```python
def answer(question, scope, top_k=3) -> RagAnswerOut:
    chunks, skipped = rag_corpus_repository.search(scope, question, top_k)
    evidence = [_to_evidence(chunk) for chunk in chunks]
    top_score = chunks[0].score if chunks else 0.0
    risk_level = decide_risk(len(evidence), top_score)
    ...
```

四个决定都不在这里：语料在仓储、规则在领域、结构在契约、身份在路由。`answer()` 里没有 `tenant` 的默认值——<span style="color:#d63384">「忘记传身份」应该在类型层面就报错，而不是悄悄用某个默认租户跑通</span>。

`_synthesize()` 是唯一与「生成」有关的地方，且刻意保守：只复述证据原文，不补充证据之外的事实。换成真实 LLM 只改这个函数。

### 第 8 步：教学版 `app/services/rag_teaching_service.py`

三组讲解数据 + 一次真实调用：

- `CONCEPTS` 六个概念（Document / 切块 / 召回 / 重排与 top_k / 引用 / 权限裁剪）；
- `RULES` 六条规则（输入契约 / 身份来源 / 先裁后算 / 空结果 / 证据可追溯 / 风险由证据算）；
- `demo()` 里 `_steps(result)` <span style="color:#d63384">把本次真实执行数字填进四步说明</span>（裁掉几篇、命中几条、Top1 多少分）。

<strong>教学版绝不能硬编码一段「答案文案」</strong>，否则前端改参数时会发现「教学版说 low，实战版说 high」，讲解立刻失去可信度。

### 第 9 步：路由 `app/api/rag.py`

```python
@router.post("/query", response_model=RagAnswerOut)
def query(
    payload: RagQuestionIn,
    tenant_id: Annotated[str, Header(alias="X-Rag-Tenant")],
    role: Annotated[RagRole, Header(alias="X-Rag-Role")],
):
    return rag_service.answer(payload.question, RetrievalScope(tenant_id, role), payload.top_k)
```

两个头都<span style="color:#d63384">不给默认值</span>。MCP 模块的 role 有默认值只是为了本地调试；RAG 返回的是证据原文，默认身份会把「忘传」变成「用错身份」。

### 第 10 步：独立入口 `app/rag_app.py`

```python
from app.api.rag import router as rag_router
from app.mcp_app import app

app.include_router(rag_router)
```

不改 `app/main.py`、不改 `app/mcp_app.py`：撤销 RAG 只需删掉这一个文件与它引用的六个模块。

### 第 11 步：原文件改薄壳 `app/api/llamaInde_Rag.py`

保留三种角色的自检（buyer / viewer / 未知物料），并在文件头写清「原来那段代码现在在哪一层」的对照表。所有可执行代码进 `if __name__ == "__main__":`，被 import 时零副作用。

### 第 12 步：自检

```powershell
.\.venv\Scripts\python.exe -m app.api.llamaInde_Rag
```

实测输出（节选）：

```text
── 采购员检索库存 ──
命中：3 条，被权限裁掉 1 篇
风险：low
定位 erp://inventory/MOTOR-42/2026-05-28#chunk_0000（score=6.0）

── 只读账号检索维修步骤 ──
命中：2 条，被权限裁掉 4 篇   ← 合同、库存、指标、预算全部被裁
风险：low

── 未知物料检索 ──
命中：0 条，被权限裁掉 1 篇
风险：high
```

---

## 五、教学版与实战版的边界

| 维度 | 教学版 `GET /rag/teaching-demo` | 实战版 `POST /rag/query` |
| --- | --- | --- |
| 方法 | GET，无入参 | POST，`question` + `top_k` |
| 身份 | 固定 `hy-equipment / buyer` | 请求头，前端可切 viewer / admin |
| 输出 | 四步 + 六个概念 + 六条规则 + 一次真实结果 + 语料清单 | 答案 + 证据 + 检索回执 |
| 业务路径 | 同一个 `rag_service.answer` | 同一个 `rag_service.answer` |
| 成本 | 零网络、零密钥 | 同左 |

**判断标准很简单：把教学版的固定问题拿到实战版跑一遍，结论必须完全一致。** 不一致就说明有人偷偷写了两套逻辑。

---

## 六、前端实现路线（8 步）

### 第 1 步：页面骨架 `web/rag.html`

照 `web/mcp.html` 的三行结构：`title` + `<div id="root">` + `<script type="module" src="/src/rag-main.tsx">`。

### 第 2 步：类型 `web/src/rag-types.ts`

与 `app/schemas/rag.py` 一一对应。风险等级、角色写成字面量联合：

```ts
export type RagRole = "viewer" | "buyer" | "admin";
export type RiskLevel = "low" | "medium" | "high";
```

<span style="color:#d63384">这样后端 `Literal` 加一档，前端 `Record<RiskLevel, string>` 立刻编译报错</span>——穷尽性检查是免费的契约测试。

### 第 3 步：请求层 `web/src/rag-api.ts`

```ts
export function askRag(question: string, topK: number, identity: RagIdentity) {
  return request<RagAnswer>("/rag/query", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Rag-Tenant": identity.tenantId,
      "X-Rag-Role": identity.role,
    },
    body: JSON.stringify({ question, top_k: topK }),
  });
}
```

三点注意：

- 身份头集中生成，避免某个请求漏带租户被 422 挡住；
- 只有 `!response.ok` 才抛错，<span style="color:#d63384">「查不到资料」是 200</span>；
- `formatDetail` 要把 `loc[0]`（`body` / `header`）去掉，否则错误提示是 `header.X-Rag-Role: Field required`，用户看不懂。

### 第 4 步：教学面板 `web/src/RagTeachingPanel.tsx`

`useEffect` 依赖只放 `reloadKey`，清理函数置 `cancelled`。渲染顺序与后端字段顺序一致：四步 → 概念 → 规则 → 真实结果 → 语料清单。

### 第 5 步：实战面板 `web/src/RagQueryPanel.tsx`

- 状态：`identity` / `question` / `topK` / `result` / `pending` / `error`；
- <span style="color:#d63384">切角色、改问题、点预设时都 `setResult(null)`</span>：身份与结论不匹配是最难查的「页面 bug」；
- 证据卡片 `key={evidence.evidence_id}`（就是 `chunk_id`）；
- 分数条只做可视化，宽度 = `score / 6`，<span style="color:#0b7285">不做归一化、不重排</span>。

### 第 6 步：样式 `web/src/rag-panel.css`

只加 `rag-` 前缀的新类 + `select` 的基础样式（`styles.css` 只给了 `input`）。不新增全局变量，不改 `styles.css` / `llm-panel.css` / `mcp-panel.css`。

### 第 7 步：入口 `web/src/rag-main.tsx`

三个区块：教学面板、实战面板、`RagNotes`（7 条前端难点与面试点，用 `RichText` 渲染 `**红字**` / `__青字__`）。

### 第 8 步：学习站菜单 `web/src/learn-content.ts` + `learn-main.tsx`

- `ModuleKey` 加 `"rag"`，`MODULES` 末尾追加一个模块（5 个学习小节 + 2 张表 + 1 段代码）；
- `learn-main.tsx` 的 `Demo` 增加分支：`<RagTeachingPanel /> + <RagQueryPanel />`；
- 首页标题从「五模块」改为「六模块」，并在页头加上 `/rag.html` 链接。

<span style="color:#0b7285">这里是唯一改动既有文件的场景：菜单本身就是「注册表」，新增模块必须登记。除此之外，RAG 的所有代码都是新文件。</span>

---

## 七、前端难点清单（也是面试常问）

1. **身份放请求头，不放 body。** 放进 body 等于让前端自报权限；后端两个头都没默认值，漏传是 422。
2. **HTTP 200 不等于「查到了」。** 三层判断：`response.ok` → `matched` → `risk_level`。
3. **effect 依赖与竞态。** 依赖只放决定请求的参数；清理函数里置 `cancelled`，否则快速切模块时旧响应覆盖新结论。
4. **换身份必须清结论。** 否则出现「身份 viewer、结论来自 buyer」的假象，界面每个字段看起来都正常。
5. **证据列表用 `chunk_id` 做 key。** 用下标时，结果条数一变，卡片状态会「粘」到新数据上。
6. **分数与 `top_k` 的边界。** 前端只渲染顺序，不重排、不归一化；排序与阈值都在后端。
7. **RAG 的数据泄露点在检索。** 正确顺序是「先裁后算」，权限判断放在生成之后等于已经泄露。

<span style="color:#d63384">面试高频：为什么 `skipped_by_permission` 要返回给前端？</span>

因为它把「查不到」拆成两种可行动的结论：裁掉多篇 → 找管理员要权限；裁掉 0 篇 → 补资料。不返回这个数字，前端只能统一提示「暂无结果」，用户的下一步动作全靠猜。

---

## 八、验证清单（含一个 PowerShell 的坑）

```powershell
# 1. 自检：不启服务、不联网
.\.venv\Scripts\python.exe -m app.api.llamaInde_Rag

# 2. 启动全站（主站 + LLM + MCP + RAG）
.\.venv\Scripts\python.exe -m uvicorn app.rag_app:app --reload --port 8000

# 3. 教学版
Invoke-RestMethod http://127.0.0.1:8000/rag/teaching-demo

# 4. 实战版：注意中文要转 UTF-8 字节
$body = [System.Text.Encoding]::UTF8.GetBytes('{"question":"motor-42 库存是否低于安全库存","top_k":3}')
Invoke-RestMethod http://127.0.0.1:8000/rag/query -Method Post `
  -ContentType "application/json; charset=utf-8" `
  -Headers @{ "X-Rag-Tenant" = "hy-equipment"; "X-Rag-Role" = "buyer" } -Body $body

# 5. 前端类型检查 + 构建
cd web; npm run build
```

> <span style="color:#0b7285">PowerShell 5 的坑：`-Body '{"question":"中文"}'` 会按默认编码发出，中文变成 `?`，召回分数从 6.0 掉到 2.0，风险从 `low` 变成 `medium`——你会以为自己写错了打分逻辑。发中文一律先 `[Text.Encoding]::UTF8.GetBytes(...)`。</span>

实测断言（三个分支都要对上）：

| 场景 | 期望 |
| --- | --- |
| buyer 问库存 | `matched=3`、`skipped_by_permission=1`、`risk_level=low`、Top1 `score=6.0` |
| viewer 问预算 | `matched=0`、`skipped_by_permission=4`、`risk_level=high` |
| 缺 `X-Rag-Role` | 422（不是 404，也不是空结果） |
| `top_k=9` | 422（契约上限 5） |
| 未知物料 | 200 + `matched=0` + `risk_level=high` |

---

## 九、自测三问（能答上来就算复现成功）

1. 把 `app/repositories/rag_corpus_repository.py` 换成真实的向量库检索，哪些文件要改？——只改仓储里 `search()` 的实现，`RagChunk` 的字段形状不变，`services` / `api` / 前端一行不动。
2. 为什么 `RagChunk` 和 `EvidenceRef` 要分成两个模型？——`RagChunk` 是检索内部对象（含 `score`、`text`、权限标签），`EvidenceRef` 是跨系统证据契约（字段更少、更稳定）。混成一个，检索细节就会漏进审批系统。
3. 教学版如果直接返回一段写死的答案，会有什么后果？——前端在实战版改参数时会发现两边结论不一致；更糟的是，规则改了以后教学版不会跟着变，文档开始骗人。
