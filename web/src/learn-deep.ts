// 学习站的「深水区」内容：每个模块补充两块——
// 1. 实际开发怎么操作：照做就能落地的步骤，顺序按后端 → 前端；
// 2. 高频面试题：问题 + 能直接说出口的答案，答案是结论优先，不绕。
// 另外附上该模块对应的完整文档，点过去直接在文档中心读原文。
// 放在独立文件里，learn-content.ts 只保留「讲解型」内容，两者互不干扰。

import type { ModuleKey } from "./learn-content";

export interface DevStep {
  title: string;
  detail: string;
  /** 对应的落点文件或接口，方便边看边点开源码 */
  where: string;
}

export interface InterviewQA {
  q: string;
  a: string;
}

export interface DocLink {
  label: string;
  /** 文档中心 index.json 里的 id */
  docId: string;
}

export interface DeepDive {
  /** 这块内容的一句话说明 */
  intro: string;
  steps: DevStep[];
  interview: InterviewQA[];
  docs: DocLink[];
}

export const DEEP_DIVE: Record<ModuleKey, DeepDive> = {
  purchase: {
    intro:
      "采购模块最小但最完整：一条规则链 + 一个接口 + 一个表单。照着这个顺序做，前端不需要理解库存业务也能接对。",
    steps: [
      {
        title: "先定契约，再写规则",
        detail:
          "入参只放业务意图：action / material_id / supplier_id / quantity / requester，并加 extra=\"forbid\"；出参 action 仍用同一个 Literal，total_amount 用 Decimal。契约先行，前端可以直接按字段生成类型。",
        where: "app/schemas/purchase.py",
      },
      {
        title: "规则写成纯函数",
        detail:
          "库存够不够、合同是否有效、预算是否可用，三条判断放在领域层，输入是数据、输出是 action + reason，不查库、不拼 SQL，这样单测不用起服务。",
        where: "app/models/purchase.py",
      },
      {
        title: "仓储只负责取数",
        detail:
          "演示环境用固定假数据（可用库存 3、安全库存 10、合同 valid、预算 available）。想验证 hold，改这里的数据，不要在前端造假。",
        where: "app/repositories/purchase_repository.py",
      },
      {
        title: "服务层编排 + 生成单号",
        detail:
          "取三条数据 → 调领域函数 → 需要建单时生成 purchase_no，并用 Decimal 算 total_amount。服务层不抛业务异常：hold 也是正常返回。",
        where: "app/services/purchase_service.py",
      },
      {
        title: "路由只做三件事",
        detail:
          "声明路径 POST /purchases/agent/handle、声明 response_model、把入参交给服务层。422 由 Pydantic 自动产生，路由里不写 if 校验。",
        where: "app/api/purchases.py",
      },
      {
        title: "前端类型对齐 Literal",
        detail:
          "types.ts 里写 type ActionName = \"create_purchase_request\" | \"hold\"，与后端一字不差；请求层统一处理 {detail: string} 与 {detail: [{loc,msg}]} 两种错误体。",
        where: "web/src/types.ts + web/src/api.ts",
      },
      {
        title: "组件只按 action 渲染",
        detail:
          "提交后按返回的 action 渲染「已建单」或「已挂起」两张卡片，reason 直接给人看；金额字符串原样展示，不做 Number() 再格式化。",
        where: "web/src/PurchasePlayground.tsx",
      },
    ],
    interview: [
      {
        q: "库存、合同、预算的判断为什么不放在前端？",
        a: "规则属于业务，放前端会出现两套真相，改规则要发两次版；而且前端拿不到可信的库存与预算。前端只提交意图、按 action 渲染结果。",
      },
      {
        q: "同样是「没建单」，422 和 hold 有什么区别？",
        a: "422 是契约层拦下的非法输入（quantity<=0、缺 requester、多传字段），请求根本没进业务；hold 是业务结论，HTTP 200，说明单据合法但当前不该下单。",
      },
      {
        q: "金额为什么用 Decimal，还要序列化成字符串？",
        a: "浮点数算钱会出现 0.1+0.2 的误差；Decimal 保证精确，model_dump(mode=\"json\") 输出字符串避免 JSON 数字丢精度，前端原样展示即可。",
      },
      {
        q: "分层以后怎么证明重构没改坏行为？",
        a: "领域函数是纯函数，直接对三条规则做断言；接口层用 TestClient 覆盖 200/422；再跑一遍前端固定样例（7 条）做回归。",
      },
    ],
    docs: [
      { label: "02 采购异常处理分层重构", docId: "02-purchase-refactor" },
      { label: "06 最小业务流程总结", docId: "06-min-flow-summary" },
      { label: "13 前端完整开发教程", docId: "13-frontend-tutorial" },
    ],
  },

  evidence: {
    intro:
      "变更单是「证据 + 风险 + 状态机」的组合题。开发顺序反过来最容易踩坑：先写表单，最后发现后端不认这些字段。",
    steps: [
      {
        title: "入参只收业务意图",
        detail:
          "PatchDraftIn 里没有 patch_id / risk_level / approval_required / status / idempotency_key——这些由系统算；evidence_refs 设 min_length=1，空证据直接 422。",
        where: "app/schemas/evidence.py",
      },
      {
        title: "证据模型允许外部扩展",
        detail:
          "EvidenceRef 用 extra=\"ignore\"：外部系统加字段不该让我们整体失败；但入参整体仍用 forbid，防止调用方偷偷塞 risk_level。",
        where: "app/schemas/evidence.py",
      },
      {
        title: "风险分档与状态机写在领域层",
        detail:
          "total_amount 用 @property 由 quantity × unit_price 派生，不落库；risk_level 按金额分档，approval_required 跟着风险走；状态流转用一张允许表，非法流转返回 409。",
        where: "app/models/evidence.py",
      },
      {
        title: "仓储用幂等键去重",
        detail:
          "idempotency_key 绑定业务意图，同一份意图重复提交返回同一张单，而不是新建；提交接口只做 drafted → pending_approval 的合法流转。",
        where: "app/repositories/evidence_repository.py",
      },
      {
        title: "服务层补齐系统字段",
        detail:
          "生成 patch_id、算 risk_level、写 approval_required、落 created_at，最后统一 model_dump(mode=\"json\") 出参，Decimal 与时间都在这一层转字符串。",
        where: "app/services/evidence_service.py",
      },
      {
        title: "前端表单与类型一一对应",
        detail:
          "types.ts 的 BusinessPatch 字段顺序与后端一致；提交前不发系统字段，避免 extra_forbidden；风险等级只展示不编辑。",
        where: "web/src/types.ts",
      },
      {
        title: "把 409 当成独立分支",
        detail:
          "提交返回 409 时提示「当前状态不允许再提交」，并刷新单据状态；不要和 422 共用一句「参数错误」。",
        where: "web/src/PatchPlayground.tsx",
      },
    ],
    interview: [
      {
        q: "为什么 patch_id、risk_level 不能由前端传？",
        a: "一旦允许调用方声明风险等级，就等于让它自己决定要不要审批。契约里干脆不写这些字段，并加 extra=\"forbid\"，多传直接 422。",
      },
      {
        q: "409 和 422 分别对应什么场景？",
        a: "422 是字段不合法（缺证据、quantity 越界）；409 是请求合法但当前状态不允许（重复提交、非法流转）。前端文案必须分开。",
      },
      {
        q: "幂等键该怎么设计？",
        a: "用业务字段拼接（目标系统 + 对象 + 操作 + 关键业务值），保证「同一意图」得到同一个键；不能用时间戳或随机数，否则重试就会重复建单。",
      },
      {
        q: "总金额为什么用计算属性而不是存字段？",
        a: "存了就会出现两处数字打架；@property 只读派生，配合 frozen 保证不可变，改数量时金额自动跟着变。",
      },
      {
        q: "证据为什么要带 permission_tags？",
        a: "合同、预算类证据不是人人可看；权限标签让展示层能裁剪，也让下游检索（RAG）复用同一套权限判断。",
      },
    ],
    docs: [
      { label: "03 证据与变更单分层重构", docId: "03-evidence-refactor" },
      { label: "04 变更单前端工程", docId: "04-evidence-frontend" },
      { label: "06 最小业务流程总结", docId: "06-min-flow-summary" },
    ],
  },

  langgraph: {
    intro:
      "工作流的关键不是画图，而是「停在中间还能接着跑」。开发时先把 State 和暂停态定清楚，再写节点。",
    steps: [
      {
        title: "先定 State 与 reducer",
        detail:
          "State 用 TypedDict；node_path 写成 Annotated[list[str], operator.add]，每次节点返回会被追加而不是覆盖，这样排障时能看到完整路径。",
        where: "app/models/langGraph.py",
      },
      {
        title: "节点函数只做一件事",
        detail:
          "签名固定为 state → 增量 dict；校验、建单、写回分开成不同节点，节点内部不判断下一步走哪。",
        where: "app/models/langGraph.py",
      },
      {
        title: "条件边用路由函数收口",
        detail:
          "add_conditional_edges 的路由函数返回下一个节点名；数量大走审批、供应商黑名单直接 denied、写回超时走 failed，三种结局都在图里表达。",
        where: "app/models/langGraph.py",
      },
      {
        title: "compile 出可执行对象",
        detail:
          "builder.compile() 之后才是可运行的图；审批场景用中断点让图暂停，运行时拿到 run_id 作为恢复凭据。",
        where: "app/models/langGraph.py",
      },
      {
        title: "服务层保管 run 状态",
        detail:
          "purchase_workflow_service 存 run_id → 状态快照；approve 时按 run_id 恢复，找不到就 404——「过期」和「不存在」对前端是同一件事：重新跑。",
        where: "app/services/purchase_workflow_service.py",
      },
      {
        title: "路由与前端约定三件事",
        detail:
          "POST /workflows/purchase/run 返回 201；POST /workflows/purchase/{run_id}/approve 返回 200；所有终态都 200，业务结论看 status 与 node_path。",
        where: "app/api/workflows.py",
      },
      {
        title: "前端只认 status 决定渲染",
        detail:
          "status === \"pending_approval\" 才显示「批准 / 拒绝」；审批后用返回值整体替换 run 对象，不要把 approval_status 就地改成 approved。",
        where: "web/src/WorkflowPlayground.tsx",
      },
    ],
    interview: [
      {
        q: "这种流程为什么用图，而不是一个长函数？",
        a: "图把分支、暂停、恢复、执行路径显式化：条件边就是分支，中断点就是暂停，node_path 就是审计轨迹。长函数做不到「停在中途等人」。",
      },
      {
        q: "pending_approval 算失败吗？",
        a: "不算。它是流程中间态，HTTP 200；真正失败是 denied（规则拒绝）、rejected（人工拒绝）、failed（写回失败），而且它们也都是 200。",
      },
      {
        q: "State 为什么用 TypedDict，不用 Pydantic？",
        a: "图内部状态是不断合并的 dict，需要的是轻量和 reducer；Pydantic 用在跨进程契约上，负责校验和文档。两者职责不同。",
      },
      {
        q: "reducer 不写会怎样？",
        a: "同一字段多次写入会互相覆盖，node_path 只剩最后一个节点，排障信息全丢。Annotated[list, operator.add] 才是追加语义。",
      },
      {
        q: "审批接口为什么可能返回 404？",
        a: "run_id 过期、流程已结束或进程重启后状态丢失。前端应引导重新发起流程，而不是无限重试。",
      },
    ],
    docs: [
      { label: "07 LangGraph 教程与重构记录", docId: "07-langgraph-refactor" },
      { label: "08 LangGraph 详细讲解", docId: "08-langgraph-detail" },
    ],
  },

  llm: {
    intro:
      "LLM 网关的重点不是「调通模型」，而是「谁有资格处理这份数据、花多少钱、要不要审批、事后能查」。",
    steps: [
      {
        title: "入参只收业务事实",
        detail:
          "data_sensitivity、context_tokens、budget_limit、risk_level 由业务给；模型名、单价、审批结论都不进请求体，避免前端绕过治理。",
        where: "app/schemas/llm_summary.py",
      },
      {
        title: "词表与路由规则放领域层",
        detail:
          "QualityTier / Sensitivity / RouteStatus 用 Literal 收口；「数据等级 → 可用档位」写成纯函数，confidential 配 fast 会被抬到 standard。",
        where: "app/models/llm.py",
      },
      {
        title: "服务层按顺序短路",
        detail:
          "路由 → 容量与预算（不足即 blocked）→ 高风险且档位需审批（approval_required）→ 生成（dry-run 或真实模型）→ 写审计。每一步都能单独断言。",
        where: "app/services/llm_summary_service.py",
      },
      {
        title: "三个入口分开挂",
        detail:
          "POST /llm/purchase-summary 是实战版；GET /llm/teaching-demo 是教学版；GET /llm/examples 是示例库。入口独立，共用同一套业务逻辑。",
        where: "app/api/llm.py、app/api/llm_teaching.py、app/api/llm_examples.py",
      },
      {
        title: "独立入口，不动主站",
        detail:
          "app/llm_app.py 只做 include_router，main.py 不受影响；撤功能时删文件即可。",
        where: "app/llm_app.py",
      },
      {
        title: "前端类型与错误文案",
        detail:
          "llm-types.ts 与后端 Literal 一一对应；llm-api.ts 统一 describeLlmError，把 404（路由不存在）、422（参数）、网络异常分开说。",
        where: "web/src/llm-types.ts + web/src/llm-api.ts",
      },
      {
        title: "三个面板各司其职",
        detail:
          "教学面板打开即加载固定样例；实战面板提交表单；示例面板逐条重放并断言。降级要判断 decision.status，不是顶层 status。",
        where: "web/src/LlmTeachingPanel.tsx、LlmSummaryPanel.tsx、LlmExamplesPanel.tsx",
      },
    ],
    interview: [
      {
        q: "路由和审批是什么关系？",
        a: "路由决定「用哪个模型、花多少钱」，审批决定「这次调用能不能发生」。触发审批的条件是 risk_level=high 且所选档位 requires_approval，两者不能合并成一个判断。",
      },
      {
        q: "为什么 blocked、approval_required、degraded 都返回 200？",
        a: "它们是业务结论，不是请求错误；422 只留给非法输入。用 HTTP 状态表达业务会逼前端把正常分支写进 catch。",
      },
      {
        q: "为什么请求体里没有模型名？",
        a: "模型选择属于平台策略：成本、合规、可用档位都由服务端决定。开放给前端等于让调用方绕过数据分级。",
      },
      {
        q: "预算不足怎么提前判断？",
        a: "用 context_tokens + expected_output_tokens 预估成本，和 budget_limit 比；超了就 blocked，而不是先调用再发现超支。",
      },
      {
        q: "LLM 网关怎么测才不烧钱？",
        a: "默认 dry-run：只跑路由与成本估算，断言 decision；真实调用放少量集成测试，靠开关控制。",
      },
    ],
    docs: [
      { label: "09 LLM 网关分层重构", docId: "09-llm-refactor" },
      { label: "10 LLM 详细教程", docId: "10-llm-tutorial" },
      { label: "11 LLM 实际开发教程", docId: "11-llm-practice" },
      { label: "12 LLM 教学版 + 实战版总览", docId: "12-llm-overview" },
    ],
  },

  mcp: {
    intro:
      "MCP 是「能力清单」协议：先把 tools / resources / prompts 注册出来，再谈调用。注册表是唯一真相，两种传输都读它。",
    steps: [
      {
        title: "先写工具契约",
        detail:
          "每个工具要有 name、description、入参 schema、出参 schema、错误码；错误码固定 -32601（工具不存在）、-32602（参数错）、-32001（越权），前端据此分文案。",
        where: "app/schemas/mcp.py",
      },
      {
        title: "注册表集中管理三类原语",
        detail:
          "TOOLS / RESOURCES / PROMPTS 三张表放同一个 models 文件，带角色可见性；新增工具只改注册表，不改传输层。",
        where: "app/models/mcp.py",
      },
      {
        title: "服务层做三件事",
        detail:
          "按角色过滤 catalog → 校验参数并执行 → 写审计（谁、用什么角色、调了什么、结果如何）。协议不负责权限，这一层负责。",
        where: "app/services/mcp_service.py",
      },
      {
        title: "HTTP 调试口给浏览器用",
        detail:
          "GET /mcp/catalog、POST /mcp/tools/{name}/call、GET /mcp/resources/read、POST /mcp/prompts/{name}/render、GET /mcp/audit；身份走 X-Mcp-Tenant / X-Mcp-Role。",
        where: "app/api/mcp.py",
      },
      {
        title: "stdio 复用同一份注册表",
        detail:
          "app/mcp_server.py 给真实客户端用，身份从进程环境变量读；两条传输必须返回同样的错误码和审计字段，否则等于维护两套服务。",
        where: "app/mcp_server.py",
      },
      {
        title: "前端判断两层结果",
        detail:
          "先看 response.ok（路由与网络），再看 body.ok（协议与业务）。只判一层，就会把越权当成功、把 404 当网络错误。",
        where: "web/src/mcp-api.ts",
      },
      {
        title: "UI 由能力清单驱动",
        detail:
          "工具按钮来自 catalog；换角色后若当前工具不可见，回退到第一个可用工具，并清空旧参数与旧结论，避免「参数是 A、结论是 B」。",
        where: "web/src/McpConsolePanel.tsx",
      },
    ],
    interview: [
      {
        q: "MCP 到底解决什么问题？",
        a: "把系统能力标准化成可发现的清单（tools/resources/prompts），模型按契约调用，不用为每个系统写一套胶水代码。",
      },
      {
        q: "tool、resource、prompt 的边界？",
        a: "tool 是可执行函数（有副作用、要审计）；resource 是按 URI 读取的只读上下文；prompt 是只渲染不执行的模板。",
      },
      {
        q: "协议管权限吗？",
        a: "不管。协议只规定怎么调，谁能调、跨租户隔离、审计全部是服务端责任；这也是最容易出安全事故的地方。",
      },
      {
        q: "为什么 HTTP 200 也可能调用失败？",
        a: "协议层错误放在响应体：ok=false + error.code。前端必须两层判断，否则会把 -32001 越权当成成功。",
      },
      {
        q: "前端怎么防止越权调用？",
        a: "用 catalog 驱动界面，只展示后端允许的工具；不自己维护权限表，也不用 disabled 假装拦截——真正的拦截在服务端。",
      },
    ],
    docs: [
      { label: "14 MCP 分层重构", docId: "14-mcp-refactor" },
      { label: "15 MCP 完整学习教程", docId: "15-mcp-tutorial" },
      { label: "16 MCP 学习文档（总纲）", docId: "16-mcp-notes" },
    ],
  },

  rag: {
    intro:
      "RAG 的顺序不能乱：先裁权限，再召回，最后生成。顺序一颠倒，越权内容已经进了模型上下文。",
    steps: [
      {
        title: "契约里带检索过程",
        detail:
          "RagQuestionIn 只有 question 与 top_k（1~5）且 extra=forbid；出参除 answer/evidence 外必须带 retrieval（matched、skipped_by_permission、degraded），否则答不出来时无从排查。",
        where: "app/schemas/rag.py",
      },
      {
        title: "语料带权限标签",
        detail:
          "CorpusDoc 存 doc_id、version、source_uri、permission_tags；正文单独切块，每块有稳定 chunk_id，引用时用它而不是数组下标。",
        where: "app/repositories/rag_corpus_repository.py",
      },
      {
        title: "四步写成四个函数",
        detail:
          "构造 scope → visible_to() 裁权限 → rank() 关键词打分 → decide_risk() 判风险并转 EvidenceRef。只有「生成」可能换模型，其余三步不依赖任何 SDK。",
        where: "app/models/rag.py",
      },
      {
        title: "服务层合成答案",
        detail:
          "只复述证据、不补外部事实；没有证据就说查不到，并给出 suggested_actions。权限裁剪数写进 retrieval，方便前端解释「为什么没有」。",
        where: "app/services/rag_service.py",
      },
      {
        title: "教学版复用真实服务",
        detail:
          "teaching-demo 的四步结果不是写死的文案，而是真跑一遍 answer()，保证教学版和实战版结论一致。",
        where: "app/services/rag_teaching_service.py",
      },
      {
        title: "前端把身份放请求头",
        detail:
          "X-Rag-Tenant / X-Rag-Role 两个都必填，集中在一个函数里生成；放进 body 等于让前端自报权限。",
        where: "web/src/rag-api.ts",
      },
      {
        title: "三种 200 结局分别渲染",
        detail:
          "有证据、无权限（matched=0 且有裁剪）、空结果（matched=0 无裁剪）——都不是异常；换身份时清空上一次结论。",
        where: "web/src/RagQueryPanel.tsx",
      },
    ],
    interview: [
      {
        q: "RAG 的效果上限由什么决定？",
        a: "召回：没被召回的片段，模型再强也答不出来；召回了不该看的片段，就是数据泄露。生成模型只是最后一环。",
      },
      {
        q: "为什么权限裁剪必须在召回之前？",
        a: "生成之后再判断能不能展示，越权内容已经进了模型上下文和日志，等于已经泄露；而且裁剪数还能用来解释「为什么查不到」。",
      },
      {
        q: "切块策略怎么定？",
        a: "按语义边界（段落、标点）切，控制单块长度并留少量重叠，块内保留来源定位；块太大召回不准，太小上下文断裂。",
      },
      {
        q: "RAG 怎么评估？",
        a: "三个指标：recall@k（该找到的找到没有）、faithfulness（答案有没有超出证据）、引用准确率（引用的片段是否真的支持结论）。",
      },
      {
        q: "用户说「查不到」，你先看什么？",
        a: "先看 retrieval.skipped_by_permission：裁掉多篇就是权限问题，没裁就是知识库缺口，两者处理方式完全不同。",
      },
    ],
    docs: [
      { label: "17 RAG 分层重构", docId: "17-rag-refactor" },
      { label: "18 RAG 完整学习教程", docId: "18-rag-tutorial" },
    ],
  },

  opa: {
    intro:
      "OPA 只做判断，不做执行。写回、审批单、幂等去重仍然在业务侧——这条边界不清楚，重构就会跑偏。",
    steps: [
      {
        title: "契约里不出现风险等级",
        detail:
          "PolicyAttempt 只有 task_id / tool_name / material_id / supplier_id / quantity / evidence_refs / idempotency_key，且 extra=forbid；risk_level 从服务端 ToolContract 读。",
        where: "app/schemas/opa.py",
      },
      {
        title: "策略与工具契约进仓储",
        detail:
          "Rego v2 原文 + TOOL_CONTRACTS（每个工具的风险等级、允许角色、是否需审批、是否需要证据/幂等键）。改规则只改这份数据。",
        where: "app/repositories/opa_policy_repository.py",
      },
      {
        title: "评估写成逐条规则",
        detail:
          "evaluate_attempt() 依次检查：工具未被 block、角色在允许列表、证据满足契约、幂等键满足契约；任何一条不满足就 deny，默认拒绝。",
        where: "app/models/opa.py",
      },
      {
        title: "记录仓储管审批与幂等",
        detail:
          "审批单状态、grant、写回缓存都在这层；同一幂等键重复执行返回同一结果，首次外部单号要能查到。",
        where: "app/repositories/opa_record_repository.py",
      },
      {
        title: "服务层分成三步",
        detail:
          "evaluate → 按决策路由（write_back / request_approval / deny）→ 写回或建审批单。审批时校验角色（403）、状态（409）、租户（404）三道关。",
        where: "app/services/opa_service.py",
      },
      {
        title: "路由与身份头",
        detail:
          "GET /opa/policies、POST /opa/evaluate、POST /opa/execute、POST /opa/approvals/{id}/decide；身份走 X-Opa-Tenant / X-Opa-Role，漏传 422。",
        where: "app/api/opa.py",
      },
      {
        title: "前端三层判断",
        detail:
          "response.ok → decision（allow / approval_required / deny）→ next_step；200 不等于允许执行。审批结果单独存，不要就地改旧快照。",
        where: "web/src/OpaConsolePanel.tsx",
      },
    ],
    interview: [
      {
        q: "OPA 和在代码里写 if 有什么区别？",
        a: "策略可独立评审、可单测、可版本化（决策带 policy_version 与 input_hash）、可跨服务复用，还能回答「上周谁能写回」。if 做不到这些。",
      },
      {
        q: "为什么强调默认拒绝？",
        a: "漏写一条规则的后果，在默认允许下是「意外放行」，在默认拒绝下只是「功能不可用」。安全系统必须让失败偏向拒绝。",
      },
      {
        q: "风险等级为什么必须服务端决定？",
        a: "如果信任 input.tool.risk_level，调用方把写操作标成 read 就能绕过审批——这是策略网关最典型的越权路径。",
      },
      {
        q: "幂等键怎么设计，重复提交会怎样？",
        a: "用业务字段拼接（purchase:{task_id}:{material_id}:{supplier_id}）；首次建审批单，审批通过后再次执行返回 idempotent_hit 并给出首次外部单号，不会重复写 ERP。",
      },
      {
        q: "审批接口的 403 / 409 / 404 分别代表什么？",
        a: "403 没有审批权（角色不对）、409 审批单已处理过、404 单据不存在或跨租户。三者文案不能混用，处理方式也不同。",
      },
    ],
    docs: [
      { label: "19 OPA 分层重构", docId: "19-opa-refactor" },
      { label: "20 OPA 完整学习教程", docId: "20-opa-tutorial" },
    ],
  },
};
