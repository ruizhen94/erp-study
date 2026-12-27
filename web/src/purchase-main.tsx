import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import LlmExamplesPanel from "./LlmExamplesPanel";
import PurchasePlayground from "./PurchasePlayground";
import "./styles.css";

// 采购模块演示页：上半部分是表单，下半部分是采购模块的 7 条示例。
// 只新增文件，不改 App.tsx 与 index.html。
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <main className="page">
      <header className="page__head">
        <h1>采购模块：表单与示例</h1>
        <p>
          上半部分是采购决策表单，下半部分是采购模块的全部示例（成功、边界、非法输入）。
          规则都在后端：库存、合同、预算由仓储层提供，前端只负责提交与按 action 渲染。
          其他页面：<a href="/">首页（四模块菜单）</a>、<a href="/llm.html">LLM 演示</a>、
          <a href="/app.html">业务操作台</a>。
        </p>
      </header>

      <div className="stack">
        <PurchasePlayground />
        <LlmExamplesPanel category="purchase" title="采购示例：7 条可重放用例" />
      </div>
    </main>
  </StrictMode>,
);
