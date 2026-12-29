import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import OpaConsolePanel from "./OpaConsolePanel";
import OpaTeachingPanel from "./OpaTeachingPanel";
import { RichText } from "./RichText";
import "./styles.css";
import "./llm-panel.css";
import "./learn.css";
import "./opa-panel.css";

// 独立入口：一页看完 OPA 的教学版、实战版，以及前端开发注意点与面试难点。
// 复用现有样式变量与组件类，不改动 App.tsx / llm-main.tsx / mcp-main.tsx / rag-main.tsx / main.tsx。
interface Note {
  title: string;
  paragraphs: string[];
}

// **红字** = 重点 / 面试高频，__青字__ = 难点 / 易错点，`反引号` = 代码或字段名
const NOTES: Note[] = [
  {
    title: "一、风险等级不能由前端传",
    paragraphs: [
      "请求体只有业务字段；工具名限定在契约内，风险等级由服务端 `ToolContract` 决定。",
      "**原始 OPA 示例直接信任 `input.tool.risk_level`，调用方把写工具标成 read 就能绕过审批——这是策略网关最典型的越权路径。**",
      "__易错：前端为了「让页面通过」自己补一个 `risk_level: \"low\"`。重构后的契约里没有这个字段，多传会被 `extra=\"forbid\"` 直接 422。__",
    ],
  },
  {
    title: "二、HTTP 200 不等于「允许执行」",
    paragraphs: [
      "`allow`、`approval_required`、`deny` 都是 200：它们是策略结论，不是接口故障。",
      "**前端要分三层判断：`response.ok`（网络与路由）→ `decision`（策略结论）→ `next_step / route`（下一步做什么）。**",
      "__难点：把 `deny` 当异常 throw，会让「缺证据」这种正常业务走进错误分支，页面还会显示一个并不存在的网络错误。__",
    ],
  },
  {
    title: "三、四个错误码各有含义",
    paragraphs: [
      "422 请求不合法（缺身份头、工具名不对、写工具缺业务字段）；403 身份合法但没审批权；404 审批单不存在或不属于当前租户；409 审批单已处理过。",
      "**422 要指出字段，403 要提示换角色，409 要说明「只能处理一次」——文案混用会把用户带到错误的排查方向。**",
      "__易错：把 403 当成 401 去重登；把 409 当成网络失败让用户重试，结果一直失败。__",
    ],
  },
  {
    title: "四、React 难点：执行结果是快照",
    paragraphs: [
      "审批通过后，`execution.approval.status` 仍是 `pending`——它是点击「执行」那一刻的快照，不会被审批接口回写。",
      "**正确做法是把审批结果单独存一份（本页 `approvalResult`），再用它渲染最新的状态与 grant；不要就地修改旧对象。**",
      "__难点：直接在 `execution` 上改状态，会丢后端返回的 `decided_by`、授权与写回，页面看起来成功、实际信息不全。__",
    ],
  },
  {
    title: "五、React 难点：输入一改就清旧结论",
    paragraphs: [
      "角色、工具、证据开关任何一个变化都调用 `clearResults()`，把决策、执行、审批三块一起清空。",
      "**「表单是 viewer、结论来自 buyer」这类状态不匹配的 bug，界面上每个字段都看起来正常，比接口报错难查得多。**",
      "__易错：只清决策不清审批结果，页面上会同时出现「已批准」和一张新的待审批单。__",
    ],
  },
  {
    title: "六、幂等键：前端怎么生成才不重复",
    paragraphs: [
      "本页幂等键由业务字段拼成：`purchase:{task_id}:{material_id}:{supplier_id}`，与后端 `build_idempotency_key` 输出格式一致。",
      "**同一个业务键连点两次「执行」：第二次返回同一张审批单；审批通过后再执行会命中缓存，返回 `idempotent_hit` 和第一次的外部单号。**",
      "__难点：用 `Date.now()` 或随机数当幂等键，等于没有幂等——每次重试都是新键，ERP 里就会多出几条重复采购单。__",
    ],
  },
  {
    title: "七、面试难点：策略为什么要外置",
    paragraphs: [
      "把「谁能写回、要不要审批」写进业务代码的 if 里，改一次规则要发一次版，也无法回答「上周谁能写回」这类审计问题。",
      "**OPA 的价值是把策略变成可评审、可测试、可版本化的产物：决策带 `policy_version` 与 `input_hash`，出了问题能精确复现当时审的是什么。**",
      "__追问：OPA 只负责「判断」，不负责「执行」。真正的写回、审批流、幂等仍要在业务系统里做，否则策略通过就等于数据被改。__",
    ],
  },
];

function OpaNotes() {
  return (
    <section className="card">
      <h2>开发与学习注意事项（含 React 难点、面试点）</h2>
      <p className="hint">
        <span style={{ color: "#d63384", fontWeight: 600 }}>红色 = 重点 / 面试高频</span>
        <span style={{ color: "#0b7285" }}>　青色 = 难点 / 易错</span>
      </p>

      {NOTES.map((note) => (
        <div className="learn-section" key={note.title}>
          <h3>{note.title}</h3>
          {note.paragraphs.map((text, index) => (
            <p key={index}>
              <RichText text={text} />
            </p>
          ))}
        </div>
      ))}
    </section>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <main className="page">
      <header className="page__head">
        <h1>OPA 策略网关：教学版、实战版与前端要点</h1>
        <p>
          同一套策略服务，两种看法：教学版用五个固定样例讲清「契约 → 规则 → 决策 → 审批 → 幂等写回」五步；
          实战版由你改身份、改工具、改凭据，真实调用后端，走完评估、执行与审批。
        </p>
        <p>
          返回 <a href="/">学习站首页</a>；相关专页 <a href="/llm.html">/llm.html</a>、
          <a href="/mcp.html">/mcp.html</a>、<a href="/rag.html">/rag.html</a>；业务操作台{" "}
          <a href="/app.html">/app.html</a>。
        </p>
      </header>

      <div className="stack">
        <OpaTeachingPanel />
        <OpaConsolePanel />
        <OpaNotes />
      </div>
    </main>
  </StrictMode>,
);
