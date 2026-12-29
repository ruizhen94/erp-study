// 四类岗位视角 + 分岗位面试题。
// 每个模块都从四个角度各讲一遍：架构怎么切、Agent 怎么用、Python 怎么写、FDE 怎么交付；
// 面试题按「前端 / Python / Agent / FDE」分组，标准按高级岗：既要结论，也要取舍。
// 独立成文件，避免 learn-content.ts 越堆越大。

import type { ModuleKey } from "./learn-content";

export type TrackKey = "arch" | "agent" | "python" | "fde";
export type QATrack = "前端" | "Python" | "Agent" | "FDE";

export interface TrackPoint {
  head: string;
  detail: string;
}

export interface TrackBlock {
  key: TrackKey;
  title: string;
  summary: string;
  points: TrackPoint[];
}

export interface TrackQA {
  track: QATrack;
  q: string;
  a: string;
}

export interface ModuleTracks {
  blocks: TrackBlock[];
  qa: TrackQA[];
}

export const QA_TRACKS: QATrack[] = ["前端", "Python", "Agent", "FDE"];

export const TRACKS: Record<ModuleKey, ModuleTracks> = {
  purchase: {
    blocks: [
      {
        key: "arch",
        title: "架构视角",
        summary: "一个接口背后的四层，与「状态码只表达合法性」这条边界。",
        points: [
          {
            head: "四层各管一件事",
            detail:
              "契约只校验形状、领域只做判断、仓储只取数、服务只编排。任何一层都能单独测，改仓储不用动规则。",
          },
          {
            head: "结论放在 body，不放状态码",
            detail:
              "`hold` 和 `create_purchase_request` 都是 HTTP 200；422 只表示请求不合法。前端按 `action` 分支，不解析文案。",
          },
          {
            head: "数据源可替换",
            detail:
              "库存/合同/预算现在是假数据，换成真实 ERP 客户端时，领域函数一行不改——依赖的是接口而不是实现。",
          },
          {
            head: "规则演进只加一条判断",
            detail:
              "新增「供应商资质」只需在领域层加判断并补样例，契约与前端不用动，这是分层的收益。",
          },
        ],
      },
      {
        key: "agent",
        title: "Agent 开发视角",
        summary: "让模型「说话」，让规则「决定」，是这一层最重要的分工。",
        points: [
          {
            head: "工具化而不是查表",
            detail:
              "Agent 调的是 `handle_purchase` 这种工具，入参是业务意图，出参是 `action`；模型不需要知道库存表结构。",
          },
          {
            head: "决策外置",
            detail:
              "买不买由确定性规则算出来，模型只负责解释 `reason`。让模型直接决定下单，等于把不可复现的风险放进生产。",
          },
          {
            head: "幂等与重试",
            detail:
              "同一请求重试必须得到同一结论；单号与金额由服务端生成，模型不参与拼接。",
          },
          {
            head: "可观测",
            detail:
              "每次决策记录输入 + `action` + `reason`，事后能回答「这单为什么没下」。",
          },
        ],
      },
      {
        key: "python",
        title: "Python 视角",
        summary: "Pydantic 守边界，Decimal 守金额，纯函数守可测性。",
        points: [
          {
            head: "Literal 收口取值",
            detail:
              "`ActionName` 一处定义、入参出参共用，前端可以直接生成字面量联合类型，不需要映射层。",
          },
          {
            head: "Field 把边界写进类型",
            detail:
              "`gt=0`、`le=10_000`、`min_length=1` 让非法输入在构造阶段就 422，业务层不用再防御。",
          },
          {
            head: "金额用 Decimal",
            detail:
              "`float` 会有 0.1+0.2 的误差；`Decimal` 精确，`model_dump(mode=\"json\")` 输出字符串。",
          },
          {
            head: "纯函数好测",
            detail:
              "领域函数只依赖入参、返回 dataclass、无 IO，单元测试不需要起服务也不需要数据库。",
          },
        ],
      },
      {
        key: "fde",
        title: "FDE 交付视角",
        summary: "把客户的业务表映射成仓储接口，再把结论讲清楚。",
        points: [
          {
            head: "先对齐数据源",
            detail:
              "客户的三张表（库存/合同/预算）分别由谁维护、字段叫什么、多久同步一次，先问清再写代码。",
          },
          {
            head: "联调顺序固定",
            detail:
              "先 `GET /health`，再用 Swagger 手测 200 与 422，最后才接前端；跳过第二步会把后端问题当页面问题。",
          },
          {
            head: "验收样例清单",
            detail:
              "正常建单、数量 0、超上限、缺字段、多字段、hold、金额格式，共七条固定样例，每次改动都回归。",
          },
          {
            head: "排障口径",
            detail:
              "422 看 `detail[].loc`，网络异常看代理与端口，`hold` 不是故障——先看 `reason` 再回复客户。",
          },
        ],
      },
    ],
    qa: [
      {
        track: "前端",
        q: "返回 200 但 action=hold，前端该怎么处理？",
        a: "走业务结论分支：渲染「已挂起」卡片并展示 `reason`，不要进 catch；金额字符串原样展示，不做 Number() 再格式化。",
      },
      {
        track: "前端",
        q: "表单怎么避免和后端契约漂移？",
        a: "类型与 `schemas/purchase.py` 一一对应，字段只增不改；提交前不补系统字段（多传会 422），接口改动先看 OpenAPI。",
      },
      {
        track: "Python",
        q: "Pydantic 的 extra=\"forbid\" 解决什么问题？",
        a: "禁止调用方偷偷多传字段改变行为（比如自带 `risk_level`）。代价是契约只能向前兼容地加可选字段，否则老客户端全 422。",
      },
      {
        track: "Python",
        q: "为什么领域函数不抛异常表示「不买」？",
        a: "`hold` 是正常业务结果，抛异常会逼调用方用 try 处理正常分支，也会让日志里全是误报；异常只留给真正的错误。",
      },
      {
        track: "Agent",
        q: "让模型直接决定买不买，风险在哪？",
        a: "不可复现、无法审计、无法回归测试；同一输入两次结论可能不同。正确分工是规则决策、模型解释。",
      },
      {
        track: "Agent",
        q: "工具设计上怎么避免 Agent 重复下单？",
        a: "工具内部用业务幂等键去重、单号服务端生成；重试返回同一结果，而不是再建一单。",
      },
      {
        track: "FDE",
        q: "客户说「页面点了没反应」，怎么定位？",
        a: "三步：Network 看请求有没有发出（代理/端口）→ 看状态码（422 看字段）→ 200 但没渲染就看 `action` 分支是否覆盖。",
      },
      {
        track: "FDE",
        q: "客户要求把安全库存从 10 调到 20，改哪里？",
        a: "改仓储数据或配置，不动前端与契约；改完跑七条样例回归，并在交付记录里写清改动点。",
      },
    ],
  },

  evidence: {
    blocks: [
      {
        key: "arch",
        title: "架构视角",
        summary: "一张单子 = 业务意图 + 证据 + 系统计算，三者不能混。",
        points: [
          {
            head: "意图与系统字段分离",
            detail:
              "入参只有 target/operation/change/evidence；`patch_id`、`risk_level`、`approval_required`、`status` 全部服务端生成，调用方无法自证不需要审批。",
          },
          {
            head: "状态机集中在领域层",
            detail:
              "`drafted → pending_approval → approved/rejected → written/failed` 只在领域层流转，服务层不写状态 if。",
          },
          {
            head: "幂等键绑定意图",
            detail:
              "同一份意图重复提交返回同一张单，而不是新建；键由业务字段生成，不能用时间戳。",
          },
          {
            head: "证据独立建模",
            detail:
              "`EvidenceRef` 同时被审批、RAG、审计复用；`permission_tags` 让展示层可以裁剪。",
          },
        ],
      },
      {
        key: "agent",
        title: "Agent 开发视角",
        summary: "Agent 产出的是「待审批的变更单」，不是直接改 ERP。",
        points: [
          {
            head: "起草而非执行",
            detail:
              "Agent 只生成变更单，写回由审批通过后的流程执行；权限与责任留在系统里。",
          },
          {
            head: "证据驱动",
            detail:
              "每条结论都要能指回 `evidence_id`，契约层 `min_length=1` 直接拦住「没证据也提交」。",
          },
          {
            head: "定级交给规则",
            detail:
              "金额分档决定 `approval_required`，模型不参与定级，避免「模型觉得风险低」这种说法。",
          },
          {
            head: "失败可恢复",
            detail:
              "409 是状态冲突，Agent 应读取最新状态再决定下一步，而不是盲目重试提交。",
          },
        ],
      },
      {
        key: "python",
        title: "Python 视角",
        summary: "Enum 与 Literal 的取舍、派生字段、不可变对象、序列化。",
        points: [
          {
            head: "Enum 与 Literal 怎么选",
            detail:
              "跨模块共享、可能加方法的用 `Enum`（Operation/RiskLevel）；纯边界词表用 `Literal`（source_type），省一层映射。",
          },
          {
            head: "@property 派生金额",
            detail:
              "`total_amount` 由 `quantity × unit_price` 算出，不落库，避免两处数字打架。",
          },
          {
            head: "frozen 保证不可变",
            detail:
              "状态流转只能产生新对象，不会出现「同一个单子被两处同时改」的隐蔽 bug。",
          },
          {
            head: "序列化统一出口",
            detail:
              "`datetime`、`Decimal` 在 `model_dump(mode=\"json\")` 里转字符串，前端不用写转换逻辑。",
          },
        ],
      },
      {
        key: "fde",
        title: "FDE 交付视角",
        summary: "字段含义、风险门槛、错误话术，是三件必须先落纸的事。",
        points: [
          {
            head: "字段先对含义",
            detail:
              "`unit_price` 含不含税、什么币种、`budget_owner` 是工号还是邮箱，先和客户逐条确认再定契约。",
          },
          {
            head: "演示三档金额",
            detail:
              "5700 / 14250 / 85500 各演示一次，让客户亲眼看到 low / medium / high 与审批门槛的关系。",
          },
          {
            head: "错误话术分开",
            detail:
              "422 是「字段有问题」、409 是「当前状态不允许」，不能都回一句「提交失败」。",
          },
          {
            head: "回归清单",
            detail:
              "改分档阈值后重跑三档金额 + 四条非法输入，避免把审批门槛调歪。",
          },
        ],
      },
    ],
    qa: [
      {
        track: "前端",
        q: "提交变更单返回 409，UI 应该怎么变？",
        a: "不提示网络错误：刷新单据状态、禁用提交按钮，文案说明「当前状态为 pending_approval，不能重复提交」。",
      },
      {
        track: "前端",
        q: "风险等级为什么不做成下拉框？",
        a: "它由金额算出，给下拉框等于允许用户改审批门槛；前端只展示 `risk_level` 与 `approval_required`。",
      },
      {
        track: "Python",
        q: "Enum 和 Literal 你按什么标准选？",
        a: "需要被多处 import、可能带方法或迭代的用 Enum；只描述 JSON 取值、要和前端字面量对齐的用 Literal。",
      },
      {
        track: "Python",
        q: "为什么不用 dict 传业务对象？",
        a: "无校验、无补全、字段拼错要到运行时才炸；dataclass/Pydantic 在边界就拦住，且能直接生成 schema。",
      },
      {
        track: "Agent",
        q: "Agent 起草变更单，怎么防止它编造证据？",
        a: "证据只能来自工具返回（库存/合同查询），契约校验 `evidence_id` 必须存在；模型生成的自然语言摘要不能当证据。",
      },
      {
        track: "Agent",
        q: "提交被 409 拒绝后，Agent 下一步做什么？",
        a: "读取最新单据状态：已在审批中就汇报等待，已驳回就重新起草；绝不重复提交同一张单。",
      },
      {
        track: "FDE",
        q: "客户临时要求「这类单子不用审批」，怎么处理？",
        a: "不改前端，改分档规则或工具契约，并留下豁免记录（谁批的、范围多大）；同时说明豁免带来的风险。",
      },
      {
        track: "FDE",
        q: "上线前让客户验哪几项？",
        a: "三档金额的定级、四种非法输入、重复提交 409、审批后状态流转，共七到八条，逐条签字确认。",
      },
    ],
  },

  langgraph: {
    blocks: [
      {
        key: "arch",
        title: "架构视角",
        summary: "图负责「走到哪」，服务负责「记住走到哪」。",
        points: [
          {
            head: "计算与状态分离",
            detail:
              "图定义节点与边，run 状态由服务层保存；生产环境要落库，否则进程重启就丢 `run_id`。",
          },
          {
            head: "终态封闭",
            detail:
              "`completed/denied/rejected/failed/pending_approval` 用 Literal 收口，前端联合类型能穷举，不会漏分支。",
          },
          {
            head: "暂停是一等公民",
            detail:
              "审批节点让图停在中间，`approve` 用 `run_id` 恢复；「暂停」不是异常，是设计出来的状态。",
          },
          {
            head: "路径即审计",
            detail:
              "`node_path` 按顺序累积经过的节点，排障第一眼看它，比翻日志快。",
          },
        ],
      },
      {
        key: "agent",
        title: "Agent 开发视角",
        summary: "多步任务、人工闸门、超时降级，是工作流型 Agent 的三件套。",
        points: [
          {
            head: "多步任务图化",
            detail:
              "校验 → 建单 → 写回拆成节点，每步可单独重试与断言，比一个长函数好排障。",
          },
          {
            head: "human-in-the-loop",
            detail:
              "高风险动作插审批节点，而不是让 Agent 自己放行；审批结果作为状态回填。",
          },
          {
            head: "超时与降级",
            detail:
              "写回超时归 `failed`、可重试；规则拒绝归 `denied`、不重试。两者不能混成一个错误。",
          },
          {
            head: "可观测",
            detail:
              "`node_path` + `approval_status` 足以还原一次运行；再补耗时与入参摘要就够定位。",
          },
        ],
      },
      {
        key: "python",
        title: "Python 视角",
        summary: "TypedDict 管状态、Annotated 管合并、compile 出可执行对象。",
        points: [
          {
            head: "TypedDict 适合图状态",
            detail:
              "图状态要轻量、可增量合并；Pydantic 留给跨进程契约，两者职责不同。",
          },
          {
            head: "reducer 决定合并语义",
            detail:
              "`Annotated[list[str], operator.add]` 让 `node_path` 追加而不是覆盖，不写就只剩最后一个节点。",
          },
          {
            head: "节点签名统一",
            detail:
              "`state -> dict` 只返回增量，禁止把整个 state 原样返回，否则并发分支会互相覆盖。",
          },
          {
            head: "编译产物才可执行",
            detail:
              "`builder.compile()` 之后是可执行图，单测可以直接 invoke 初始 state，不用起 HTTP。",
          },
        ],
      },
      {
        key: "fde",
        title: "FDE 交付视角",
        summary: "客户关心的不是图，而是「什么参数会走到哪一步」。",
        points: [
          {
            head: "用参数演示分支",
            detail:
              "数量 10 / 60、供应商 `BLOCKED-` 前缀、`SUP-TIMEOUT` 各跑一次，四种结局当场可见。",
          },
          {
            head: "解释暂停不是失败",
            detail:
              "停在 `pending_approval` 时要主动说明「等审批」，否则客户会当成系统挂了。",
          },
          {
            head: "404 的处理口径",
            detail:
              "`run_id` 过期或流程已结束就重新发起，别让客户反复点审批按钮。",
          },
          {
            head: "交付一张对照表",
            detail:
              "「参数 → status → 下一步」写成一页表，比讲代码有效得多。",
          },
        ],
      },
    ],
    qa: [
      {
        track: "前端",
        q: "什么条件下才渲染审批按钮？",
        a: "只有 `status === \"pending_approval\"`；进入终态必须移除按钮，否则点了就 404。",
      },
      {
        track: "前端",
        q: "审批成功后为什么要整体替换 run 对象？",
        a: "后端返回的是新快照；就地改 `approval_status` 会和 `node_path`、`writeback_result` 不一致，出现半新半旧的状态。",
      },
      {
        track: "Python",
        q: "图状态为什么用 TypedDict，不用 Pydantic？",
        a: "图状态是不断合并的 dict，需要轻量和 reducer 语义；Pydantic 面向边界校验，字段一多校验成本就上来了。",
      },
      {
        track: "Python",
        q: "reducer 不写会出什么问题？",
        a: "同名字段后写覆盖前写，`node_path` 只剩最后一步，审计信息丢失；并发分支还会互相覆盖结果。",
      },
      {
        track: "Agent",
        q: "为什么不让 Agent 自己批准高风险操作？",
        a: "责任与审计无法落地：出了事没人签字。正确做法是 Agent 提交申请、人类或独立系统批准，决策留痕。",
      },
      {
        track: "Agent",
        q: "图跑到一半进程挂了，怎么恢复？",
        a: "run 状态必须可重建（落库或可重放），凭 `run_id` 恢复；否则只能重跑，所以每个节点都要可重试且幂等。",
      },
      {
        track: "FDE",
        q: "客户问「为什么一直停在审批中」？",
        a: "先看 `node_path` 是否到了审批节点、`approval_payload` 里的审批人是谁，再查审批队列与角色权限。",
      },
      {
        track: "FDE",
        q: "演示时想展示失败分支，怎么做最稳？",
        a: "用固定触发条件：供应商 `BLOCKED-` 前缀触发 `denied`，`SUP-TIMEOUT` 触发 `failed`，不要靠改代码。",
      },
    ],
  },

  llm: {
    blocks: [
      {
        key: "arch",
        title: "架构视角",
        summary: "网关不是「转发一次模型调用」，而是治理入口。",
        points: [
          {
            head: "五段职责",
            detail:
              "契约 → 路由 → 证据 → 生成 → 审计，每段可替换：生成既能 dry-run 也能接真实模型。",
          },
          {
            head: "治理前置",
            detail:
              "预算、上下文容量、数据分级都在调用前判断；`blocked` 不花钱，这是网关最大的价值。",
          },
          {
            head: "教学版与实战版分入口",
            detail:
              "固定样例与自由入参两条路径共用同一 service，避免「教学结论」和「线上结论」各说各的。",
          },
          {
            head: "审计闭环",
            detail:
              "决策、模型档位、token、成本都落记录，能回答「这笔钱花在哪、为什么被拦」。",
          },
        ],
      },
      {
        key: "agent",
        title: "Agent 开发视角",
        summary: "上下文、结构化输出、成本闸门、注入防护，四件事决定能不能上线。",
        points: [
          {
            head: "上下文治理",
            detail:
              "只把证据和必要字段给模型，不要整表塞入；token 既是成本也是噪声。",
          },
          {
            head: "结构化输出",
            detail:
              "要求 JSON 或 schema，失败可重试一次再降级到模板，避免把自由文本直接当数据用。",
          },
          {
            head: "成本闸门",
            detail:
              "用预估 token × 单价和 `budget_limit` 比，超了就 blocked，而不是调用完才发现超支。",
          },
          {
            head: "注入防护",
            detail:
              "外部证据视为不可信数据，指令与数据分离；高风险动作仍然走审批，不靠提示词兜底。",
          },
        ],
      },
      {
        key: "python",
        title: "Python 视角",
        summary: "词表只定义一次，客户端靠注入，金额继续用 Decimal。",
        points: [
          {
            head: "词表复用",
            detail:
              "`RouteStatus`、`QualityTier` 在 models 定义、schemas 引用，避免契约和领域各写一套。",
          },
          {
            head: "依赖注入",
            detail:
              "模型客户端作为参数传入 service，测试注入 fake，不打网络也不烧钱。",
          },
          {
            head: "成本用 Decimal",
            detail:
              "token × 单价用 Decimal 算，出参转字符串；成本算错比生成错更难发现。",
          },
          {
            head: "异常边界",
            detail:
              "参数问题抛 422，业务结论用 `status` 表达；`blocked` 不是异常，不该进 except。",
          },
        ],
      },
      {
        key: "fde",
        title: "FDE 交付视角",
        summary: "合规、成本、灰度、演示，是 LLM 项目最容易翻车的四件事。",
        points: [
          {
            head: "密钥与合规先问",
            detail:
              "客户环境能用哪个模型、数据能不能出境、日志能不能留存，先确认再谈功能。",
          },
          {
            head: "成本沟通",
            detail:
              "用 dry-run 给单次预估，再按调用量给月度区间；不要承诺「很便宜」。",
          },
          {
            head: "灰度路径",
            detail:
              "先 internal 数据 + standard 档跑通，再逐步放开 confidential；restricted 一律先审批。",
          },
          {
            head: "离线演示",
            detail:
              "没有密钥时用 dry-run，页面照样能讲清路由、审批与降级，不影响方案汇报。",
          },
        ],
      },
    ],
    qa: [
      {
        track: "前端",
        q: "顶层 status=completed 但 decision.status=degraded，怎么展示？",
        a: "正常展示内容，同时提示「已降级」：实际档位、降级原因；判断降级看 `decision.status`，不是顶层状态。",
      },
      {
        track: "前端",
        q: "预算不足返回 200 blocked，UI 怎么区分？",
        a: "走业务结论分支，提示调整预算或允许降级；不要弹「请求失败」，否则用户会一直点重试。",
      },
      {
        track: "Python",
        q: "为什么入参不接收模型名？",
        a: "模型选择属于平台策略：数据分级、成本、可用性都由服务端决定；开放给前端等于绕过治理。",
      },
      {
        track: "Python",
        q: "怎么让这个 service 可测且不烧钱？",
        a: "把模型客户端、时钟、仓储作为可注入依赖，默认 dry-run；断言路由与成本估算，真实调用只放少量集成测试。",
      },
      {
        track: "Agent",
        q: "如何防止 prompt 注入？",
        a: "证据标注为数据、系统提示约束角色、输出做结构化校验、敏感动作强制审批；不指望模型「自觉」。",
      },
      {
        track: "Agent",
        q: "模型输出不符合 schema 时怎么办？",
        a: "重试一次（附校验错误信息），仍失败就降级到模板并标记 degraded；把失败样本留作评估集。",
      },
      {
        track: "FDE",
        q: "客户模型额度用完了怎么应对？",
        a: "切备用档位或降级，保留决策与成本审计；提前用预算告警，不要等调用失败才发现。",
      },
      {
        track: "FDE",
        q: "客户问「为什么不直接用最强模型」？",
        a: "数据分级与成本：confidential 才允许 standard，restricted 必须审批；最强模型不是默认选项，是审批后的选项。",
      },
    ],
  },

  mcp: {
    blocks: [
      {
        key: "arch",
        title: "架构视角",
        summary: "一份注册表、两条传输、三层边界。",
        points: [
          {
            head: "单一真相",
            detail:
              "tools / resources / prompts 只注册一次，stdio 与 HTTP 都读它；两份清单迟早不一致。",
          },
          {
            head: "协议与业务分离",
            detail:
              "协议管「怎么调」，权限、租户、审计在服务端；把安全寄托在协议上是常见误解。",
          },
          {
            head: "错误码统一",
            detail:
              "`-32601` / `-32602` / `-32001` 两条传输一致，前端只写一份文案映射。",
          },
          {
            head: "可扩展",
            detail:
              "新增工具只改注册表 + service，传输层不动；这就是把变化收敛到一处。",
          },
        ],
      },
      {
        key: "agent",
        title: "Agent 开发视角",
        summary: "先发现、再调用、按错误码分支，是 MCP 客户端的标准动作。",
        points: [
          {
            head: "能力发现",
            detail:
              "先拉 `catalog` 再调用，不硬编码工具名；不同角色看到的工具不同，硬编码就会越权或 404。",
          },
          {
            head: "schema 驱动参数",
            detail:
              "参数按工具的 JSON Schema 生成，避免自由文本拼参数导致 `-32602`。",
          },
          {
            head: "按错误码分支",
            detail:
              "不存在就换工具，参数错就改参数，越权就申请权限——越权重试永远不会成功。",
          },
          {
            head: "上下文经济",
            detail:
              "resource 提供只读背景，prompt 只渲染不执行；别把常量塞进每次调用。",
          },
        ],
      },
      {
        key: "python",
        title: "Python 视角",
        summary: "注册表是数据结构，业务函数不感知传输。",
        points: [
          {
            head: "注册表用 dict + dataclass",
            detail:
              "启动时校验名字唯一、schema 合法；工具描述就是模型唯一的说明书，要写清边界。",
          },
          {
            head: "传输无关",
            detail:
              "业务函数接受身份参数，不直接读请求头；stdio 从环境变量取身份，HTTP 从请求头取。",
          },
          {
            head: "校验复用 Pydantic",
            detail:
              "一份模型同时用于入参校验和 schema 导出，避免文档和实现对不上。",
          },
          {
            head: "stdio 日志走 stderr",
            detail:
              "stdout 是协议流，任何调试 print 都会破坏消息帧；日志必须写 stderr。",
          },
        ],
      },
      {
        key: "fde",
        title: "FDE 交付视角",
        summary: "客户那边出问题，九成在「配置」和「权限」。",
        points: [
          {
            head: "客户端接入",
            detail:
              "给客户一份配置（启动命令、参数、环境变量），第一件事是确认 `catalog` 能拉出来。",
          },
          {
            head: "权限开通",
            detail:
              "租户与角色由客户管理员配置，FDE 不做越权承诺，也不共享账号。",
          },
          {
            head: "排障顺序",
            detail:
              "catalog 有没有这个工具 → call 返回什么 `error.code` → 审计日志里记了什么，三步能定位九成问题。",
          },
          {
            head: "验收清单",
            detail:
              "三个工具 + 一个资源 + 一个提示词各演示一次，再演示一次越权被拒。",
          },
        ],
      },
    ],
    qa: [
      {
        track: "前端",
        q: "工具调用返回 200，怎么判断失败？",
        a: "再看 `body.ok`：false 时按 `error.code` 展示；越权（-32001）要给「申请权限」而不是「重试」。",
      },
      {
        track: "前端",
        q: "切换角色后工具列表变短，UI 怎么处理？",
        a: "重新拉 catalog；当前选中工具不可见就回退到第一个可用工具，并清空旧参数与旧结论。",
      },
      {
        track: "Python",
        q: "为什么业务函数不直接读请求头？",
        a: "要兼容 stdio：身份来源不同，函数只接受身份参数；传输层负责解析，业务层保持纯函数。",
      },
      {
        track: "Python",
        q: "怎么保证两条传输行为一致？",
        a: "共用注册表与 service，错误码在 service 里产出，传输层只做映射；再加一组共用契约测试跑两条路径。",
      },
      {
        track: "Agent",
        q: "MCP 和普通 function calling 的区别？",
        a: "MCP 是标准化的发现 + 调用协议，可跨客户端复用，还带 resource / prompt 原语；function calling 只是单次调用的约定。",
      },
      {
        track: "Agent",
        q: "工具描述怎么写才好用？",
        a: "写清用途、边界（什么时候不该用）、参数含义与示例、失败码；模型只能靠描述判断，含糊就会乱调。",
      },
      {
        track: "FDE",
        q: "客户 IDE 里工具不出现，先查什么？",
        a: "配置里的命令能否启动、catalog 是否返回该工具、租户/角色是否把它过滤掉，最后看客户端版本是否支持。",
      },
      {
        track: "FDE",
        q: "客户要新增一个工具，交付流程是什么？",
        a: "定契约 → 注册 → 实现 → 补审计 → 回归三个错误码 → 更新客户端配置与能力清单。",
      },
    ],
  },

  rag: {
    blocks: [
      {
        key: "arch",
        title: "架构视角",
        summary: "四步流水线，权限永远在最前面。",
        points: [
          {
            head: "顺序不可换",
            detail:
              "scope → 裁权限 → 召回 → 合成；权限放到生成之后，越权内容已经进了上下文与日志。",
          },
          {
            head: "过程也要返回",
            detail:
              "`matched`、`skipped_by_permission`、`degraded` 是排障依据，只留日志等于没留。",
          },
          {
            head: "组件可替换",
            detail:
              "关键词召回换向量或混合检索，只改 rank 实现，契约与前端不动。",
          },
          {
            head: "证据复用",
            detail:
              "返回 `EvidenceRef`，与变更单同一结构，下游可以直接拿去做审批依据。",
          },
        ],
      },
      {
        key: "agent",
        title: "Agent 开发视角",
        summary: "检索是工具，引用是纪律，拒答是能力。",
        points: [
          {
            head: "检索即工具",
            detail:
              "需要事实就调检索，不凭记忆答；工具出参带 chunk_id 与来源，方便引用。",
          },
          {
            head: "拒答优先",
            detail:
              "没有证据就说查不到并给下一步建议，不补外部事实——幻觉的成本远高于拒答。",
          },
          {
            head: "上下文预算",
            detail:
              "`top_k` 限 1~5，块要短、带定位；召回太多反而被无关片段带偏。",
          },
          {
            head: "评估闭环",
            detail:
              "recall@k、faithfulness、引用准确率；没有评估集，调参就是碰运气。",
          },
        ],
      },
      {
        key: "python",
        title: "Python 视角",
        summary: "纯函数切块、不可变语料、零依赖也能跑。",
        points: [
          {
            head: "切块是纯函数",
            detail:
              "按标点断句再装箱，`chunk_id` 稳定可复现；同样输入必须得到同样切块。",
          },
          {
            head: "语料不可变",
            detail:
              "`CorpusDoc` 用 dataclass frozen，权限标签跟着对象走，避免运行中被人改掉。",
          },
          {
            head: "零依赖可运行",
            detail:
              "不装向量库也能跑，用 `degraded=true` 明示降级，而不是悄悄返回差结果。",
          },
          {
            head: "权限函数返回新列表",
            detail:
              "`visible_to(scope)` 不原地修改，避免一次检索污染后续请求。",
          },
        ],
      },
      {
        key: "fde",
        title: "FDE 交付视角",
        summary: "资料、权限、口径，决定客户第一天的体验。",
        points: [
          {
            head: "资料先清洗",
            detail:
              "客户文档要脱密、去噪、统一版本后再入库；脏资料进去，答案一定脏。",
          },
          {
            head: "权限标签映射",
            detail:
              "客户的组织/角色要映射到 tenant/role 标签，映射错一个，人就「查不到」。",
          },
          {
            head: "排查口径",
            detail:
              "先看 `skipped_by_permission`：裁掉多篇是权限问题，没裁是知识缺口，处理方式完全不同。",
          },
          {
            head: "验收方式",
            detail:
              "同一问题用 viewer / buyer / admin 各跑一次，结果差异要能当场解释。",
          },
        ],
      },
    ],
    qa: [
      {
        track: "前端",
        q: "matched=0 时页面该显示什么？",
        a: "分两种：`skipped>0` 提示权限不足并建议换角色；`skipped=0` 提示补充资料。都不是网络错误。",
      },
      {
        track: "前端",
        q: "证据卡片为什么用 chunk_id 做 key？",
        a: "数组下标会随结果条数变化错位；`chunk_id` 稳定，能把卡片状态和内容绑在一起。",
      },
      {
        track: "Python",
        q: "为什么权限裁剪要返回计数？",
        a: "否则无法区分「权限不足」和「知识库没有」，排障只能猜；这个数字是最便宜的诊断信息。",
      },
      {
        track: "Python",
        q: "为什么 source_uri 要带 `#chunk_xxxx` 锚点？",
        a: "引用要能回到原文段落，人工核对才成立；只给文档名等于没给定位。",
      },
      {
        track: "Agent",
        q: "RAG 和微调怎么选？",
        a: "知识频繁变、需要引用与权限控制选 RAG；任务固定、只调风格与格式可以考虑微调，二者也能叠加。",
      },
      {
        track: "Agent",
        q: "怎么防止 RAG 答出证据之外的内容？",
        a: "提示词约束「只复述证据」、无证据拒答、输出校验 + faithfulness 评估；不要靠事后人工抽查兜底。",
      },
      {
        track: "FDE",
        q: "客户说「搜不到我们的合同」，怎么查？",
        a: "查权限标签是否匹配、语料是否入库、问题关键词是否命中，再看 `skipped_by_permission` 是否在涨。",
      },
      {
        track: "FDE",
        q: "客户要接自己的向量库，改动面多大？",
        a: "只替换 rank 实现与语料仓储，契约、权限裁剪、前端都不动；这正是把检索做成一层的好处。",
      },
    ],
  },

  opa: {
    blocks: [
      {
        key: "arch",
        title: "架构视角",
        summary: "策略是数据，判断是纯函数，执行仍然在业务侧。",
        points: [
          {
            head: "判断与执行分离",
            detail:
              "`evaluate` 只出决策；写回、审批单、幂等去重都在服务层。策略通过不等于数据已改。",
          },
          {
            head: "默认拒绝",
            detail:
              "未命中允许规则一律 deny；新增工具先被拦住，失败偏向「不可用」而不是「意外放行」。",
          },
          {
            head: "决策可追溯",
            detail:
              "决策带 `policy_version` 与 `input_hash`，能回答「当时用的是哪版策略、输入是什么」。",
          },
          {
            head: "契约收口风险",
            detail:
              "风险等级只从服务端 `ToolContract` 读，入参 `extra=\"forbid\"`，多传字段直接 422。",
          },
        ],
      },
      {
        key: "agent",
        title: "Agent 开发视角",
        summary: "高风险动作前加闸门，通过后才允许副作用。",
        points: [
          {
            head: "执行前先评估",
            detail:
              "写操作先 `evaluate`：`approval_required` 就停下来等人，`deny` 就把原因带回对话。",
          },
          {
            head: "幂等键是硬要求",
            detail:
              "重试不能重复写 ERP；幂等键由业务字段生成，重复执行返回 `idempotent_hit`。",
          },
          {
            head: "授权只是引用",
            detail:
              "`grant.token_ref` 是「密钥在哪」的指针，不是密钥本身；日志里不能出现真实凭据。",
          },
          {
            head: "审计四要素",
            detail:
              "谁、什么角色、哪版策略、输入哈希；缺一项，事后复盘就断链。",
          },
        ],
      },
      {
        key: "python",
        title: "Python 视角",
        summary: "规则写成纯函数，仓储留好替换口，哈希保证可复现。",
        points: [
          {
            head: "纯函数规则",
            detail:
              "`evaluate_attempt(scope, attempt)` 无 IO，输出决策与原因；单测直接断言五种输入。",
          },
          {
            head: "仓储可替换",
            detail:
              "审批单与写回缓存先用内存 dict，接口按数据库设计，后面换落库不改调用方。",
          },
          {
            head: "哈希要规范化",
            detail:
              "`input_hash` 用排序后的 JSON 做 sha256，字段顺序不同不能算出两个哈希。",
          },
          {
            head: "决策用 Literal",
            detail:
              "`allow / approval_required / deny` 三值穷举，配合 `match` 保证不漏分支。",
          },
        ],
      },
      {
        key: "fde",
        title: "FDE 交付视角",
        summary: "权限矩阵、策略变更流程、审批角色配置，是上线前必过的三关。",
        points: [
          {
            head: "梳理权限矩阵",
            detail:
              "和客户逐条确认「谁能调哪个工具、要不要审批、要什么证据」，这张表就是交付物。",
          },
          {
            head: "策略变更要评审",
            detail:
              "改 Rego 或 ToolContract 走评审 + 回归样例，不能现场热改规则。",
          },
          {
            head: "审批角色由客户配置",
            detail:
              "`purchase_manager` / `admin` 的成员由客户管理员维护，FDE 不共享账号也不代批。",
          },
          {
            head: "演示对比",
            detail:
              "同一请求切 buyer / admin 各跑一次，展示 `deny` 与 `approval_required` 的差别，比讲策略有效。",
          },
        ],
      },
    ],
    qa: [
      {
        track: "前端",
        q: "返回 200 且 decision=deny，前端算成功吗？",
        a: "算正常业务结论：展示拒绝原因与建议动作，不提「请求失败」；只有 4xx/5xx 才是请求层错误。",
      },
      {
        track: "前端",
        q: "审批通过后，为什么 execution.approval.status 还是 pending？",
        a: "它是点击执行那一刻的快照。审批结果必须单独存一份再渲染，就地改旧对象会出现自相矛盾的界面。",
      },
      {
        track: "Python",
        q: "为什么 risk_level 不能从请求体读？",
        a: "调用方把写操作标成 read 就能绕过审批，这是策略网关最典型的越权路径；只能由服务端工具契约决定。",
      },
      {
        track: "Python",
        q: "幂等在代码里怎么落地？",
        a: "幂等键 → 首次执行结果缓存；重复执行直接返回 `idempotent_hit` 与首次外部单号，不再触发写回。",
      },
      {
        track: "Agent",
        q: "OPA 和业务代码里的 if 核心差别？",
        a: "策略可独立评审、测试、版本化、跨服务复用，且能回答历史决策；if 改一次规则要发一次版，也解释不了过去。",
      },
      {
        track: "Agent",
        q: "Agent 拿到 approval_required 后该做什么？",
        a: "登记/创建审批单，把 `approval_id` 返回给用户并等待结果；不能自行放行，也不能跳过审批继续写。",
      },
      {
        track: "FDE",
        q: "客户要求「紧急情况跳过审批」，怎么答？",
        a: "用 break-glass 方案：独立角色 + 强审计 + 事后复核 + 时限，而不是删规则；把风险写进交付说明。",
      },
      {
        track: "FDE",
        q: "审批接口 403 / 409 / 404 分别怎么向客户解释？",
        a: "403 是当前角色没有审批权（换角色或加权限）、409 是这张单已处理过、404 是单据不存在或跨租户。",
      },
    ],
  },
};
