"""OPA 路由：教学版、策略目录、评估、执行、审批五个接口。

与 MCP / RAG 保持同一套 HTTP 约定：

1. 身份来自请求头 `X-Opa-Tenant` / `X-Opa-Role`，不放进 body——
   放进 body 等于让调用方自己声明「我有权发起高风险写回」；
2. 两个头都**不给默认值**：漏传直接 422。策略网关最不该做的事，
   就是在「忘传身份」时用一个默认角色继续执行；
3. 状态码语义要分清：
   - 422：请求不合法（缺身份头、工具名不在契约内、写工具缺业务字段）；
   - 403：身份合法但没有审批权；
   - 404：审批单不存在或不属于当前租户；
   - 409：审批单已处理过，状态不允许再次流转；
   - 200：deny / approval_required / allow 都是正常业务结论。
"""

from typing import Annotated

from fastapi import APIRouter, Header, HTTPException

from app.models.opa import PolicyScope
from app.schemas.opa import (
    ApprovalDecideIn,
    ApprovalDecisionOut,
    OpaCatalogOut,
    OpaRole,
    OpaTeachingDemoOut,
    PolicyAttemptIn,
    PolicyDecisionOut,
    PolicyExecutionOut,
)
from app.services import opa_service, opa_teaching_service

router = APIRouter(prefix="/opa", tags=["opa"])


def _scope(tenant_id: str, role: OpaRole) -> PolicyScope:
    """请求头 → 领域身份。转换只写一次，避免每个接口各拼一遍。"""
    return PolicyScope(tenant_id=tenant_id, role=role)


@router.get("/teaching-demo", response_model=OpaTeachingDemoOut)
def teaching_demo():
    """教学版：五个固定样例 + 五步拆解 + 六个概念 + 六条规则 + 策略目录。"""
    return opa_teaching_service.demo()


@router.get("/policies", response_model=OpaCatalogOut)
def policies():
    """策略目录：Rego 原文、策略版本、工具契约（前端工具下拉的数据源）。"""
    return opa_service.catalog()


@router.post("/evaluate", response_model=PolicyDecisionOut)
def evaluate(
    payload: PolicyAttemptIn,
    # 没有默认值：缺 X-Opa-Tenant 时 FastAPI 直接 422，请求进不到策略层
    tenant_id: Annotated[str, Header(alias="X-Opa-Tenant", description="租户 ID，模拟鉴权身份")],
    # 角色决定能调哪个工具、能不能审批，同样不该有「默认能看全部」的兜底
    role: Annotated[OpaRole, Header(alias="X-Opa-Role", description="调用角色")],
):
    """只评估、不执行：返回决策、拒绝原因、规则命中与任务路由。"""
    return opa_service.evaluate(payload, _scope(tenant_id, role))


@router.post("/execute", response_model=PolicyExecutionOut)
def execute(
    payload: PolicyAttemptIn,
    tenant_id: Annotated[str, Header(alias="X-Opa-Tenant")],
    role: Annotated[OpaRole, Header(alias="X-Opa-Role")],
):
    """评估并执行：允许则写回，需审批则建单，拒绝则什么都不做。"""
    return opa_service.execute(payload, _scope(tenant_id, role))


@router.post("/approvals/{approval_id}/decide", response_model=ApprovalDecisionOut)
def decide_approval(
    approval_id: str,
    payload: ApprovalDecideIn,
    tenant_id: Annotated[str, Header(alias="X-Opa-Tenant")],
    role: Annotated[OpaRole, Header(alias="X-Opa-Role")],
):
    """处理审批单：approve 会签发 grant 并触发写回，reject 直接结束任务。"""
    try:
        return opa_service.decide(
            approval_id,
            payload.action,
            payload.comment,
            _scope(tenant_id, role),
        )
    # 领域异常在这里映射成 HTTP：业务层不 import fastapi，才能独立单测
    except opa_service.ApprovalNotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except opa_service.ApprovalForbidden as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except opa_service.ApprovalConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
