import { useState } from "react";
import type { FormEvent } from "react";

import { ApiError, createPatch, submitPatch } from "./api";
import type { BusinessPatch, PatchDraftIn } from "./types";

// 变更单演示：起草 → 看风险与状态 → 提交审批（重复提交会 409）
export default function PatchPlayground() {
  const [title, setTitle] = useState("采购数量调整");
  const [quantity, setQuantity] = useState("10");
  const [unitPrice, setUnitPrice] = useState("2850");
  const [materialId, setMaterialId] = useState("MOTOR-42");
  const [supplierId, setSupplierId] = useState("SUPPLIER-123");
  const [budgetOwner, setBudgetOwner] = useState("dept-01");
  const [patch, setPatch] = useState<BusinessPatch | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function draft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setNotice(null);
    setPatch(null);

    const payload: PatchDraftIn = {
      title,
      target_system: "erp",
      target_object: materialId,
      operation: "update",
      proposed_change: {
        material_id: materialId,
        supplier_id: supplierId,
        quantity: Number(quantity),
        unit_price: unitPrice,
        budget_owner: budgetOwner,
      },
      evidence_refs: [
        {
          evidence_id: "ev-inventory-1",
          source_system: "wms",
          source_type: "inventory",
          summary: "可用库存 3 台，低于安全库存 10 台",
        },
      ],
      summary: "库存不足，申请调整采购数量",
    };

    try {
      setPatch(await createPatch(payload));
    } catch (exc) {
      setError(
        exc instanceof ApiError
          ? `请求失败（${exc.status}）：${exc.message}`
          : "网络异常：确认后端在 8000 端口运行。",
      );
    } finally {
      setPending(false);
    }
  }

  async function submit() {
    if (!patch) {
      return;
    }
    setPending(true);
    setError(null);
    setNotice(null);

    try {
      const next = await submitPatch(patch.patch_id);
      setPatch(next);
      setNotice(`已提交，状态 ${next.status}`);
    } catch (exc) {
      if (exc instanceof ApiError && exc.status === 409) {
        setError(`状态冲突（409）：${exc.message}，当前已是 ${patch.status}`);
      } else if (exc instanceof ApiError) {
        setError(`请求失败（${exc.status}）：${exc.message}`);
      } else {
        setError("网络异常：确认后端在 8000 端口运行。");
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      <p className="hint">
        默认 10 × 2850 = 28500（medium）。把数量改成 2 看 low，改成 30 看 high 与
        approval_required；起草后连点两次“提交审批”，第二次就是 409。
      </p>

      <form className="demo-form" onSubmit={draft}>
        <div className="demo-field">
          <label htmlFor="patch-title">标题</label>
          <input id="patch-title" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="demo-field">
          <label htmlFor="patch-quantity">数量</label>
          <input
            id="patch-quantity"
            type="number"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
        </div>
        <div className="demo-field">
          <label htmlFor="patch-price">单价（字符串，后端 Decimal）</label>
          <input id="patch-price" value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} />
        </div>
        <div className="demo-field">
          <label htmlFor="patch-material">物料编号</label>
          <input
            id="patch-material"
            value={materialId}
            onChange={(e) => setMaterialId(e.target.value)}
          />
        </div>
        <div className="demo-field">
          <label htmlFor="patch-supplier">供应商编号</label>
          <input
            id="patch-supplier"
            value={supplierId}
            onChange={(e) => setSupplierId(e.target.value)}
          />
        </div>
        <div className="demo-field">
          <label htmlFor="patch-owner">预算负责人</label>
          <input
            id="patch-owner"
            value={budgetOwner}
            onChange={(e) => setBudgetOwner(e.target.value)}
          />
        </div>

        <button type="submit" disabled={pending}>
          {pending ? "请求中…" : "起草变更单"}
        </button>
      </form>

      {error && (
        <div className="notice notice--error" role="alert">
          {error}
        </div>
      )}
      {notice && <div className="notice">{notice}</div>}

      {patch && (
        <div className="demo-result">
          <p>
            单号：<span className="mono">{patch.patch_id}</span>
          </p>
          <p>
            风险：<span className="mono">{patch.risk_level}</span> · 需要审批：
            <span className="mono">{String(patch.approval_required)}</span> · 状态：
            <span className="mono">{patch.status}</span>
          </p>
          <p>
            金额：{patch.proposed_change.quantity} × {patch.proposed_change.unit_price}
          </p>
          <div className="demo-actions">
            <button
              type="button"
              onClick={submit}
              disabled={pending || patch.status !== "drafted"}
            >
              提交审批
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
