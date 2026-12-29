# ERP Study

FastAPI + React 的学习项目：采购异常处理、证据与业务变更单（分层架构练习）。

- 后端：Python 3.12 + FastAPI + Pydantic v2，代码在 `app/`
- 前端：React 18.3 + TypeScript + Vite 5，代码在 `web/`
- 笔记：`note/`（按编号顺序阅读），网页版在 `/notes.html`（文档中心）

## 1. 环境要求

| 依赖 | 版本 |
| --- | --- |
| Python | 3.12 |
| Node.js | 18+ |

## 2. 首次安装

后端依赖（虚拟环境已存在时跳过前两行）：

```powershell
# PowerShell / cmd
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

```bash
# bash / Git Bash / WSL
python -m venv .venv
./.venv/Scripts/python.exe -m pip install -r requirements.txt
```

前端依赖（两种 shell 写法相同）：

```bash
cd web
npm install
```

> **路径写法规则**：PowerShell / cmd 用反斜杠 `\`；bash 系列用正斜杠 `/`。
> bash 里 `\` 是转义符，写成 `.\.venv\Scripts\python.exe` 会被吃掉斜杠，
> 报 `bash: ..venvScriptspython.exe: command not found`。

## 3. 启动（开两个终端）

**终端 1：后端**

```powershell
# PowerShell / cmd
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

```bash
# bash / Git Bash / WSL
./.venv/Scripts/python.exe -m uvicorn app.main:app --reload --port 8000
```

两种 shell 的写法对照（记住这一条就不会再踩）：

| shell | 直接调用解释器 | 激活虚拟环境 |
| --- | --- | --- |
| PowerShell / cmd | `.\.venv\Scripts\python.exe` | `.\.venv\Scripts\Activate.ps1` |
| bash / Git Bash / WSL | `./.venv/Scripts/python.exe` | `source .venv/Scripts/activate` |

**bash 里 `\` 是转义符**，把 PowerShell 的路径原样贴进去会被"吃掉"，报
`bash: ..venvScriptspython.exe: command not found`。判断当前 shell：提示符以 `$` 结尾是 bash，
以 `PS C:\...>` 开头是 PowerShell。

也可以先激活虚拟环境，之后直接用 `python`：

```bash
source .venv/Scripts/activate                  # bash
```

```powershell
.\.venv\Scripts\Activate.ps1                   # PowerShell（若报策略限制，先执行 Set-ExecutionPolicy -Scope Process RemoteSigned）
```

激活后两种 shell 命令相同：

```bash
python -m uvicorn app.main:app --reload --port 8000
```

> **注意**：这里的 `python` 必须是**已激活的虚拟环境**（提示符前有 `(.venv)`）。
> 没激活时 `python` 会落到全局解释器，而依赖只装在 `.venv` 里，启动会报
> `ModuleNotFoundError: No module named 'langgraph'`。
> 最稳的写法始终是直接用虚拟环境解释器，不依赖是否激活：
> `.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000`

`--reload` 表示改完后端代码自动重启（开发环境用）；部署环境要去掉它，避免多进程监听文件。

> 前端学习站与专页会调 LLM、MCP、RAG、OPA 接口，这些路由不在 `app.main:app` 里：
> 一次跑全站用 `app.opa_app:app`（主站 + LLM + MCP + RAG + OPA），只要 LLM + MCP + RAG 用
> `app.rag_app:app`，只要 LLM 用 `app.llm_app:app`，只要 LLM + MCP 用 `app.mcp_app:app`。
>
> ```powershell
> .\.venv\Scripts\python.exe -m uvicorn app.opa_app:app --reload --port 8000
> ```

**终端 2：前端**（两种 shell 写法相同）

```bash
cd web
npm run dev
```

启动后访问：

| 地址 | 说明 |
| --- | --- |
| http://localhost:5173 | 前端学习站（七模块菜单：演示 + 学习案例 + 开发步骤 + 面试题） |
| http://localhost:5173/notes.html | 文档中心：22 篇笔记在线预览，左侧目录、重点/难点高亮、代码一键复制 |
| http://localhost:5173/career.html | 转型路线：后端六层实现过程、Agent 编排、FDE 交付与真实项目全过程 |
| http://localhost:5173/opa.html | OPA 专页：教学版五步 + 实战版评估/执行/审批 + 前端难点 |
| http://localhost:5173/rag.html | RAG 专页：教学版四步 + 实战版检索 + 前端难点 |
| http://localhost:5173/mcp.html | MCP 专页：教学版 + 实战版 + 资源/提示词/审计 |
| http://localhost:5173/llm.html | LLM 专页 |
| http://127.0.0.1:8000/docs | 后端 Swagger 接口文档 |
| http://127.0.0.1:8000/health | 健康检查，返回 `{"status":"ok"}` |

## 4. 前后端如何连起来

前端不写后端域名，统一请求 `/api/...`，由 Vite 代理转发到 `127.0.0.1:8000`
（配置见 `web/vite.config.ts`）。浏览器看到的是同源请求，所以**后端不需要配置 CORS**。

```text
浏览器 → http://localhost:5173/api/evidence/patches
        → Vite 代理去掉 /api
        → http://127.0.0.1:8000/evidence/patches
```

注意：后端必须先启动，否则前端页面能打开但请求会失败（网络错误卡片）。

## 5. 常用命令

| 用途 | 命令（PowerShell） |
| --- | --- |
| 前端类型检查 + 构建 | `cd web; npm run build` |
| 预览构建产物 | `cd web; npm run preview` |
| 运行后端测试 | `.\.venv\Scripts\python.exe -m pytest` |
| MCP 领域自检（不启服务） | `.\.venv\Scripts\python.exe -m app.models.mcp` |
| RAG 自检（不启服务、不联网） | `.\.venv\Scripts\python.exe -m app.api.llamaInde_Rag` |
| OPA 领域自检（不启服务，四条结论） | `.\.venv\Scripts\python.exe -m app.models.opa` |
| MCP 真实 stdio 服务（需 fastmcp） | `.\.venv\Scripts\python.exe -m app.mcp_server` |
| 跑 Pydantic 练习脚本 | `.\.venv\Scripts\python.exe "app\schemas\purchase.py"` |
| 跑证据模型练习脚本 | `.\.venv\Scripts\python.exe "app\schemas\evidence.py"` |

> bash 版只需替换解释器路径：`.\.venv\Scripts\python.exe "app\schemas\purchase.py"`
> → `./.venv/Scripts/python.exe app/schemas/purchase.py`。`cd web; npm run build` 两种 shell 都能用。

> 练习脚本的代码都在文件末尾的 `if __name__ == "__main__":` 里，
> 被 `app` 导入时不会执行，所以不会影响服务启动。

## 6. 常见问题

**端口 8000 被占用**

```text
ERROR: [Errno 10048] error while attempting to bind on address ('127.0.0.1', 8000)
```

说明已有一个后端在跑。先确认再决定是否结束它：

```powershell
Get-NetTCPConnection -LocalPort 8000 -State Listen | Select-Object OwningProcess
Stop-Process -Id <上一步查到的 PID>
```

**端口 5173 被占用**：Vite 会自动换成 5174，看终端输出的地址即可。

**`ModuleNotFoundError: No module named 'langgraph'`**

用全局 Python 启动了服务，不是项目的 `.venv`（`langgraph` 等依赖只在虚拟环境里）。报错栈里如果出现
`...\Programs\Python\Python312\Lib\site-packages\uvicorn\...`，就说明用错解释器了。

```powershell
# 推荐：显式用虚拟环境解释器，不依赖是否激活
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

```powershell
# 或者先激活虚拟环境，再用 python
.\.venv\Scripts\Activate.ps1
python -m uvicorn app.main:app --reload --port 8000
```

自查当前用的是哪个解释器：

```powershell
python -c "import sys; print(sys.executable)"
```

输出里带 `erp-study\.venv` 才是对的。确实要用全局 Python 的话，得在全局再执行一次
`pip install -r requirements.txt`（不推荐，容易和项目环境不一致）。

**`bash: ..venvScriptspython.exe: command not found`**

在 Git Bash 里贴了 PowerShell 的路径写法，`\` 被当成转义符吃掉了：`.\.venv\Scripts\python.exe`
变成了 `..venvScriptspython.exe`。提示符以 `$` 结尾就说明当前是 bash。

```bash
# 直接调用：用正斜杠
./.venv/Scripts/python.exe -m uvicorn app.main:app --reload --port 8000
```

```bash
# 或者先激活虚拟环境，再用 python
source .venv/Scripts/activate
python -m uvicorn app.main:app --reload --port 8000
```

| shell | 直接调用解释器 | 激活虚拟环境 |
| --- | --- | --- |
| PowerShell / cmd | `.\.venv\Scripts\python.exe` | `.\.venv\Scripts\Activate.ps1` |
| bash / Git Bash / WSL | `./.venv/Scripts/python.exe` | `source .venv/Scripts/activate` |

bash 下跑练习脚本同理：`./.venv/Scripts/python.exe app/schemas/purchase.py`。

**前端请求全部失败**：先看 `http://127.0.0.1:8000/health`，后端没起或端口不对。

## 7. 目录结构

```text
app/
├── main.py                 应用入口、路由挂载
├── api/                    HTTP 层：收请求、返状态码
├── schemas/                边界契约：Pydantic 模型（含练习脚本）
├── models/                 领域对象：dataclass + 业务判断（langGraph.py 是教学稿）
├── graphs/                 LangGraph 图定义：采购工作流
├── repositories/           数据来源：模拟库存/合同/预算、发号
└── services/               业务规则：纯函数 + 编排（含工作流 start / resume）
web/
├── vite.config.ts          /api 代理 + 多页构建入口
├── index.html              学习站入口（七模块）
├── notes.html              文档中心入口（22 篇笔记）
├── career.html             转型路线入口（后端 / Agent / FDE）
├── public/notes/           笔记副本 + index.json 清单
└── src/
    ├── types.ts            与 schemas 对应的类型契约
    ├── api.ts              请求封装与错误体解析
    ├── learn-content.ts    七模块讲解内容
    ├── learn-deep.ts       每模块的开发步骤 / 面试题 / 完整文档链接
    ├── learn-tracks.ts     每模块的架构 / Agent / Python / FDE 视角与分岗位面试题
    ├── learn-more.ts       四视角的加厚知识点与补充面试题
    ├── learn-more2.ts      第三层加厚：幂等 / 版本 / 监控 / 交付流程 / 安全评审
    ├── notes-types.ts      文档中心类型与分组
    ├── notes-api.ts        清单与正文请求、错误文案
    ├── notes-markdown.ts   Markdown 渲染：高亮、锚点、链接改写
    ├── notes-main.tsx      文档中心页面
    ├── career-main.tsx     转型路线页（后端 / Agent / FDE 全过程）
    ├── ModuleDocs.tsx      模块内全文阅读器（点「显示全部内容」原地展开）
    └── App.tsx             页面
note/                       学习笔记原文（同步到 web/public/notes）
```

## 8. 主要接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/health` | 健康检查 |
| GET / POST | `/tasks` | 任务列表 / 创建 |
| POST | `/purchases/agent/handle` | 采购异常处理决策 |
| POST | `/evidence/patches` | 起草业务变更单（201） |
| GET | `/evidence/patches/{id}` | 查询变更单（不存在返回 404） |
| POST | `/evidence/patches/{id}/submit` | 提交审批（状态非法返回 409） |
| POST | `/workflows/purchase/run` | 启动采购工作流（LangGraph，201） |
| POST | `/workflows/purchase/{run_id}/approve` | 审批暂停中的工作流（不存在/已结束 404） |
| GET | `/mcp/teaching-demo` | MCP 教学版：分层、概念、规则 + 一次真实调用 |
| GET | `/mcp/catalog` | MCP 能力清单（按 `role` 过滤工具） |
| POST | `/mcp/tools/{tool_name}/call` | 调用 MCP 工具（恒 200，失败看 `ok` / `error.code`） |
| GET | `/mcp/resources/read` | 读取 MCP 资源（URI 不存在 404） |
| POST | `/mcp/prompts/{name}/render` | 渲染 MCP 提示词（参数不匹配 422） |
| GET | `/mcp/audit` | MCP 调用审计（内存最近 50 条） |
| GET | `/rag/teaching-demo` | RAG 教学版：四步拆解、六个概念、六条规则 + 一次真实检索 |
| GET | `/rag/corpus` | RAG 语料清单（doc_id、版本、权限标签，不含正文） |
| POST | `/rag/query` | RAG 检索（身份走 `X-Rag-Tenant` / `X-Rag-Role` 请求头，缺头 422） |
| GET | `/opa/teaching-demo` | OPA 教学版：五步、六概念、六规则 + 五个固定样例 |
| GET | `/opa/policies` | OPA 策略目录：Rego 原文、版本、工具契约 |
| POST | `/opa/evaluate` | 策略评估（身份走 `X-Opa-Tenant` / `X-Opa-Role`，缺头 422；deny 也是 200） |
| POST | `/opa/execute` | 评估并执行：写回 / 建审批单 / 拒绝 |
| POST | `/opa/approvals/{approval_id}/decide` | 审批（403 无审批权、404 单子不存在、409 已处理） |

## 9. 笔记索引

原文在 `note/`，网页版由 `web/public/notes/` 下的同名副本 + `index.json` 清单驱动，
页面入口 `web/notes.html`，渲染用 `marked`（`web/src/notes-markdown.ts`）。
改动笔记后，把 md 复制到 `web/public/notes/`（文件名见下表括号），文档中心立即生效。

页面能力：左侧按模块分组 + 搜索；右侧正文有「重点 / 难点」图例与处数统计、本页目录、
代码块复制、上一篇 / 下一篇；文档之间的 `xx.md` 相对链接已改成站内跳转。

学习站（`/`）每个模块底部都有三块：实际开发怎么操作（带落点文件）、高频面试题（点开看答案）、
对应完整文档（直达文档中心）。

| 文件（网页副本） | 内容 |
| --- | --- |
| `note/目标1.md`（21-goal-1.md）/ `note/目标2.md`（22-goal-2.md） | 学习目标、Pydantic 基础：校验、序列化、易错点 |
| `note/1.项目初始化.md`（01-project-init.md） | 环境搭建与项目初始化过程 |
| `note/2.采购流程分层重构.md`（02-purchase-refactor.md） | 采购流程从单文件到五层 |
| `note/3.证据与变更单分层重构.md`（03-evidence-refactor.md） | 证据 + BusinessPatch 分层与状态机 |
| `note/4.变更单前端工程.md`（04-evidence-frontend.md） | 前端工程化：契约、请求层、架构决策 |
| `note/5.React18学习手册.md`（05-react18-manual.md） | React 18.3 全部 API、重难点、踩坑清单 |
| `note/6.最小业务流程总结.md`（06-min-flow-summary.md） | 最小业务流程的一页速查 |
| `note/7.langGraph教程与重构记录.md`（07-langgraph-refactor.md） | 从教学脚本到可联调接口 + 前端的完整重构过程 |
| `note/8.langGraph详细讲解.md`（08-langgraph-detail.md） | LangGraph 概念逐块拆解：State / 节点 / 条件边 / interrupt |
| `note/9.LLM网关分层重构.md`（09-llm-refactor.md） | LLM 从直连模型到契约 / 路由 / 证据 / 生成 / 审计 |
| `note/10.LLM详细教程.md`（10-llm-tutorial.md） | Messages、Token、上下文窗口、生成参数与 LiteLLM |
| `note/11.LLM实际开发教程.md`（11-llm-practice.md） | 只新增文件的四步：契约 → 服务 → 路由 → 独立入口 |
| `note/12.LLM功能总览与实现路线.md`（12-llm-overview.md） | 教学版与实战版差异、全项目功能清单与实现路线 |
| `note/13.前端完整开发教程.md`（13-frontend-tutorial.md） | 采购 / 变更单 / 工作流 / LLM 四个模块的前端分步实现 |
| `note/14.MCP分层重构与教学实战实现.md`（14-mcp-refactor.md） | MCP 从单文件脚本到分层服务：问题清单、12 步后端、9 步前端、React 难点 |
| `note/15.MCP完整学习教程.md` | MCP 协议、握手、三原语、安全、落地骨架、20 道面试题 |
| `note/16.MCP学习文档.md` | MCP 学习总纲：概念 → 协议 → 服务端 → 前端 → 安全，附导读、自测与速查 |
| `note/17.RAG分层重构与教学实战实现.md` | RAG 从单文件 `llamaInde_Rag.py` 到六层：11 条问题、12 步后端、8 步前端、React 难点 |
| `note/18.RAG完整学习教程.md` | RAG 全链路知识点、评估指标、代码地图与 20 道面试题 |
| `note/19.OPA分层重构与教学实战实现.md` | OPA 从单文件 `opa.py` 到六层：16 条问题、14 步后端、9 步前端、React 难点 |
| `note/20.OPA完整学习教程.md` | OPA / Rego 知识点、审批与幂等、误区表与 20 道面试题 |
