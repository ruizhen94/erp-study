// 学习站内容：七个模块的学习案例。纯数据，渲染在 learn-main.tsx。
// 文本里的 **红字** 是重点 / 面试高频，__青字__ 是难点 / 易错点，`代码` 是行内代码。

export type ModuleKey = "purchase" | "evidence" | "langgraph" | "llm" | "mcp" | "rag" | "opa";

export interface LearnSection {
  title: string;
  paragraphs: string[];
  table?: { head: [string, string]; rows: [string, string][] };
  code?: string;
}

export interface LearnModule {
  key: ModuleKey;
  menu: string;
  caption: string;
  title: string;
  subtitle: string;
  sections: LearnSection[];
}

export const MODULES: LearnModule[] = [
  {
    key: "purchase",
    menu: "采购 purchase",
    caption: "库存 / 合同 / 预算三条规则",
    title: "采购异常处理：买还是不买",
    subtitle:
      "演示区可以直接改参数提交，看后端怎么在「建单」和「挂起」之间选；下方 7 条样例是固定断言，用来回归。",
    sections: [
      {
        title: "一、这个模块在管什么",
        paragraphs: [
          "采购员发起申请时，系统先判断三件事：库存够不够、合同还有效吗、预算够不够。结论只有两个：`create_purchase_request`（建单）或 `hold`（挂起）。",
          "**动作由后端规则算出来，前端不重复判断。** 前端只做两件事：把业务参数提交上去，按返回的 `action` 渲染不同卡片。",
          "__难点：入参里也有一个 action 字段，容易误以为前端能决定建单还是挂起。它只接受两个枚举值，写 approve 会在契约层被 422 拦下，真正的结论仍以后端为准。__",
        ],
      },
      {
        title: "二、三条规则的数据从哪来",
        paragraphs: [
          "库存、合同、预算由仓储层提供，演示环境是固定数据：可用库存 3 台、安全库存 10 台、合同有效、预算可用。",
          "所以页面上正常入参一定是建单。__想看到 hold，要改仓储层的假数据，不是改前端。__",
        ],
        table: {
          head: ["条件（演示值）", "对结论的影响"],
          rows: [
            ["可用库存 3 < 安全库存 10", "触发补货，倾向建单"],
            ["合同状态 valid", "允许建单"],
            ["预算状态 available", "允许建单"],
            ["任一条不满足", "action=hold，附上原因"],
          ],
        },
      },
      {
        title: "三、200 与 422 的边界",
        paragraphs: [
          "**422 只表示输入不合法：** 数量为 0 或超过 10000、缺 requester、action 写 approve、多传字段（后端 extra=\"forbid\"）。",
          "__难点：把 hold 当成异常、在 catch 里处理，会让正常业务走进错误分支。hold 是业务结论，HTTP 仍是 200。__",
        ],
        code: `const response = await fetch("/api/purchases/agent/handle", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ action: "create_purchase_request", material_id: "MOTOR-42",
    supplier_id: "SUPPLIER-123", quantity: 10, requester: "user1" }),
});
// 200 → { action, reason, purchase_no, total_amount }
// 422 → { detail: [{ loc: ["body", "quantity"], msg: "..." }] }`,
      },
      {
        title: "四、金额为什么是字符串",
        paragraphs: [
          "`total_amount` 在 JSON 里是 \"28500\" 这样的字符串，因为后端用 Decimal 计算，避免 0.1 + 0.2 的浮点误差。",
          "**前端原样展示，不要 Number() 转成数字再格式化，否则又把误差带回来了。**",
        ],
      },
    ],
  },
  {
    key: "evidence",
    menu: "变更单 evidence",
    caption: "起草、风险分档、状态机",
    title: "业务变更单：从起草到提交",
    subtitle:
      "演示区可以改数量看风险等级变化，再试重复提交触发 409；下方 7 条样例覆盖三档风险与四种非法输入。",
    sections: [
      {
        title: "一、起草只给业务意图",
        paragraphs: [
          "`POST /evidence/patches` 的入参只有：目标系统、目标对象、操作类型、拟变更内容、证据列表。",
          "**patch_id、risk_level、approval_required、status、idempotency_key 全部由后端生成，前端传了也会被拒绝（契约里没有这些字段）。**",
          "__难点：前端类型要和后端字段一一对应，多一个字段是 422 extra_forbidden，少一个必填也是 422。__",
        ],
      },
      {
        title: "二、风险分档看金额",
        paragraphs: [
          "后端按 quantity × unit_price 分档。样例库里三档都能直接看到：5700 → low、14250 → medium、85500 → high。",
          "**风险等级不是前端选的，是后端算的；审批是否必须，看 approval_required。**",
        ],
        table: {
          head: ["数量 × 单价", "风险 / 审批"],
          rows: [
            ["2 × 2850 = 5700", "low，不强制审批"],
            ["5 × 2850 = 14250", "medium，不强制审批"],
            ["30 × 2850 = 85500", "high，approval_required=true"],
          ],
        },
      },
      {
        title: "三、状态机与 409",
        paragraphs: [
          "状态流转：drafted → pending_approval → approved / rejected，最后写回 written，失败是 failed。",
          "**重复提交返回 409，不是 422。** 409 表示请求本身没毛病，但当前状态不允许；前端要单独识别，提示“已提交过，看最新状态”。",
          "__难点：409 和 422 的文案不能混用。422 要说哪个字段错了；409 要说当前处于什么状态。__",
        ],
        code: `const patch = await createPatch(payload);      // 201，status=drafted
const submitted = await submitPatch(patch.patch_id); // 200，status=pending_approval
// 再提交一次 → 409 { detail: "不允许从 pending_approval 流转到 pending_approval" }`,
      },
      {
        title: "四、证据至少一条",
        paragraphs: [
          "`evidence_refs` 不能为空，空列表直接 422。每条证据要有 evidence_id、source_system、source_type、summary，permission_tags 有默认值可以不传。",
          "**证据是审批人判断的依据，不是装饰；前端表单至少要能填一条。**",
        ],
      },
    ],
  },
  {
    key: "langgraph",
    menu: "工作流 langGraph",
    caption: "节点、条件边、人工审批",
    title: "采购工作流（LangGraph）：图怎么走",
    subtitle:
      "演示区可以改数量与供应商看不同分支（完成、审批、拒绝、失败），node_path 就是执行路径。",
    sections: [
      {
        title: "一、为什么用图而不是一个函数",
        paragraphs: [
          "采购流程有分支：数量小直接建单，数量大要人工审批，供应商在黑名单直接拒绝，写回超时算失败。用节点和条件边表达，比嵌套 if 清楚。",
          "**node_path 是按顺序经过的节点，排障第一眼就看它。**",
        ],
      },
      {
        title: "二、一次 run 可能停在中途",
        paragraphs: [
          "`POST /workflows/purchase/run` 返回 status：completed 表示跑完；pending_approval 表示停在审批节点，等你调 approve。",
          "**暂停不是失败，前端要保留 run_id，审批时带回去。** __难点：run_id 过期或流程已结束，approve 会返回 404，这时应引导用户重新运行。__",
        ],
        code: `const run = await runPurchaseWorkflow({ task_id: "task-1001",
  material_id: "MOTOR-42", supplier_id: "SUPPLIER-123", quantity: 60 });
// run.status === "pending_approval" → 显示「批准 / 拒绝」
const done = await decidePurchaseWorkflow(run.run_id, "approved");`,
      },
      {
        title: "三、四种结局怎么区分",
        paragraphs: [
          "denied 是规则拒绝（供应商 BLOCKED- 前缀），failed 是外部写回失败（SUP-TIMEOUT），rejected 是人工拒绝。",
          "**三者都不是 HTTP 错误，全部 200，业务结论在 status 里。**",
        ],
        table: {
          head: ["status", "含义与触发方式（演示）"],
          rows: [
            ["completed", "跑完；quantity=10 直接建单，quantity=60 审批后建单"],
            ["pending_approval", "停在审批节点；quantity=60"],
            ["denied", "规则拒绝；supplier_id=BLOCKED-MOTOR-42"],
            ["failed", "写回超时；supplier_id=SUP-TIMEOUT"],
            ["rejected", "人工拒绝；待审批时点「拒绝」"],
          ],
        },
      },
      {
        title: "四、审批按钮的出现条件",
        paragraphs: [
          "只有 status === \"pending_approval\" 才渲染“批准 / 拒绝”。approval_status 还可能是 not_required、not_started、approved、rejected。",
          "**按钮条件写错就会出现“点不动的批准”：run 结束后按钮还在，点了 404。**",
        ],
      },
    ],
  },
  {
    key: "llm",
    menu: "LLM 摘要",
    caption: "五层结构、路由、降级与审计",
    title: "LLM 采购摘要：教学版、实战版与示例库",
    subtitle:
      "教学版自动加载讲五层结构，实战版由你输入证据与约束，示例库保留此前全部 30 条样例，可逐条重放。",
    sections: [
      {
        title: "一、五层结构",
        paragraphs: [
          "契约（Pydantic 校验）→ 路由（选质量档位）→ 证据（采购上下文）→ 生成（dry-run 或真实模型）→ 审计（决策记录）。",
          "教学版 `GET /llm/teaching-demo` 用固定样例把五层讲清楚，打开即加载，不需要密钥。**每一层都能单独测试，这就是分层的价值。**",
        ],
      },
      {
        title: "二、路由规则",
        paragraphs: [
          "数据等级决定可用档位，风险等级决定是否审批。触发审批的条件是 risk_level == \"high\" 且所选档位 requires_approval。",
          "__难点：confidential 配 fast 会被路由抬到 standard，响应里的档位可能和请求里写的不一样，要以返回的 decision 为准。__",
        ],
        table: {
          head: ["质量档位", "允许的数据等级 / 特性"],
          rows: [
            ["fast", "最大 internal；单价最低"],
            ["standard", "最大 confidential；常规选择"],
            ["regulated", "最大 restricted；必须审批"],
          ],
        },
      },
      {
        title: "三、四类结论",
        paragraphs: [
          "completed 生成成功；approval_required 需要审批；blocked 预算或容量不足；degraded 降级后完成。",
          "**这四个都是 200。** __难点：degraded 的顶层 status 是 completed，判断降级要看 decision.status，示例库就是这么断言的。__",
        ],
      },
      {
        title: "四、降级与预算",
        paragraphs: [
          "只有 allowed_quality_degradation=true 才允许降级，而且取“可用档位里质量最高的，再比成本”。",
          "预算 0.00001 或 context_tokens=200000 都会 blocked；context_tokens=0 这种非法输入才是 422。",
          "**预算不足是业务结论（200 blocked），不是参数错误（422）。**",
        ],
      },
      {
        title: "五、三个入口都在",
        paragraphs: [
          "本页 LLM 模块包含教学版、实战版与全部 30 条示例；旧地址 `/llm.html` 与独立采购页 `/purchase.html` 都保留，内容没有删减。",
        ],
      },
    ],
  },
  {
    key: "mcp",
    menu: "MCP 合同服务",
    caption: "工具 / 资源 / 提示词",
    title: "MCP 合同服务：教学版、实战版与协议边界",
    subtitle:
      "教学版自动跑一次固定调用并讲四层结构；实战版可以切角色、改参数、触发越权与参数错误；第三个面板演示资源、提示词与审计。",
    sections: [
      {
        title: "一、MCP 在解决什么问题",
        paragraphs: [
          "模型不知道你的系统里有什么能力，也不知道参数长什么样。MCP 把「能力清单」标准化：客户端先握手拿到 `tools / resources / prompts`，再按契约调用。",
          "**工具（tool）是模型可主动调用的函数；资源（resource）是按 URI 读取的只读文本；提示词（prompt）是只渲染不执行的模板。** 三者边界清楚了，服务端才不会把常量塞进每次调用。",
          "__难点：协议只规定「怎么调」，不规定「能不能调」。权限、租户隔离、审计全部是服务端自己的责任。__",
        ],
        table: {
          head: ["原语", "本模块的例子 / 特点"],
          rows: [
            ["tool", "contract_lookup / contract_evidence / contract_status，有入参出参、可审计"],
            ["resource", "contract://schema、contract://policy/permission，只读上下文"],
            ["prompt", "summarize_contract，渲染文本，不调用模型"],
          ],
        },
      },
      {
        title: "二、两种传输，一份注册表",
        paragraphs: [
          "真实 MCP 客户端走 stdio（`app/mcp_server.py`），浏览器没法直接说 stdio，所以额外做了 HTTP 调试口（`app/api/mcp.py`）。两条传输共用 `app/models/mcp.py` 的注册表。",
          "**同一个工具在两条传输上必须有相同的错误码和审计字段，否则等于维护两套服务。**",
          "__难点：身份来源不同——stdio 从进程环境读 `MCP_TENANT_ID` / `MCP_ROLE`，HTTP 从请求头读；工具入参里永远没有这两个字段。__",
        ],
        table: {
          head: ["传输", "使用方 / 身份来源"],
          rows: [
            ["stdio", "MCP 客户端（Claude、IDE 插件）/ 进程环境变量"],
            ["http", "浏览器调试页 / 请求头 X-Mcp-Tenant、X-Mcp-Role"],
          ],
        },
      },
      {
        title: "三、HTTP 200 也可能失败",
        paragraphs: [
          "工具调用的 HTTP 状态码恒为 200，失败在响应体的 `ok` 与 `error.code` 里：`-32601` 工具不存在、`-32602` 参数不合法、`-32001` 越权。",
          "**前端要判断两层：先 `response.ok`（网络与路由），再 `body.ok`（协议与业务）。**",
          "__易错：只判 `response.ok` 会把越权当成成功；只判 `body.ok` 又会把 404 当成网络错误。__",
        ],
        table: {
          head: ["错误码 / 状态", "场景与前端处理"],
          rows: [
            ["-32601", "工具名写错：提示从能力清单里选，不要重试"],
            ["-32602", "参数不合法：展示 error.data.errors，定位到字段"],
            ["-32001", "角色越权：提示切换角色或申请权限"],
            ["422", "缺 X-Mcp-Tenant 头：这是请求层配置错误，不是业务失败"],
            ["404", "资源 / 提示词不存在：先拉能力清单再读"],
          ],
        },
      },
      {
        title: "四、能力清单驱动 UI",
        paragraphs: [
          "工具按钮来自 `GET /mcp/catalog?role=buyer`。切到 viewer 后带价格的两个工具会从列表里消失，只剩 `contract_status`。",
          "**能看到的工具 = 后端允许调用的工具。** 前端不该自己维护一份权限表，也不该用 `disabled` 假装越权。",
          "__难点：换角色后原选中的工具可能不可见，必须回退到第一个可用工具，并把旧参数、旧结论一起清空。__",
        ],
        code: `const catalog = await fetch("/api/mcp/catalog?role=buyer").then((r) => r.json());

const res = await fetch("/api/mcp/tools/contract_lookup/call", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",   // 有 body 才需要
    "X-Mcp-Tenant": "tenant-demo",        // 身份：请求头
    "X-Mcp-Role": "buyer",
  },
  body: JSON.stringify({ arguments: { supplier_id: "SUPPLIER-123", material_id: "MOTOR-42" } }),
});
// 200 + { ok: true, result, audit } 或 { ok: false, error: { code, message, data } }`,
      },
      {
        title: "五、React 侧的四个坑",
        paragraphs: [
          "**effect 依赖只放决定请求的参数（role、reloadKey），并在清理函数里把取消标记置真**；否则快速切角色时，旧响应会覆盖新结果。",
          "__受控表单：动态字段用 `Record<string, string>` 存，更新时用 `setState((current) => ({ ...current, [key]: value }))`，不要直接改对象。__",
          "**换工具要重置参数与结论**，`useEffect([selected])` 做的就是这件事，否则会出现参数属于 A、结论来自 B 的假象。",
          "__展示金额：后端 Decimal 序列化成字符串 `\"2850\"`，前端原样展示，别 `Number()` 再格式化。__",
        ],
      },
    ],
  },
  {
    key: "rag",
    menu: "RAG 检索",
    caption: "裁剪 / 切块 / 召回 / 证据",
    title: "RAG 检索：教学版、实战版与权限边界",
    subtitle:
      "教学版用固定问题跑一遍「裁剪 → 切块 → 召回 → 证据」四步；实战版可以改身份、改问题、改召回条数，看同一句话在不同角色下的差异。独立页面在 /rag.html。",
    sections: [
      {
        title: "一、RAG 在解决什么问题",
        paragraphs: [
          "模型不知道你系统里的库存、合同和手册，直接问一定会编。RAG（检索增强生成）先**从自己的资料里捞出证据**，再让模型基于证据回答。",
          "**RAG 的上限由召回决定：没被召回的片段，模型再强也答不出来；召回了不该看的片段，就是数据泄露。**",
          "__误区：把 RAG 当成「把文档丢给模型」。没有切块、没有权限裁剪、没有引用，那只是一次性的长文本粘贴。__",
        ],
        table: {
          head: ["环节", "本项目的做法"],
          rows: [
            ["文档", "CorpusDoc：doc_id + 版本 + 来源 URI + 权限标签"],
            ["切块", "按标点断句再装箱，每块带 chunk_id"],
            ["召回", "关键词打分（真实项目换向量 + 混合检索）"],
            ["生成", "模板合成，只复述证据，不补外部事实"],
            ["引用", "EvidenceRef 复用共享契约，可回到原文段落"],
          ],
        },
      },
      {
        title: "二、一次检索的四步",
        paragraphs: [
          "四步一一对应四个真实函数：构造 `RetrievalScope` → `visible_to()` 裁权限 → `rank()` 打分召回 → `decide_risk()` 判风险并转 `EvidenceRef`。",
          "**教学版返回的每一步都带「本次结果」的数字（裁掉几篇、命中几条、Top1 多少分），讲解和接口不会各说各的。**",
          "__难点：这四步里只有「生成」可能换成大模型，其余三步不该依赖任何模型 SDK；混在一起就会像原文件那样，装不上 SDK 整段跑不起来。__",
        ],
        code: `POST /api/rag/query
headers: X-Rag-Tenant: hy-equipment, X-Rag-Role: buyer
body:    { "question": "motor-42 库存是否低于安全库存", "top_k": 3 }

200 → { answer, risk_level, suggested_actions, evidence[], retrieval: { matched, skipped_by_permission, degraded, chunks[] } }`,
      },
      {
        title: "三、权限裁剪必须在召回前",
        paragraphs: [
          "语料带 `tenant:hy-equipment`、`role:buyer` 这类标签；检索前先按租户和角色过滤，越权文档**连分数都不该产生**。",
          "**响应里的 `skipped_by_permission` 就是被裁掉的文档数：命中 0 条 + 裁掉 4 篇，说明是权限问题，而不是知识库没资料。**",
          "__面试点：把权限放在生成之后（先答再判断能不能展示），越权内容已经进了模型上下文和日志，等于已经泄露。__",
        ],
        table: {
          head: ["角色", "能检索到的语料"],
          rows: [
            ["viewer", "维修手册等文档类资料"],
            ["buyer", "库存、合同、价差指标、维修手册"],
            ["admin", "以上全部 + 预算"],
          ],
        },
      },
      {
        title: "四、三种结局都是 200",
        paragraphs: [
          "有证据（risk=low/medium）、无权限（matched=0 且裁掉多篇）、空结果（matched=0）——**三种都是 HTTP 200**。",
          "**只有缺身份头、问题太短、top_k 越界才是 422；「查不到」是业务结论，不是错误。**",
          "__易错：前端把 matched=0 当异常抛出去，页面会显示网络错误，用户以为服务挂了。__",
        ],
        table: {
          head: ["状态", "前端该怎么渲染"],
          rows: [
            ["risk=low", "正常展示答案 + 证据卡片"],
            ["risk=high 且 matched>0", "展示答案，但提示证据薄弱、需人工复核"],
            ["matched=0 且裁掉多篇", "提示权限不足，建议换角色或申请权限"],
            ["matched=0 且没裁掉", "提示补充资料，不要显示成请求失败"],
          ],
        },
      },
      {
        title: "五、前端四个坑与两个面试点",
        paragraphs: [
          "**身份放请求头 `X-Rag-Tenant` / `X-Rag-Role`，两个都必填**；放进 body 等于让前端自报权限。",
          "__换身份必须同时清掉上一次结论，否则出现「身份 viewer、结论来自 buyer」的假象；这类状态不匹配的 bug 界面看起来完全正常。__",
          "**证据列表用 `chunk_id` 做 key**；用数组下标时，结果条数一变，卡片状态就会错位到新数据上。",
          "__`score` 只是后端打分，前端不做归一化、不按分数重排；排序策略属于后端，前端重排会让页面顺序和接口顺序不一致。__",
          "面试还会问：RAG 怎么评估？答 recall@k（召回有没有找到）、faithfulness（答案有没有超出证据）、引用准确率（引用的片段是否真的支持结论）。",
        ],
      },
    ],
  },
  {
    key: "opa",
    menu: "OPA 策略",
    caption: "默认拒绝 / 审批闸门 / 幂等写回",
    title: "OPA 策略网关：教学版、实战版与前端要点",
    subtitle:
      "教学版用五个固定样例走完「契约 → 规则 → 决策 → 审批 → 幂等写回」；实战版可以切角色、改工具、手动去掉证据与幂等键，看三种结论如何出现。独立页面在 /opa.html。",
    sections: [
      {
        title: "一、OPA 在解决什么问题",
        paragraphs: [
          "「谁能写回、要不要审批、缺证据能不能放行」是业务规则，不是接口逻辑。写进 if 里，改一次规则要发一次版，也回答不了「上周谁能写回」这类审计问题。",
          "**OPA（Open Policy Agent）把策略抽成可评审、可测试、可版本化的产物：输入是「身份 + 申请」，输出是 allow / approval_required / deny 三种决策。**",
          "__边界：OPA 只负责判断，不负责执行。真正的写回、审批单、幂等去重仍然在业务系统里做；策略通过不等于数据已经改好。__",
        ],
        table: {
          head: ["职责", "本项目的落点"],
          rows: [
            ["策略原文与版本", "app/repositories/opa_policy_repository.py（Rego v2）"],
            ["规则判断（纯函数）", "app/models/opa.py 的 evaluate_attempt()"],
            ["工具契约（风险 / 角色）", "同一个仓储的 TOOL_CONTRACTS 注册表"],
            ["审批单 / 授权 / 幂等写回", "app/repositories/opa_record_repository.py"],
            ["身份", "请求头 X-Opa-Tenant / X-Opa-Role，业务入参里没有"],
          ],
        },
      },
      {
        title: "二、一次高风险写回的五步",
        paragraphs: [
          "五步一一对应真实函数：构造 `PolicyScope` → `evaluate_attempt()` 逐条规则 → 决策与路由 → 审批单与 `grant` → 幂等写回。",
          "**教学版每一步都带「本次结果」的数字（几条规则通过、拒绝原因、路由节点），讲解和接口不会各说各的。**",
          "__难点：这五步里只有评估可以换成「HTTP 调 OPA /v1/data/agentos/purchase」，审批与幂等是业务自己的事，不能一起丢给策略引擎。__",
        ],
        code: `POST /api/opa/execute
headers: X-Opa-Tenant: hy-equipment, X-Opa-Role: buyer
body:    { "task_id": "task_motor42_001", "tool_name": "erp.purchase.create_request",
           "material_id": "MOTOR-42", "supplier_id": "SUP-ACME", "quantity": 12,
           "evidence_refs": ["ev_inventory", "ev_contract"],
           "idempotency_key": "purchase:task_motor42_001:MOTOR-42:SUP-ACME" }

200 → { decision: { decision: "approval_required", route: "request_approval", ... },
        approval: { approval_id: "ar_0001", status: "pending" },
        write_back: null, message }`,
      },
      {
        title: "三、默认拒绝与「谁说了算」",
        paragraphs: [
          "没有规则明确允许的一律拒绝。本模块用四条规则拦住：工具未被 block、角色在允许列表、证据满足契约、幂等键满足契约。",
          "**风险等级只从服务端 `ToolContract` 读，请求体里没有这个字段。** 原始 Rego 信任 `input.tool.risk_level`，调用方把写工具标成 read 就能绕过审批——这是策略网关最典型的越权路径。",
          "__易错：为了让页面通过，前端自己补一个 risk_level。重构后的契约 `extra=\"forbid\"`，多传字段直接 422。__",
        ],
        table: {
          head: ["输入 / 角色", "结论与原因"],
          rows: [
            ["create_request + buyer + 证据 + 幂等键", "approval_required → request_approval"],
            ["purchase.cancel + buyer + 凭据齐全", "allow → write_back_erp"],
            ["create_request 缺证据", "deny，missing_evidence"],
            ["create_request + viewer", "deny，role_not_allowed"],
            ["purchase.bulk_write + admin", "deny，tool_blocked（连审批单都不生成）"],
          ],
        },
      },
      {
        title: "四、幂等键与审批授权",
        paragraphs: [
          "幂等键由业务字段生成：`purchase:{task_id}:{material_id}:{supplier_id}`。同一个键无论提交多少次，外部系统只生效一次。",
          "**本模块演示三层幂等：重复执行返回同一张待审批单；审批通过后再执行返回 `idempotent_hit`；写回缓存用同一个外部单号。** __前端用 Date.now() 或随机数当幂等键，等于没有幂等，重试一次 ERP 里就多一条采购单。__",
          "审批通过签发 `grant`，其中 `token_ref` 只是「密钥在哪」的指针，不是密钥本身。**审批人角色与审批单状态是两道独立检查：非 purchase_manager / admin → 403，非 pending → 409，跨租户 → 404。**",
        ],
        table: {
          head: ["状态 / 接口", "前端该怎么处理"],
          rows: [
            ["approval.status = pending", "显示批准 / 拒绝按钮，并把 approval_id 记下来"],
            ["409 已处理过", "刷新审批单状态，不要重复提交"],
            ["403 没有审批权", "提示切到 purchase_manager / admin，而不是重登"],
            ["write_back.status = idempotent_hit", "展示首次外部单号，说明本次未重复写回"],
            ["write_back.status = failed", "展示 error_type；同一幂等键可重试"],
          ],
        },
      },
      {
        title: "五、前端四个坑与两个面试点",
        paragraphs: [
          "**身份走请求头，两个都必填**：漏传是 422，不是空结果；`X-Opa-Tenant` / `X-Opa-Role` 放进 body 等于让前端自报权限。",
          "**HTTP 200 不等于允许执行**：allow / approval_required / deny 都是 200，前端要分三层判断——`response.ok` → `decision` → `next_step / route`。",
          "__React 难点：审批通过后 `execution.approval.status` 仍是 pending，它是点击执行那一刻的快照。审批结果必须单独存一份再渲染，不能就地改旧对象。__",
          "__另一个坑：换角色、换工具、改证据开关都必须清空旧结论，否则出现「表单是 viewer、结论来自 buyer」的假象。__",
          "面试常问：OPA 和业务代码里写 if 有什么区别？答：策略可独立评审与测试、可版本化（决策带 policy_version 与 input_hash）、可跨服务复用；写回与幂等仍在业务侧，策略引擎不碰数据。",
        ],
      },
    ],
  },
];
