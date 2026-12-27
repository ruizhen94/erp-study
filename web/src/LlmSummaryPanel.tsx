import { useState } from "react";
import type { FormEvent } from "react";

import { LlmApiError, summarizePurchase } from "./llm-api";
import { ROUTE_TEXT, SUMMARY_TEXT } from "./llm-labels";
import type { LlmSensitivity, PurchaseSummaryOut } from "./llm-types";

import "./llm-panel.css";

const DEFAULT_EVIDENCE =
  "MOTOR-42 可用库存 2 台，安全库存 10 台；供应商合同仍在有效期，近 30 天无延期交付记录。";

export default function LlmSummaryPanel() {
  const [evidence, setEvidence] = useState(DEFAULT_EVIDENCE);
  const [sensitivity, setSensitivity] = useState<LlmSensitivity>("internal");
  const [budget, setBudget] = useState("0.05");
  const [summary, setSummary] = useState<PurchaseSummaryOut | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);

    try {
      const result = await summarizePurchase({
        task_id: "task_motor_42001",
        tenant_id: "tenant-demo",
        data_sensitivity: sensitivity,
        evidence_text: evidence,
        context_tokens: 2048,
        expected_output_tokens: 256,
        budget_limit: budget,
        minimum_quality: "standard",
        allowed_quality_degradation: false,
      });
      setSummary(result);
    } catch (exc) {
      setSummary(null);
      setError(
        exc instanceof LlmApiError
          ? `请求失败（${exc.status}）：${exc.message}`
          : "网络异常：确认后端用 app.llm_app:app 启动在 8000 端口。",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <section className="card">
        <h2>实战版：输入证据，调用接口</h2>
        <form onSubmit={handleSubmit}>
          <div className="grid">
            <label className="field--wide">
              证据原文
              <textarea
                value={evidence}
                onChange={(event) => setEvidence(event.target.value)}
                rows={4}
                required
              />
            </label>
            <label>
              数据敏感级别
              <select
                value={sensitivity}
                onChange={(event) => setSensitivity(event.target.value as LlmSensitivity)}
              >
                <option value="public">public（公开）</option>
                <option value="internal">internal（内部）</option>
                <option value="confidential">confidential（机密）</option>
                <option value="restricted">restricted（受限）</option>
              </select>
            </label>
            <label>
              预算上限（USD）
              <input
                value={budget}
                onChange={(event) => setBudget(event.target.value)}
                inputMode="decimal"
                required
              />
            </label>
          </div>

          <div className="actions">
            <button type="submit" disabled={pending}>
              {pending ? "生成中…" : "生成证据摘要"}
            </button>
          </div>
        </form>

        {error && (
          <div className="notice notice--error" role="alert">
            {error}
          </div>
        )}
      </section>

      {summary && (
        <section className="card">
          <h2>路由与成本</h2>

          <dl className="kv">
            <dt>摘要状态</dt>
            <dd>
              <span className={`badge badge--${summary.status}`}>
                {SUMMARY_TEXT[summary.status]}
              </span>
            </dd>
            <dt>路由状态</dt>
            <dd>{ROUTE_TEXT[summary.decision.status]}</dd>
            <dt>模型别名</dt>
            <dd className="mono">{summary.decision.model_alias ?? "—（未选择）"}</dd>
            <dt>质量档</dt>
            <dd>
              {summary.decision.selected_quality ?? "—"}（要求{" "}
              {summary.decision.requested_quality}）
            </dd>
            <dt>是否降级</dt>
            <dd>{summary.decision.quality_degraded ? "是" : "否"}</dd>
            <dt>路由原因</dt>
            <dd>{summary.decision.reason}</dd>
            <dt>预估成本</dt>
            <dd>{summary.decision.estimated_cost} USD</dd>
            <dt>Token 用量</dt>
            <dd>
              {summary.cost_tag
                ? `${summary.cost_tag.prompt_tokens} + ${summary.cost_tag.completion_tokens} = ${summary.cost_tag.total_tokens}`
                : "—（未调用模型）"}
            </dd>
            <dt>实际成本</dt>
            <dd>{summary.cost_tag ? `${summary.cost_tag.cost} USD` : "—（未调用模型）"}</dd>
          </dl>

          {summary.content ? (
            <p>
              <strong>摘要：</strong>
              {summary.content}
            </p>
          ) : (
            <p className="hint">
              本次约束下没有调用模型，因此没有摘要内容，也未产生费用。
            </p>
          )}
        </section>
      )}
    </>
  );
}
