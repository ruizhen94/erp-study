import { StrictMode, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { createRoot } from "react-dom/client";

import { describeNoteError, fetchNoteMarkdown, fetchNotesIndex } from "./notes-api";
import { renderMarkdown } from "./notes-markdown";
import { LEVEL_TONE, NOTE_GROUPS, type NoteDoc, type RenderResult } from "./notes-types";
import "./styles.css";
import "./notes.css";

// 文档中心：把 erp-study/note 下的 22 篇笔记搬进网页里读。
// 左侧按模块分组，右侧正文；重点是「重点/难点高亮 + 目录 + 代码复制 + 文档互链」。
// URL 用 ?doc=<id>，可以直接把某一篇发给别人。

function readDocFromUrl(): string {
  return new URLSearchParams(window.location.search).get("doc") ?? "";
}

function docHref(id: string): string {
  return `?doc=${id}`;
}

const PAGE_LINKS = [
  { href: "/", label: "学习站" },
  { href: "/career.html", label: "转型路线" },
  { href: "/app.html", label: "业务台" },
  { href: "/purchase.html", label: "采购专页" },
  { href: "/llm.html", label: "LLM 专页" },
  { href: "/mcp.html", label: "MCP 专页" },
  { href: "/rag.html", label: "RAG 专页" },
  { href: "/opa.html", label: "OPA 专页" },
];

function NotesApp() {
  const [docs, setDocs] = useState<NoteDoc[] | null>(null);
  const [indexError, setIndexError] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string>(readDocFromUrl);
  const [query, setQuery] = useState("");
  const [docState, setDocState] = useState<{ id: string; result: RenderResult } | null>(null);
  const [docError, setDocError] = useState<string | null>(null);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);

  // 1. 先拿清单：标题、分组、摘要都在 index.json 里
  useEffect(() => {
    let cancelled = false;
    fetchNotesIndex()
      .then((list) => {
        if (cancelled) {
          return;
        }
        setDocs(list);
        setActiveId((current) => (list.some((doc) => doc.id === current) ? current : list[0]?.id ?? ""));
      })
      .catch((exc) => {
        if (!cancelled) {
          setIndexError(describeNoteError(exc));
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const activeDoc = useMemo(
    () => docs?.find((doc) => doc.id === activeId) ?? null,
    [docs, activeId],
  );

  // 文档里的相对链接（xx.md）要改成站内链接，先把「文件名 → 链接」的表建好
  const docLinks = useMemo(() => {
    const map = new Map<string, string>();
    docs?.forEach((doc) => {
      map.set(doc.source, docHref(doc.id));
      map.set(doc.file, docHref(doc.id));
    });
    return map;
  }, [docs]);

  // 2. 再拉正文并渲染
  useEffect(() => {
    if (!activeDoc) {
      return;
    }
    let cancelled = false;
    setLoadingDoc(true);
    setDocError(null);
    setDocState(null);

    fetchNoteMarkdown(activeDoc.file)
      .then((markdown) => {
        if (cancelled) {
          return;
        }
        const result = renderMarkdown(markdown, {
          resolveDoc: (sourceName) => docLinks.get(sourceName) ?? null,
        });
        setDocState({ id: activeDoc.id, result });
        setLoadingDoc(false);
      })
      .catch((exc) => {
        if (cancelled) {
          return;
        }
        setDocError(describeNoteError(exc));
        setLoadingDoc(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeDoc, docLinks]);

  // 换文档回到顶部，避免停在上一次的滚动位置
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [activeId]);

  // 深链：?doc=xx#锚点。要等正文真的进了 DOM 才能定位，所以放在渲染之后
  useEffect(() => {
    if (!docState || !window.location.hash) {
      return;
    }
    const id = decodeURIComponent(window.location.hash.slice(1));
    document.getElementById(id)?.scrollIntoView({ block: "start" });
  }, [docState]);

  useEffect(() => {
    if (!toast) {
      return;
    }
    const timer = window.setTimeout(() => setToast(null), 1400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  function selectDoc(id: string) {
    setActiveId(id);
    window.history.replaceState(null, "", docHref(id));
  }

  // 代码块的「复制」按钮：按钮由 notes-markdown 注入，这里统一用事件委托处理
  function handleContentClick(event: MouseEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    if (!target.dataset.copy) {
      return;
    }
    const code = target.parentElement?.querySelector("pre")?.innerText ?? "";
    if (!code) {
      return;
    }
    navigator.clipboard
      ?.writeText(code)
      .then(() => setToast("代码已复制"))
      .catch(() => setToast("复制失败，请手动选中"));
  }

  const filtered = useMemo(() => {
    if (!docs) {
      return [];
    }
    const keyword = query.trim().toLowerCase();
    if (!keyword) {
      return docs;
    }
    return docs.filter((doc) =>
      `${doc.title} ${doc.summary} ${doc.source} ${doc.tags.join(" ")}`.toLowerCase().includes(keyword),
    );
  }, [docs, query]);

  const position = docs?.findIndex((doc) => doc.id === activeId) ?? -1;
  const prev = docs && position > 0 ? docs[position - 1] : null;
  const next = docs && position >= 0 && position < docs.length - 1 ? docs[position + 1] : null;
  const groupLabel = activeDoc ? NOTE_GROUPS.find((group) => group.key === activeDoc.group)?.label : null;

  return (
    <div className="notes-shell">
      <header className="notes-top">
        <div className="notes-top__main">
          <h1>学习文档中心</h1>
          <p>
            共 {docs?.length ?? 0} 篇笔记，按模块分组。
            <span className="notes-chip notes-chip--key">红色 = 重点 / 面试高频</span>
            <span className="notes-chip notes-chip--tough">青色 = 难点 / 易错</span>
            文档内相对链接已改成站内跳转。
          </p>
        </div>
        <nav className="notes-top__links" aria-label="其他页面">
          {PAGE_LINKS.map((link) => (
            <a key={link.href} href={link.href}>
              {link.label}
            </a>
          ))}
        </nav>
      </header>

      <div className="notes-layout">
        <aside className="notes-side">
          <div className="notes-search">
            <input
              type="search"
              value={query}
              placeholder="搜标题 / 标签 / 原文件名"
              onChange={(event) => setQuery(event.target.value)}
              aria-label="搜索文档"
            />
            <small>
              {docs ? `${filtered.length} / ${docs.length} 篇` : "加载中…"}
            </small>
          </div>

          {indexError && <p className="notes-error">{indexError}</p>}

          {NOTE_GROUPS.map((group) => {
            const items = filtered.filter((doc) => doc.group === group.key);
            if (items.length === 0) {
              return null;
            }
            return (
              <section className="notes-group" key={group.key}>
                <h2>
                  {group.label}
                  <small>{group.hint}</small>
                </h2>
                <ul>
                  {items.map((doc) => (
                    <li key={doc.id}>
                      <button
                        type="button"
                        className={doc.id === activeId ? "is-active" : undefined}
                        onClick={() => selectDoc(doc.id)}
                      >
                        <span>{doc.title}</span>
                        <small>{doc.minutes} 分钟</small>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}

          {docs && filtered.length === 0 && <p className="notes-empty">没有匹配的文档，换个关键词试试。</p>}
        </aside>

        <main className="notes-main">
          {activeDoc ? (
            <>
              <div className="notes-crumb">
                <span>{groupLabel}</span>
                <span>第 {position + 1} / {docs?.length ?? 0} 篇</span>
              </div>

              <article className="card notes-article">
                <h2 className="notes-title">{activeDoc.title}</h2>
                <p className="notes-summary">{activeDoc.summary}</p>
                <div className="notes-tags">
                  <span className={`notes-level ${LEVEL_TONE[activeDoc.level]}`}>{activeDoc.level}</span>
                  <span className="notes-tag">{activeDoc.minutes} 分钟</span>
                  <span className="notes-tag">原文件 note/{activeDoc.source}</span>
                  {activeDoc.module && (
                    <a className="notes-tag notes-tag--link" href={`/#${activeDoc.module}`}>
                      去学习站看演示 →
                    </a>
                  )}
                </div>
                <div className="notes-tags">
                  {activeDoc.tags.map((tag) => (
                    <span className="notes-tag" key={tag}>
                      #{tag}
                    </span>
                  ))}
                </div>

                {docState?.result.toc && docState.result.toc.length > 1 && (
                  <nav className="notes-toc" aria-label="本页目录">
                    <h3>本页目录</h3>
                    <ol>
                      {docState.result.toc.map((item) => (
                        <li key={item.id} className={item.level === 3 ? "is-sub" : undefined}>
                          <a href={`#${encodeURIComponent(item.id)}`}>{item.text}</a>
                        </li>
                      ))}
                    </ol>
                  </nav>
                )}

                {loadingDoc && <p className="notes-loading">正在渲染文档…</p>}
                {docError && <p className="notes-error">{docError}</p>}

                {docState && (
                  <>
                    <p className="notes-legend">
                      本篇高亮：
                      <span className="notes-chip notes-chip--key">{docState.result.keyCount} 处重点</span>
                      <span className="notes-chip notes-chip--tough">{docState.result.toughCount} 处难点</span>
                      代码块右上角可以一键复制。
                    </p>
                    <div
                      ref={contentRef}
                      className="notes-content"
                      onClick={handleContentClick}
                      dangerouslySetInnerHTML={{ __html: docState.result.html }}
                    />
                  </>
                )}
              </article>

              <nav className="notes-pager" aria-label="翻页">
                {prev ? (
                  <button type="button" onClick={() => selectDoc(prev.id)}>
                    <small>上一篇</small>
                    <span>{prev.title}</span>
                  </button>
                ) : (
                  <span />
                )}
                {next ? (
                  <button type="button" className="is-next" onClick={() => selectDoc(next.id)}>
                    <small>下一篇</small>
                    <span>{next.title}</span>
                  </button>
                ) : (
                  <span />
                )}
              </nav>
            </>
          ) : (
            !indexError && <p className="notes-loading">正在加载文档清单…</p>
          )}
        </main>
      </div>

      {toast && <div className="notes-toast">{toast}</div>}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <NotesApp />
  </StrictMode>,
);
