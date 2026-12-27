import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import LlmExamplesPanel from "./LlmExamplesPanel";
import LlmSummaryPanel from "./LlmSummaryPanel";
import LlmTeachingPanel from "./LlmTeachingPanel";
import "./styles.css";

// 独立入口：一页看完教学版、实战版和全部示例。
// 复用现有样式变量与组件类，但不改动 App.tsx 和 main.tsx。
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <main className="page">
      <header className="page__head">
        <h1>LLM 采购摘要：教学版、实战版与示例库</h1>
        <p>
          同一套网关，三种看法：教学版用固定样例解释五层结构与路由规则；实战版由你输入证据与
          约束；示例库把项目里演示过的全部例子保存下来，可逐条重放。默认 dry-run，不需要密钥。
        </p>
        <p>
          返回 <a href="/">首页（四模块菜单）</a>；采购模块的表单与示例在
          <a href="/purchase.html">/purchase.html</a>；业务操作台在
          <a href="/app.html">/app.html</a>。
        </p>
      </header>

      <div className="stack">
        <LlmTeachingPanel />
        <LlmSummaryPanel />
        <LlmExamplesPanel />
      </div>
    </main>
  </StrictMode>,
);
