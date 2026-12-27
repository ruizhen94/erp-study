import { useState } from "react";
import type { FormEvent } from "react";

import { ApiError, decidePurchaseWorkflow, runPurchaseWorkflow } from "./api";
import type { WorkflowDecision, WorkflowRunOut } from "./types";

// 工作流演示：run 一次可能停在中途；只有 pending_approval 才出现审批按钮。
export default function WorkflowPlayground() {
  const [taskId, setTaskId] = useState("task-1001");
  const [materialId, setMaterialId] = useState("MOTOR-42");
  const [supplierId, setSupplierId] = useState("SUPPLIER-123");
  const [quantity, setQuantity] = useState("10");
  const [run, setRun] = useState<WorkflowRunOut | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setRun(null);

    try {
      setRun(
        await runPurchaseWorkflow({
          task_id: taskId,
          material_id: materialId,
          supplier_id: supplierId,
          quantity: Number(quantity),
        }),
      );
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

  async function decide(decision: WorkflowDecision) {
    if (!run) {
      return;
    }
    setPending(true);
    setError(null);

    try {
      setRun(await decidePurchaseWorkflow(run.run_id, decision));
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

  return (
    <div>
      <p className="hint">
        数量 10 直接跑完；数量 60 停在审批；供应商改成 BLOCKED-MOTOR-42 会被规则拒绝；
        改成 SUP-TIMEOUT 会写回失败。跑完看 node_path 就知道走了哪条边。
      </p>

      <form className="demo-form" onSubmit={start}>
        <div className="demo-field">
          <label htmlFor="wf-task">任务编号</label>
          <input id="wf-task" value={taskId} onChange={(e) => setTaskId(e.target.value)} />
        </div>
        <div className="demo-field">
          <label htmlFor="wf-material">物料编号</label>
          <input
            id="wf-material"
            value={materialId}
            onChange={(e) => setMaterialId(e.target.value)}
          />
        </div>
        <div className="demo-field">
          <label htmlFor="wf-supplier">供应商编号</label>
          <input
            id="wf-supplier"
            value={supplierId}
            onChange={(e) => setSupplierId(e.target.value)}
          />
        </div>
        <div className="demo-field">
          <label htmlFor="wf-quantity">数量</label>
          <input
            id="wf-quantity"
            type="number"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
        </div>

        <button type="submit" disabled={pending}>
          {pending ? "运行中…" : "运行工作流"}
        </button>
      </form>

      {error && (
        <div className="notice notice--error" role="alert">
          {error}
        </div>
      )}

      {run && (
        <div className="demo-result">
          <p>
            run_id：<span className="mono">{run.run_id}</span>
          </p>
          <p>
            结论：<span className="mono">{run.status}</span> · 审批：
            <span className="mono">{run.approval_status}</span>
          </p>
          <p>
            节点路径：<span className="mono">{run.node_path.join(" → ")}</span>
          </p>
          {run.writeback_result && (
            <p>
              写回：<span className="mono">{run.writeback_result.status}</span>
              {run.writeback_result.external_id
                ? ` · ${run.writeback_result.external_id}`
                : ""}
            </p>
          )}

          {run.status === "pending_approval" && (
            <div className="demo-actions">
              <button type="button" onClick={() => decide("approved")} disabled={pending}>
                批准
              </button>
              <button type="button" onClick={() => decide("rejected")} disabled={pending}>
                拒绝
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
