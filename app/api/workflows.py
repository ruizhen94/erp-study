"""采购工作流路由：启动 / 审批，只做 HTTP 翻译，规则都在图里。"""

from fastapi import APIRouter, HTTPException

from app.schemas.workflow import WorkflowApprovalIn, WorkflowRunIn, WorkflowRunOut
from app.services import purchase_workflow_service

router = APIRouter(prefix="/workflows", tags=["workflows"])


@router.post("/purchase/run", response_model=WorkflowRunOut, status_code=201)
def run_purchase_workflow(payload: WorkflowRunIn) -> WorkflowRunOut:
    """启动采购工作流。高风险任务会返回 pending_approval，等待审批接口。"""
    return purchase_workflow_service.start(payload)


@router.post("/purchase/{run_id}/approve", response_model=WorkflowRunOut)
def approve_purchase_workflow(run_id: str, payload: WorkflowApprovalIn) -> WorkflowRunOut:
    """审批暂停中的工作流。run_id 不存在或流程已结束返回 404。"""
    try:
        return purchase_workflow_service.resume(run_id, payload.decision)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
