import { useEffect, useState } from "react";

import { describeRagError, fetchRagTeachingDemo } from "./rag-api";
import type { RagTeachingDemo } from "./rag-types";

import "./llm-panel.css";
import "./rag-panel.css";

/**
 * 教学版面板：固定样例 + 四步拆解，打开即加载。
 *
 * 请求写法沿用 MCP 教学面板的两条规矩：
 * - 依赖数组只放 reloadKey，「重新运行」自增一次，其他状态变化不会重复请求；
 * - 清理函数把 cancelled 置真，卸载后回来的响应直接丢弃，避免切模块时旧结论盖住新页面。
 */
export default function RagTeachingPanel() {
  const [demo, setDemo] = useState<RagTeachingDemo | null>(null);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    setPending(true);
    setError(null);

    fetchRagTeachingDemo()
      .then((data) => {
        if (!cancelled) {
          setDemo(data);
        }
      })
      .catch((exc: unknown) => {
        if (!cancelled) {
          setDemo(null);
          setError(describeRagError(exc));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setPending(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  return (
    <section className="card">
      <div className="card__head">
        <h2>教学版：一次检索的四步拆解</h2>
        <button type="button" onClick={() => setReloadKey((key) => key + 1)} disabled={pending}>
          {pending ? "运行中…" : "重新运行"}
        </button>
      </div>

      <p className="hint">
        与下方实战版走同一个 `rag_service.answer`，区别只是输入固定、并把过程讲出来。
        先看懂这四步，再自己去实战版改身份和问题。
      </p>

      {error && (
        <div className="notice notice--error" role="alert">
          {error}
        </div>
      )}

      {demo && (
        <>
          <p>{demo.story}</p>

          <h3>四步拆解（每步都对应一个真实函数）</h3>
          <ol className="plain-list">
            {demo.steps.map((step) => (
              <li key={step.order}>
                <strong>{step.name}</strong>：{step.action}
                <span className="hint-inline">本次结果：{step.result}</span>
              </li>
            ))}
          </ol>

          <h3>六个核心概念</h3>
          <dl className="rag-concepts">
            {demo.concepts.map((concept) => (
              <div key={concept.name}>
                <dt>{concept.name}</dt>
                <dd>
                  <span className="rag-concept__meaning">{concept.meaning}</span>
                  <span className="hint-inline">{concept.why}</span>
                  <span className="hint-inline">
                    本例：<code>{concept.example}</code>
                  </span>
                </dd>
              </div>
            ))}
          </dl>

          <h3>六条服务端规则（按执行顺序）</h3>
          <ol className="plain-list">
            {demo.rules.map((rule) => (
              <li key={rule.order}>
                <strong>{rule.name}</strong>：{rule.question}
                <span className="hint-inline">不满足时：{rule.failure}</span>
              </li>
            ))}
          </ol>

          <h3>固定样例与真实结果</h3>
          <dl className="kv">
            <dt>问题</dt>
            <dd>{demo.question}</dd>
            <dt>命中 / 被裁</dt>
            <dd>
              {demo.answer.retrieval.matched} 条 / {demo.answer.retrieval.skipped_by_permission} 篇
            </dd>
            <dt>风险等级</dt>
            <dd>
              <span className={`badge rag-risk--${demo.answer.risk_level}`}>
                {demo.answer.risk_level}
              </span>
            </dd>
            <dt>检索方式</dt>
            <dd>{demo.answer.retrieval.degraded ? "本地关键词召回（未接向量库）" : "向量检索"}</dd>
          </dl>

          <p className="rag-answer">{demo.answer.answer}</p>

          <h3>语料清单（知识从哪来）</h3>
          <table className="rag-table">
            <thead>
              <tr>
                <th>doc_id</th>
                <th>版本</th>
                <th>权限标签</th>
                <th>字数</th>
              </tr>
            </thead>
            <tbody>
              {demo.corpus.items.map((item) => (
                <tr key={item.doc_id}>
                  <td className="mono">{item.doc_id}</td>
                  <td>{item.version}</td>
                  <td className="rag-tags">
                    {item.permission_tags.map((tag) => (
                      <span className="rag-tag" key={tag}>
                        {tag}
                      </span>
                    ))}
                  </td>
                  <td>{item.chars}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
