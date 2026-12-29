---
name: llamaindex-rag-delivery
description: Refactor llamaInde_Rag.py into layered RAG and ship teaching and production versions, notes, learning doc, React page. Use for llamaInde_Rag optimization, RAG notes or RAG frontend work. Do not use for generic RAG questions.
---

# RAG 交付：llamaInde_Rag 优化 + 教学体系

一次任务交付五件产物，缺一件都算没做完。所有路径相对仓库根 `erp-study/`。

| # | 产物 | 落点 |
| --- | --- | --- |
| 1 | 分层后端（教学 + 实战共用一套领域逻辑） | `app/schemas/rag.py`、`app/models/rag.py`、`app/repositories/rag_corpus_repository.py`、`app/services/rag_service.py`、`app/services/rag_teaching_service.py`、`app/api/rag.py`、`app/rag_app.py` |
| 2 | 原文件改写为薄壳自检入口 | `app/api/llamaInde_Rag.py` |
| 3 | 过程笔记（前端照做可复现） | `note/17.RAG分层重构与教学实战实现.md` |
| 4 | 学习文档（含面试题） | `note/18.RAG完整学习教程.md` |
| 5 | 前端独立页面 + 难点标注 | `web/rag.html`、`web/src/rag-main.tsx`、`rag-api.ts`、`rag-types.ts`、`RagTeachingPanel.tsx`、`RagQueryPanel.tsx`、`rag-panel.css` |

同源规则：契约只在 `app/schemas/rag.py` 定义一次 → `web/src/rag-types.ts` 手写对齐 → 笔记里的表格抄同一份字段 → 教学版与实战版调用同一个 `rag_service` 函数 → README 索引、页面互链、笔记互链三处都要指到对方。任何一处字段改名，五处一起改。

## 一、改之前先跑基线

```powershell
# 在 erp-study 目录；用绝对路径解释器，不依赖是否激活
.\.venv\Scripts\python.exe -m app.api.llamaInde_Rag
```

预期会失败（`NameError: load_text` 或 `ModuleNotFoundError: llama_index`）。这不是环境问题，是原文件把「装 SDK、建索引、真实调用模型」写在模块顶层。确认失败现象后再动手，笔记里的「问题清单」要写实测报错，不要猜。

`requirements.txt` 里没有 `llama_index`，所以新实现默认离线：本地语料 + 关键词打分 + 模板合成。可选适配器才允许 import `llama_index`，且必须 `try/except ImportError` 降级。

## 二、原文件 11 处缺陷（逐条在笔记里给行号）

| # | 位置 | 现象 | 改法 |
| --- | --- | --- | --- |
| 1 | 1–23 | 顶层 `Document` / `VectorStoreIndex` / `query` 在 import 时执行，且真实调用模型 | 逻辑进分层模块，顶层零副作用 |
| 2 | 29 | `source.node.metadata.get_content()` | `get_content()` 在 node 上，metadata 是 dict |
| 3 | 36 | `load_text(...)` 未定义 | 语料放仓储层常量/文件，不调用未定义函数 |
| 4 | 42 vs 54 | metadata 写 `source_url`，`enrich_node_meta` 读 `source_uri` | 字段名统一为 `source_uri`，并在契约里固定 |
| 5 | 73–90 | `EvidenceRef(source_uri=...)` 但 dataclass 无该字段；`title`/`version` 靠 `meta[...]` 硬取 | 用 `RagChunk` 承载 title/version/source_uri，转 `EvidenceRef` 时只映射共享字段 |
| 6 | 61–70 | 本地又定义一份 `EvidenceRef`，和 `app/schemas/evidence.py` 重复且字段更多 | 共享契约只留一份，RAG 扩展字段放自己的模型 |
| 7 | 103–109 | `plan = MetricQueryPlan(...)` 写在 class body 里，类尚未定义 → `NameError` | 实例化放函数或 `__main__` |
| 8 | 103–109 | `tenant_id="hy-eqipment"` 硬编码（同时拼错了 equipment） | 由调用方传入 `RetrievalScope` |
| 9 | 132–156 | 依赖 4 个未定义函数；docstring 说生成 `QueryEvidence`，实际 `query_evidence=[]` | 拆成 `build_scope / search / to_evidence / decide_risk` 四个真实函数 |
| 10 | 154–155 | `suggested_actions`、`risk_level="medium"` 写死 | 由证据数量与最高分算风险，建议动作来自命中语料 |
| 11 | 全文件 | `print` 代替返回、无空结果分支、无 `top_k` 上限、无权限裁剪 | 返回结构化对象；空结果走正常业务返回；`top_k` 设上限；检索前先按 `permission_tags` 裁剪 |

## 三、目标分层与三条硬规则

```text
web/rag.html → /api/rag/*      （Vite 代理 → 127.0.0.1:8000）
        ↓
app/api/rag.py                 HTTP：读身份头、映射 422/404
        ↓
app/services/rag_service.py    编排：检索 → 证据 → 风险 → 建议 → 审计
app/services/rag_teaching_service.py   教学：固定样例 + 四步拆解
        ↓
app/models/rag.py              领域：RetrievalScope / RagChunk / decide_risk（纯函数）
        ↓
app/repositories/rag_corpus_repository.py    语料 + 权限裁剪 + 关键词打分
        ↓
app/schemas/rag.py             契约：Literal + Pydantic（唯一来源）
```

1. `schemas`、`models`、`services` 不 import `llama_index`，也不读环境变量；SDK 只出现在可选适配器里。
2. 结论（没有命中、风险高）走正常返回 200，只有输入不合法（缺身份头、`top_k` 越界、多传字段）才 422。
3. 检索顺序固定为「先按 `permission_tags` 裁剪，再打分」，证据必须带 `doc_id + chunk_id + version`，能追到原文。

## 四、后端实现路线

1. `app/schemas/rag.py`：`RagRole = Literal["viewer", "buyer", "admin"]`、`RiskLevel = Literal["low", "medium", "high"]`；`RagQuestionIn`（`model_config = ConfigDict(extra="forbid")`，`question` 2–200 字，`top_k` 默认 3、`ge=1 le=5`）；`RagChunkOut`（`chunk_id / doc_id / title / version / source_uri / summary / score`）；`RagAnswerOut`（`answer / risk_level / suggested_actions / evidence / retrieval / degraded`）；`RagTeachingDemoOut`（`steps / concepts / rules / sample`）。`evidence` 复用 `app/schemas/evidence.EvidenceRef`，不要新造同名类。
2. `app/models/rag.py`：`@dataclass(frozen=True, slots=True)` 定义 `RetrievalScope(tenant_id, role)`、`RagChunk(...)`、`RagEvidencePack`；派生值用 `@property`（例如 `high_risk = len(evidence) == 0`），不落库。`decide_risk(evidence_count, top_score)` 是纯函数，写死阈值并在笔记里说明取值理由。
3. `app/repositories/rag_corpus_repository.py`：4 篇语料（库存、合同、维修手册、价格差异），每篇带 `doc_id / title / version / source_uri / permission_tags / text`；`search(scope, question, top_k)` 先滤 `permission_tags`（`tenant:xxx`、`role:yyy`），再按关键词命中数 + 标题命中加权排序，返回带 `score` 的 `list[RagChunk]`。
4. `app/services/rag_service.py`：`answer(question, scope)` 串起编排；空结果返回 `answer="未检索到可引用证据"`、`risk_level="high"`、`suggested_actions=["补充资料后再评估"]`，不抛 500。
5. `app/services/rag_teaching_service.py`：固定 question（`motor-42 是否低于安全库存`），返回四步拆解（Document → 节点/切块 → 证据 → 段落）、概念表、规则表，最后附一次真实 `rag_service.answer` 的结果，保证「教学版不是假数据」。
6. `app/api/rag.py`：`GET /rag/teaching-demo`、`GET /rag/corpus`、`POST /rag/query`；身份走请求头 `X-Rag-Tenant`、`X-Rag-Role`（照 MCP 的 `X-Mcp-*` 惯例），缺头直接 422。
7. `app/rag_app.py`：`from app.mcp_app import app` 后再 `app.include_router(rag_router)`，并遍历补挂 llm/mcp 路由前先确认没有重复挂载。__禁止改 `app/main.py` 和 `app/mcp_app.py`__。
8. `app/api/llamaInde_Rag.py`：改薄壳——文件头写清「原单文件脚本已拆到 schemas/models/services」，正文只留 `if __name__ == "__main__":` 的自检（打印语料、跑一次 `answer`、断言证据非空），被 import 时零副作用。
9. 可选 `app/repositories/llama_index_adapter.py`：装了 `llama_index` 才把语料转 `Document`/`Node`，实现同一检索接口；`ImportError` 时返回降级标记 `degraded=True`。
10. 自检与联调：先 `python -m app.api.llamaInde_Rag`，再 `uvicorn app.rag_app:app`，最后打三个接口。

## 五、教学版与实战版边界

| 维度 | 教学版 `/rag/teaching-demo` | 实战版 `/rag/query` |
| --- | --- | --- |
| 方法 | GET，无入参 | POST，`question` + `top_k` |
| 问题来源 | 固定样例 | 前端输入 |
| 输出 | 四步拆解 + 概念表 + 规则表 + 一次真实结果 | 回答 + 证据 + 建议动作 + 风险 |
| 成本 | 零网络、零密钥 | 同左（默认离线） |
| 共用 | `rag_service.answer` 与仓储、模型层完全同一份 | 同左 |

__不要把教学版做成硬编码字符串__：页面上的样例结论必须来自真实调用，否则前端调参数时两边结论会对不上。

## 六、契约与前端类型对齐

| 字段 | 后端 | `rag-types.ts` |
| --- | --- | --- |
| `risk_level` | `Literal["low","medium","high"]` | `"low" \| "medium" \| "high"` |
| `top_k` | `int`，1–5 | `number` |
| `evidence[].source_type` | `Literal[...]`（复用 evidence 契约） | 字面量联合，用于文案映射 |
| `retrieval.chunks[].score` | `float` | `number` |
| `degraded` | `bool` | `boolean` |

金额类字段若出现，用 `Decimal` + `model_dump(mode="json")` 转字符串，前端原样展示。

## 七、前端路线

1. `web/rag.html`：照 `mcp.html` 的三行结构，`title="RAG 检索：教学版与实战版"`，`<script type="module" src="/src/rag-main.tsx">`。
2. `web/src/rag-types.ts`：抄第六节表格，风险等级写成字面量联合。
3. `web/src/rag-api.ts`：`fetch("/api/rag/query")` 必须带 `Content-Type` 与两个身份头；先判 `response.ok`（网络/状态码），再判业务字段；`detail` 数组要拼成可读文案。
4. `RagTeachingPanel.tsx`：挂载即 GET，`useEffect` 清理函数里 `cancelled = true`，避免快速切页后旧响应覆盖。
5. `RagQueryPanel.tsx`：受控输入 + 单一 `pending` 状态；提交后同时展示回答、风险徽章、证据列表（`key` 用 `chunk_id`）、`degraded` 提示。
6. 页面底部内联 `RagNotes`（`NOTES` 数组 + `RichText`）：`**红字**` = 重点/面试高频，`__青字__` = 难点/易错。
7. `rag-panel.css` 写证据卡片与分数条，其余类名复用 `styles.css` / `learn.css` / `llm-panel.css`，不新增全局变量。

前端固定要讲的 6 条难点：

1. `useEffect` 依赖与竞态：只放 `question`/`reloadKey` 这类真正决定请求的值。
2. 两层 `ok` 判断：HTTP 200 只代表请求到了，检索为空也是 200。
3. 身份头不能放在 body 里，否则前端就能自报权限。
4. `risk_level` 用字面量联合渲染，新增档位时 `Record<RiskLevel, string>` 会编译报错。
5. 证据列表用 `chunk_id` 做 key，别用数组下标，否则追加结果时组件状态错位。
6. 分数是后端打分，前端不做归一化，也不按分数重排（排序规则属于后端）。

## 八、两份笔记的骨架

`17.RAG分层重构与教学实战实现.md`（面向前端复现）：结论先行对比表 → 原文件 11 处缺陷（带行号与实测报错）→ 目标架构图 + 三条约规 → 后端 10 步 → 教学/实战差异表 → 前端 7 步 → React 难点 6 条 → 自测三问。

`18.RAG完整学习教程.md`（面向概念与面试）：RAG 与微调/长上下文的取舍 → 切块策略与重叠 → 向量检索 vs 关键词 vs 混合 → 重排与 top_k 选择 → 引用与可追溯 → 租户/角色权限 → 幻觉与拒答 → 评估指标（recall@k、MRR、faithfulness）→ 20 道面试题 → 常见误区。

高亮约定：md 笔记用 `<span style="color:#d63384">` 标重点/面试高频、`<span style="color:#0b7285">` 标难点/易错；前端内联笔记用 `**` / `__`。

同步更新 `README.md` 的笔记索引与接口表，并在 `web/index.html` 或首页菜单加 `/rag.html` 链接（新增链接即可，不改既有条目）。

## 九、验收

```powershell
.\.venv\Scripts\python.exe -m app.api.llamaInde_Rag          # 自检：打印语料 + 一次回答，无报错
.\.venv\Scripts\python.exe -m uvicorn app.rag_app:app --reload --port 8000
Invoke-RestMethod http://127.0.0.1:8000/rag/teaching-demo
Invoke-RestMethod http://127.0.0.1:8000/rag/query -Method Post -ContentType "application/json" `
  -Headers @{ "X-Rag-Tenant" = "hy-equipment"; "X-Rag-Role" = "buyer" } `
  -Body '{"question":"motor-42 库存够吗","top_k":3}'
cd web; npm run build                                        # tsc --noEmit 必须过
```

- 浏览 `/rag.html`：教学版四步、实战版三种结局（有证据 / 无权限 / 空结果）都能出现。
- 缺 `X-Rag-Role` 返回 422；`viewer` 角色检索不到 `role:buyer` 语料，且页面给出提示而不是空白。
- 笔记里的字段名、路由、命令与实际代码逐字一致；五件产物互相链接可达。

## 十、不要做

- 不要为 RAG 另建一套假语料或假结论，与采购、证据模块的数据口径必须一致。
- 不要把 `llama_index` 写进 `requirements.txt` 当必装依赖，学习环境必须能离线跑。
- 不要修改 `app/main.py`、`app/mcp_app.py`、`web/src/App.tsx`、`web/src/mcp-main.tsx`。
- 不要在顶层写 `print`、`run()`、`query()` 之类的可执行语句。
- 不要用裸 `str` 表达风险等级、角色、工具名一类的固定取值。
