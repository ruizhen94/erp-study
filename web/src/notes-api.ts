// 文档中心的请求层：只读 public/notes 下的静态文件，不经过后端。
//
// 两类失败要分开提示，否则排查方向会错：
// 1. 清单或正文 404 —— 文件没同步到 web/public/notes，属于构建产物缺失；
// 2. fetch 直接抛错 —— dev server 没起来 / 端口不对，属于环境问题。

import type { NoteDoc } from "./notes-types";

const BASE = "/notes";

export class NoteApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** 把「文件缺失」和「服务没起」分开讲 */
export function describeNoteError(exc: unknown): string {
  if (exc instanceof NoteApiError) {
    if (exc.status === 404) {
      return `文件不存在（404）：${exc.message}。确认 note/ 下的文档已同步到 web/public/notes/。`;
    }
    return `文档读取失败（${exc.status}）：${exc.message}`;
  }
  const detail = exc instanceof Error ? exc.message : String(exc);
  return `加载失败（${detail}）：确认前端由 npm run dev 启动在 5173，且 web/public/notes/ 目录存在。`;
}

async function fetchText(path: string): Promise<string> {
  const response = await fetch(`${BASE}/${path}`, { cache: "no-cache" });
  if (!response.ok) {
    throw new NoteApiError(response.status, path);
  }
  return response.text();
}

/** 文档清单：标题、分组、摘要、标签都来自 index.json，不在页面里写死 */
export async function fetchNotesIndex(): Promise<NoteDoc[]> {
  const text = await fetchText("index.json");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new NoteApiError(500, "index.json 不是合法 JSON");
  }
  if (!Array.isArray(parsed)) {
    throw new NoteApiError(500, "index.json 顶层必须是数组");
  }
  return parsed.map(normalize).filter((item): item is NoteDoc => item !== null);
}

/** 单篇正文：返回原始 Markdown，渲染交给 notes-markdown.ts */
export function fetchNoteMarkdown(file: string): Promise<string> {
  return fetchText(file);
}

function normalize(raw: unknown): NoteDoc | null {
  if (typeof raw !== "object" || raw === null) {
    return null;
  }
  const item = raw as Record<string, unknown>;
  if (typeof item.id !== "string" || typeof item.file !== "string" || typeof item.title !== "string") {
    return null;
  }
  return {
    id: item.id,
    file: item.file,
    source: typeof item.source === "string" ? item.source : item.file,
    title: item.title,
    group: (typeof item.group === "string" ? item.group : "base") as NoteDoc["group"],
    module: (typeof item.module === "string" ? item.module : null) as NoteDoc["module"],
    level: (item.level === "进阶" || item.level === "实战" ? item.level : "入门") as NoteDoc["level"],
    minutes: typeof item.minutes === "number" ? item.minutes : 10,
    summary: typeof item.summary === "string" ? item.summary : "",
    tags: Array.isArray(item.tags) ? item.tags.filter((tag): tag is string => typeof tag === "string") : [],
  };
}
