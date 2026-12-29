// 模块内的「完整文档」阅读器：不用跳页，点一下就把原文全文展开。
// 复用文档中心的请求层与渲染器，所以重点/难点高亮、目录锚点、代码块、表格样式全部一致。
// 一次只展开一篇（手风琴），避免把 50KB 的文档全塞进同一页。

import { useEffect, useMemo, useState } from "react";

import { describeNoteError, fetchNoteMarkdown, fetchNotesIndex } from "./notes-api";
import { renderMarkdown } from "./notes-markdown";
import type { LearnModuleKey, NoteDoc, RenderResult } from "./notes-types";

export interface ModuleDocLink {
  label: string;
  docId: string;
}

interface Props {
  docs: ModuleDocLink[];
  /** 用来自动补齐清单里归到本模块的其它文档 */
  moduleKey: LearnModuleKey;
}

export default function ModuleDocs({ docs, moduleKey }: Props) {
  const [index, setIndex] = useState<NoteDoc[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [result, setResult] = useState<RenderResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // 清单只用来补摘要与改写文档内链接；拉不到也不影响读全文（文件名就是 docId.md）
  useEffect(() => {
    let cancelled = false;
    fetchNotesIndex()
      .then((list) => {
        if (!cancelled) {
          setIndex(list);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!openId) {
      setResult(null);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setResult(null);

    const linkMap = new Map(index.map((doc) => [doc.source, `/notes.html?doc=${doc.id}`]));
    const fileName = index.find((doc) => doc.id === openId)?.file ?? `${openId}.md`;

    fetchNoteMarkdown(fileName)
      .then((markdown) => {
        if (cancelled) {
          return;
        }
        setResult(
          renderMarkdown(markdown, { resolveDoc: (sourceName) => linkMap.get(sourceName) ?? null }),
        );
        setLoading(false);
      })
      .catch((exc) => {
        if (cancelled) {
          return;
        }
        setError(describeNoteError(exc));
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [openId, index]);

  // 手写的入口在前，清单里归到本模块的其它文档自动补在后面（避免漏掉）
  const items = useMemo(() => {
    const merged = docs.map((doc) => ({ docId: doc.docId, label: doc.label }));
    const seen = new Set(merged.map((doc) => doc.docId));
    for (const doc of index) {
      if (doc.module === moduleKey && !seen.has(doc.id)) {
        seen.add(doc.id);
        merged.push({ docId: doc.id, label: doc.title });
      }
    }
    return merged;
  }, [docs, index, moduleKey]);

  return (
    <div className="doc-viewer">
      {items.map((doc) => {
        const meta = index.find((item) => item.id === doc.docId);
        const isOpen = openId === doc.docId;
        return (
          <section className={isOpen ? "doc-viewer__item is-open" : "doc-viewer__item"} key={doc.docId}>
            <div className="doc-viewer__head">
              <div className="doc-viewer__meta">
                <strong>{doc.label}</strong>
                <small>{meta?.summary ?? "原文包含重构步骤、问题清单与面试题"}</small>
                <a className="doc-viewer__link" href={`/notes.html?doc=${doc.docId}`}>
                  在文档中心打开 →
                </a>
              </div>
              <button
                type="button"
                className={isOpen ? "is-open" : undefined}
                onClick={() => setOpenId(isOpen ? null : doc.docId)}
              >
                {isOpen ? "收起全文" : "显示全部内容"}
              </button>
            </div>

            {isOpen && (
              <div className="doc-viewer__body">
                {loading && <p className="notes-loading">正在加载全文…</p>}
                {error && <p className="notes-error">{error}</p>}
                {result && (
                  <>
                    <p className="notes-legend">
                      全文高亮：
                      <span className="notes-chip notes-chip--key">{result.keyCount} 处重点</span>
                      <span className="notes-chip notes-chip--tough">{result.toughCount} 处难点</span>
                      代码块右上角可复制。
                    </p>
                    <div className="notes-content" dangerouslySetInnerHTML={{ __html: result.html }} />
                  </>
                )}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
