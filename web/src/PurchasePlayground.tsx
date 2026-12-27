import { useState } from "react";
import type { FormEvent } from "react";

import { ApiError, handlePurchase } from "./api";
import type { PurchaseDecisionOut, PurchaseRequestIn } from "./types";

import "./purchase-panel.css";

type ActionName = PurchaseRequestIn["action"];

const DEFAULTS = {
  action: "create_purchase_request" as ActionName,
  materialId: "MOTOR-42",
  supplierId: "SUPPLIER-123",
  quantity: "10",
  requester: "user1",
};

export default function PurchasePlayground() {
  const [action, setAction] = useState<ActionName>(DEFAULTS.action);
  const [materialId, setMaterialId] = useState(DEFAULTS.materialId);
  const [supplierId, setSupplierId] = useState(DEFAULTS.supplierId);
  const [quantity, setQuantity] = useState(DEFAULTS.quantity);
  const [requester, setRequester] = useState(DEFAULTS.requester);
  const [decision, setDecision] = useState<PurchaseDecisionOut | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setDecision(null);

    const payload: PurchaseRequestIn = {
      action,
      material_id: materialId,
      supplier_id: supplierId,
      quantity: Number(quantity),
      requester,
    };

    try {
      setDecision(await handlePurchase(payload));
    } catch (exc) {
      setError(
        exc instanceof ApiError
          ? `请求失败（${exc.status}）：${exc.message}`
          : "网络异常：确认后端用 app.llm_app:app 启动在 8000 端口。",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="card">
      <h2>采购决策：表单调用接口</h2>
      <p className="hint">
        演示数据固定：可用库存 3 台、安全库存 10 台，合同有效、预算可用，所以正常入参会建单。
        数量为 0、超过 10000、缺字段或 action 不在词表里，后端会直接返回 422。
      </p>

      <form className="purchase-form" onSubmit={submit}>
        <div className="purchase-field">
          <label htmlFor="purchase-action">操作类型</label>
          <select
            id="purchase-action"
            value={action}
            onChange={(event) => setAction(event.target.value as ActionName)}
          >
            <option value="create_purchase_request">create_purchase_request</option>
            <option value="hold">hold</option>
          </select>
        </div>

        <div className="purchase-field">
          <label htmlFor="purchase-material">物料编号</label>
          <input
            id="purchase-material"
            value={materialId}
            onChange={(event) => setMaterialId(event.target.value)}
          />
        </div>

        <div className="purchase-field">
          <label htmlFor="purchase-supplier">供应商编号</label>
          <input
            id="purchase-supplier"
            value={supplierId}
            onChange={(event) => setSupplierId(event.target.value)}
          />
        </div>

        <div className="purchase-field">
          <label htmlFor="purchase-quantity">申请数量（1 ~ 10000）</label>
          <input
            id="purchase-quantity"
            type="number"
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
          />
        </div>

        <div className="purchase-field">
          <label htmlFor="purchase-requester">申请人</label>
          <input
            id="purchase-requester"
            value={requester}
            onChange={(event) => setRequester(event.target.value)}
          />
        </div>

        <button type="submit" disabled={pending}>
          {pending ? "请求中…" : "提交决策"}
        </button>
      </form>

      {error && (
        <div className="notice notice--error" role="alert">
          {error}
        </div>
      )}

      {decision && (
        <div className="purchase-result">
          <p>
            <span className={`badge badge--${decision.action === "hold" ? "blocked" : "allowed"}`}>
              {decision.action === "create_purchase_request" ? "已建单" : "已挂起"}
            </span>
          </p>
          <p>动作：<span className="mono">{decision.action}</span></p>
          <p>原因：{decision.reason}</p>
          <p>单号：{decision.purchase_no ?? "—（未建单，不占用单号）"}</p>
          <p>总金额：{decision.total_amount ? `${decision.total_amount} USD` : "—"}</p>
        </div>
      )}
    </section>
  );
}
