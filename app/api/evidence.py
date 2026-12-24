"""证据与业务变更单路由：只做 HTTP 翻译。

- 收 JSON → 交给 service
- 领域异常 → HTTP 状态码
- 出参结构由 response_model 兜底，service 多返回的字段也不会泄漏
"""

from fastapi import APIRouter, HTTPException, status

from app.models.evidence import InvalidTransition
from app.schemas.evidence import BusinessPatch, PatchDraftIn
from app.services import evidence_service

router = APIRouter(prefix="/evidence", tags=["evidence"])


@router.post(
    "/patches",
    response_model=BusinessPatch,
    status_code=status.HTTP_201_CREATED,
)
def create_patch(payload: PatchDraftIn):
    """起草业务变更单。缺少证据或金额非法时，Pydantic 直接返回 422。"""
    return evidence_service.draft_patch(payload)


@router.get("/patches/{patch_id}", response_model=BusinessPatch)
def read_patch(patch_id: str):
    try:
        return evidence_service.get_patch(patch_id)
    except evidence_service.PatchNotFound as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)
        ) from exc


@router.post("/patches/{patch_id}/submit", response_model=BusinessPatch)
def submit_patch(patch_id: str):
    """提交审批。重复提交会命中状态机，返回 409 而不是悄悄成功。"""
    try:
        return evidence_service.submit(patch_id)
    except evidence_service.PatchNotFound as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)
        ) from exc
    except InvalidTransition as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=str(exc)
        ) from exc
