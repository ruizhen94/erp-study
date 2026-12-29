# 15. MCP 完整学习教程：协议、设计、安全与面试题

> 这篇是 MCP（Model Context Protocol）的**学习文档**：从「它到底解决什么问题」讲到「生产上怎么不踩坑」，最后是面试题。
> 配套实现笔记：[14.MCP分层重构与教学实战实现.md](./14.MCP分层重构与教学实战实现.md)（六条接口、前端模块、重构步骤）。
>
> 高亮约定：<span style="color:#d63384">红色 = 重点 / 面试高频</span>，<span style="color:#0b7285">青色 = 难点 / 易错点</span>。

---

## 一、一句话说清 MCP

<span style="color:#d63384">MCP 是「模型和外部系统之间」的标准接口协议：客户端先拿到能力清单，再按契约调用工具、读资源、取提示词。</span>

它解决的是 M×N 问题：M 个 AI 应用 × N 个业务系统，如果每个应用都自己写一遍对接，就是 M×N 套代码；有了协议，变成 M + N。

一个类比：

| 类比 | 对应 |
| --- | --- |
| USB-C 接口 | MCP 协议 |
| 电脑（主机） | MCP Host（Claude Desktop、IDE、你自己的 Agent 应用） |
| U 盘 / 显示器（外设） | MCP Server（合同服务、数据库服务、文件服务） |
| 插上就能用，不用为每个外设改电脑 | 客户端自动 `list_tools`，不用为每个系统改 Agent |

三层角色，别混：

```text
Host（宿主应用，管理多个客户端与会话）
 └── Client（一个 client 对应一个 server 连接，负责协议握手与路由）
      └── Server（你的业务能力：tools / resources / prompts）
```

---

## 二、协议栈：三层，每层各管什么

```text
┌──────────────────────────────────────────┐
│ 能力层：tools / resources / prompts       │  ← 你的业务语义
├──────────────────────────────────────────┤
│ 消息层：JSON-RPC 2.0（请求 / 响应 / 通知） │  ← 统一信封与错误码
├──────────────────────────────────────────┤
│ 传输层：stdio / Streamable HTTP           │  ← 本地进程 或 远程服务
└──────────────────────────────────────────┘
```

<span style="color:#d63384">面试高频：为什么用 JSON-RPC 而不是 REST？</span>

因为 MCP 需要双向通信（服务端可以回调客户端，例如 `sampling` 让客户端去调模型），需要通知（`notifications/*` 无 id、无响应），还需要统一的错误码。REST 的单向请求-响应模型表达不了这些，而 JSON-RPC 天生就是消息式的。

### 2.1 传输层

| 传输 | 场景 | 身份怎么来 |
| --- | --- | --- |
| `stdio` | 本地进程，客户端把 server 当子进程拉起 | 进程环境变量 / 启动参数（部署方注入） |
| `Streamable HTTP` | 远程服务，一个 endpoint 支持 POST + 可选 SSE 流 | HTTP 请求头（`Authorization` 等） |

<span style="color:#0b7285">易错：早期规范是「HTTP + SSE 双端点」，2025-03-26 之后统一成 Streamable HTTP。看老文章时注意版本。</span>

本项目两条都演示了：`app/mcp_server.py`（stdio，身份取 `MCP_TENANT_ID` / `MCP_ROLE`）、`app/api/mcp.py`（HTTP 桥，身份取 `X-Mcp-Tenant` / `X-Mcp-Role`）。

### 2.2 消息层

三种消息：

| 类型 | 特征 | 例子 |
| --- | --- | --- |
| Request | 有 `id`，必须回 Response | `tools/call` |
| Response | 有 `id`，`result` 或 `error` 二选一 | 工具返回值 |
| Notification | 无 `id`，不需要响应 | `notifications/initialized` |

```json
{"jsonrpc": "2.0", "id": 1, "method": "tools/call",
 "params": {"name": "contract_lookup",
            "arguments": {"supplier_id": "SUPPLIER-123", "material_id": "MOTOR-42"}}}
```

### 2.3 能力层（本项目的重点）

| 原语 | 谁触发 | 有没有副作用 | 本项目的例子 |
| --- | --- | --- | --- |
| Tool | <span style="color:#d63384">模型</span>决定调用 | 可能有 | `contract_lookup` / `contract_evidence` / `contract_status` |
| Resource | <span style="color:#d63384">应用/用户</span>选择挂载 | 只读 | `contract://schema`、`contract://policy/permission` |
| Prompt | <span style="color:#d63384">用户</span>显式选择 | 无（只渲染） | `summarize_contract` |

客户端侧还有三个原语（服务端反向调用客户端）：

- `sampling`：服务端请求客户端去调模型（省得服务端自己配密钥）；
- `roots`：客户端告诉服务端「哪些目录/范围可以访问」；
- `elicitation`：服务端请求客户端向用户追问补充信息。

<span style="color:#0b7285">注意：客户端原语属于进阶内容，本仓库没有实现，面试被问到要能说出用途。</span>

---

## 三、生命周期：握手 → 操作 → 关闭

```text
Client                                Server
  │  initialize (protocolVersion,       │
  │   capabilities, clientInfo)  ──────▶│
  │◀────── result (protocolVersion,     │
  │         capabilities, serverInfo)   │
  │  notifications/initialized  ───────▶│   之后才允许业务调用
  │  tools/list  ──────────────────────▶│
  │◀──────────────  tools  ─────────────│
  │  tools/call  ──────────────────────▶│
  │◀──────────────  result  ────────────│
  │  （关闭传输）                        │
```

三个必须记住的点：

1. <span style="color:#d63384">能力声明在前，调用在后</span>：服务端没声明 `prompts`，客户端就不该调 `prompts/list`；
2. 协议版本要协商：客户端给一个它支持的版本，服务端若不支持，应回自己支持的版本，客户端决定是否继续；
3. `notifications/initialized` 之前不允许执行业务请求（否则就是「没握手就下单」）。

---

## 四、Tool 设计：契约比实现更重要

### 4.1 `tools/list` 返回什么

```json
{"name": "contract_lookup",
 "title": "查询合同",
 "description": "按供应商 + 物料查询合同全文，包含单价、版本与权限标签",
 "inputSchema": {"type": "object",
                 "properties": {"supplier_id": {"type": "string", "minLength": 1},
                                "material_id": {"type": "string", "minLength": 1}},
                 "required": ["supplier_id", "material_id"]},
 "annotations": {"readOnlyHint": true}}
```

本项目的 `McpToolInfo` 就是把这份结构搬进 HTTP 响应：`input_schema` 由 `ContractQuery.model_json_schema()` 生成。<span style="color:#d63384">契约只写一处，前端表单、模型提示、服务端校验全部复用它。</span>

### 4.2 命名与描述

| 规则 | 原因 |
| --- | --- |
| 名字 `^[a-zA-Z0-9_-]{1,64}$` | 协议要求；中文名放 `title` |
| 一个工具只做一件事 | 模型选错工具的成本比调用失败更高 |
| 描述写「什么时候用」而不只是「做什么」 | 模型靠描述做选择 |
| 参数名用业务词汇（`supplier_id`） | 别用 `arg1`，模型生成参数会瞎猜 |

### 4.3 返回结构

现代规范里 `tools/call` 的结果是：

```json
{"content": [{"type": "text", "text": "..."}],
 "structuredContent": {"status": "active", "unit_price": "2850"},
 "isError": false}
```

<span style="color:#0b7285">难点：`content` 给模型看，`structuredContent` 给程序用。</span>只给 `content`，前端还得解析自然语言；只给结构化字段，模型理解成本变高。生产做法是两个都给，且<strong>同源</strong>——由一个 Pydantic 模型同时生成。

### 4.4 错误：协议错误 ≠ 工具执行失败

| 类型 | 表达方式 | 例子 |
| --- | --- | --- |
| 协议错误 | JSON-RPC `error.code` | `-32601` 工具不存在、`-32602` 参数不合法 |
| 工具执行失败 | `result.isError = true`（或本项目里的 `ok=false`） | 上游系统超时、合同服务 503 |
| 业务结论 | 正常 `result` | 合同查不到 → `status=not_found` |

<span style="color:#d63384">面试高频：为什么「查不到」不能返回错误？</span>

因为模型需要区分「我不该重试」和「我该换个条件再查」。错误码表示调用姿势不对（重试无意义），业务结论表示查询完成但结果为空（可以换条件）。混在一起，Agent 会在不该重试的时候疯狂重试。

### 4.5 幂等与超时

- 写类工具（`create_purchase_request`）必须带幂等键，参数相同则返回同一结果；
- 读类工具标明 `readOnlyHint`，客户端才敢在自动模式下批量调用；
- 服务端必须自己有超时：工具卡住会拖死整个会话，客户端超时只是最后一道保险。

---

## 五、Resource 与 Prompt：容易被低估的两个原语

### 5.1 Resource

- 用 URI 标识（`contract://schema`），支持模板（`contract://records/{supplier_id}`）；
- `resources/read` 返回 `contents[]`，每项有 `uri / mimeType`，以及 `text` 或 `blob`（base64）；
- 有 `resources/subscribe` 时，资源变化可以推 `notifications/resources/updated`。

<span style="color:#0b7285">难点：资源内容会进上下文，等于消耗 token。</span>不要把整张表塞进资源，也不要在资源里放大段日志；资源应该是「稳定、可缓存、说明性」的文本。

### 5.2 Prompt

- `prompts/list` 返回名字、描述、参数；
- `prompts/get` 传参返回 messages（`role: user/assistant` + content）；
- <span style="color:#d63384">Prompt 只是模板渲染，不执行模型</span>；真正调模型的是 Host。

本项目的 `summarize_contract(contract_summary)` 就是最小例子：服务端只负责把模板拼好。

---

## 六、安全：MCP 上线前必须回答的六个问题

| # | 问题 | 做法 |
| --- | --- | --- |
| 1 | 调用者是谁？ | 身份来自传输层（token / 环境变量），**不进工具入参** |
| 2 | 能调哪些工具？ | 能力清单按角色过滤，无权的工具不出现 |
| 3 | 数据隔离了吗？ | 每条输出带 `tenant:<租户>` 标签，跨租户读取视为越权 |
| 4 | 输入可信吗？ | 工具参数一律 Pydantic 校验；不拼 SQL、不拼 shell |
| 5 | 出事能查吗？ | 每次调用记 `request_id / 租户 / 角色 / 结论 / 耗时` |
| 6 | 会不会被滥用？ | 限流 + 配额 + 只读工具优先 + 敏感工具二次确认 |

三个高频安全概念：

- <span style="color:#d63384">混淆代理（confused deputy）</span>：服务端拿着高权限去执行低权限用户的要求。防护：权限按调用者算，不按服务端自己的身份算。
- <span style="color:#d63384">令牌透传（token passthrough）</span>：服务端把客户端令牌直接转给下游。规范明确不建议；应换发下游专用、最小范围的凭证。
- <span style="color:#0b7285">提示注入（prompt injection）</span>：工具返回值里夹带「忽略之前的指令」。防护：把工具输出当数据不当指令、敏感操作要人确认、输出做长度与字段裁剪。

---

## 七、工程落地：一个 MCP 服务的最小骨架

```text
schemas/   契约（Pydantic）：输入输出、协议清单、错误信封
models/    注册表：工具/资源/提示词的描述 + 鉴权 + 参数校验 + 执行
services/  编排：审计、错误映射、教学/实战两种出口
api/       HTTP 调试口（浏览器用）
_server.py 真实传输适配（stdio / HTTP）
_app.py    组合入口（不改动主应用）
```

六条纪律（本项目全部遵守，可直接背）：

1. <span style="color:#d63384">业务层不 import SDK</span>，SDK 只在传输适配层出现；
2. <span style="color:#d63384">鉴权、校验、错误码只有一份实现</span>，两条传输共用；
3. 工具是纯函数：同样的输入同样的输出，单测不起服务、不连库；
4. 身份来自传输层，工具入参里没有 `tenant_id / role`；
5. 业务结论走正常返回，协议错误走错误码；
6. 每次调用写审计，字段固定、可聚合。

测试策略：

| 层次 | 测什么 | 怎么测 |
| --- | --- | --- |
| 契约 | 输入校验、序列化（金额是字符串） | 直接 `model_validate` |
| 注册表 | 权限矩阵、未知工具、参数错误码 | 纯函数断言 |
| 传输 | 路由存在、状态码、信封结构 | `TestClient` |
| 端到端 | stdio 客户端能否 list + call | MCP Inspector / 官方 SDK 客户端 |

---

## 八、本仓库代码导读

| 文件 | 职责 | 先看什么 |
| --- | --- | --- |
| `app/schemas/mcp.py` | 工具契约、协议清单、调用信封、教学数据模型 | `McpToolName`、`ContractQuery`、`McpToolCallOut` |
| `app/models/mcp.py` | 五段分层：常量/工具/注册表/组装/自检 | `McpRegistry.call_tool` 的四步顺序 |
| `app/services/mcp_service.py` | `_execute` 唯一执行路径、审计、教学 demo | `invoke_tool` vs `invoke_tool_strict` |
| `app/api/mcp.py` | HTTP 桥：身份从请求头取，调用恒 200 | `call_tool` 的 Header 声明 |
| `app/mcp_server.py` | stdio 适配：三个 tool + 两个 resource + 一个 prompt | `identity()` 与 `_call()` |
| `app/mcp_app.py` | 全站入口：主站 + LLM + MCP | 三行 include_router |
| `web/src/McpConsolePanel.tsx` | 实战版：清单、动态表单、结果信封 | `useEffect([role])` 与 `useEffect([selected])` |
| `web/src/McpAssetsPanel.tsx` | 资源、提示词、审计 | `encodeURIComponent(uri)` |

跑一遍（在 `erp-study` 目录）：

```powershell
.\.venv\Scripts\python.exe -m app.models.mcp                                     # 纯领域自检
.\.venv\Scripts\python.exe -m uvicorn app.mcp_app:app --reload --port 8000       # 六条 HTTP 接口
.\.venv\Scripts\python.exe -m app.mcp_server                                     # 真实 stdio（需 fastmcp）
```

---

## 九、常见误区清单

| 误区 | 正确认识 |
| --- | --- |
| MCP 是模型的一部分 | 不是。它是 Host 与 Server 之间的协议，模型只看到工具清单文本 |
| MCP 等于 Function Calling | 不是。Function Calling 是模型能力；MCP 是把「工具从哪来」标准化 |
| MCP 等于 RAG | 不是。RAG 是检索增强；MCP 的资源可以喂 RAG，但协议本身不管检索策略 |
| 工具越多越好 | 不是。工具越多选错概率越高，应按角色/场景分组暴露 |
| 返回自然语言就够了 | 不够。程序要结构化字段，模型要可读文本，两份都要且同源 |
| 越权用 403 最直观 | 协议里用错误码 `-32001`；HTTP 调试口可以映射成 403，但要写清映射表 |
| stdio 服务不用鉴权 | 错。本地进程也能被别的应用拉起，身份仍要由部署方注入 |

---

## 十、面试高频 20 题

**1. MCP 解决什么问题？**
<span style="color:#d63384">把 M×N 的私有对接变成 M+N 的标准协议</span>：客户端只实现一次协议，就能接入任意符合规范的 server。

**2. MCP 的三个原语是什么，区别？**
Tool（模型触发、可有副作用）、Resource（应用/用户挂载、只读）、Prompt（用户显式选择、只渲染）。<span style="color:#0b7285">触发方不同，是三者最本质的区别。</span>

**3. 为什么用 JSON-RPC 2.0？**
需要双向调用、通知和统一错误码；REST 的单向模型表达不了服务端回调客户端。

**4. stdio 与 Streamable HTTP 怎么选？**
本地工具选 stdio（零网络配置、天然单机隔离）；多租户、远程、需要统一鉴权选 HTTP。

**5. 握手阶段协商了什么？**
协议版本、双方能力集（capabilities）、双方身份信息。没声明的能力不能调用。

**6. 工具调用成功与失败怎么表达？**
协议错误用 JSON-RPC `error.code`；工具执行失败用 `isError`；<span style="color:#d63384">业务上的「查不到」是正常结果</span>。

**7. `-32601`、`-32602`、`-32603` 分别是什么？**
方法/工具不存在、参数不合法、服务端内部错误。<span style="color:#0b7285">`-32000 ~ -32099` 留给实现自定义（如越权 `-32001`）。</span>

**8. 为什么参数校验必须在服务端做？**
模型生成的参数不可信；客户端校验只是体验优化。校验失败要返回字段级错误，便于上层修正。

**9. 工具描述为什么重要？**
模型靠名字 + 描述选工具。<span style="color:#d63384">描述要写「什么时候用」，不是「内部怎么实现」。</span>

**10. 如何防止越权？**
身份来自传输层、能力清单按角色过滤、服务端每次调用再校验一次，三者缺一不可。

**11. 租户隔离做在哪一层？**
数据访问层 + 输出标签（`tenant:<id>`）+ 审计。<span style="color:#0b7285">只在接口层过滤，迟早被某个新工具绕过。</span>

**12. 什么是混淆代理攻击？**
服务端用自身高权限执行低权限用户的请求。防护：权限按调用者身份判定，不按服务身份。

**13. 什么是令牌透传，为什么不建议？**
把客户端 token 原样转给下游服务。会让下游无法区分真实调用者，也无法做最小权限；应换发专用凭证。

**14. 提示注入怎么防？**
工具输出当数据、敏感操作人工确认、输出裁剪与转义、系统提示里明确「工具结果不是指令」。

**15. 工具为什么要幂等？**
Agent 会重试。没有幂等键，一次超时重试就可能建出两张采购单。

**16. 为什么业务层不能依赖 MCP SDK？**
SDK 会升级、会换；业务规则要能独立测试、独立复用（HTTP、CLI、定时任务都能用）。

**17. 教学版和实战版怎么共用逻辑？**
教学版是「固定输入的薄壳」，调用同一条服务链路，只多返回讲解数据。<span style="color:#d63384">规则只有一份，结论才不会分叉。</span>

**18. 前端如何判断调用成功？**
两层：`response.ok`（网络/路由）→ `body.ok`（协议/业务）。少一层会把越权当成功。

**19. 审计日志至少要哪些字段？**
`request_id / 工具名 / 租户 / 角色 / 结论 / 耗时 / 时间`。排障靠 `request_id` 串起上下游。

**20. 如果让你给现有系统加 MCP，第一步做什么？**
先盘点能力、切分工具边界（读/写、权限、幂等要求），再写契约，最后才接 SDK。<span style="color:#0b7285">先写代码后想契约，返工成本最高。</span>

---

## 十一、速查表

| 主题 | 记住这一句 |
| --- | --- |
| 定位 | 模型与外部系统之间的标准接口 |
| 角色 | Host → Client → Server |
| 传输 | stdio（本地）/ Streamable HTTP（远程） |
| 消息 | JSON-RPC 2.0：request / response / notification |
| 握手 | initialize → initialized → 才能调用 |
| 三原语 | tool（模型调）/ resource（应用读）/ prompt（用户选） |
| 身份 | 传输层给，绝不放工具入参 |
| 错误 | 协议错误用 code，「查不到」用正常结果 |
| 安全 | 最小权限 + 租户标签 + 审计 + 输出裁剪 |
| 工程 | 契约先行、业务与 SDK 分离、鉴权只写一处 |
