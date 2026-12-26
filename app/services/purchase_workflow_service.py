"""采购工作流的应用编排：启动图、恢复审批，并把图状态翻译成接口出参。

职责边界：
- 不写 HTTP、不抛 HTTPException（那是 api 层的事）；
- 不重复图里的业务规则，只做「入参 → 图 → 出参」的翻译；
- 图是模块级单例（app/graphs/purchase_graph.py），保证 checkpointer 全局唯一。
"""

from uuid import uuid4

from langgraph.types import Command

from app.graphs.purchase_graph import PurchaseWorkflowState, purchase_workflow
from app.schemas.workflow import (
    ApprovalStatus,
    WorkflowDecision,
    WorkflowRunIn,
    WorkflowRunOut,
    WorkflowStatus,
)

# 终态节点 → 对外的 status
_TERMINAL_STATUS: dict[str, WorkflowStatus] = {
    "finish_denied": "denied",
    "finish_rejected": "rejected",
    "finish_failed": "failed",
}


def _config(run_id: str) -> dict:
    """thread_id 就是存档点的钥匙：同一次运行必须是同一个值。"""
    return {"configurable": {"thread_id": run_id}}


def _to_out(run_id: str, state: dict) -> WorkflowRunOut:
    """把图的 state 翻译成出参。

    暂停与结束的区别只看一个信号：state 里有没有 `__interrupt__`。
    """
    node_path = list(state.get("node_path") or [])
    interrupts = state.get("__interrupt__") or ()

    if interrupts:
        status: WorkflowStatus = "pending_approval"
        approval_payload = interrupts[0].value
    else:
        status = _TERMINAL_STATUS.get(node_path[-1] if node_path else "", "completed")
        approval_payload = None

    approval_status: ApprovalStatus = state.get("approval_status", "not_started")

    return WorkflowRunOut(
        run_id=run_id,
        task_id=state["task_id"],
        status=status,
        node_path=node_path,
        approval_status=approval_status,
        approval_payload=approval_payload,
        writeback_result=state.get("writeback_result"),
    )


def start(payload: WorkflowRunIn) -> WorkflowRunOut:
    """启动一次工作流。可能直接跑完，也可能停在人工审批。"""
    run_id = f"wf-{uuid4().hex}"

    initial: PurchaseWorkflowState = {
        "task_id": payload.task_id,
        "material_id": payload.material_id,
        "supplier_id": payload.supplier_id,
        "quantity": payload.quantity,
        "evidence_refs": [],
        "business_patch": None,
        "policy_decision": None,
        "approval_status": "not_started",
        "writeback_result": None,
        "retry_count": 0,
        "node_path": [],
    }

    state = purchase_workflow.invoke(initial, config=_config(run_id))
    return _to_out(run_id, state)


def resume(run_id: str, decision: WorkflowDecision) -> WorkflowRunOut:
    """恢复一次暂停中的工作流。

    两个前置检查都在这里完成，api 层只需把 LookupError 翻成 404：
    - 存档点不存在（跑错 run_id，或进程重启丢了 MemorySaver）；
    - 存档点已结束（重复审批）。
    """
    config = _config(run_id)
    snapshot = purchase_workflow.get_state(config)

    if not snapshot.values:
        raise LookupError(f"工作流 {run_id} 不存在或已过期，请重新启动")
    if not snapshot.next:
        raise LookupError(f"工作流 {run_id} 已结束，无需再次审批")

    state = purchase_workflow.invoke(Command(resume={"status": decision}), config=config)
    return _to_out(run_id, state)
