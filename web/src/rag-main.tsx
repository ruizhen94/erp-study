import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import RagQueryPanel from "./RagQueryPanel";
import RagTeachingPanel from "./RagTeachingPanel";
import { RichText } from "./RichText";
import "./styles.css";
import "./llm-panel.css";
import "./learn.css";
import "./rag-panel.css";

// 独立入口：一页看完 RAG 的教学版、实战版，以及前端开发注意点与面试难点。
// 复用现有样式变量与组件类，不改动 App.tsx / llm-main.tsx / mcp-main.tsx / main.tsx。
interface Note {
  title: string;
  paragraphs: string[];
}

// **红字** = 重点 / 面试高频，__青字__ = 难点 / 易错点，`反引号` = 代码或字段名
const NOTES: Note[] = [
  {
    title: "一、身份放在请求头，不放 body",
    paragraphs: [
      "租户和角色通过 `X-Rag-Tenant`、`X-Rag-Role` 传递。后端两个头都没有默认值，漏传直接 422。",
      "**身份来自传输层的鉴权链路；一旦放进 body，前端就能自报「我是 admin」，检索阶段的数据隔离会失效。**",
      "__易错：`fetch` 里只写了 `Content-Type` 却忘了两个身份头，页面拿到的是 422 而不是空结果，报错文案要能把人指到「补请求头」。__",
    ],
  },
  {
    title: "二、HTTP 200 不等于「查到了」",
    paragraphs: [
      "「知识库里没有这条资料」是正常业务结论：`matched=0`、`risk_level=high`，HTTP 仍是 200。",
      "**前端要分三层判断：`response.ok`（网络与路由）→ `matched`（有没有证据）→ `risk_level`（证据够不够）。**",
      "__难点：把 `matched===0` 当成请求失败去 `throw`，会在控制台报一个并不存在的网络错误，还会把「补充资料」的提示吃掉。__",
    ],
  },
  {
    title: "三、React 难点：effect 依赖与竞态",
    paragraphs: [
      "教学面板用 `useEffect` 发请求，依赖数组只放 `reloadKey`；清理函数把 `cancelled` 置真，晚到的响应直接丢弃。",
      "**依赖数组只放真正决定请求的参数，不要放每次渲染都会重建的对象，否则会无限请求。**",
      "__难点：在 effect 里先 `setState` 再 `await`，很容易漏掉取消逻辑；快速切模块时，旧模块的结论会覆盖新模块的。__",
    ],
  },
  {
    title: "四、React 难点：换身份必须同时清结论",
    paragraphs: [
      "`setIdentity` 之后如果不 `setResult(null)`，页面会出现「身份是 viewer、结论来自 buyer」的假象。",
      "**这类「状态之间不匹配」的 bug 比接口报错更难查，因为界面上每个字段都「看起来正常」。**",
      "__易错：只清结论不清错误，或者只在 `useEffect([role])` 里清，都会漏掉「点预设按钮」这条路径。__",
    ],
  },
  {
    title: "五、证据列表用 chunk_id 做 key",
    paragraphs: [
      "证据卡片用 `key={evidence.evidence_id}`（后端就是 chunk_id），不用数组下标。",
      "**chunk_id 是稳定身份：换 top_k 重新检索时，同一条证据 React 能复用节点，不会把上一轮的内容错配到新卡片上。**",
      "__难点：用下标做 key 时，列表长度一变（3 条变 1 条），第 2、3 张卡片的展开状态会「粘」到新数据上。__",
    ],
  },
  {
    title: "六、分数与 top_k 的边界",
    paragraphs: [
      "`score` 是后端关键词命中得分，只用于排查和可视化；`top_k` 的上限 1~5 写在契约里，前端只做下拉。",
      "**排序、阈值、风险判定都属于后端：前端按 order 渲染，不用 `sort` 重排，也不把 score 换算成百分比当「置信度」。**",
      "__面试点：如果前端自己按 score 重排，后端换排序策略（比如加向量分）时，页面顺序就和接口顺序不一致，问题会被误判成「模型不稳定」。__",
    ],
  },
  {
    title: "七、面试难点：RAG 的数据泄露点在检索",
    paragraphs: [
      "多数人只想到「别把密钥给模型」，但企业 RAG 最真实的泄露路径是**检索到了不该看的文档，再被模型复述出来**。",
      "**正确顺序是「先按租户/角色裁剪，再打分召回」；本页 `skipped_by_permission` 就是被裁掉的文档数，用来证明裁剪发生在召回之前。**",
      "__易错：把权限过滤放在生成之后（拿到答案再判断能不能展示），此时答案里已经出现了越权内容，日志也已经记下来了。__",
    ],
  },
];

function RagNotes() {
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
        <h1>RAG 检索：教学版、实战版与前端要点</h1>
        <p>
          同一套检索服务，两种看法：教学版用固定问题讲清「裁剪 → 切块 → 召回 → 证据」四步；
          实战版由你改身份、改问题、改召回条数，真实调用后端，看同一句话在不同角色下的差异。
        </p>
        <p>
          返回 <a href="/">学习站首页</a>；相关专页 <a href="/llm.html">/llm.html</a>、
          <a href="/mcp.html">/mcp.html</a>；业务操作台 <a href="/app.html">/app.html</a>。
        </p>
      </header>

      <div className="stack">
        <RagTeachingPanel />
        <RagQueryPanel />
        <RagNotes />
      </div>
    </main>
  </StrictMode>,
);
