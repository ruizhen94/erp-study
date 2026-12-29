import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

import LlmExamplesPanel from "./LlmExamplesPanel";
import LlmSummaryPanel from "./LlmSummaryPanel";
import LlmTeachingPanel from "./LlmTeachingPanel";
import McpAssetsPanel from "./McpAssetsPanel";
import McpConsolePanel from "./McpConsolePanel";
import McpTeachingPanel from "./McpTeachingPanel";
import PatchPlayground from "./PatchPlayground";
import PurchasePlayground from "./PurchasePlayground";
import RagQueryPanel from "./RagQueryPanel";
import RagTeachingPanel from "./RagTeachingPanel";
import WorkflowPlayground from "./WorkflowPlayground";
import { MODULES, type ModuleKey } from "./learn-content";
import { RichText } from "./RichText";
import "./styles.css";
import "./learn.css";

// 首页即学习站：菜单切换五个模块，每个模块 = 可点的演示 + 带高亮的学习案例。
// 原业务操作台移到 /app.html；/llm.html、/mcp.html 与 /purchase.html 保留。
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
        <h1>六模块学习站：演示案例 + 学习案例</h1>
        <p>
          菜单切换模块。演示区真实调用后端；学习案例从“这个模块管什么”讲到“难点在哪”。
          <span style={{ color: "#d63384" }}> 红色是重点 / 面试高频</span>，
          <span style={{ color: "#0b7285" }}>青色是难点 / 易错点</span>。
          业务操作台在 <a href="/app.html">/app.html</a>，LLM 专页
          <a href="/llm.html">/llm.html</a>、MCP 专页
          <a href="/mcp.html">/mcp.html</a>、RAG 专页
          <a href="/rag.html">/rag.html</a>、采购专页
          <a href="/purchase.html">/purchase.html</a> 都保留。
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
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LearnApp />
  </StrictMode>,
);
