import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

import LlmExamplesPanel from "./LlmExamplesPanel";
import LlmSummaryPanel from "./LlmSummaryPanel";
import LlmTeachingPanel from "./LlmTeachingPanel";
import McpAssetsPanel from "./McpAssetsPanel";
import McpConsolePanel from "./McpConsolePanel";
import McpTeachingPanel from "./McpTeachingPanel";
import OpaConsolePanel from "./OpaConsolePanel";
import OpaTeachingPanel from "./OpaTeachingPanel";
import PatchPlayground from "./PatchPlayground";
import PurchasePlayground from "./PurchasePlayground";
import RagQueryPanel from "./RagQueryPanel";
import RagTeachingPanel from "./RagTeachingPanel";
import WorkflowPlayground from "./WorkflowPlayground";
import { MODULES, type ModuleKey } from "./learn-content";
import { DEEP_DIVE } from "./learn-deep";
import { QA_TRACKS, TRACKS } from "./learn-tracks";
import { EXTRA_POINTS, EXTRA_QA } from "./learn-more";
import { EXTRA_POINTS_2, EXTRA_QA_2 } from "./learn-more2";
import ModuleDocs from "./ModuleDocs";
import { RichText } from "./RichText";
import "./styles.css";
import "./learn.css";
import "./notes.css";

// 首页即学习站：菜单切换七个模块，每个模块 = 可点的演示 + 带高亮的学习案例。
// 原业务操作台移到 /app.html；/llm.html、/mcp.html、/rag.html、/opa.html 与 /purchase.html 保留。
function readHash(): ModuleKey {
  const key = window.location.hash.replace("#", "");
  return MODULES.some((item) => item.key === key) ? (key as ModuleKey) : "purchase";
}

function Demo({ moduleKey }: { moduleKey: ModuleKey }) {
  if (moduleKey === "purchase") {
    return (
      <>
        <PurchasePlayground />
        <LlmExamplesPanel category="purchase" title="采购演示：7 条可重放用例" />
      </>
    );
  }
  if (moduleKey === "evidence") {
    return (
      <>
        <PatchPlayground />
        <LlmExamplesPanel category="patch" title="变更单演示：7 条可重放用例" />
      </>
    );
  }
  if (moduleKey === "langgraph") {
    return (
      <>
        <WorkflowPlayground />
        <LlmExamplesPanel category="workflow" title="工作流演示：5 条可重放用例" />
      </>
    );
  }
  if (moduleKey === "mcp") {
    return (
      <>
        <McpTeachingPanel />
        <McpConsolePanel />
        <McpAssetsPanel />
      </>
    );
  }
  if (moduleKey === "rag") {
    return (
      <>
        <RagTeachingPanel />
        <RagQueryPanel />
      </>
    );
  }
  if (moduleKey === "opa") {
    return (
      <>
        <OpaTeachingPanel />
        <OpaConsolePanel />
      </>
    );
  }
  return (
    <>
      <LlmTeachingPanel />
      <LlmSummaryPanel />
      <LlmExamplesPanel />
    </>
  );
}

function LearnApp() {
  const [active, setActive] = useState<ModuleKey>(readHash);

  useEffect(() => {
    const onHashChange = () => setActive(readHash());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  function select(key: ModuleKey) {
    setActive(key);
    window.history.replaceState(null, "", `#${key}`);
  }

  const current = MODULES.find((item) => item.key === active) ?? MODULES[0];

  return (
    <main className="page">
      <header className="page__head">
        <h1>七模块学习站：演示案例 + 学习案例</h1>
        <p>
          菜单切换模块。演示区真实调用后端；学习案例从“这个模块管什么”讲到“难点在哪”。
          <span style={{ color: "#d63384" }}> 红色是重点 / 面试高频</span>，
          <span style={{ color: "#0b7285" }}>青色是难点 / 易错点</span>。
          业务操作台在 <a href="/app.html">/app.html</a>，LLM 专页
          <a href="/llm.html">/llm.html</a>、MCP 专页
          <a href="/mcp.html">/mcp.html</a>、RAG 专页
          <a href="/rag.html">/rag.html</a>、OPA 专页
          <a href="/opa.html">/opa.html</a>、采购专页
          <a href="/purchase.html">/purchase.html</a> 都保留。
          <br />
          22 篇完整笔记在 <a href="/notes.html">文档中心 /notes.html</a>
          ，每篇都做了重点 / 难点高亮和目录，代码块可一键复制。
          <br />
          想从写页面转到接项目，看 <a href="/career.html">转型路线 /career.html</a>
          ：后端六层的完整实现过程、Agent 编排、FDE 交付与真实项目的一天。
        </p>
      </header>

      <nav className="learn-nav" aria-label="模块菜单">
        {MODULES.map((item) => (
          <button
            key={item.key}
            type="button"
            className={item.key === active ? "is-active" : undefined}
            onClick={() => select(item.key)}
          >
            <span>{item.menu}</span>
            <small>{item.caption}</small>
          </button>
        ))}
      </nav>

      <section className="card">
        <h2>{current.title}</h2>
        <p className="hint">{current.subtitle}</p>
        <Demo moduleKey={active} />
      </section>

      <section className="card">
        <h2>学习案例</h2>
        <p className="learn-legend">
          高亮说明：
          <span style={{ color: "#d63384", fontWeight: 600 }}>红色 = 重点 / 面试高频</span>、
          <span style={{ color: "#0b7285" }}>青色 = 难点 / 易错</span>；`反引号` 是代码或字段名。
        </p>

        {current.sections.map((section) => (
          <div className="learn-section" key={section.title}>
            <h3>{section.title}</h3>
            {section.paragraphs.map((text, index) => (
              <p key={index}>
                <RichText text={text} />
              </p>
            ))}

            {section.table && (
              <table className="learn-table">
                <thead>
                  <tr>
                    <th>{section.table.head[0]}</th>
                    <th>{section.table.head[1]}</th>
                  </tr>
                </thead>
                <tbody>
                  {section.table.rows.map((row) => (
                    <tr key={row[0]}>
                      <td>{row[0]}</td>
                      <td>{row[1]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {section.code && <pre className="learn-code">{section.code}</pre>}
          </div>
        ))}
      </section>

      <section className="card">
        <h2>实际开发怎么操作</h2>
        <p className="hint">{DEEP_DIVE[active].intro}</p>
        <ol className="dev-steps">
          {DEEP_DIVE[active].steps.map((step) => (
            <li key={step.title}>
              <div className="dev-steps__head">
                <strong>{step.title}</strong>
                <code className="dev-steps__where">{step.where}</code>
              </div>
              <p>
                <RichText text={step.detail} />
              </p>
            </li>
          ))}
        </ol>
      </section>

      <section className="card">
        <h2>高频面试题</h2>
        <p className="hint">先自己答一遍，再点开对照。答案是结论优先的版本，可以直接说出口。</p>
        <div className="qa-list">
          {DEEP_DIVE[active].interview.map((item) => (
            <details className="qa" key={item.q}>
              <summary>{item.q}</summary>
              <p>
                <RichText text={item.a} />
              </p>
            </details>
          ))}
        </div>
      </section>

      <section className="card">
        <h2>完整文档：重构记录 + 学习教程</h2>
        <p className="hint">
          本模块对应的原文都在这里：点「显示全部内容」原地展开全文，含重构步骤、问题清单、知识点与面试题，
          重点 / 难点已高亮，代码块可复制。想单独看也可以去
          {" "}
          <a href="/notes.html">文档中心</a>。
        </p>
        <ModuleDocs docs={DEEP_DIVE[active].docs} moduleKey={active} />
      </section>

      <section className="card">
        <h2>四类岗位视角：架构 / Agent / Python / FDE</h2>
        <p className="hint">
          同一个模块换四种角色看：架构关心怎么切、Agent 关心怎么用、Python 关心怎么写、FDE 关心怎么交付。
        </p>
        <div className="track-grid">
          {TRACKS[active].blocks.map((block) => (
            <article className="track-card" key={block.key}>
              <h3>{block.title}</h3>
              <p className="track-summary">{block.summary}</p>
              <ul className="track-points">
                {block.points
                  .concat(EXTRA_POINTS[active].filter((point) => point.track === block.key))
                  .concat(EXTRA_POINTS_2[active].filter((point) => point.track === block.key))
                  .map((point) => (
                    <li key={point.head}>
                      <strong>{point.head}</strong>
                      <RichText text={point.detail} />
                    </li>
                  ))}
              </ul>
            </article>
          ))}
        </div>
      </section>

      <section className="card">
        <h2>岗位面试题：前端 / Python / Agent / FDE</h2>
        <p className="hint">每类 7 道，按高级岗标准问：既要结论，也要说清取舍。</p>
        {QA_TRACKS.map((track) => {
          const items = TRACKS[active].qa
            .concat(EXTRA_QA[active])
            .concat(EXTRA_QA_2[active])
            .filter((item) => item.track === track);
          if (items.length === 0) {
            return null;
          }
          return (
            <div className="track-qa" key={track}>
              <h3>{track}</h3>
              {items.map((item) => (
                <details className="qa" key={item.q}>
                  <summary>{item.q}</summary>
                  <p>
                    <RichText text={item.a} />
                  </p>
                </details>
              ))}
            </div>
          );
        })}
      </section>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LearnApp />
  </StrictMode>,
);
