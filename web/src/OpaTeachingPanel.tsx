import { useEffect, useState } from "react";

import { describeOpaError, fetchOpaTeachingDemo } from "./opa-api";
import type { OpaTeachingDemo, PolicyAction } from "./opa-types";

import "./llm-panel.css";
import "./opa-panel.css";

const DECISION_TEXT: Record<PolicyAction, string> = {
  allow: "允许执行",
  approval_required: "需要审批",
  deny: "拒绝",
};

/**
 * 教学版面板：固定样例 + 五步拆解，打开即加载。
 *
 * 请求写法沿用 MCP / RAG 教学面板的两条规矩：
 * - 依赖数组只放 reloadKey，「重新运行」自增一次，其他状态变化不会重复请求；
 * - 清理函数把 cancelled 置真，卸载后回来的响应直接丢弃，避免切模块时旧结论盖住新页面。
 */
export default function OpaTeachingPanel() {
  const [demo, setDemo] = useState<OpaTeachingDemo | null>(null);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    setPending(true);
    setError(null);

    fetchOpaTeachingDemo()
      .then((data) => {
        if (!cancelled) {
          setDemo(data);
        }
      })
      .catch((exc: unknown) => {
        if (!cancelled) {
          setDemo(null);
          setError(describeOpaError(exc));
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
        <h2>教学版：一次高风险写回的五步拆解</h2>
        <button type="button" onClick={() => setReloadKey((key) => key + 1)} disabled={pending}>
          {pending ? "运行中…" : "重新运行"}
        </button>
      </div>

      <p className="hint">
        与下方实战版走同一个 `opa_service.evaluate`，区别只是输入固定、并把过程讲出来。
        三个决策（allow / approval_required / deny）都能在下面的案例表里看到。
      </p>

      {error && (
        <div className="notice notice--error" role="alert">
          {error}
        </div>
      )}

      {demo && (
        <>
          <p>{demo.story}</p>

          <h3>五步拆解（每步都对应一个真实函数）</h3>
          <ol className="plain-list">
            {demo.steps.map((step) => (
              <li key={step.order}>
                <strong>{step.name}</strong>：{step.action}
                <span className="hint-inline">本次结果：{step.result}</span>
              </li>
            ))}
          </ol>

          <h3>五个固定样例（同一策略，三条路由）</h3>
          {demo.cases.map((item) => (
            <div className="opa-case" key={item.label}>
              <div className="opa-case__head">
                <strong>{item.label}</strong>
                <span className={`badge opa-decision--${item.decision.decision}`}>
                  {item.decision.decision} · {DECISION_TEXT[item.decision.decision]}
                </span>
              </div>
              <p className="hint">{item.note}</p>

              <dl className="kv">
                <dt>工具</dt>
                <dd className="mono">{item.attempt.tool_name}</dd>
                <dt>证据 / 幂等键</dt>
                <dd>
                  {item.attempt.evidence_refs.length} 条 /{" "}
                  {item.attempt.idempotency_key || "（空）"}
                </dd>
                <dt>next_step → route</dt>
                <dd className="mono">
                  {item.decision.next_step} → {item.decision.route}
                </dd>
                <dt>拒绝原因</dt>
                <dd>
                  {item.decision.deny_reasons.length === 0
                    ? "无"
                    : item.decision.deny_reasons.join("、")}
                </dd>
              </dl>

              <table className="opa-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>规则</th>
                    <th>结果</th>
                    <th>说明</th>
                  </tr>
                </thead>
                <tbody>
                  {item.decision.rule_hits.map((hit) => (
                    <tr key={hit.name}>
                      <td>{hit.order}</td>
                      <td className="mono">{hit.name}</td>
                      <td>
                        <span className={hit.passed ? "opa-pass" : "opa-fail"}>
                          {hit.passed ? "通过" : "不通过"}
                        </span>
                      </td>
                      <td>{hit.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <p className="opa-answer">{item.decision.message}</p>
            </div>
          ))}

          <h3>六个核心概念</h3>
          <dl className="opa-concepts">
            {demo.concepts.map((concept) => (
              <div key={concept.name}>
                <dt>{concept.name}</dt>
                <dd>
                  <span className="opa-concept__meaning">{concept.meaning}</span>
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

          <h3>策略目录（工具契约与 Rego 原文）</h3>
          <p className="hint">
            版本 <code>{demo.catalog.policy_version}</code>，包名{" "}
            <code>{demo.catalog.package}</code>。风险等级来自这张表，不是请求体。
          </p>
          <table className="opa-table">
            <thead>
              <tr>
                <th>工具</th>
                <th>模式</th>
                <th>风险</th>
                <th>审批 / 幂等 / 证据</th>
                <th>允许角色</th>
              </tr>
            </thead>
            <tbody>
              {demo.catalog.tools.map((tool) => (
                <tr key={tool.tool_name}>
                  <td className="mono">{tool.tool_name}</td>
                  <td>{tool.mode}</td>
                  <td>{tool.risk_level}</td>
                  <td>
                    {tool.requires_approval ? "需审批" : "免审批"} /{" "}
                    {tool.requires_idempotency_key ? "需幂等键" : "免幂等键"} /{" "}
                    {tool.requires_evidence ? "需证据" : "免证据"}
                  </td>
                  <td className="opa-tags">
                    {tool.required_roles.map((role) => (
                      <span className="opa-tag" key={role}>
                        {role}
                      </span>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <details>
            <summary>查看 Rego 策略原文</summary>
            <pre className="json-box">{demo.catalog.rego}</pre>
          </details>
        </>
      )}
    </section>
  );
}
