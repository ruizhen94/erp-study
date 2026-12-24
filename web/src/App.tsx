import { useState } from "react";
import type { ChangeEvent } from "react";

import { ApiError, createPatch, getPatch, submitPatch } from "./api";
import type { BusinessPatch, PatchDraftIn, PatchStatus, RiskLevel } from "./types";

const STATUS_TEXT: Record<PatchStatus, string> = {
  drafted: "草稿",
  pending_approval: "待审批",
  approved: "已批准",
  rejected: "已驳回",
  written: "已写回",
  failed: "写回失败",
};

const RISK_TEXT: Record<RiskLevel, string> = {
  low: "低",
  medium: "中",
  high: "高",
};

interface FormState {
  material_id: string;
  supplier_id: string;
  quantity: string;
  unit_price: string;
  budget_owner: string;
  summary: string;
}

const INITIAL_FORM: FormState = {
  material_id: "MOTOR-42",
  supplier_id: "SUP-ACME",
  quantity: "10",
  unit_price: "2850",
  budget_owner: "procurement_manager",
  summary: "库存低于安全库存，建议补货",
};

export default function App() {
  const [form, setForm] = useState<FormState>(INITIAL_FORM);
  const [patch, setPatch] = useState<BusinessPatch | null>(null);
  const [error, setError] = useState<{ status: number; message: string } | null>(null);
  const [loading, setLoading] = useState(false);

  function update(field: keyof FormState) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      setForm((prev) => ({ ...prev, [field]: event.target.value }));
    };
  }

  /** 组装入参：只传业务意图，风险 / 审批 / 单号都不传（后端会算） */
  function buildPayload(): PatchDraftIn {
    return {
      title: `采购 ${form.material_id}`,
      target_system: "ERP",
      target_object: "purchase_request",
      operation: "create",
      proposed_change: {
        material_id: form.material_id,
        supplier_id: form.supplier_id,
        quantity: Number(form.quantity),
        unit_price: form.unit_price,
        budget_owner: form.budget_owner,
      },
      evidence_refs: [
        {
          evidence_id: `ev-inventory-${form.material_id}`,
          source_system: "ERP",
          source_type: "inventory",
          summary: "可用库存 2 台，安全库存 10 台",
        },
      ],
      summary: form.summary || null,
    };
  }

  async function run(action: () => Promise<BusinessPatch>) {
    setLoading(true);
    setError(null);
    try {
      setPatch(await action());
    } catch (exc) {
      if (exc instanceof ApiError) {
        setError({ status: exc.status, message: exc.message });
      } else {
        setError({ status: 0, message: "网络异常，后端是否已启动？" });
      }
    } finally {
      setLoading(false);
    }
  }

  const draft = () => run(() => createPatch(buildPayload()));
  const submit = () => (patch ? run(() => submitPatch(patch.patch_id)) : undefined);
  const refresh = () => (patch ? run(() => getPatch(patch.patch_id)) : undefined);

  return (
    <main className="page">
      <header className="page__head">
        <h1>证据与业务变更单</h1>
        <p>
          状态流转：<code>drafted → pending_approval → approved → written</code>
          ，重复提交会被后端状态机拒绝（409）。
        </p>
      </header>

      <section className="card">
        <h2>起草变更单</h2>
        <div className="grid">
          <label>
            物料编码
            <input value={form.material_id} onChange={update("material_id")} />
          </label>
          <label>
            供应商编码
            <input value={form.supplier_id} onChange={update("supplier_id")} />
          </label>
          <label>
            采购数量
            <input type="number" value={form.quantity} onChange={update("quantity")} />
          </label>
          <label>
            合同单价
            <input value={form.unit_price} onChange={update("unit_price")} />
          </label>
          <label>
            预算负责人
            <input value={form.budget_owner} onChange={update("budget_owner")} />
          </label>
          <label>
            审批摘要
            <input value={form.summary} onChange={update("summary")} />
          </label>
        </div>
        <div className="actions">
          <button type="button" onClick={draft} disabled={loading}>
            {loading ? "请求中…" : "起草"}
          </button>
        </div>
      </section>

      {error && (
        <section className="card card--error">
          <h2>请求失败（{error.status || "网络"}）</h2>
          <p>{error.message}</p>
          <p className="hint">
            422 = 字段不合法；409 = 状态流转不合法；404 = 变更单不存在。
          </p>
        </section>
      )}

      {patch && (
        <section className="card">
          <h2>变更单</h2>
          <dl className="kv">
            <dt>patch_id</dt>
            <dd>{patch.patch_id}</dd>
            <dt>状态</dt>
            <dd>
              <span className={`badge badge--${patch.status}`}>
                {STATUS_TEXT[patch.status]}
              </span>
            </dd>
            <dt>风险等级</dt>
            <dd>{RISK_TEXT[patch.risk_level]}</dd>
            <dt>需要审批</dt>
            <dd>{patch.approval_required ? "是" : "否"}</dd>
            <dt>幂等键</dt>
            <dd className="mono">{patch.idempotency_key}</dd>
            <dt>金额</dt>
            <dd>
              {patch.proposed_change.quantity} × {patch.proposed_change.unit_price}
            </dd>
            <dt>创建时间</dt>
            <dd>{new Date(patch.created_at).toLocaleString("zh-CN")}</dd>
          </dl>

          <div className="actions">
            <button
              type="button"
              onClick={submit}
              disabled={loading || patch.status !== "drafted"}
            >
              提交审批
            </button>
            <button type="button" onClick={refresh} disabled={loading}>
              刷新状态
            </button>
          </div>

          <details>
            <summary>查看后端返回的原始 JSON</summary>
            <pre>{JSON.stringify(patch, null, 2)}</pre>
          </details>
        </section>
      )}
    </main>
  );
}
