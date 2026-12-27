// 学习站内容：四个模块的学习案例。纯数据，渲染在 learn-main.tsx。
// 文本里的 **红字** 是重点 / 面试高频，__青字__ 是难点 / 易错点，`代码` 是行内代码。

export type ModuleKey = "purchase" | "evidence" | "langgraph" | "llm";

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
];
