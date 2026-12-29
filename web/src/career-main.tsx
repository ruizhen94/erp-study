// 转型路线页：前端 → 后端 / Agent / FDE。
// 内容全部对照本仓库真实文件，目的是「照着页面就能动手，不用再去翻笔记」。
// 高亮约定与学习站一致：**红字** 重点，__青字__ 难点 / 易错，`代码` 行内代码。

import type { ReactNode } from "react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { RichText } from "./RichText";
import "./styles.css";
import "./career.css";

function Section({
  id,
  no,
  title,
  lead,
  children,
}: {
  id: string;
  no: string;
  title: string;
  lead?: string;
  children: ReactNode;
}) {
  return (
    <section className="card" id={id}>
      <h2>
        <span className="career-kicker">{no}</span>
        {title}
      </h2>
      {lead && <p className="career-lead">{lead}</p>}
      {children}
    </section>
  );
}

function H3({ children }: { children: ReactNode }) {
  return <h3 className="career-h3">{children}</h3>;
}

function List({ items, check = false }: { items: string[]; check?: boolean }) {
  return (
    <ul className={check ? "career-list career-list--check" : "career-list"}>
      {items.map((item, index) => (
        <li key={index}>
          <RichText text={item} />
        </li>
      ))}
    </ul>
  );
}

function Flow({ items }: { items: string[] }) {
  return (
    <ol className="career-flow">
      {items.map((item, index) => (
        <li key={index}>
          <RichText text={item} />
        </li>
      ))}
    </ol>
  );
}

function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <table className="career-table">
      <thead>
        <tr>
          {head.map((cell) => (
            <th key={cell}>{cell}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, rowIndex) => (
          <tr key={rowIndex}>
            {row.map((cell, cellIndex) => (
              <td key={cellIndex}>
                <RichText text={cell} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Code({ text }: { text: string }) {
  return <pre className="career-code">{text}</pre>;
}

function Note({ children, tough = false }: { children: ReactNode; tough?: boolean }) {
  return <p className={tough ? "career-note career-note--tough" : "career-note"}>{children}</p>;
}

const TOC = [
  ["overview", "1. 转型总览"],
  ["backend", "2. 后端开发"],
  ["agent", "3. Agent 开发"],
  ["fde", "4. FDE 交付"],
  ["workday", "5. 真实项目的一天"],
  ["roadmap", "6. 动手路线"],
  ["interview", "7. 面试与简历"],
  ["checklist", "8. 自测清单"],
];

export default function CareerApp() {
  return (
    <main className="page">
      <header className="page__head">
        <h1>转型路线：从写页面到接项目</h1>
        <p>
          会 React 之后，怎么补后端、Agent、FDE 这三块，最后能独立接一个企业项目。
          本页所有例子都来自当前仓库的真实文件，路径可以直接打开对照：
          <a href="/">学习站</a>、<a href="/notes.html">文档中心</a>、
          <a href="/app.html">业务操作台</a>。
          <br />
          <span style={{ color: "#d63384" }}>红色 = 必须掌握 / 面试高频</span>，
          <span style={{ color: "#0b7285" }}>青色 = 难点 / 易错</span>。
        </p>
      </header>

      <div className="career-layout">
        <nav className="career-toc" aria-label="本页目录">
          <strong>目录</strong>
          {TOC.map(([id, label]) => (
            <a key={id} href={`#${id}`}>
              {label}
            </a>
          ))}
        </nav>

        <div className="career-body">
          <Section
            id="overview"
            no="01"
            title="转型总览：哪些能力能带走，哪些必须重学"
            lead="前端的核心能力不是「会写 JSX」，而是「把复杂交互拆成可维护的状态」。这一点在后端同样成立，只是产物从页面变成了接口、图和交付流程。"
          >
            <H3>你已经有的四个可迁移能力</H3>
            <Table
              head={["前端能力", "换到后端 / Agent 的说法", "本项目对照"]}
              rows={[
                ["组件拆分", "分层：路由只收参数，服务编排流程，仓储只管存取", "`app/api` → `app/services` → `app/repositories`"],
                ["状态管理", "状态机：谁能从哪个状态走到哪个状态", "变更单 `drafted → pending_approval → approved → written`"],
                ["接口联调", "契约优先：先定 schema，再写实现", "`app/schemas/*.py` 用 Pydantic 卡字段"],
                ["浏览器调试", "抓包 + 日志 + 最小复现请求", "Network → 后端日志 → `curl` 最小请求"],
              ]}
            />
            <H3>必须换掉的三个习惯</H3>
            <List
              items={[
                "**以界面为中心 → 以数据为中心**：后端不关心你点哪个按钮，只关心「这次请求带了什么业务意图、当前数据是什么状态」。",
                "**校验只放前端 → 双层校验**：前端只挡明显不合法（空值、格式），**真正的规则必须在后端**，因为接口能被任何人直接调用。参考 `web/src/App.tsx` 的 `validate()` 注释。",
                "**出错弹 toast → 用状态码说话**：422 字段不合法、404 对象不存在、409 状态冲突、500 才是真的 bug。错误码是给调用方看的接口契约。",
              ]}
            />
            <H3>三个岗位到底在做什么</H3>
            <Table
              head={["", "后端开发", "Agent 开发", "FDE（交付工程师）"]}
              rows={[
                ["核心产出", "接口、数据模型、状态机、测试", "能跑通又可控的图 / 工具 / 检索链", "客户能验收的系统 + 文档 + 培训"],
                ["每天面对", "schema、SQL、异常、性能", "State、节点、提示词、工具返回值、评测", "客户需求、环境、权限、上线窗口"],
                ["最关键的能力", "**边界清晰**：谁能改数据、什么时候拒绝", "**可控性**：出错能停、能回放、能人工接管", "**把模糊需求翻译成可验收规则**"],
                ["失败长什么样", "接口 500、数据写脏", "模型乱调工具、循环烧钱", "上线当天客户现场跑不通"],
                ["本仓库入口", "`app/opa_app.py`、`app/api/*.py`", "`app/graphs/purchase_graph.py`、`app/mcp_server.py`", "`app/api/opa.py` 的审批与审计、README 部署段"],
              ]}
            />
            <Note>
              学习顺序建议：**先后端基本功，再 Agent 编排，最后 FDE 交付**。
              __反过来最容易翻车__：图上的每个节点本质都是后端逻辑，不会写服务层的人做 Agent，最后一定写成一个大 prompt。
            </Note>
          </Section>

          <Section
            id="backend"
            no="02"
            title="后端开发：用本仓库当教材，跑通一次完整需求"
            lead="不背框架 API。先看清楚「一个需求从契约到测试要经过哪几层」，然后在仓库里照着加一个接口，比看十篇教程有用。"
          >
            <H3>2.1 目录就是架构（六层）</H3>
            <Table
              head={["层", "本仓库文件", "只负责什么", "不许做什么"]}
              rows={[
                ["契约 schemas", "`app/schemas/purchase.py`、`evidence.py`", "字段、类型、约束、示例", "写业务判断、查库"],
                ["领域 models", "`app/models/opa.py`、`rag.py`、`llm.py`", "纯规则与纯函数：状态机、打分、切块", "碰数据库、碰 HTTP"],
                ["仓储 repositories", "`app/repositories/*.py`", "存、取、按 id 查、按条件筛", "决定业务该不该做"],
                ["编排 services", "`app/services/*_service.py`", "组合：取数 → 判断 → 改状态 → 落库", "解析 HTTP、拼响应文案"],
                ["路由 api", "`app/api/*.py`", "收参数、调用服务、把异常映射成状态码", "写业务分支"],
                ["装配 app", "`app/main.py` → `mcp_app.py` → `opa_app.py`", "挂路由、建表、生命周期", "写业务"],
              ]}
            />
            <Note tough>
              __判断分层有没有做对的土办法__：把 `app/api` 全删掉，服务层和领域层应该还能被测试直接调用；
              反过来把数据库换成内存字典，`app/api` 一行都不用改。
            </Note>

            <H3>2.2 一次需求的完整落地：以「变更单提交」为例</H3>
            <Flow
              items={[
                "**定契约**：`app/schemas/evidence.py` 定义 `PatchDraftIn` / `BusinessPatch`。字段名、类型、必填、金额格式一次说清；前端 `web/src/types.ts` 照着写一份。验收：前端能不看文档拼出合法请求。",
                "**写领域规则**：状态机放 `app/models/evidence.py`，只回答「`drafted` 能不能到 `pending_approval`」。**规则写在这里，接口、图、定时任务都能复用**。",
                "**写仓储**：`app/repositories/evidence_repository.py` 提供 `save / get / list`。仓储不知道什么叫「已提交」，它只会存和取。",
                "**写服务**：`app/services/evidence_service.py` 的 `submit_patch()` 做三件事：取单（没有就抛 `PatchNotFound`）→ 用状态机校验（不合法抛领域异常）→ 改状态落库。",
                "**挂路由**：`app/api/evidence.py` 里 `POST /evidence/patches/{patch_id}/submit`，捕获 `PatchNotFound` 转 404，捕获状态冲突转 **409**。__不要把 `except Exception` 一把兜成 500__。",
                "**写测试**：`pytest` + `httpx`，用 `TestClient` 直接打接口：起草返回 201、重复提交返回 409、查不存在的单返回 404。测试只断言状态码和关键字段，不比对整段 JSON。",
                "**前端接入**：`web/src/api.ts` 里封一个 `submitPatch()`，把 409 当成「业务提示」而不是「系统错误」展示；`App.tsx` 里按钮 `disabled={patch.status !== \"drafted\"}` 是体验层，**后端 409 才是真正的闸门**。",
              ]}
            />
            <Note>
              **顺序不能反**：先契约、再规则、最后接口。反过来先写路由，最后一定把校验和业务散在 `@router.post` 里。
            </Note>

            <H3>2.3 Python 最小必备（给前端看的对照表）</H3>
            <Table
              head={["JS / TS", "Python 对应", "容易踩的点"]}
              rows={[
                ["对象字面量 `{a: 1}`", "`dict` / `dataclass` / Pydantic 模型", "__三者的区别要分清__：`dict` 无校验，`dataclass` 有类型无校验，Pydantic **运行时校验**"],
                ["`interface`", "类型注解 / Pydantic `BaseModel`", "类型注解只在开发期，接口边界必须靠 Pydantic 真正拦住"],
                ["`try/catch`", "`try/except` + 自定义异常", "**异常要有语义**（`PatchNotFound`），不要全抛 `Exception`"],
                ["`async/await`", "`async def` + 同步函数也能跑", "FastAPI 里同步 `def` 会进线程池，__别在同步函数里调阻塞 IO 库又以为是异步__"],
                ["`JSON.parse`", "`model_validate()` / `model_dump()`", "出入参各一套模型，**不要直接把 ORM 对象丢回前端**"],
                ["`npm i` + `package.json`", "`venv` + `requirements.txt`", "命令要用 venv 里的解释器，见下面的启动命令"],
              ]}
            />
            <Code
              text={`# 在 erp-study 目录启动全站后端（8000）
.\\.venv\\Scripts\\python.exe -m uvicorn app.opa_app:app --reload --port 8000

# 只想跑最小的任务 / 采购 / 证据 / 工作流
.\\.venv\\Scripts\\python.exe -m uvicorn app.main:app --reload --port 8000

# 测试
.\\.venv\\Scripts\\python.exe -m pytest -q`}
            />

            <H3>2.4 后端必须会的八个机制</H3>
            <Table
              head={["机制", "一句话", "本仓库落点"]}
              rows={[
                ["状态码语义", "422 字段错、404 不存在、**409 状态冲突**、500 才是 bug", "`app/api/evidence.py`"],
                ["依赖注入", "租户 / 用户这种横切信息在路由层解析，服务层只收结构化对象", "`PolicyScope` 贯穿 OPA 服务"],
                ["幂等", "同一业务键重复请求，结果必须一致且不重复写", "`find_write_back` 在**建审批单之前**判断"],
                ["金额精度", "钱不用浮点。本项目单价按字符串传输，服务端再按 Decimal 规则处理", "`web/src/App.tsx` 的 `unit_price`"],
                ["重试", "只重试可恢复错误，且**必须有上限**", "图里 `retry_count`、供应商 `SUP-TIMEOUT` 演示"],
                ["审计", "谁、什么时候、对什么、做了什么决定，全部留痕", "`GET /mcp/audit`、OPA 决策记录"],
                ["配置", "密钥只从环境变量来，__日志和 repr 里不能出现__", "`app/models/llm.py` 的 `api_key = field(repr=False)`"],
                ["健康检查", "上线第一件事是能探活", "`GET /health`"],
              ]}
            />

            <H3>2.5 后端最常见的八个坑</H3>
            <List
              items={[
                "__规则写在路由里__：换个入口（图、定时任务、脚本）就要复制一遍，最后三份规则不一致。",
                "__只在前端校验__：抓包改一个数字就能绕过，金额、数量、权限必须后端再算一次。",
                "__用浮点算钱__：`0.1 + 0.2` 永远不等于 `0.3`，对账差一分钱能查一天。",
                "__异常全吞成 500__：调用方拿不到可判断的信息，前端也没法给出正确提示。",
                "__循环里查库__：列表接口 N+1，数据一多就崩，先批量取再在内存里拼。",
                "__时间不带时区__：存本地时间，跨时区客户一定出问题，统一 UTC + 展示层转。",
                "__日志打印密钥 / 身份证__：合规一票否决，脱敏要在写日志那一层做。",
                "__改 schema 不兼容老前端__：加字段要可选，删字段要先发版观察，别指望前端和你同时上线。",
              ]}
            />

            <H3>2.6 本阶段动手验收</H3>
            <List
              check
              items={[
                "在 `app/schemas` 新增 `MonthlyReportQuery`，在 `app/api` 新增 `GET /reports/monthly`，返回本月按供应商汇总的采购金额。",
                "金额字段用字符串或 Decimal，接口返回里带 `total`、`currency`、`generated_at`（UTC）。",
                "异常路径：月份格式错 → 422；没有数据 → 200 + 空数组（**不要 404**）。",
                "补两条 pytest：正常返回结构、月份非法返回 422。`pytest -q` 全绿。",
                "前端在 `web/src/api.ts` 加一个方法并在任意页面渲染出来，确认代理 `/api` → 8000 正常。",
              ]}
            />
          </Section>

          <Section
            id="agent"
            no="03"
            title="Agent 开发：把不确定的模型，关进确定的流程里"
            lead="Agent 的本体不是提示词，是「状态 + 节点 + 条件边 + 工具 + 审批 + 审计」。模型只是其中一个节点，它可以被 mock 替换。"
          >
            <H3>3.1 先判断：这个需求到底要不要 Agent</H3>
            <Table
              head={["情况", "该用什么", "理由"]}
              rows={[
                ["步骤固定、规则明确", "普通服务 / 规则函数", "`purchase_service.decide()` 就是纯规则，**不需要模型**"],
                ["步骤随数据变化、要用外部工具", "工作流图 + 少量模型节点", "图保证可控，模型只负责「理解与生成」"],
                ["需要人拍板、要留痕", "图 + interrupt + 审批单", "人工审批是流程的一部分，不是 UI 弹窗"],
                ["只是把结果说得更好听", "一次 LLM 调用（网关）", "别为了 Agent 而 Agent，成本高还难测"],
              ]}
            />
            <Note tough>
              __最常见的过度设计__：用模型决定「要不要建采购单」。
              正确答案是规则算（库存、合同、预算），模型只写摘要、解释原因。
            </Note>

            <H3>3.2 图的六个节点（对照 `app/graphs/purchase_graph.py`）</H3>
            <Table
              head={["节点", "做什么", "失败时"]}
              rows={[
                ["`collect_evidence`", "收集库存 / 合同 / 预算证据，写入 `evidence_refs`", "证据缺失 → 直接结束，不猜"],
                ["`draft_business_patch`", "生成变更单草稿（结构化字段，不是一段话）", "字段不全 → 回退补证据"],
                ["`policy_check`", "调策略：允许 / 需审批 / 拒绝", "策略不可用 → **默认拒绝**"],
                ["`request_approval`", "`interrupt` 挂起，把载荷交给审批系统", "超时未批 → 保持挂起，不自动放行"],
                ["`write_back_erp`", "按幂等键写回，失败可重试", "`SUP-TIMEOUT` 演示重试，**有上限**"],
                ["`finish_denied`", "记录拒绝原因，什么都不写", "—"],
              ]}
            />
            <List
              items={[
                "**条件边示例**：数量 ≥ 50 → `request_approval`；物料 `BLOCKED-1` → `finish_denied`；供应商 `SUP-TIMEOUT` → 写回失败进重试。规则在代码里，不在提示词里。",
                "`node_path` 把走过的节点按顺序记下来，前端 `App.tsx` 直接渲染成路径条，__排障时先看它走到哪一步__。",
              ]}
            />

            <H3>3.3 State 设计三条原则</H3>
            <List
              items={[
                "**只放可序列化的业务数据**：`task_id / material_id / supplier_id / quantity / evidence_refs / business_patch / policy_decision / approval_status / writeback_result / retry_count / node_path`。不放数据库连接、不放类实例。",
                "**每个节点只改自己那一段**：收集节点写证据，草稿节点写 patch，策略节点写 decision。__大家都往一个 `message` 里塞字符串，图就没法测了__。",
                "**状态即快照**：有了 checkpoint，任何一个 `run_id` 都能回放，出问题能回答「当时它看到了什么」。",
              ]}
            />
            <Note>
              **checkpoint 要选对存储**：仓库用 `MemorySaver` 是为了演示，__进程一重启，等审批的单子就全丢了__。
              生产换 Postgres / Redis，并且 `thread_id` 要和 `run_id` 对齐。
            </Note>

            <H3>3.4 工具层：MCP 的角色</H3>
            <Table
              head={["类型", "本项目实现", "设计要点"]}
              rows={[
                ["tool", "`contract_lookup` / `contract_status` / `contract_evidence`", "**只读优先**；入参只收 id；返回结构化 JSON 而不是自然语言"],
                ["resource", "`contract://schema`、`contract://policy/permission`", "把「数据长什么样、谁能用」暴露给模型和人都能读"],
                ["prompt", "`summarize_contract`", "提示词也要版本化，改一次要能追溯"],
              ]}
            />
            <List
              items={[
                "调用入口：`POST /mcp/tools/{tool_name}/call`、`GET /mcp/resources/read`、`POST /mcp/prompts/{name}/render`，目录 `GET /mcp/catalog`。",
                "**每次工具调用写审计**：`GET /mcp/audit` 能看到谁、调了什么、带了什么参数、结果如何。",
                "__工具不要返回一大段 HTML / 自然语言__：模型解析不稳，前端也没法展示。返回字段，让人和模型各自组装。",
              ]}
            />

            <H3>3.5 模型层与检索层</H3>
            <List
              items={[
                "**LLM 网关**（`POST /llm/purchase-summary`）：统一出口，做模型路由、超时、降级、成本与审计。__没有配 `LLM_API_KEY` 时走本地 mock__，保证离线也能跑通全流程——这点对交付极其重要。",
                "**结构化输出**：要 JSON 就给 schema，并且**服务端再校验一次**；模型给的东西一律当作「不可信输入」。",
                "**RAG**（`POST /rag/query`）：句子边界切块，`chunk_size` 默认 120；先按 `visible_to(scope)` 过滤权限再召回，__绝不能先召回再过滤__，否则越权内容已经进了上下文。",
                "回答必须带引用（chunk 来源），没有引用的结论一律当作「模型猜的」。",
              ]}
            />

            <H3>3.6 策略与审批：Agent 的刹车</H3>
            <Table
              head={["机制", "实现", "为什么这样设计"]}
              rows={[
                ["默认拒绝", "Rego 里 `default allow := false`", "策略漏写时，结果是拒绝而不是放行"],
                ["风险不由调用方自报", "`data.tool_contracts[tool.name]` 从服务端注册表取", "否则请求里写 `risk_level: low` 就能绕过审批"],
                ["三种去向", "允许写回 / 建审批单 / 直接拒绝", "`next_step` 只有三种，前端不用猜"],
                ["幂等先于建单", "先 `find_write_back`，再建审批单", "重复点按钮不会产生两张审批单"],
                ["人工决定", "`POST /opa/approvals/{id}/decide`", "审批结果进状态，图和审计都能看到"],
              ]}
            />

            <H3>3.7 一个 Agent 需求的开发顺序</H3>
            <Flow
              items={[
                "**画出正常路径**：输入、输出、中间要拿哪些证据，先纸笔，别写代码。",
                "**定义 State**：字段、类型、谁写谁读。",
                "**用假数据跑通整张图**：模型和工具先 mock，确保条件边、重试、拒绝都能走到。",
                "**接真实工具**：先只读工具，确认权限和返回结构。",
                "**接模型**：只让它做摘要 / 抽取 / 解释，输出必须过 schema 校验。",
                "**加审批与审计**：不可逆动作前必须有 interrupt，所有决策落审计。",
                "**做评测**：固定 10–20 条样例（正常 / 边界 / 恶意），每次改提示词或规则都跑一遍。",
                "**压与降级**：超时、重试上限、限流、模型不可用时的模板兜底。",
              ]}
            />

            <H3>3.8 Agent 常见坑</H3>
            <List
              items={[
                "__把业务规则写进提示词__：模型这次听懂了，下次不一定；规则必须在代码或策略里。",
                "__工具没有超时和重试上限__：一次网络抖动就能把整条链路挂住。",
                "__失败后重复写__：没有幂等键，重试等于重复下单。",
                "__上下文塞全量数据__：贵、慢、还容易把无关内容当依据；先检索再拼。",
                "__审批只做在界面上__：绕过前端直接调接口就没人管了，审批必须是服务端状态。",
                "__不记录 node_path 与决策依据__：出问题只能靠猜，客户也不信。",
                "__内存 checkpoint 宣称「可恢复」__：重启即丢，别写进方案。",
              ]}
            />
          </Section>

          <Section
            id="fde"
            no="04"
            title="FDE 交付：把「能用」变成「验收通过」"
            lead="FDE（Forward Deployed Engineer）不是售前，也不是驻场运维。核心是把客户嘴里的模糊需求，变成一组可验收的规则，并保证它在客户的环境里真的跑起来。"
          >
            <H3>4.1 角色边界</H3>
            <Table
              head={["", "主要关心", "交付时最容易越界的地方"]}
              rows={[
                ["售前", "能不能签、值多少钱", "口头承诺功能，最后落到你头上"],
                ["PM", "排期、范围、资源", "范围蔓延没人拦"],
                ["后端", "接口、数据、稳定", "不知道客户真实数据有多脏"],
                ["**FDE**", "**现场能不能跑、客户认不认**", "既写代码又对客户，__容易被当成万能接口人__"],
              ]}
            />

            <H3>4.2 项目八阶段：每个阶段你交什么</H3>
            <Table
              head={["阶段", "你要做的事", "产出物", "客户在等什么"]}
              rows={[
                ["1 售前 POC", "用真实感的数据跑一遍主流程", "能点的 demo + 假设清单", "「这东西跟我业务像不像」"],
                ["2 现场调研", "看流程、看系统、看数据、看权限", "系统清单 + 数据样本", "你懂不懂我们的活"],
                ["3 需求澄清", "把「自动采购」拆成可验收规则", "需求表（触发 / 输入 / 输出 / 例外 / 谁批）", "范围到底多大"],
                ["4 方案与边界", "写清做什么、不做什么、依赖谁", "方案一页纸 + 接口清单", "多久能用、要谁配合"],
                ["5 数据与权限", "字段映射、样本、脱敏、账号申请", "映射表 + 权限矩阵", "数据能不能出去"],
                ["6 联调试运行", "真实单据跑、对账、异常路径演练", "问题清单 + 修复记录", "会不会出错、出错怎么办"],
                ["7 上线培训", "切换方案、回滚、手册、培训", "上线检查单 + 操作手册", "我们的人会不会用"],
                ["8 验收移交", "验收单、SLA、值班表、复盘", "验收单 + 复盘报告", "出问题找谁"],
              ]}
            />

            <H3>4.3 需求澄清表（直接照这个问）</H3>
            <Table
              head={["问题", "为什么必须问", "问不清的后果"]}
              rows={[
                ["这件事现在是谁在做？多久做一次？", "确认频次与真实痛点", "做了个没人用的功能"],
                ["触发条件是什么？", "决定是定时、事件还是人工点", "__做成手动，客户要自动__"],
                ["输入从哪个系统来、字段叫什么？", "决定接口与映射工作量", "联调时才发现字段对不上"],
                ["输出写回哪里？失败了怎么办？", "决定幂等、重试、人工兜底", "重复下单 / 数据不一致"],
                ["谁有权批准？批不了怎么办？", "决定审批流与超时策略", "流程卡死，业务停摆"],
                ["怎么算验收通过？", "决定测试用例和验收单", "做完不认账，无限返工"],
              ]}
            />
            <Note>
              **把「智能」翻译成规则**：客户说「要能自动判断该不该采购」，你要回的是
              「库存低于安全库存、合同在有效期内、金额不超过预算 → 建单；否则挂起并说明原因」。
              能被写成 if 的部分先写成 if，剩下真的需要理解文本的部分才交给模型。
            </Note>

            <H3>4.4 上线检查单（十项，缺一项都别上线）</H3>
            <List
              check
              items={[
                "`/health` 能探活，监控已接告警（不是只看日志）。",
                "数据库已备份，且**实际恢复演练过一次**。",
                "回滚方案写清楚：回滚到哪个版本、要不要回滚数据、谁执行。",
                "灰度或白名单：先 1 个部门 / 1 类单据，观察后再放量。",
                "权限核对：账号、角色、数据可见范围与权限矩阵一致。",
                "超时与限流：外部接口超时、重试上限、并发上限都有值。",
                "降级路径：模型不可用 → 模板摘要；策略不可用 → **默认拒绝**。",
                "日志与审计保留：谁在什么时候做了什么决定，可查询。",
                "异常演练：断网、超时、重复提交、越权各跑一遍。",
                "联系人清单：客户侧业务、IT、你的升级路径，写在一页纸上。",
              ]}
            />

            <H3>4.5 客户沟通：三句话与五个不承诺</H3>
            <List
              items={[
                "**「我先确认一下，今天下班前给你准确答复。」**——不确定的事不要当场编，编一次后面全是坑。",
                "**「这个能做，但需要你们提供 X，否则只能用 Y 方案。」**——把依赖说在前面，别自己扛。",
                "**「现在的问题是 A，影响是 B，我建议 C，今天先做 D 止血。」**——事故沟通按这个句式，客户要的是确定感。",
                "__不承诺准确率 / 不承诺「完全自动」/ 不承诺具体到天的工期 / 不承诺绕过客户的安全流程 / 不承诺免费加需求__。",
              ]}
            />

            <H3>4.6 出事故怎么处理（四步）</H3>
            <Flow
              items={[
                "**止血**：先关开关 / 切回滚版本 / 停自动写回，别一边查一边继续写脏数据。",
                "**定位**：拿 `run_id` 和 `node_path` 还原走到了哪一步，看审计里的输入和决策。",
                "**修复**：最小改动 + 一条回归测试，避免同类问题再来一次。",
                "**复盘**：时间线、根因、影响面、改进项和负责人，__复盘不追责，追的是机制__。",
              ]}
            />

            <H3>4.7 交付文档清单</H3>
            <List
              items={[
                "`README`：怎么装、怎么起、端口、依赖、常见报错。",
                "接口清单：路径、方法、入参、出参、错误码（**409 / 422 要写清触发条件**）。",
                "权限矩阵：角色 × 功能 × 数据范围，客户 IT 会拿这个做评审。",
                "运维手册：启停、备份、日志位置、扩容、告警处理。",
                "培训材料：一页流程图 + 三个真实场景演示 + 常见问题。",
                "验收单：验收项、用例、结果、双方签字——**没有验收单，项目永远不算结束**。",
              ]}
            />
          </Section>

          <Section
            id="workday"
            no="05"
            title="真实项目的一天：协作、评审、排障"
            lead="技术之外，决定你能不能留下来的，是「别人能不能顺利和你协作」。"
          >
            <H3>5.1 一周的节奏</H3>
            <Table
              head={["时间点", "发生什么", "你要准备什么"]}
              rows={[
                ["周一需求会", "客户 / PM 讲这周要什么", "带问题清单，不带「都能做」"],
                ["周一拆任务", "把需求拆成接口 + 图节点 + 页面", "先定契约，前后端才能并行"],
                ["周三对齐", "联调前互看字段和错误码", "一页接口表，别口头对"],
                ["周四联调", "真实数据跑主流程 + 异常路径", "最小复现请求、日志片段"],
                ["周五回归", "跑测试、更新文档、准备演示", "演示脚本：三步能讲清价值"],
              ]}
            />

            <H3>5.2 提交与评审</H3>
            <List
              items={[
                "分支：`feat/xxx`、`fix/xxx`；一次提交只做一件事，**提交信息写「为什么」而不是「改了啥」**。",
                "PR 描述四段：背景、改了什么、怎么验证、风险与回滚。",
                "评审重点（按顺序）：分层有没有越界 → 错误码对不对 → 幂等和并发 → 日志与审计 → 测试覆盖。",
                "__最容易被退回的 PR__：路由里写业务、异常全 500、无测试、改了契约没说。",
              ]}
            />

            <H3>5.3 排障顺序（照这个来，别乱试）</H3>
            <Flow
              items={[
                "看浏览器 Network：状态码、响应体、请求体是否符合契约。",
                "看后端日志：有没有异常栈、有没有走到对应服务方法。",
                "用 `curl` 发一条最小请求，排除前端干扰。",
                "看数据：状态是不是你以为的状态（`drafted` 还是 `pending_approval`）。",
                "看审计 / `node_path`：图和工具到底走了哪条边。",
                "最后才怀疑环境：端口、代理、venv、环境变量。",
              ]}
            />
          </Section>

          <Section
            id="roadmap"
            no="06"
            title="动手路线：六个阶段，每阶段都有验收标准"
            lead="不讲「几天学会」。只讲每一阶段你在这个仓库里改什么、改完拿什么证明自己会了。"
          >
            <Table
              head={["阶段", "目标", "在本仓库做什么", "验收标准"]}
              rows={[
                [
                  "1 读链路",
                  "看懂一次请求怎么走完六层",
                  "从 `POST /purchases/agent/handle` 一路读到 `purchase_service.decide()`",
                  "能口述每层职责，并指出规则写在哪一行",
                ],
                [
                  "2 加只读接口",
                  "会写契约 + 仓储 + 路由 + 测试",
                  "新增 `GET /reports/monthly`",
                  "pytest 两条通过，前端能渲染",
                ],
                [
                  "3 加业务规则",
                  "会做状态机与错误码",
                  "给变更单加「已批准才能写回」的校验",
                  "非法流转返回 409 且测试覆盖",
                ],
                [
                  "4 加图节点",
                  "会改 State、加条件边、用 interrupt",
                  "在 `purchase_graph` 增加「通知采购员」节点",
                  "`node_path` 出现新节点，审批恢复后能继续",
                ],
                [
                  "5 加工具与策略",
                  "会做 MCP 工具 + OPA 规则 + 审计",
                  "新增 `budget_lookup` 工具并加一条审批策略",
                  "越权调用被拒、审计有记录",
                ],
                [
                  "6 交付演练",
                  "会写方案、检查单、培训稿",
                  "给这个仓库写一份上线检查单 + 一页培训稿",
                  "同事照文档能在新机器跑起来",
                ],
              ]}
            />
            <Note>
              **每一阶段都要留下证据**：一条测试、一段演示、一页文档。
              面试时你说「我做过」，对方问「怎么验证的」，答不上来就等于没做过。
            </Note>
          </Section>

          <Section
            id="interview"
            no="07"
            title="面试与简历：同一道题，三种答法"
            lead="面试官不只听结论，他在判断你是「背过」还是「踩过坑」。"
          >
            <H3>7.1 同一道题的三层答法</H3>
            <p className="career-lead">题目：「怎么保证 Agent 不会乱改业务数据？」</p>
            <Table
              head={["岗位", "回答骨架"]}
              rows={[
                [
                  "后端",
                  "**规则在服务端**：模型只产出结构化草稿，写回前过状态机 + 策略；写回带幂等键，重复请求不重复落库；所有异常映射成明确状态码。",
                ],
                [
                  "Agent",
                  "**不可逆动作前放 interrupt**：图里在 `write_back` 前挂起等人工；工具只读优先、风险等级来自服务端注册表；`node_path` + 审计保证可回放；失败重试有上限。",
                ],
                [
                  "FDE",
                  "**先和客户把「什么情况必须人批」写进需求表**：金额阈值、供应商白名单、跨部门单据；上线先灰度一个部门，异常演练跑一遍，出问题能一键停自动写回。",
                ],
              ]}
            />

            <H3>7.2 高频十二题（能答出取舍才算过）</H3>
            <List
              items={[
                "为什么用 Pydantic 而不是 dataclass 做接口契约？",
                "409 和 422 你怎么划分？举一个本项目的例子。",
                "幂等键怎么设计？为什么要在建审批单之前判断？",
                "LangGraph 的 State 里为什么不能放数据库连接？",
                "checkpoint 用内存会有什么问题？生产怎么换？",
                "工具返回自然语言会带来哪些具体问题？",
                "RAG 为什么必须「先过滤权限再召回」？",
                "策略为什么默认拒绝？漏写规则时你希望发生什么？",
                "模型不可用时你的降级方案是什么？",
                "怎么证明你的 Agent 改动没有变差？（评测集）",
                "客户要求「完全自动、不许人工审批」，你怎么谈？",
                "上线当晚发现写回重复，你的止血顺序是什么？",
              ]}
            />

            <H3>7.3 简历三条模板</H3>
            <List
              items={[
                "**分层重构**：把采购 / 证据 / 工作流拆成契约-领域-仓储-编排-路由五层，接口错误码统一（409 状态冲突 / 422 字段非法），补 pytest 覆盖主流程与异常路径。",
                "**Agent 编排**：用 LangGraph 实现「收集证据 → 生成变更单 → 策略判断 → 人工审批 → 幂等写回」，审批用 interrupt 挂起恢复，`node_path` + 审计支持回放排障。",
                "**交付**：独立完成客户现场调研、需求澄清表、权限矩阵、上线检查单与培训材料，灰度上线后按验收单交付，异常场景（超时 / 重复提交 / 越权）均演练通过。",
              ]}
            />
            <Note tough>
              __别写「精通」__。写清楚你做了什么、边界在哪、怎么验证。
              「我做过一个 Agent」远不如「我给它加了审批和幂等，重复提交不会重复下单，有测试证明」。
            </Note>
          </Section>

          <Section
            id="checklist"
            no="08"
            title="自测清单：能全部打勾，就可以接活了"
            lead="打不了勾的项，回到对应章节和仓库文件补，不用重新看一遍教程。"
          >
            <H3>后端</H3>
            <List
              check
              items={[
                "能说清六层各自职责，并指出本项目任意一个接口的调用链。",
                "能独立新增一个带契约、仓储、路由、测试的接口。",
                "能正确使用 404 / 409 / 422，并说明触发条件。",
                "能给写操作设计幂等键，并解释为什么放在建单之前。",
                "金额、时间、日志脱敏这三件事不会写错。",
              ]}
            />
            <H3>Agent</H3>
            <List
              check
              items={[
                "能判断一个需求该用规则还是该用模型。",
                "能画出 State 字段并说明谁写谁读。",
                "能在图里加一个节点和一条条件边，不破坏已有路径。",
                "能解释 interrupt 恢复需要什么（thread_id / checkpoint 存储）。",
                "能设计一个只读优先、返回结构化的工具，并接上审计。",
                "能说清策略默认拒绝、风险不由调用方自报的原因。",
              ]}
            />
            <H3>FDE</H3>
            <List
              check
              items={[
                "能把一句模糊需求拆成触发、输入、输出、例外、审批、验收六项。",
                "能独立写上线检查单，并解释每一项不做的后果。",
                "能在事故里先止血再定位，并按四步法复盘。",
                "能对客户说「不」，并给出替代方案与依赖条件。",
                "交付物六件套（README、接口表、权限矩阵、运维手册、培训稿、验收单）能独立产出。",
              ]}
            />
            <p className="career-tagline">
              建议顺序：后端清单 → Agent 清单 → FDE 清单。每勾一项，就在仓库里留一条测试或一页文档作为证据。
            </p>
          </Section>
        </div>
      </div>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <CareerApp />
  </StrictMode>,
);
