import { useState } from "react";
import type { ChangeEvent, FormEvent } from "react";

import { ApiError, createPatch, getPatch, submitPatch, handlePurchase } from "./api";
import type {
  ActionName,
  BusinessPatch,
  PatchDraftIn,
  PatchStatus,
  PurchaseDecisionOut,
  PurchaseRequestIn,
  RiskLevel,
} from "./types";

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

const ACTION_TEXT: Record<ActionName, string> = {
  create_purchase_request: "建议创建采购申请",
  hold: "暂缓采购",
};

interface FormState {
  material_id: string;
  supplier_id: string;
  quantity: string;
  unit_price: string;
  budget_owner: string;
  requester: string;
  summary: string;
}

const INITIAL_FORM: FormState = {
  material_id: "MOTOR-42",
  supplier_id: "SUP-ACME",
  quantity: "10",
  unit_price: "2850",
  budget_owner: "procurement_manager",
  requester: "user1",
  summary: "库存低于安全库存，建议补货",
};

/** 当前在跑哪个请求，用它做"逐按钮"的禁用与文案，而不是一个笼统的 loading */
type Pending = "draft" | "submit" | "refresh" | "agent";

interface ErrorState {
  title: string;
  message: string;
}

export default function App() {
  const [form, setForm] = useState<FormState>(INITIAL_FORM);
  const [patch, setPatch] = useState<BusinessPatch | null>(null);
  const [decision, setDecision] = useState<PurchaseDecisionOut | null>(null);
  const [error, setError] = useState<ErrorState | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);

  const busy = pending !== null;

  function update(field: keyof FormState) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      const { value } = event.target; // 先取值再进 updater，别把 event 留到异步回调里用
      setForm((prev) => ({ ...prev, [field]: value }));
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

  /** 前端只挡"明显不合法"，避免空输入换来一条难读的 422；细规则仍由后端兜底 */
  function validate(): string | null {
    if (!form.material_id.trim()) return "物料编码不能为空";
    if (!form.supplier_id.trim()) return "供应商编码不能为空";
    const quantity = Number(form.quantity);
    if (!Number.isInteger(quantity) || quantity <= 0) return "采购数量必须是正整数";
    if (!/^\d+(\.\d{1,2})?$/.test(form.unit_price.trim())) {
      return "合同单价必须是不超过两位小数的数字";
    }
    if (!form.requester.trim()) return "申请人不能为空";
    return null;
  }

  /** 决策接口入参：只提供业务意图，action 由后端规则判定后返回 */
  function buildDecisionPayload(): PurchaseRequestIn {
    return {
      action: "create_purchase_request",
      material_id: form.material_id,
      supplier_id: form.supplier_id,
      quantity: Number(form.quantity),
      requester: form.requester,
    };
  }

  async function run<T>(
    task: Pending,
    action: () => Promise<T>,
    onSuccess: (result: T) => void,
  ) {
    setPending(task);
    setError(null);
    try {
      onSuccess(await action());
    } catch (exc) {
      setError(
        exc instanceof ApiError
          ? { title: `请求失败（${exc.status}）`, message: exc.message }
          : { title: "网络异常", message: "后端是否已启动？先看 http://127.0.0.1:8000/health" },
      );
    } finally {
      setPending(null);
    }
  }

  /** 起草和决策都用同一套表单，所以校验放一起 */
  function checkInput(): boolean {
    const message = validate();
    if (message) {
      setError({ title: "请检查输入", message });
      return false;
    }
    return true;
  }

  async function handleDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); // 交给 run 统一处理，避免表单刷新页面
    if (!checkInput()) return;
    await run("draft", () => createPatch(buildPayload()), setPatch);
  }

  async function handleAgent() {
    if (!checkInput()) return;
    await run("agent", () => handlePurchase(buildDecisionPayload()), setDecision);
  }

  async function handleSubmit() {
    if (!patch) return;
    await run("submit", () => submitPatch(patch.patch_id), setPatch);
  }

  async function handleRefresh() {
    if (!patch) return;
    await run("refresh", () => getPatch(patch.patch_id), setPatch);
  }

  return (
    <main className="page">
      <header className="page__head">
        <h1>证据与业务变更单</h1>
        <p>
          状态流转：<code>drafted → pending_approval → approved → written</code>
          ，重复提交会被后端状态机拒绝（409）。
        </p>
      </header>

      <form className="card" onSubmit={handleDraft}>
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
            <input
              type="number"
              min={1}
              step={1}
              value={form.quantity}
              onChange={update("quantity")}
            />
          </label>
          <label>
            合同单价
            <input inputMode="decimal" value={form.unit_price} onChange={update("unit_price")} />
          </label>
          <label>
            预算负责人
            <input value={form.budget_owner} onChange={update("budget_owner")} />
          </label>
          <label>
            申请人
            <input value={form.requester} onChange={update("requester")} />
          </label>
          <label>
            审批摘要
            <input value={form.summary} onChange={update("summary")} />
          </label>
        </div>
        <div className="actions">
          <button type="submit" disabled={busy}>
            {pending === "draft" ? "起草中…" : "起草"}
          </button>
          <button type="button" onClick={handleAgent} disabled={busy}>
            {pending === "agent" ? "判断中…" : "判断决策"}
          </button>
        </div>
      </form>

      {error && (
        <section className="card card--error">
          <h2>{error.title}</h2>
          <p>{error.message}</p>
          <p className="hint">
            422 = 字段不合法；409 = 状态流转不合法；404 = 变更单不存在。
          </p>
        </section>
      )}

      {decision && (
        <section className="card">
          <h2>采购决策</h2>
          <dl className="kv">
            <dt>动作</dt>
            <dd>{ACTION_TEXT[decision.action]}</dd>
            <dt>判断依据</dt>
            <dd>{decision.reason}</dd>
            <dt>采购单号</dt>
            <dd className="mono">{decision.purchase_no ?? "—（未建单）"}</dd>
            <dt>总金额</dt>
            <dd>{decision.total_amount ?? "—"}</dd>
          </dl>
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
              onClick={handleSubmit}
              disabled={busy || patch.status !== "drafted"}
            >
              {pending === "submit" ? "提交中…" : "提交审批"}
            </button>
            <button type="button" onClick={handleRefresh} disabled={busy}>
              {pending === "refresh" ? "刷新中…" : "刷新状态"}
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
