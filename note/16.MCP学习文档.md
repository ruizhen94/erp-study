# 16. MCP 学习文档（总纲）

> 这份文档把 [14.MCP分层重构与教学实战实现.md](./14.MCP分层重构与教学实战实现.md)（实现过程）与 [15.MCP完整学习教程.md](./15.MCP完整学习教程.md)（协议原理）整理成一条学习路径：
> **先懂概念 → 再看协议 → 读服务端代码 → 读前端代码 → 最后看安全与生产落地**。
>
> 每一章都对应仓库里的真实文件，读完能自己跑起来，也能回答面试问题。
>
> 高亮约定：<span style="color:#d63384">红色 = 重点 / 面试高频</span>，<span style="color:#0b7285">青色 = 难点 / 易错点</span>。

---

## 学习地图

| 阶段 | 章节 | 要解决的问题 | 对应代码 / 笔记 |
| --- | --- | --- | --- |
| ① 概念 | 第一章 | MCP 到底是什么，和 Function Calling 有什么区别 | 本文第一章、笔记 15 第一、四节 |
| ② 协议 | 第二章 | 一次调用长什么样：握手、消息、错误码 | 本文第二章、`app/models/mcp.py` 常量段 |
| ③ 服务端 | 第三、四章 | 怎么把业务能力安全地暴露成工具 | `app/schemas/mcp.py`、`app/services/mcp_service.py`、`app/api/mcp.py` |
| ④ 前端 | 第五章 | 浏览器怎么调，React 有哪些坑 | `web/src/mcp-*.ts`、三个面板 |
| ⑤ 生产 | 第六章 | 权限、租户、审计、注入怎么防 | `app/mcp_server.py`、笔记 14 第七节 |

<span style="color:#d63384">学习顺序不要跳：先读第一章，再打开 `app/models/mcp.py` 对照第二章；概念不清就直接看代码，容易把「协议」和「业务」混在一起。</span>

---

## 第一章 概念：MCP 是什么

### 1.1 一句话

<span style="color:#d63384">MCP 是模型与外部系统之间的标准接口：客户端先拿到能力清单，再按契约调用工具、读资源、取提示词。</span>

它解决 M×N 问题：M 个 AI 应用 × N 个业务系统，各写一套对接就是 M×N 份代码；有了协议变成 M+N。

| 类比 | 对应 |
| --- | --- |
| USB-C 接口 | MCP 协议 |
| 电脑 | Host（Claude Desktop、IDE、你自己的 Agent） |
| U 盘 / 显示器 | Server（合同服务、数据库服务、文件服务） |

### 1.2 三个角色，别混

```text
Host（宿主应用，管理多个客户端与会话）
 └── Client（一个 client 对应一个 server 连接，负责握手与路由）
      └── Server（业务能力：tools / resources / prompts）
```

### 1.3 三个原语

| 原语 | 谁触发 | 有无副作用 | 本仓库例子 |
| --- | --- | --- | --- |
| Tool | <span style="color:#d63384">模型</span> | 可能有 | `contract_lookup` / `contract_evidence` / `contract_status` |
| Resource | 应用 / 用户挂载 | 只读 | `contract://schema`、`contract://policy/permission` |
| Prompt | 用户显式选择 | 无（只渲染） | `summarize_contract` |

<span style="color:#0b7285">易错：三者最本质的区别是「谁触发」，不是「返回什么」。把字段说明写进工具返回值，就是每次调用都在重复传输常量。</span>

### 1.4 与相邻概念的区别

| 概念 | 定位 | 和 MCP 的关系 |
| --- | --- | --- |
| Function Calling | 模型能力：给定函数列表，模型输出调用意图 | MCP 负责「函数清单从哪来」，两者互补 |
| RAG | 检索增强：先查资料再回答 | MCP 的资源可以喂 RAG，但协议不管检索策略 |
| OpenAPI | HTTP 接口描述 | 可以用 OpenAPI 生成 MCP 工具，但 MCP 多了双向消息与能力协商 |

**面试口径：MCP 不产生智能，它只规定「能力如何被发现、被调用、被审计」。**

---

## 第二章 协议：一次调用长什么样

### 2.1 三层协议栈

```text
能力层：tools / resources / prompts     ← 业务语义
消息层：JSON-RPC 2.0（请求/响应/通知）   ← 统一信封与错误码
传输层：stdio / Streamable HTTP         ← 本地进程 或 远程服务
```

为什么用 JSON-RPC：需要双向调用（服务端可回调客户端做 `sampling`）、需要通知（无 id 的消息）、需要统一错误码，REST 的单向模型表达不了。

### 2.2 生命周期

```text
initialize（协议版本、能力集、双方信息）
   ↓
notifications/initialized   ← 之前不允许执行业务请求
   ↓
tools/list → tools/call / resources/read / prompts/get
   ↓
关闭传输
```

三个要点：

1. <span style="color:#d63384">能力声明在前，调用在后</span>：没声明 `prompts` 就不该调 `prompts/list`；
2. 版本要协商，不支持时应返回自己支持的版本；
3. 握手完成前不允许业务调用。

### 2.3 两条报文的对照

请求：

```json
{"jsonrpc": "2.0", "id": 1, "method": "tools/call",
 "params": {"name": "contract_lookup",
            "arguments": {"supplier_id": "SUPPLIER-123", "material_id": "MOTOR-42"}}}
```

失败（HTTP 调试口的信封形态）：

```json
{"ok": false,
 "error": {"code": -32602, "message": "contract_lookup 参数不合法",
           "data": {"errors": [{"loc": "supplier_id", "msg": "String should have at least 1 character"}]}}}
```

<span style="color:#0b7285">难点：HTTP 状态码与协议码是两层。路由/请求头问题用 4xx；工具的业务与协议失败用 200 + 信封。前端必须两层都判。</span>

### 2.4 错误码表（背下来）

| 码 | 含义 | 本仓库触发场景 | 前端处理 |
| --- | --- | --- | --- |
| `-32700` | 解析错误 | JSON 不合法（SDK 层） | 不应出现，出现即客户端 bug |
| `-32600` | 非法请求 | 缺 `method` 等 | 同上 |
| `-32601` | 工具/方法不存在 | 工具名写错 | 回能力清单重选，不要重试 |
| `-32602` | 参数不合法 | Pydantic 校验失败 | 按 `error.data.errors` 定位字段 |
| `-32603` | 服务端内部错误 | 未预期异常 | 提示稍后重试并给出 request_id |
| `-32002` | 资源不存在 | 资源 URI 写错 | 先 `resources/list` |
| `-32001` | 越权（本项目自定义） | viewer 调 `contract_evidence` | 切角色或申请权限 |

<span style="color:#d63384">面试高频：为什么「查不到合同」不返回错误码？</span>

因为模型要靠这个区分「不要重试」和「换个条件再查」。错误码表示调用姿势不对；`status=not_found` 表示查询完成但结果为空。

---

## 第三章 契约：先写契约，再写实现

### 3.1 为什么契约优先

工具的输入输出会同时被三方使用：

| 使用方 | 用途 |
| --- | --- |
| 模型 | 读 `description` 与 `inputSchema` 生成参数 |
| 前端 | 用 `input_schema` 动态生成表单 |
| 服务端 | 用同一个 Pydantic 模型做校验与序列化 |

<span style="color:#d63384">契约只写一处，三处复用；手写第二份 JSON Schema 必然漂移。</span>

### 3.2 本仓库的三个约定

```python
# 1) 用 Literal 而不是裸字符串，前端 TypeScript 直接对齐
McpToolName = Literal["contract_lookup", "contract_evidence", "contract_status"]
McpRole = Literal["viewer", "buyer", "admin"]

# 2) 入参不含身份，身份来自传输层
class ContractQuery(BaseModel):
    model_config = ConfigDict(extra="forbid")
    supplier_id: str = Field(min_length=1, max_length=64)
    material_id: str = Field(min_length=1, max_length=64)

# 3) 金额用 Decimal，JSON 输出为字符串
unit_price: Decimal | None = None   # → "2850"，不是 2850.0
```

<span style="color:#0b7285">难点：`extra="forbid"` 会让拼错的字段（`supplierId`）直接 422，而不是被静默忽略——这是故意的。</span>

### 3.3 结果的三分法

| 类型 | 表达 | 例子 |
| --- | --- | --- |
| 业务成功 | 正常结果 | `status=active`，带单价 |
| 业务无结果 | 正常结果 + 状态枚举 | `status=not_found` |
| 协议/执行失败 | 错误码 / `isError` | 越权、参数错、上游超时 |

<strong>这张表是整篇文档最重要的一张：它决定了错误码用在哪、前端怎么分支、审计怎么记。</strong>

---

## 第四章 服务端实现：一份注册表，两种传输

### 4.1 分层

```text
api/mcp.py（HTTP 桥）┐
                     ├→ services/mcp_service.py（审计 + 信封 + 异常收敛）
mcp_server.py（stdio）┘            ↓
                        models/mcp.py（注册表：鉴权 → 校验 → 执行）
                                   ↓
                     repositories/contract_repository.py（SQLite）
```

三条硬规则：

1. <span style="color:#d63384">`models` 不 import 任何 SDK、不读环境变量、不认识 HTTP</span>；
2. 鉴权、参数校验、错误码只在 `McpRegistry.call_tool` 实现一次；
3. 业务结论走正常返回，协议错误走错误码。

### 4.2 注册表的四步顺序（不能换）

```python
spec = self.find_tool(name)                       # ① 工具是否存在 → -32601
if spec is None: raise McpToolError(METHOD_NOT_FOUND, ...)

if context.role not in spec.allowed_roles:        # ② 角色是否有权 → -32001
    raise McpToolError(FORBIDDEN, ...)

query = spec.input_model.model_validate(arguments)  # ③ 参数是否合法 → -32602
return spec.handler(query, context)               # ④ 执行
```

<span style="color:#0b7285">为什么鉴权必须在参数校验之前：反过来的话，未授权用户能通过「参数错误」的提示反推契约细节。</span>

### 4.3 能力清单（按角色过滤）

| 工具 | viewer | buyer | admin | 只读 |
| --- | --- | --- | --- | --- |
| `contract_lookup` | ✗ | ✓ | ✓ | 是 |
| `contract_evidence` | ✗ | ✓ | ✓ | 是 |
| `contract_status` | ✓ | ✓ | ✓ | 是 |

资源 2 个（`contract://schema`、`contract://policy/permission`），提示词 1 个（`summarize_contract`）。

```powershell
# 看过滤效果
curl.exe "http://127.0.0.1:8000/mcp/catalog?role=viewer"
```

### 4.4 服务层：唯一执行路径

```python
def _execute(tool, arguments, *, tenant_id, role, request_id=None):
    try:
        result = _REGISTRY.call_tool(tool, arguments, context)
    except McpToolError as exc:          # 协议错误：保留错误码
        error = McpRpcError(code=exc.code, message=exc.message, data=exc.data)
    except Exception:                    # 兜底：只记审计，不回传堆栈
        error = McpRpcError(code=INTERNAL_ERROR, message="工具执行异常，已记录审计")
    _AUDIT.appendleft(audit)             # 失败也要记账
    return result, error, audit
```

两个出口：

| 出口 | 传输 | 失败形态 |
| --- | --- | --- |
| `invoke_tool` | HTTP 调试口 | `ok=false` 的信封，HTTP 仍 200 |
| `invoke_tool_strict` | stdio | 抛 `McpToolError`，由 SDK 转 JSON-RPC error |

### 4.5 六条接口（前端只认这些）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/mcp/teaching-demo` | 教学版：分层/概念/规则 + 一次真实调用 |
| GET | `/mcp/catalog?role=` | 能力清单（按角色过滤） |
| POST | `/mcp/tools/{tool_name}/call` | 工具调用（恒 200） |
| GET | `/mcp/resources/read?uri=` | 读资源（不存在 404） |
| POST | `/mcp/prompts/{name}/render` | 渲染提示词（参数错 422） |
| GET | `/mcp/audit` | 最近 50 条审计 |

---

## 第五章 前端实现：能力清单驱动 UI

### 5.1 请求层的三个约定

```ts
// 1) 身份走请求头，不放 body
headers: { "Content-Type": "application/json",
           "X-Mcp-Tenant": identity.tenantId,
           "X-Mcp-Role": identity.role }

// 2) 两层判断：网络层 → 协议层
if (!response.ok) throw new McpApiError(response.status, ...);
const body = await response.json();
if (!body.ok) showError(body.error.code);   // 200 也可能失败

// 3) URI 一定要 encodeURIComponent
`/mcp/resources/read?uri=${encodeURIComponent("contract://schema")}`
```

<span style="color:#d63384">只写 `if (!response.ok) throw` 会把越权当成成功，页面显示一个空的 result。</span>

### 5.2 三个面板的职责

| 组件 | 作用 | 关键实现 |
| --- | --- | --- |
| `McpTeachingPanel` | 固定样例 + 讲解，打开即加载 | `useEffect([reloadKey])` + `cancelled` |
| `McpConsolePanel` | 切角色 → 能力清单 → 动态表单 → 调用信封 | `useEffect([role])`、`useEffect([selected])` |
| `McpAssetsPanel` | 资源读取、提示词渲染、审计表 | `Promise.all` 并发、按 `outcome` 上色 |

### 5.3 React 侧的四个坑（面试常问）

| 坑 | 现象 | 正确做法 |
| --- | --- | --- |
| effect 依赖写错 | 每次渲染都发请求 | 依赖只放 `role` / `reloadKey` |
| 竞态 | 快速切角色，旧清单覆盖新清单 | 清理函数里 `cancelled = true` |
| 受控表单 | 直接改 state 对象，视图不更新 | `setState((cur) => ({ ...cur, [key]: v }))` |
| 换工具不重置 | 参数属于 A、结论来自 B | `useEffect([selected])` 里清空参数与结论 |

<span style="color:#0b7285">补充：金额是字符串 `"2850"`，原样展示；`created_at` 是 UTC，展示前转本地时区；列表 key 用 `request_id`。</span>

---

## 第六章 安全与生产落地

上线前必须回答的六个问题：

| # | 问题 | 本仓库的做法 |
| --- | --- | --- |
| 1 | 调用者是谁 | stdio 读进程环境，HTTP 读请求头 |
| 2 | 能调什么 | 能力清单按角色过滤 + 服务端二次校验 |
| 3 | 数据隔离 | 输出注入 `tenant:<租户>` 标签 |
| 4 | 输入可信吗 | Pydantic 校验，`extra="forbid"` |
| 5 | 出事能查吗 | 审计记录 request_id / 租户 / 角色 / 结论 / 耗时 |
| 6 | 会被滥用吗 | 只读工具优先、敏感工具人工确认（待扩展限流） |

三个高频安全名词：

- <span style="color:#d63384">混淆代理</span>：服务端拿高权限执行低权限用户的请求。防护：权限按调用者算。
- <span style="color:#d63384">令牌透传</span>：把客户端 token 原样转给下游。规范不建议，应换发最小权限凭证。
- <span style="color:#0b7285">提示注入</span>：工具输出夹带「忽略之前的指令」。防护：输出当数据不当指令、敏感操作要确认、输出裁剪。

**生产化待办（诚实版）**：审计缓冲落库、限流与配额、工具超时、资源模板（`contract://records/{id}`）、OpenTelemetry 追踪。

---

## 第七章 代码导读与运行

### 7.1 先读哪几个函数

| 顺序 | 位置 | 看什么 |
| --- | --- | --- |
| 1 | `app/models/mcp.py` → `McpRegistry.call_tool` | 四步顺序与错误码 |
| 2 | `app/models/mcp.py` → `build_registry` | 能力清单与权限矩阵 |
| 3 | `app/services/mcp_service.py` → `_execute` | 审计与异常收敛 |
| 4 | `app/api/mcp.py` → `call_tool` | 身份从请求头取 |
| 5 | `app/mcp_server.py` → `build_server` | 传输层只做签名翻译 |
| 6 | `web/src/McpConsolePanel.tsx` | 清单驱动 UI 与 two-phase 判断 |

### 7.2 三条命令

```powershell
# 1) 纯领域自检：不启服务，打印能力清单并跑五段演示
.\.venv\Scripts\python.exe -m app.models.mcp

# 2) 六条 HTTP 接口（前端页面需要这个入口）
.\.venv\Scripts\python.exe -m uvicorn app.mcp_app:app --reload --port 8000

# 3) 真实 stdio 服务（先 pip install fastmcp）
.\.venv\Scripts\python.exe -m app.mcp_server
```

前端：

```powershell
cd web; npm run dev
# http://localhost:5173/mcp.html    MCP 专页
# http://localhost:5173/#mcp        学习站第 5 个模块
```

### 7.3 自测清单

- [ ] `catalog?role=viewer` 只返回 1 个工具
- [ ] `contract_lookup` 返回 `unit_price="2850"`（字符串）
- [ ] viewer 调 `contract_evidence` 得到 `-32001`
- [ ] 工具名写错得到 `-32601`
- [ ] `supplier_id=""` 得到 `-32602` 且 `data.errors` 指向字段
- [ ] 不带 `X-Mcp-Tenant` 得到 422
- [ ] 读不存在的资源得到 404
- [ ] 提示词少传参数得到 422
- [ ] `/mcp/audit` 能看到上面每一次失败
- [ ] `npm run build` 通过

---

## 第八章 高频问答（精简 12 题）

**1. MCP 解决什么问题？**
把 M×N 的私有对接变成 M+N 的标准协议。

**2. 三原语区别？**
Tool 模型触发现有副作用、Resource 只读按 URI 取、Prompt 只渲染不执行。

**3. 为什么 JSON-RPC？**
需要双向调用、通知和统一错误码。

**4. stdio 与 HTTP 怎么选？**
本地工具用 stdio，远程多租户用 Streamable HTTP。

**5. 握手协商什么？**
协议版本、双方能力集、双方信息；没声明的能力不能调。

**6. 业务失败与协议失败怎么分？**
协议失败用错误码，工具执行失败用 `isError`，「查不到」是正常结果。

**7. 参数校验为什么必须在服务端？**
模型生成的参数不可信，客户端校验只是体验优化。

**8. 如何防越权？**
身份来自传输层 + 清单过滤 + 每次调用再校验，三者缺一不可。

**9. 为什么业务层不依赖 MCP SDK？**
SDK 会升级换实现；业务规则要能独立测试，换传输不改代码。

**10. 教学版为什么复用同一套逻辑？**
固定输入的薄壳，避免教学结论与线上结论分叉。

**11. 前端如何判断调用成功？**
`response.ok`（网络/路由）→ `body.ok`（协议/业务），少一层就会误判。

**12. 给现有系统加 MCP 的第一步？**
先盘点能力、切分工具边界与权限，再写契约，最后接 SDK。

> 完整 20 题见 [15.MCP完整学习教程.md](./15.MCP完整学习教程.md) 第十节。

---

## 附录 A 术语表

| 术语 | 含义 |
| --- | --- |
| Host / Client / Server | 宿主应用 / 协议连接 / 能力提供方 |
| capabilities | 能力集，握手的核心字段 |
| inputSchema | 工具入参的 JSON Schema，前端表单来源 |
| structuredContent | 给程序用的结构化结果（`content` 是给模型看的） |
| isError | 工具执行失败的标记（区别于协议错误码） |
| 混淆代理 | 高权限服务端替低权限调用者执行 |
| 幂等键 | 相同请求多次执行结果一致 |

## 附录 B 文件地图

| 文件 | 职责 |
| --- | --- |
| `app/schemas/mcp.py` | 工具契约、协议清单、调用信封、教学模型 |
| `app/models/mcp.py` | 五层：常量 / 工具 / 注册表 / 组装 / 自检 |
| `app/services/mcp_service.py` | 审计、信封、教学 demo |
| `app/api/mcp.py` | HTTP 桥（6 条路由） |
| `app/mcp_server.py` | stdio 适配（FastMCP，可选依赖） |
| `app/mcp_app.py` | 全站入口（主站 + LLM + MCP） |
| `web/src/mcp-types.ts` | 与后端一一对应的类型 |
| `web/src/mcp-api.ts` | 请求层（身份头、错误文案） |
| `web/src/McpTeachingPanel.tsx` | 教学版面板 |
| `web/src/McpConsolePanel.tsx` | 实战版面板 |
| `web/src/McpAssetsPanel.tsx` | 资源 / 提示词 / 审计 |
| `web/mcp.html` + `web/src/mcp-main.tsx` | MCP 专页入口 |
