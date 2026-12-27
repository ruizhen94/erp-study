import { useCallback, useEffect, useState } from "react";

import { LlmApiError, fetchTeachingDemo } from "./llm-api";
import { ROUTE_TEXT, SUMMARY_TEXT } from "./llm-labels";
import type { TeachingDemoOut } from "./llm-types";

import "./llm-panel.css";

export default function LlmTeachingPanel() {
  const [demo, setDemo] = useState<TeachingDemoOut | null>(null);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setPending(true);
    setError(null);

    try {
      setDemo(await fetchTeachingDemo());
    } catch (exc) {
      setDemo(null);
      setError(
        exc instanceof LlmApiError
          ? `请求失败（${exc.status}）：${exc.message}`
          : "网络异常：确认后端用 app.llm_app:app 启动在 8000 端口。",
      );
    } finally {
      setPending(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="card">
      <div className="card__head">
        <h2>教学版：固定样例 + 规则讲解</h2>
        <button type="button" onClick={load} disabled={pending}>
          {pending ? "运行中…" : "重新运行"}
        </button>
      </div>

      <p className="hint">
        与实战版共用同一套 ModelRouter / LLMGateway。区别是输入固定，并附带分层与规则说明，
        适合先看懂规则，再到下面自己输入。
      </p>

      {error && (
        <div className="notice notice--error" role="alert">
          {error}
        </div>
      )}

      {demo && (
        <>
          <p>{demo.story}</p>

          <h3>五层结构（对应 app/models/llm.py）</h3>
          <ol className="plain-list">
            {demo.layers.map((layer) => (
              <li key={layer.order}>
                <strong>{layer.name}</strong>：{layer.responsibility}
                <span className="hint-inline">源码锚点：{layer.anchor}</span>
              </li>
            ))}
          </ol>

          <h3>路由规则（按执行顺序）</h3>
          <ol className="plain-list">
            {demo.rules.map((rule) => (
              <li key={rule.order}>
                <strong>{rule.name}</strong>：{rule.question}
                <span className="hint-inline">不满足时：{rule.failure}</span>
              </li>
            ))}
          </ol>

          <h3>固定样例与真实结论</h3>
          <dl className="kv">
            <dt>任务 / 租户</dt>
            <dd className="mono">
              {demo.sample.task_id} / {demo.sample.tenant_id}
            </dd>
            <dt>敏感级别</dt>
            <dd>{demo.sample.data_sensitivity}</dd>
            <dt>预算上限</dt>
            <dd>{demo.sample.budget_limit ?? "—"} USD</dd>
            <dt>摘要状态</dt>
            <dd>
              <span className={`badge badge--${demo.result.status}`}>
                {SUMMARY_TEXT[demo.result.status]}
              </span>
            </dd>
            <dt>路由状态</dt>
            <dd>{ROUTE_TEXT[demo.result.decision.status]}</dd>
            <dt>模型别名</dt>
            <dd className="mono">{demo.result.decision.model_alias ?? "—（未选择）"}</dd>
            <dt>预估成本</dt>
            <dd>{demo.result.decision.estimated_cost} USD</dd>
            <dt>实际成本</dt>
            <dd>
              {demo.result.cost_tag ? `${demo.result.cost_tag.cost} USD` : "—（未调用模型）"}
            </dd>
          </dl>

          {demo.result.content && (
            <p>
              <strong>摘要：</strong>
              {demo.result.content}
            </p>
          )}
        </>
      )}
    </section>
  );
}
