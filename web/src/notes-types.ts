// 文档中心的类型与分组常量。
// 只描述「清单里的文档长什么样」，请求在 notes-api.ts，渲染在 notes-markdown.ts。

/** 文档分组：菜单按这个顺序排 */
export type NoteGroup =
  | "base"
  | "purchase"
  | "evidence"
  | "react"
  | "workflow"
  | "llm"
  | "mcp"
  | "rag"
  | "opa"
  | "goal";

export type NoteLevel = "入门" | "进阶" | "实战";

/** 学习站里的七个模块，用于「去学习站看演示」的互链 */
export type LearnModuleKey = "purchase" | "evidence" | "langgraph" | "llm" | "mcp" | "rag" | "opa";

/** public/notes/index.json 里的一条记录 */
export interface NoteDoc {
  /** URL 用的短标识，如 05-react18-manual */
  id: string;
  /** public/notes 下的文件名 */
  file: string;
  /** note/ 下的原始文件名，用来把文档里的相对链接改写成站内链接 */
  source: string;
  title: string;
  group: NoteGroup;
  /** 对应学习站模块；null 表示不对应任何模块 */
  module: LearnModuleKey | null;
  level: NoteLevel;
  minutes: number;
  summary: string;
  tags: string[];
}

export interface NoteGroupMeta {
  key: NoteGroup;
  label: string;
  hint: string;
}

/** 分组顺序：从环境 → 业务 → 前端 → 工作流 → 三个 AI 模块 → 目标 */
export const NOTE_GROUPS: NoteGroupMeta[] = [
  { key: "base", label: "基础与环境", hint: "先能跑起来" },
  { key: "purchase", label: "采购流程", hint: "三条规则" },
  { key: "evidence", label: "变更单", hint: "证据与状态机" },
  { key: "react", label: "React 与前端", hint: "工程化写法" },
  { key: "workflow", label: "工作流 LangGraph", hint: "节点与审批" },
  { key: "llm", label: "LLM 网关", hint: "路由与审计" },
  { key: "mcp", label: "MCP 协议", hint: "工具 / 资源 / 提示词" },
  { key: "rag", label: "RAG 检索", hint: "切块与召回" },
  { key: "opa", label: "OPA 策略", hint: "默认拒绝与幂等" },
  { key: "goal", label: "目标与复盘", hint: "动手前的任务书" },
];

export const LEVEL_TONE: Record<NoteLevel, string> = {
  入门: "is-basic",
  进阶: "is-plus",
  实战: "is-real",
};

/** 目录项：从渲染后的 h2 / h3 收集 */
export interface TocItem {
  id: string;
  text: string;
  level: number;
}

/** 一次渲染的结果：正文 + 目录 + 高亮计数 */
export interface RenderResult {
  html: string;
  toc: TocItem[];
  /** 重点 / 面试高频的处数 */
  keyCount: number;
  /** 难点 / 易错的处数 */
  toughCount: number;
}
