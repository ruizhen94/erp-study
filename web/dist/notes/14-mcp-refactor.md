# 14. MCP 合同服务：从单文件脚本到分层服务（重构记录 + 教学版/实战版实现路线）

> 目标：拿到这个仓库（或只有这篇笔记），能按顺序把 <span style="color:#d63384">MCP 后端 6 条接口、真实 stdio 服务、前端 1 个专页 + 学习站第 5 个模块</span> 重新实现一遍。
>
> 阅读顺序：先看第一、二节知道「改了什么、为什么改」；第三节是目标架构；第四节照做后端；第五节看教学版与实战版的区别；第六节照做前端；第七节是前端 React 难点清单（这篇的核心价值之一）。
>
> 配套学习文档：[15.MCP完整学习教程.md](./15.MCP完整学习教程.md)（协议概念、面试题、误区）。

---

## 一、结论先行：这次重构做了什么

| 维度 | 改之前（`app/models/mcp.py` 单文件） | 改之后 |
| --- | --- | --- |
| 文件结构 | 一个文件混着 SDK 适配、工具、契约、演示代码 | <span style="color:#0b7285">`schemas` 契约 / `models` 注册表 / `services` 编排 / `api` 路由 / `mcp_server` 传输</span> 五层 |
| 能否运行 | 运行到 `mcp.run()` 会阻塞终端 | `python -m app.models.mcp` 只打印清单并跑自检，不阻塞 |
| 错误处理 | 越权、参数错误都会变成 500 或 NameError | 统一映射 JSON-RPC 错误码：`-32601` / `-32602` / `-32001` |
| 身份 | 工具入参里写 `tenant_d`（拼错） | 身份来自传输层：HTTP 请求头 / stdio 进程环境 |
| 前端 | 无 | `/mcp.html` 专页 + 学习站「MCP 合同服务」模块 |
| 传输 | 只有 stdio | stdio（真实 MCP）+ HTTP 调试口（浏览器）<span style="color:#d63384">共用同一份注册表</span> |
| 审计 | 无 | 每次调用记录 request_id / 租户 / 角色 / 结论 / 耗时 |

<span style="color:#d63384">面试高频：为什么把 SDK 从业务代码里摘出去？</span>

MCP 只是「能力怎么被调用」的协议，业务规则不该依赖某个 SDK 的版本。摘出去之后：换 SDK、加一种传输方式（stdio → HTTP）、写单测，业务层一行都不用改。这个理由和 LLM 网关那张笔记里的「端口/实现分离」是同一个思路。

---

## 二、原文件的问题清单（先修再重构）

原 `app/models/mcp.py` 有 6 处真实缺陷，其中 3 处会让接口直接 500：

| # | 现象 | 原因 | 后果 |
| --- | --- | --- | --- |
| 1 | `from re import S` | 编辑器自动导入的垃圾 | 无语义、lint 报警 |
| 2 | `reterive_contract(supplier_id, material_id, tenant_d)` 内部却用 `tenant_id` | 形参拼错 | <span style="color:#d63384">调用必 NameError → 500</span> |
| 3 | `contract_evidence_ref` 返回 `EvidenceRef`，但文件里从未导入 | 缺 import | 调用必 NameError |
| 4 | `EvidenceRef(version=..., source_uri=..., title=...)` | 该契约只有 `evidence_id / source_system / source_type / summary / permission_tags` | 即使导入也 `ValidationError` |
| 5 | `permission_tags: list = [str]` | 可变默认值 + 类型写成了「含一个 str 类的列表」 | 多次调用共享同一列表，且序列化结果是 `[str]` |
| 6 | `summarize_contract_prompt` 定义了但没注册；`search_contract` 把 `Decimal` 直接塞进 dict | 缺少注册/序列化意识 | 提示词永远不可见；JSON 序列化行为不确定 |

还有两个「架构级」问题：

- **顶层 `try: from fastmcp import FastMCP`**：业务模块被迫关心 SDK 是否安装；
- **`if __name__ == "__main__": mcp.run()`**：装了真 SDK 后脚本会阻塞在 stdio 循环里，学习时看不到任何输出。

处理方式见下一节：问题 1–6 在重写时直接消掉，架构问题用「注册表 + 两种传输」解决。

---

## 三、目标架构：一份注册表，两种传输

```text
                 ┌─────────────────────────────┐
  浏览器调试口 → │ api/mcp.py（HTTP 桥）        │ ┐
                 └─────────────────────────────┘ │
                                                 ├→ services/mcp_service.py（编排：审计 + 信封）
                 ┌─────────────────────────────┐ │            │
  MCP 客户端  →  │ mcp_server.py（stdio/FastMCP）│ ┘            ↓
                 └─────────────────────────────┘      models/mcp.py（注册表：鉴权 + 参数校验 + 执行）
                                                                  │
                                                                  ↓
                                                  repositories/contract_repository.py（SQLite contracts）
                                                                  │
                                         schemas/mcp.py（契约） ←─┘  schemas/evidence.py（证据契约）
```

三条硬规则，写代码时不能破：

1. <span style="color:#d63384">`models` 不 import 任何 SDK、不读环境变量、不认识 HTTP</span>；
2. <span style="color:#d63384">鉴权、参数校验、错误码映射只在 `McpRegistry.call_tool` 里实现一次</span>，两条传输都走它；
3. <span style="color:#0b7285">业务结论（合同查不到）走正常返回，协议错误（越权/参数不合法）走错误码</span>，两者不能混。

---

## 四、后端实现路线（12 步，照做即可）

### 第 1 步：依赖（可选）

```powershell
# 必装依赖 requirements.txt 里已有；fastmcp 只在要跑真实 stdio 服务时装
.\.venv\Scripts\python.exe -m pip install fastmcp
```

不装也不影响学习：`app/mcp_server.py` 会打印安装与启动指引，`models/mcp.py` 完全不依赖它。

### 第 2 步：数据来源

复用已有 `app/repositories/contract_repository.py`（SQLite `contracts` 表，种子行 `SUPPLIER-123 / MOTOR-42`）。<span style="color:#0b7285">不要为 MCP 另建一套假数据</span>，否则演示结论和采购模块会对不上。

### 第 3 步：契约 `app/schemas/mcp.py`

三组模型，对应三种边界：

```python
McpToolName = Literal["contract_lookup", "contract_evidence", "contract_status"]
McpRole = Literal["viewer", "buyer", "admin"]
ContractStatus = Literal["active", "expired", "not_found"]

class ContractQuery(BaseModel):
    model_config = ConfigDict(extra="forbid")
    supplier_id: str = Field(min_length=1, max_length=64)
    material_id: str = Field(min_length=1, max_length=64)
```

要点：

- <span style="color:#d63384">工具名用 `Literal` 只定义一次</span>，前端 TypeScript 直接拿到字面量联合类型，不需要映射层；
- `ContractQuery` 里**没有** `tenant_id` / `role`：身份是传输层的事（见第 10、12 步）；
- `ContractToolResult.unit_price` 用 `Decimal | None`，`model_dump(mode="json")` 序列化成字符串，避免浮点误差；
- `permission_tags` 用 `Field(default_factory=list)`（问题 5 的修复）；
- 协议契约（`McpToolInfo / McpCatalogOut / McpToolCallOut / McpAuditEntry`）和教学契约（`McpTeachingDemoOut`）也放这里，<span style="color:#0b7285">前端只认这一份字段</span>。

### 第 4 步：协议常量与错误码 `app/models/mcp.py` 第 1 段

```python
MCP_PROTOCOL_VERSION: Final[str] = "2025-06-18"
PARSE_ERROR = -32700; INVALID_REQUEST = -32600; METHOD_NOT_FOUND = -32601
INVALID_PARAMS = -32602; INTERNAL_ERROR = -32603
FORBIDDEN = -32001; RESOURCE_NOT_FOUND = -32002
```

`McpToolError(code, message, data)` 是唯一的协议异常；`ToolContext` 携带 `tenant_id / role / request_id`，并派生 `tenant_tag`。

<span style="color:#d63384">金额、工具名、状态都不接受裸字符串</span>：这和项目里「用 Literal 而不是自然语言做前后端判断依据」的约定一致。

### 第 5 步：工具实现（第 2 段，纯函数）

| 函数 | 输入 | 输出 | 关键决定 |
| --- | --- | --- | --- |
| `_handle_lookup` | `ContractQuery` | `ContractToolResult` | 查不到返回 `status=not_found`，**不抛异常** |
| `_handle_status` | `ContractQuery` | `ContractStatusResult` | 只返回状态与版本，<span style="color:#0b7285">价格字段不出现在输出契约里</span> |
| `_handle_evidence` | `ContractQuery` | `EvidenceRef` | 输出必须落在已有证据契约内，不新造字段 |

两个细节：

```python
# 数据库里的 status 是自由文本，只有枚举内的值才可信
status = row["status"] if row["status"] in ("active", "expired") else "not_found"

# 租户标签由服务端注入，调用方无法伪造或去掉
permission_tags=_merge_tags([context.tenant_tag], row["permission_tags"])
```

资源 reader（`contract_schema_text` / `contract_policy_text`）和提示词渲染（`summarize_contract_prompt`）同样是纯函数，**不查库、不发请求**。

### 第 6 步：能力注册表（第 3 段）

三个 frozen dataclass：`ToolSpec / ResourceSpec / PromptSpec`，一个 `McpRegistry`：

```python
def call_tool(self, name, arguments, context) -> dict:
    spec = self.find_tool(name)
    if spec is None:                      # ① 工具不存在
        raise McpToolError(METHOD_NOT_FOUND, f"没有名为 {name} 的工具", {"tool": name})
    if context.role not in spec.allowed_roles:   # ② 越权
        raise McpToolError(FORBIDDEN, f"角色 {context.role} 无权调用 {name}", ...)
    try:                                  # ③ 参数校验
        query = spec.input_model.model_validate(arguments)
    except ValidationError as exc:
        raise McpToolError(INVALID_PARAMS, f"{name} 参数不合法", {"errors": _format_errors(exc)}) from exc
    return spec.handler(query, context)   # ④ 执行
```

<span style="color:#d63384">顺序不能换</span>：先判存在、再判权限、最后校验参数。反过来做，未授权用户可以通过「参数错误」的提示反推契约细节。

`visible_tools(role)` 负责能力过滤：<span style="color:#0b7285">无权的工具不出现在清单里</span>，而不是出现了再报错。

### 第 7 步：组装 `build_registry()`（第 4 段）

| 工具 | 角色 | 只读 | 说明 |
| --- | --- | --- | --- |
| `contract_lookup` | buyer / admin | 是 | 合同全文，含单价 |
| `contract_evidence` | buyer / admin | 是 | 转 `EvidenceRef` 供审批引用 |
| `contract_status` | viewer / buyer / admin | 是 | 最小权限：只有状态与版本 |

资源 2 个（`contract://schema`、`contract://policy/permission`），提示词 1 个（`summarize_contract`）。

### 第 8 步：自检入口（第 5 段）

```powershell
.\.venv\Scripts\python.exe -m app.models.mcp
```

预期输出（可直接当验收断言）：

```text
数据库连接：正常（...\tasks.db）
erp-contract-mcp v1.0.0（MCP 2025-06-18）
工具 3 个、资源 2 个、提示词 1 个
[1] 正常调用 contract_lookup → status=active, unit_price='2850'
[2] viewer 调 contract_evidence → code=-32001
[3] 参数不合法 → code=-32602, data.errors 指向 supplier_id
[4] 不存在的合同 → status=not_found（正常结果）
[5] 渲染提示词 → 三句话模板 + 合同摘要
```

### 第 9 步：服务层 `app/services/mcp_service.py`

只做三件事：

1. **唯一执行路径 `_execute`**：调用注册表 → 捕获 `McpToolError` → 写审计；
2. **两种出口**：`invoke_tool` 返回信封（HTTP 用），`invoke_tool_strict` 抛异常（stdio 用）；
3. **审计缓冲**：`deque(maxlen=50)`，最新在前，字段固定（`request_id / tool / tenant_id / role / outcome / latency_ms / tags / created_at`）。

```python
except Exception:  # 兜底：未预期异常只记审计，不回传堆栈
    error = McpRpcError(code=INTERNAL_ERROR, message="工具执行异常，已记录审计")
    outcome = "internal_error"
```

<span style="color:#0b7285">注意：`except Exception` 只留一处，且必须写审计</span>；散落的 try/except 会让「哪一步失败」彻底查不出来。

教学数据（`LAYERS / CONCEPTS / RULES / RPC_EXAMPLES`）也放在这一层：它们是「讲给前端看的数据」，不是业务规则。

### 第 10 步：路由层 `app/api/mcp.py`

| 方法 | 路径 | 状态码 | 作用 |
| --- | --- | --- | --- |
| GET | `/mcp/teaching-demo` | 200 | 教学版：四层 + 六概念 + 六规则 + 一次真实调用 |
| GET | `/mcp/catalog?role=buyer` | 200 | 能力清单（按角色过滤） |
| POST | `/mcp/tools/{tool_name}/call` | 200 | 工具调用，<span style="color:#d63384">失败也是 200，错误在信封里</span> |
| GET | `/mcp/resources/read?uri=contract://schema` | 200 / 404 | 读取资源 |
| POST | `/mcp/prompts/{name}/render` | 200 / 404 / 422 | 渲染提示词 |
| GET | `/mcp/audit` | 200 | 审计记录 |

身份从请求头取：

```python
def call_tool(
    tool_name: str,
    payload: McpToolCallIn,
    tenant_id: Annotated[str, Header(alias="X-Mcp-Tenant")],
    role: Annotated[McpRole, Header(alias="X-Mcp-Role")] = "buyer",
):
    return mcp_service.invoke_tool(tool_name, payload.arguments, tenant_id=tenant_id, role=role)
```

<span style="color:#0b7285">缺 `X-Mcp-Tenant` 时 FastAPI 返回 422</span>——这是请求层配置错误，不是业务失败，前端要分开提示（见第七节第 2 条）。

### 第 11 步：组合入口 `app/mcp_app.py`

```python
from app.api.mcp import router as mcp_router
from app.main import app

app.include_router(mcp_router)   # 主站 + LLM + MCP 一个进程全跑
```

不改 `app/main.py`，撤销功能只需删掉本文件与它引用的 5 个新文件。

### 第 12 步：真实 MCP 服务 `app/mcp_server.py`

- `try: from fastmcp import FastMCP except ModuleNotFoundError`：没装依赖时模块仍可导入；
- 三个 `@server.tool`、两个 `@server.resource`、一个 `@server.prompt`；
- 身份从进程环境读：

```python
tenant_id = os.getenv("MCP_TENANT_ID", "tenant-demo")
role = os.getenv("MCP_ROLE", "buyer")
```

<span style="color:#d63384">传输层只做「签名翻译」</span>：参数名、类型、docstring 就是客户端看到的 schema，业务逻辑一行都不写在这里。

### 后端验收脚本（可保存为 `tmp_mcp_check.py`，验收后删除）

```python
from fastapi.testclient import TestClient
from app.mcp_app import app

c = TestClient(app)
h = {"X-Mcp-Tenant": "tenant-demo", "X-Mcp-Role": "buyer"}
args = {"supplier_id": "SUPPLIER-123", "material_id": "MOTOR-42"}

assert len(c.get("/mcp/catalog", params={"role": "viewer"}).json()["tools"]) == 1
assert c.post("/mcp/tools/contract_lookup/call", json={"arguments": args}, headers=h).json()["result"]["unit_price"] == "2850"

bad = c.post("/mcp/tools/contract_evidence/call", json={"arguments": args},
             headers={"X-Mcp-Tenant": "t", "X-Mcp-Role": "viewer"}).json()
assert bad["ok"] is False and bad["error"]["code"] == -32001

assert c.post("/mcp/tools/contract_lookup/call", json={"arguments": args}).status_code == 422
assert c.get("/mcp/resources/read", params={"uri": "contract://nope"}).status_code == 404
assert c.post("/mcp/prompts/summarize_contract/render", json={"arguments": {}}).status_code == 422
assert c.get("/mcp/audit").json()["total"] >= 3
print("MCP backend OK")
```

实际跑出来的结果（本次重构验证通过）：

```text
['/mcp/teaching-demo', '/mcp/catalog', '/mcp/tools/{tool_name}/call',
 '/mcp/resources/read', '/mcp/prompts/{prompt_name}/render', '/mcp/audit']
catalog-buyer  → contract_lookup / contract_evidence / contract_status
catalog-viewer → contract_status
lookup         → 200, ok=True, unit_price=2850
evidence-viewer→ 200, ok=False, error.code=-32001
unknown-tool   → 200, error.code=-32601
bad-params     → 200, error.code=-32602
no-tenant-head → 422
resource-ok 200 / resource-404 404 / prompt 200 / prompt-422 422
audit          → 8 条
```

---

## 五、教学版与实战版，差在哪

两个版本 <span style="color:#0b7285">共用同一份注册表与同一个服务层</span>，区别只在「输入是否固定」和「是否附带讲解数据」。

| 维度 | 教学版 | 实战版 |
| --- | --- | --- |
| 后端接口 | `GET /mcp/teaching-demo` | `GET /mcp/catalog` + `POST /mcp/tools/{name}/call` |
| 输入 | 服务端固定 `TEACHING_SAMPLE` | 前端选角色、填参数 |
| 返回 | `layers / concepts / rules / rpc_examples` + 真实 `tool_call` | 能力清单、调用信封、审计 |
| 身份 | 固定 `tenant-demo / buyer` | 请求头，可切 viewer 触发越权 |
| 前端组件 | `McpTeachingPanel.tsx`（打开即加载） | `McpConsolePanel.tsx` + `McpAssetsPanel.tsx` |
| 共用部分 | `models/mcp.py` 注册表、`services/mcp_service.py` 的 `_execute` | 同左 |

<span style="color:#d63384">面试高频：教学版为什么不另写一套逻辑？</span>

一旦另写，教学结论和线上结论就会分叉，学生学到的规则和实际跑出来的行为不一致。正确做法是让教学版变成「固定输入的薄壳」：

```python
def demo() -> McpTeachingDemoOut:
    lookup = invoke_tool("contract_lookup", TEACHING_SAMPLE.model_dump(),
                         tenant_id="tenant-demo", role="buyer", request_id="req-teaching-lookup")
    evidence = invoke_tool("contract_evidence", ...)
    return McpTeachingDemoOut(layers=LAYERS, concepts=CONCEPTS, rules=RULES,
                              sample=TEACHING_SAMPLE, tool_call=lookup, ...)
```

---

## 六、前端实现路线（9 步，照做即可）

### 第 1 步：类型 `web/src/mcp-types.ts`

- `McpToolName / McpRole / ContractStatus / McpOutcome` 全部用字面量联合类型，与后端 `Literal` 一一对齐；
- `McpToolInfo.input_schema` 收窄成 `JsonSchemaObject`，动态表单要用；
- 单独一个文件，<span style="color:#0b7285">不改 `types.ts` / `llm-types.ts`</span>。

### 第 2 步：请求层 `web/src/mcp-api.ts`

统一 `request<T>`（4xx/5xx 抛 `McpApiError`），并导出一个共用文案函数：

```ts
export function describeMcpError(exc: unknown): string {
  if (exc instanceof McpApiError) return `请求失败（${exc.status}）：${exc.message}`;
  return "网络异常：确认后端用 app.mcp_app:app 启动在 8000 端口。";
}
```

三个面板共用这一份，<span style="color:#0b7285">避免同一句错误文案在三个组件里各写一遍</span>（LLM 那两个面板就是各写一份，属于可优化的历史债）。

身份统一由 `identityHeaders()` 生成，杜绝某个请求忘了带租户头。

### 第 3 步：教学版面板 `McpTeachingPanel.tsx`

一个 `useEffect` 管一次请求，按钮只改 `reloadKey`：

```tsx
useEffect(() => {
  let cancelled = false;
  fetchMcpTeachingDemo()
    .then((data) => { if (!cancelled) setDemo(data); })
    .finally(() => { if (!cancelled) setPending(false); });
  return () => { cancelled = true; };
}, [reloadKey]);
```

渲染顺序按「分层 → 概念 → 规则 → 样例 → 原始报文」，和笔记顺序一致。

### 第 4 步：实战版面板 `McpConsolePanel.tsx`

- 角色变化 → 重新 `list_tools`（`useEffect([role])`）；
- 新清单里没有当前选中的工具 → 回退到 `data.tools[0]?.name`；
- 选中工具变化 → 用 `input_schema.properties` 重新生成表单并清空旧结论（`useEffect([selected])`）；
- 结果区按 `ok` 分支：`ok=false` 时展示 `error.code + error.data`。

### 第 5 步：资源 / 提示词 / 审计面板 `McpAssetsPanel.tsx`

- 资源按 URI 读，注意 `encodeURIComponent(uri)`，否则 `contract://schema` 里的 `://` 会被当成路径；
- 提示词参数集合必须与模板声明一致，少传即 422，页面要能说清「缺哪个参数」；
- 审计表按 `outcome` 上色，`outcome` 与错误码一一对应（`-32602 → invalid_params` 等）。

### 第 6 步：页面入口

- `web/mcp.html`：`<script type="module" src="/src/mcp-main.tsx">`；
- `web/src/mcp-main.tsx`：`McpTeachingPanel → McpConsolePanel → McpAssetsPanel → 注意事项卡片`。

### 第 7 步：样式 `web/src/mcp-panel.css`

复用 `styles.css` 的变量与 `llm-panel.css` 的 `.card__head / .plain-list / .notice / .example__result`，只补新增控件（`.mcp-tools / .mcp-tool / .json-box / .mcp-audit / .mcp-outcome--*`）。<span style="color:#0b7285">不改现有样式文件</span>。

### 第 8 步：接入学习站（第 5 个模块）

| 文件 | 改动 |
| --- | --- |
| `web/src/learn-content.ts` | `ModuleKey` 加 `"mcp"`；新增模块条目（5 段学习案例 + 2 张表 + 1 段示例代码） |
| `web/src/learn-main.tsx` | import 三个面板；`Demo` 增加 `mcp` 分支；标题改「五模块学习站」 |
| `web/src/learn.css` | `.learn-nav` 从 4 列改 5 列 |

### 第 9 步：联调与构建

```powershell
# 终端 1：后端（必须用 mcp_app，否则 /mcp/* 是 404）
.\.venv\Scripts\python.exe -m uvicorn app.mcp_app:app --reload --port 8000

# 终端 2：前端
cd web; npm run dev

# 打开
#   http://localhost:5173/mcp.html     MCP 专页
#   http://localhost:5173/#mcp         学习站第 5 个模块
#   http://127.0.0.1:8000/docs         Swagger 里能看到 /mcp/* 六条接口

# 构建校验（tsc 严格模式 + 打包）
cd web; npm run build
```

---

## 七、前端 React 难点与注意事项（本节是面试与实战重点）

### 7.1 HTTP 200 不等于调用成功

<span style="color:#d63384">工具调用的成功与否在响应体里，不在状态码里。</span>

```ts
const response = await fetch(...);          // 网络层
if (!response.ok) throw new Error("404/422"); // 路由、鉴权头缺失
const body = await response.json();         // 协议层
if (!body.ok) showError(body.error.code);   // -32601 / -32602 / -32001
```

__易错：只写 `if (!response.ok) throw`，越权会被当成成功渲染，页面显示一个空的 `result`。__

### 7.2 身份放请求头，不放 body

- 后端 `McpToolCallIn` 只有 `arguments`，多传字段会 `extra="forbid"` 422；
- 少传 `X-Mcp-Tenant` 直接 422，且错误体是 `{detail:[{loc:["header","x-mcp-tenant"],...}]}`；
- `Content-Type` 只在有 body 时需要，`GET` 请求不要乱加。

<span style="color:#0b7285">这一点和项目里「审批要求不接受调用方自报」是同一条原则：身份与权限由服务端判定。</span>

### 7.3 能力清单驱动 UI，不写死权限表

工具按钮来自 `catalog.tools`，切 viewer 后自动只剩一个。**前端不要维护第二份权限表**，也不要用 `disabled` 假装越权——真正的拦截在服务端。

__难点：换角色后原选中的工具可能消失，必须在拿到新清单时回退，否则表单指向不存在的工具，提交必 `-32601`。__

### 7.4 effect 依赖与竞态

| 场景 | 错误写法 | 正确写法 |
| --- | --- | --- |
| 拉清单 | `useEffect(fn)` 不写依赖 → 每次渲染都请求 | 依赖 `[role]`，只在角色变化时请求 |
| 卸载后回来 | 直接 `setState` | 清理函数把 `cancelled` 置真，晚到的响应丢弃 |
| 重跑 | 用 `pending` 当依赖 | 单独一个 `reloadKey` 计数，按钮自增 |

<span style="color:#d63384">面试高频：为什么快速切换角色会出现「页面显示上一个角色的工具」？</span>

因为两个请求并发，先发的后到。解决方式有两种：取消标记（本项目）或 `AbortController`；更彻底的做法是给请求带上请求时的 `role`，回来时对比当前 `role` 再写入。

### 7.5 动态表单与受控组件

```tsx
{Object.entries(properties).map(([key, property]) => (
  <input
    value={arguments_[key] ?? ""}
    onChange={(event) =>
      setArguments((current) => ({ ...current, [key]: event.target.value }))
    }
    maxLength={property.maxLength}
    required={selected.input_schema.required?.includes(key)}
  />
))}
```

- 状态用 `Record<string, string>`，<span style="color:#0b7285">更新必须不可变</span>；
- `value ?? ""` 防「受控 → 非受控」警告；
- 换工具要重置参数与结论，否则出现「参数属于 A、结论来自 B」。

### 7.6 展示层细节

- 金额是字符串（`"2850"`），<span style="color:#d63384">原样展示，别 `Number()` 再格式化</span>；
- `created_at` 是 UTC ISO 字符串，展示前用 `new Date(...).toLocaleTimeString("zh-CN", { hour12: false })`；
- 长 JSON 用 `white-space: pre-wrap; word-break: break-word`，否则撑破卡片；
- 列表 `key` 用 `request_id` / `tool.name`，别用数组下标。

### 7.7 一个真实的小债（值得在面试里讲）

`mcp-api.ts` 里 `formatDetail` 与 `llm-api.ts` 重复。当前约束是「新增功能只新增文件」，所以先复刻；等允许改公共层时，应把 `request()` 与 `formatDetail()` 提到 `http.ts` 统一导出。<span style="color:#0b7285">承认重复、说清偿还路径，比假装没有更好。</span>

---

## 八、接口总表（前后端对照）

| 后端路由 | 前端函数 | 说明 |
| --- | --- | --- |
| `GET /mcp/teaching-demo` | `fetchMcpTeachingDemo()` | 教学版数据 |
| `GET /mcp/catalog` | `fetchMcpCatalog(role)` | 能力清单 |
| `POST /mcp/tools/{name}/call` | `callMcpTool(name, arguments, identity)` | 工具调用 |
| `GET /mcp/resources/read` | `readMcpResource(uri)` | 读资源 |
| `POST /mcp/prompts/{name}/render` | `renderMcpPrompt(name, arguments)` | 渲染提示词 |
| `GET /mcp/audit` | `fetchMcpAudit()` | 审计 |

前端统一请求 `/api/...`，Vite 代理去掉 `/api` 前缀（见 `web/vite.config.ts`）。<span style="color:#d63384">路径必须与后端一一对应</span>，代理不会帮你修正 404。

---

## 九、从零复现检查清单

- [ ] `app/schemas/mcp.py`：`Literal` 工具名、`ContractQuery` 不含身份字段、`Decimal` 金额
- [ ] `app/models/mcp.py`：五段分层、`call_tool` 顺序为「存在 → 权限 → 参数 → 执行」
- [ ] `app/models/mcp.py` 的 `__main__`：不阻塞、五段自检全部有输出
- [ ] `app/services/mcp_service.py`：`_execute` 唯一执行路径、审计字段齐全
- [ ] `app/api/mcp.py`：工具调用恒 200；资源 404；提示词 422
- [ ] `app/mcp_server.py`：未装 fastmcp 时可导入、打印指引
- [ ] `app/mcp_app.py`：不改 `main.py` 即可挂载
- [ ] `web/src/mcp-types.ts`：与后端字段一一对应
- [ ] `web/src/mcp-api.ts`：身份头统一、错误文案统一
- [ ] 三个面板：教学版自动加载、实战版切角色、资源/提示词/审计可点
- [ ] `web/mcp.html` + `mcp-main.tsx`：独立入口可访问
- [ ] 学习站第 5 个模块：菜单、演示、学习案例都在
- [ ] `cd web; npm run build` 通过（tsc 严格模式）
- [ ] `/docs` 能看到 6 条 `/mcp/*` 接口

---

## 十、复盘：五个能直接说出口的结论

1. <span style="color:#d63384">协议层与业务层必须分离</span>：注册表是业务的，FastMCP/HTTP 只是传输，换传输不动业务。
2. <span style="color:#d63384">权限校验只有一处</span>：`McpRegistry.call_tool`。两条传输各写一份，迟早分叉。
3. <span style="color:#0b7285">业务结论不等于错误</span>：合同查不到返回 `not_found`；只有越权、参数不合法、工具不存在才用错误码。
4. <span style="color:#0b7285">身份不进参数</span>：stdio 用环境变量、HTTP 用请求头；入参里出现租户就等于让调用方自报权限。
5. <span style="color:#d63384">前端的第一层判断是 `response.ok`，第二层是 `body.ok`</span>，少一层就会把越权当成功。
