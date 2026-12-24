"""证据与业务变更单的编排层。

一次起草要做的事：算风险 → 算审批要求 → 推导幂等键 → 发号 → 组装 → 存仓。
不 print、不抛 HTTPException：只抛领域异常，由 api 层翻译成状态码。
"""

from datetime import datetime

from app.models.evidence import (
    approval_required_for,
    build_idempotency_key,
    compute_risk_level,
    ensure_transition,
)
from app.repositories import evidence_repository
from app.schemas.evidence import BusinessPatch, PatchDraftIn, PatchStatus


class PatchNotFound(LookupError):
    """找不到变更单。api 层翻译成 404。"""


def draft_patch(payload: PatchDraftIn) -> BusinessPatch:
    """把“业务意图”组装成可审批的完整变更单。"""
    risk = compute_risk_level(payload.proposed_change)

    patch = BusinessPatch(
        patch_id=evidence_repository.next_patch_id(),
        task_id=payload.task_id,
        title=payload.title,
        target_system=payload.target_system,
        target_object=payload.target_object,
        operation=payload.operation,
        proposed_change=payload.proposed_change,
        evidence_refs=payload.evidence_refs,
        risk_level=risk,
        approval_required=approval_required_for(risk),
        idempotency_key=build_idempotency_key(
            payload.proposed_change, payload.operation
        ),
        summary=payload.summary,
        created_at=datetime.now(),
    )
    return evidence_repository.save(patch)


def get_patch(patch_id: str) -> BusinessPatch:
    patch = evidence_repository.get(patch_id)
    if patch is None:
        raise PatchNotFound(f"变更单 {patch_id} 不存在")
    return patch


def submit(patch_id: str) -> BusinessPatch:
    """提交审批：drafted → pending_approval，流转不合法由领域层拒绝。"""
    patch = get_patch(patch_id)
    ensure_transition(patch.status, PatchStatus.PENDING_APPROVAL)
    updated = patch.model_copy(update={"status": PatchStatus.PENDING_APPROVAL})
    return evidence_repository.save(updated)
