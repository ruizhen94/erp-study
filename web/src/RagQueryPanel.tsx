import { useState } from "react";

import { askRag, describeRagError } from "./rag-api";
import type { RagAnswer, RagIdentity, RagRole } from "./rag-types";

import "./llm-panel.css";
import "./rag-panel.css";

/** 风险等级 → 中文。后端新增档位时这里不补齐就编译报错（穷尽性检查的价值） */
const RISK_TEXT: Record<RagAnswer["risk_level"], string> = {
  low: "证据充分",
  medium: "需要人工复核",
  high: "证据不足",
};

const ROLE_TEXT: Record<RagRole, string> = {
  viewer: "viewer（只读：文档类）",
  buyer: "buyer（采购：合同、库存、指标）",
  admin: "admin（管理员：含预算）",
};

/** 演示预设：把「同一句话、不同身份」的差异摆出来，比讲概念直观 */
const PRESETS: { label: string; question: string; role: RagRole }[] = [
  { label: "库存够不够（buyer）", question: "motor-42 库存是否低于安全库存", role: "buyer" },
  { label: "维修步骤（viewer）", question: "主轴过热怎么处理", role: "viewer" },
  { label: "预算余额（admin）", question: "2026 Q3 采购预算还剩多少", role: "admin" },
  { label: "查不到的资料（空结果）", question: "MOTOR-77 的备件清单", role: "buyer" },
];

/**
 * 实战版面板：改身份、改问题、改 top_k，真实调用后端。
 *
 * 三个 React 细节：
 * 1. 结果用 `RagAnswer | null` 存，不用多个并列的 useState，避免「有答案没过程」的中间态；
 * 2. 切角色时清空上一次结论——否则页面会出现「身份是 viewer、结论来自 buyer」的假象；
 * 3. 证据列表用 chunk_id 做 key，不用数组下标，追加查询结果时组件状态不会错位。
 */
export default function RagQueryPanel() {
  const [identity, setIdentity] = useState<RagIdentity>({ tenantId: "hy-equipment", role: "buyer" });
  const [question, setQuestion] = useState(PRESETS[0].question);
  const [topK, setTopK] = useState(3);
  const [result, setResult] = useState<RagAnswer | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** 换身份必须同时清结论：身份与结论不匹配是最难排查的一类「页面 bug」 */
  function updateRole(role: RagRole) {
    setIdentity((current) => ({ ...current, role }));
    setResult(null);
    setError(null);
  }

  function updateTenant(tenantId: string) {
    setIdentity((current) => ({ ...current, tenantId }));
    setResult(null);
    setError(null);
  }

  function applyPreset(preset: (typeof PRESETS)[number]) {
    setIdentity((current) => ({ ...current, role: preset.role }));
    setQuestion(preset.question);
    setResult(null);
    setError(null);
  }

  async function submit() {
    const trimmed = question.trim();
    // 前端只挡「明显不合法」，真正的长度与 top_k 规则仍在后端契约里
    if (trimmed.length < 2) {
      setError("问题至少 2 个字");
      return;
    }

    setPending(true);
    setError(null);
    try {
      setResult(await askRag(trimmed, topK, identity));
    } catch (exc) {
      setResult(null);
      setError(describeRagError(exc));
    } finally {
      setPending(false);
    }
  }

  const retrieval = result?.retrieval;

  return (
    <section className="card">
      <div className="card__head">
        <h2>实战版：按身份检索</h2>
        <span className="hint-inline">POST /rag/query</span>
      </div>

      <div className="grid">
        <label>
          租户（X-Rag-Tenant）
          <input value={identity.tenantId} onChange={(event) => updateTenant(event.target.value)} />
        </label>
        <label>
          角色（X-Rag-Role）
          <select value={identity.role} onChange={(event) => updateRole(event.target.value as RagRole)}>
            {(Object.keys(ROLE_TEXT) as RagRole[]).map((role) => (
              <option key={role} value={role}>
                {ROLE_TEXT[role]}
              </option>
            ))}
          </select>
        </label>
        <label>
          问题
          <input
            value={question}
            onChange={(event) => {
              setQuestion(event.target.value);
              setResult(null);
            }}
          />
        </label>
        <label>
          召回条数 top_k
          <select value={topK} onChange={(event) => setTopK(Number(event.target.value))}>
            {[1, 2, 3, 4, 5].map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="actions">
        <button type="button" onClick={submit} disabled={pending}>
          {pending ? "检索中…" : "检索"}
        </button>
        {PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            className="rag-preset"
            onClick={() => applyPreset(preset)}
            disabled={pending}
          >
            {preset.label}
          </button>
        ))}
      </div>

      <p className="hint">
        身份走请求头，两个头都是必填：漏传会 422（不是 404，也不是空结果）。
        同一句「预算还剩多少」，buyer 查不到、admin 能查到——这就是权限裁剪。
      </p>

      {error && (
        <div className="notice notice--error" role="alert">
          {error}
        </div>
      )}

      {result && retrieval && (
        <>
          <h3>
            结论
            <span className={`badge rag-risk--${result.risk_level}`}>
              {result.risk_level} · {RISK_TEXT[result.risk_level]}
            </span>
          </h3>
          <p className="rag-answer">{result.answer}</p>

          <dl className="kv">
            <dt>命中片段</dt>
            <dd>
              {retrieval.matched} 条（top_k={retrieval.top_k}）
            </dd>
            <dt>被权限裁掉</dt>
            <dd>
              {retrieval.skipped_by_permission} 篇文档
              {retrieval.matched === 0 && retrieval.skipped_by_permission > 0
                ? "：大概率是权限问题，不是知识库没资料"
                : ""}
            </dd>
            <dt>检索方式</dt>
            <dd className="mono">
              {retrieval.degraded ? "keyword（本地，degraded=true）" : "vector"}
            </dd>
          </dl>

          <h3>建议动作</h3>
          <ul className="plain-list">
            {result.suggested_actions.map((action) => (
              <li key={action}>{action}</li>
            ))}
          </ul>

          <h3>证据（可追溯）</h3>
          {result.evidence.length === 0 ? (
            <p className="hint">没有证据：此时 risk_level 一定是 high，页面不该把它渲染成「成功」。</p>
          ) : (
            <ol className="rag-evidence">
              {result.evidence.map((evidence, index) => {
                const chunk = retrieval.chunks[index];
                return (
                  <li key={evidence.evidence_id}>
                    <div className="rag-evidence__head">
                      <span className="mono">{evidence.evidence_id}</span>
                      {chunk && <span className="rag-score">score {chunk.score}</span>}
                    </div>
                    <p>{evidence.summary}</p>
                    {chunk && (
                      <>
                        <p className="hint-inline mono">{chunk.source_uri}</p>
                        {/* 分数条只做可视化，宽度用后端原始分数换算，不做业务判断 */}
                        <div className="rag-score-bar" aria-hidden="true">
                          <span style={{ width: `${Math.min(100, (chunk.score / 6) * 100)}%` }} />
                        </div>
                      </>
                    )}
                  </li>
                );
              })}
            </ol>
          )}

          <details>
            <summary>查看后端返回的原始 JSON</summary>
            <pre className="json-box">{JSON.stringify(result, null, 2)}</pre>
          </details>
        </>
      )}
    </section>
  );
}
