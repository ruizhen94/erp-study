// Markdown → 可读 HTML。三件事在这个文件里完成：
// 1. 把原文的 <span style="color:#d63384/0b7285"> 换成带底色的高亮类，重点/难点一眼能看到；
// 2. 给 h2 / h3 生成锚点 id，顺便产出右侧目录；
// 3. 把文档之间的相对链接（xx.md）改写成文档中心的站内链接，仓库源文件链接改成不可点的标记，
//    避免点一下就 404。

import { Marked } from "marked";

import type { RenderResult, TocItem } from "./notes-types";

const marked = new Marked({ gfm: true, breaks: false });

export interface RenderOptions {
  /** 文档里出现「2.采购流程分层重构.md」时，返回站内链接；返回 null 表示清单里没有这篇 */
  resolveDoc?: (sourceName: string) => string | null;
}

export function renderMarkdown(markdown: string, options: RenderOptions = {}): RenderResult {
  const body = stripLeadingTitle(markdown);
  const parsed = marked.parse(body) as string;

  const { html: withIds, toc } = addHeadingIds(parsed);
  const painted = paintHighlights(withIds);
  const withPre = wrapCodeBlocks(painted);
  const html = rewriteLinks(withPre, options);

  return {
    html,
    toc,
    keyCount: countClass(html, "notes-hl-key"),
    toughCount: countClass(html, "notes-hl-tough"),
  };
}

/** 标题已经在页面头部展示了，正文里去掉第一个 # 标题，避免出现两遍 */
function stripLeadingTitle(markdown: string): string {
  return markdown.replace(/^\s*#\s+.*(?:\r?\n)+/, "");
}

/** 给 h2 / h3 加 id，并收集目录 */
function addHeadingIds(html: string): { html: string; toc: TocItem[] } {
  const toc: TocItem[] = [];
  const used = new Map<string, number>();

  const output = html.replace(/<h([1-4])>([\s\S]*?)<\/h\1>/g, (_whole, depth: string, inner: string) => {
    const text = plainText(inner);
    const base = slugify(text);
    const seen = used.get(base) ?? 0;
    used.set(base, seen + 1);
    const id = seen === 0 ? base : `${base}-${seen + 1}`;
    const level = Number(depth);
    if (level === 2 || level === 3) {
      toc.push({ id, text, level });
    }
    return `<h${depth} id="${id}">${inner}</h${depth}>`;
  });

  return { html: output, toc };
}

/** 原文的两色 span 换成有底色的高亮类：红=重点/面试高频，青=难点/易错 */
function paintHighlights(html: string): string {
  return html
    .replace(/<span style="color:\s*#d63384;?">/gi, '<span class="notes-hl-key">')
    .replace(/<span style="color:\s*#0b7285;?">/gi, '<span class="notes-hl-tough">');
}

/** 代码块外包一层，右上角放「复制」按钮；按钮本身不带业务状态，点击交给页面处理 */
function wrapCodeBlocks(html: string): string {
  return html.replace(
    /<pre>/g,
    '<div class="notes-pre"><button type="button" class="notes-copy" data-copy="1">复制</button><pre>',
  ).replace(/<\/pre>/g, "</pre></div>");
}

/** 链接改写：站外新窗口、文档改站内、仓库文件改成不可点标记 */
function rewriteLinks(html: string, options: RenderOptions): string {
  return html.replace(/<a href="([^"]*)"([^>]*)>([\s\S]*?)<\/a>/g, (whole, rawHref: string, rest: string, inner: string) => {
    const href = rawHref.trim();

    if (href.startsWith("#")) {
      return whole;
    }
    if (/^https?:\/\//i.test(href)) {
      const attrs = rest.includes("target=") ? rest : `${rest} target="_blank" rel="noreferrer"`;
      return `<a href="${href}"${attrs}>${inner}</a>`;
    }

    const [pathPart, anchor] = href.split("#");
    const fileName = decodeURIComponentSafe(pathPart.split("/").pop() ?? "");

    if (/\.md$/i.test(fileName)) {
      const resolved = options.resolveDoc?.(fileName) ?? null;
      if (resolved) {
        return `<a href="${resolved}${anchor ? `#${anchor}` : ""}">${inner}</a>`;
      }
      return `<span class="notes-file" title="清单里没有这篇：${fileName}">${inner}</span>`;
    }

    // 指向仓库源码（如 ../app/api/opa.py）的链接在浏览器里打不开，改成带 title 的代码样式
    return `<span class="notes-file" title="仓库内文件：${pathPart}">${inner}</span>`;
  });
}

function plainText(html: string): string {
  return html
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

/** 锚点：保留中文和字母数字，其余折成 -，过长就截断 */
function slugify(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^\w\u4e00-\u9fa5-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  return slug || "section";
}

function countClass(html: string, className: string): number {
  return html.split(`class="${className}"`).length - 1;
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
