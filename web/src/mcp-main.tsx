import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import McpAssetsPanel from "./McpAssetsPanel";
import McpConsolePanel from "./McpConsolePanel";
import McpTeachingPanel from "./McpTeachingPanel";
import { RichText } from "./RichText";
import "./styles.css";
import "./llm-panel.css";
import "./learn.css";
import "./mcp-panel.css";

// 独立入口：一页看完 MCP 的教学版、实战版、资源/提示词/审计，以及前端注意事项。
// 复用现有样式变量与组件类，不改动 App.tsx / llm-main.tsx / main.tsx。
interface Note {
  title: string;
  paragraphs: string[];
}

// **红字** = 重点 / 面试高频，__青字__ = 难点 / 易错点，`反引号` = 代码或字段名
const NOTES: Note[] = [
  {
    title: "一、HTTP 200 不等于调用成功",
    paragraphs: [
      "工具调用的 HTTP 状态码恒为 `200`，失败信息在响应体的 `ok` 与 `error.code` 里：`-32601` 工具不存在、`-32602` 参数不合法、`-32001` 越权。",
      "**前端必须先判断 `response.ok`（网络层），再判断 `body.ok`（协议层）。两层判断缺一不可。**",
      "__易错：只写 `if (!response.ok) throw`，越权会被当成成功渲染，页面显示一个空的 result 而不是错误提示。__",
    ],
  },
  {
    title: "二、身份放在请求头，不放参数",
    paragraphs: [
      "租户与角色通过 `X-Mcp-Tenant`、`X-Mcp-Role` 传递。后端缺这两个头会直接返回 422，所以 `fetch` 的 `headers` 一定要写全。",
      "**身份来自传输层，这是权限设计的前提；工具入参里没有 tenant_id / role，前端也就没有机会“自报权限”。**",
      "__难点：`Content-Type` 只在有 body 时才需要；漏写会让 FastAPI 收到空对象，触发参数校验失败。__",
    ],
  },
  {
    title: "三、能力清单驱动 UI",
    paragraphs: [
      "页面上的工具按钮不是写死的，而是来自 `GET /mcp/catalog?role=buyer`。切到 viewer 后，`contract_lookup` 和 `contract_evidence` 会从列表里消失。",
      "**能看到的工具 = 后端允许调用的工具，前端不需要再维护一份权限表，也不该用 `disabled` 假装越权。**",
      "__难点：切换角色后原来选中的工具可能已不可见，必须在拿到新清单时回退到第一个可用工具，否则表单还指向一个不存在的工具。__",
    ],
  },
  {
    title: "四、React 难点：effect 依赖与竞态",
    paragraphs: [
      "三个面板都用 `useEffect` 发请求，并在清理函数里把 `cancelled` 置真：组件卸载或依赖变化后，晚到的响应会被丢弃。",
      "**依赖数组只放真正决定请求的参数（`role`、`reloadKey`），不要放每次渲染都会变的对象，否则会无限请求。**",
      "__难点：在 effect 里直接 `setState` 后再 `await`，很容易漏掉取消逻辑；快速切换角色时，旧角色的清单可能覆盖新角色的清单。__",
    ],
  },
  {
    title: "五、React 难点：动态表单与受控组件",
    paragraphs: [
      "实战版的输入框由 `input_schema.properties` 生成：字段名、说明、`maxLength`、是否必填全部来自后端。",
      "**表单状态用 `Record<string, string>` 存，`onChange` 用 `setArguments((current) => ({ ...current, [key]: value }))` 做不可变更新。**",
      "__难点：换工具时必须同时重置参数和上一次结论，否则会出现“参数属于 A 工具、结论来自 B 工具”的假象；这也是 `useEffect([selected])` 的作用。__",
    ],
  },
  {
    title: "六、学习注意：工具、资源、提示词的边界",
    paragraphs: [
      "工具（tool）是模型可主动调用的函数，可能产生副作用；资源（resource）是按 URI 读的只读文本；提示词（prompt）只渲染模板，不执行。",
      "**把稳定文本放资源、把实时数据放工具、把“怎么问”放提示词，是 MCP 服务端最基本的划分。**",
      "__易错：把字段说明写进工具返回值，等于每次调用都重复传输常量；把业务规则写进提示词，则模型一换口径就漂移。__",
    ],
  },
];

function McpNotes() {
  return (
    <section className="card">
      <h2>开发与学习注意事项（含 React 难点）</h2>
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
        <h1>MCP 合同服务：教学版、实战版与前端要点</h1>
        <p>
          同一份能力注册表，三种看法：教学版用固定样例讲四层结构、六个概念和六条规则；实战版由你选角色、
          填参数、真实调用工具；第三个面板演示资源、提示词与审计。
        </p>
        <p>
          返回 <a href="/">首页（五模块菜单）</a>；LLM 专页
          <a href="/llm.html">/llm.html</a>；业务操作台 <a href="/app.html">/app.html</a>。
        </p>
      </header>

      <div className="stack">
        <McpTeachingPanel />
        <McpConsolePanel />
        <McpAssetsPanel />
        <McpNotes />
      </div>
    </main>
  </StrictMode>,
);
