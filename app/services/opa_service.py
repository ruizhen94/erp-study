"""OPA 编排：评估 → 决策 → 路由 → 审批/写回。

这一层只做编排，四个决定都刻意留在别处：

| 关注点 | 放在哪 | 原因 |
| --- | --- | --- |
| 规则判断（默认拒绝、角色、凭据） | `models/opa.py` | 纯函数，可单测、可复现 |
| 策略原文与工具契约 | `repositories/opa_policy_repository.py` | 换 OPA 进程只改这一层 |
| 审批单 / 授权 / 幂等写回 | `repositories/opa_record_repository.py` | 真实项目换数据库只改这一层 |
| 身份 | `api/opa.py` | 从请求头来，业务层不读 Header |

三个业务结论的语义要说清：

- `deny`：策略拒绝，没有审批单、没有写回，<span>这是正常返回（200），不是异常</span>；
- `approval_required`：已生成待审批单，审批通过前**不允许**写回；
- `allow`：直接写回，但仍要幂等键：写工具在契约里全部要求幂等键。

真实项目把 `evaluate_attempt()` 换成「HTTP 调 OPA `/v1/data/agentos/purchase`」即可，
`execute()` 与 `decide()` 的流程一行都不用改——这就是把规则留在领域层的好处。
"""

from __future__ import annotations

from app.models.opa import (
    APPROVER_ROLES,
    DENY_REASON_TEXT,
    ApprovalRequest,
    PolicyScope,
    ToolAttempt,
    WriteBackResult,
    build_idempotency_key,
    canonical_input_hash,
    decision_id_for,
    evaluate_attempt,
    route_after_decision,
    utc_now,
)
from app.repositories import opa_policy_repository, opa_record_repository
from app.schemas.opa import (
    ApprovalDecisionOut,
    ApprovalGrantOut,
    ApprovalOut,
    OpaCatalogOut,
    PolicyAttemptIn,
    PolicyAttemptOut,
    PolicyDecisionOut,
    PolicyExecutionOut,
    RuleHitOut,
    ToolContractOut,
    WriteBackOut,
)


# ── 领域异常：由路由层映射成 HTTP 状态码，业务层不 import fastapi ──


class ApprovalNotFound(Exception):
    """审批单不存在，或不属于当前租户（不区分两者，避免探测他人数据）。"""


class ApprovalConflict(Exception):
    """审批单已经处理过：状态不允许再次流转。"""


class ApprovalForbidden(Exception):
    """当前角色没有审批权。"""


# ── 入参 / 出参转换 ────────────────────────────────────────────────


def to_attempt(payload: PolicyAttemptIn) -> ToolAttempt:
    """契约模型 → 领域值对象。

    幂等键为空时**不自动补**：补了就等于替调用方掩盖「没设计幂等」这个事实，
    写工具会因此被拒绝，这叫 fail fast。
    """
    return ToolAttempt(
        task_id=payload.task_id,
        tool_name=payload.tool_name,
        target_system=payload.target_system,
        operation=payload.operation,
        material_id=payload.material_id,
        supplier_id=payload.supplier_id,
        quantity=payload.quantity,
        evidence_refs=tuple(payload.evidence_refs),
        idempotency_key=payload.idempotency_key.strip(),
    )


def to_attempt_out(attempt: ToolAttempt) -> PolicyAttemptOut:
    return PolicyAttemptOut(
        task_id=attempt.task_id,
        tool_name=attempt.tool_name,  # type: ignore[arg-type]  # 已由契约 Literal 限死
        target_system=attempt.target_system,
        operation=attempt.operation,
        material_id=attempt.material_id,
        supplier_id=attempt.supplier_id,
        quantity=attempt.quantity,
        evidence_refs=list(attempt.evidence_refs),
        idempotency_key=attempt.idempotency_key,
    )


def _to_decision_out(
    attempt: ToolAttempt,
    scope: PolicyScope,
    contract_risk: str,
) -> PolicyDecisionOut:
    """评估一次并组装可审计的决策。

    同一份输入必然得到同一个 `input_hash` / `decision_id`，所以重放时能对账；
    这也是「审批通过后写回的是当时那一次申请」的证据。
    """
    contract = opa_policy_repository.get_contract(attempt.tool_name)
    evaluation = evaluate_attempt(contract, attempt, scope.role)

    if evaluation.decision == "allow":
        message = (
            f"策略允许：{contract_risk} 风险工具凭据齐全，"
            f"路由到 {evaluation.route} 执行写回。"
        )
    elif evaluation.decision == "approval_required":
        message = "策略要求人工审批：审批通过前不允许写回，已生成待审批单。"
    else:
        reasons = "；".join(DENY_REASON_TEXT[reason] for reason in evaluation.deny_reasons)
        message = f"策略拒绝：{reasons}。"

    input_hash = canonical_input_hash(attempt, scope)
    return PolicyDecisionOut(
        decision_id=decision_id_for(input_hash),
        task_id=attempt.task_id,
        decision=evaluation.decision,
        next_step=evaluation.next_step,
        route=route_after_decision(evaluation.decision),
        policy_version=opa_policy_repository.policy_version(),
        input_hash=input_hash,
        deny_reasons=list(evaluation.deny_reasons),
        rule_hits=[
            RuleHitOut(
                order=hit.order,
                name=hit.name,
                passed=hit.passed,
                detail=hit.detail,
            )
            for hit in evaluation.rule_hits
        ],
        message=message,
    )


def _to_approval_out(record: ApprovalRequest) -> ApprovalOut:
    return ApprovalOut(
        approval_id=record.approval_id,
        task_id=record.task_id,
        decision_id=record.decision_id,
        tool_name=record.tool_name,
        risk_level=record.risk_level,
        evidence_refs=list(record.evidence_refs),
        status=record.status,
        requested_by=record.requested_by,
        decided_by=record.decided_by,
        comment=record.comment,
        created_at=record.created_at,
    )


def _to_grant_out(grant: ApprovalGrant) -> ApprovalGrantOut:
    return ApprovalGrantOut(
        grant_id=grant.grant_id,
        approval_id=grant.approval_id,
        decision_id=grant.decision_id,
        tool_name=grant.tool_name,
        approved_by=grant.approved_by,
        token_ref=grant.token_ref,
        issued_at=grant.issued_at,
    )


def _to_write_back_out(result: WriteBackResult) -> WriteBackOut:
    return WriteBackOut(
        write_back_id=result.write_back_id,
        task_id=result.task_id,
        decision_id=result.decision_id,
        tool_name=result.tool_name,
        target_system=result.target_system,
        external_id=result.external_id,
        idempotency_key=result.idempotency_key,
        status=result.status,
        error_type=result.error_type,
    )


# ── 对外能力 ──────────────────────────────────────────────────────


def catalog() -> OpaCatalogOut:
    """策略目录：版本、包名、Rego 原文、工具契约。

    前端工具下拉直接来自这里，不自己维护一份工具清单——
    否则后端新增 blocked 工具时，前端仍然会把它列成「可调用」。
    """
    return OpaCatalogOut(
        policy_version=opa_policy_repository.policy_version(),
        package=opa_policy_repository.policy_package(),
        rego=opa_policy_repository.REGO_SOURCE,
        tools=[
            ToolContractOut(
                tool_name=contract.tool_name,
                mode=contract.mode,
                risk_level=contract.risk_level,
                requires_approval=contract.requires_approval,
                requires_idempotency_key=contract.requires_idempotency_key,
                requires_evidence=contract.requires_evidence,
                required_roles=list(contract.required_roles),
                description=contract.description,
            )
            for contract in opa_policy_repository.list_contracts()
        ],
    )


def evaluate(payload: PolicyAttemptIn, scope: PolicyScope) -> PolicyDecisionOut:
    """只评估不执行：实战页的「第一步」，也是教学页三次样例的共用入口。"""
    attempt = to_attempt(payload)
    contract = opa_policy_repository.get_contract(attempt.tool_name)
    return _to_decision_out(attempt, scope, contract.risk_level)


def execute(payload: PolicyAttemptIn, scope: PolicyScope) -> PolicyExecutionOut:
    """评估 + 按路由执行：允许则写回，需审批则建单，拒绝则什么都不做。"""
    attempt = to_attempt(payload)
    contract = opa_policy_repository.get_contract(attempt.tool_name)
    decision = _to_decision_out(attempt, scope, contract.risk_level)

    if decision.next_step == "finish_denied":
        return PolicyExecutionOut(
            decision=decision,
            message="已拒绝：未产生审批单，也未写回任何系统。",
        )

    # 幂等检查放在「建审批单」之前：已经写回过的业务键不该再走进审批流程
    existing_write = opa_record_repository.find_write_back(attempt.idempotency_key)
    if existing_write is not None:
        return PolicyExecutionOut(
            decision=decision,
            write_back=_to_write_back_out(opa_record_repository.mark_idempotent_hit(existing_write)),
            message="命中幂等缓存：该业务键已完成写回，不会重复建单或重复写回。",
        )

    if decision.next_step == "request_approval":
        pending = opa_record_repository.find_pending_approval(scope.tenant_id, attempt.idempotency_key)
        if pending is not None:
            return PolicyExecutionOut(
                decision=decision,
                approval=_to_approval_out(pending),
                message=f"已存在待审批单 {pending.approval_id}：同一幂等键不会重复建单。",
            )
        approval = _create_approval(attempt, decision, scope, contract.risk_level)
        return PolicyExecutionOut(
            decision=decision,
            approval=approval,
            message=f"已生成待审批单 {approval.approval_id}：审批通过后才会写回。",
        )

    write_back = _write_back(attempt, decision.decision_id)
    return PolicyExecutionOut(
        decision=decision,
        write_back=_to_write_back_out(write_back),
        message=(
            "写回成功。"
            if write_back.status == "written"
            else "命中幂等缓存：本次没有重复写回，返回的是第一次的外部单号。"
        ),
    )


def decide(
    approval_id: str,
    action: str,
    comment: str | None,
    scope: PolicyScope,
) -> ApprovalDecisionOut:
    """处理审批单。状态机与权限检查都在这里，路由层只负责映射错误码。"""
    record = opa_record_repository.get_approval(approval_id)
    # 租户不匹配按「不存在」处理：不告诉调用方「这张单子存在但你没权限看」
    if record is None or record.tenant_id != scope.tenant_id:
        raise ApprovalNotFound(f"审批单不存在：{approval_id}")

    if scope.role not in APPROVER_ROLES:
        raise ApprovalForbidden("只有 purchase_manager 或 admin 可以处理审批单")

    if record.status != "pending":
        raise ApprovalConflict(f"审批单当前状态为 {record.status}，不能重复处理")

    if action == "reject":
        rejected = opa_record_repository.update_approval(
            record.with_status("rejected", scope.actor, comment)
        )
        return ApprovalDecisionOut(
            approval=_to_approval_out(rejected),
            message="已拒绝：任务结束，未产生授权与写回。",
        )

    attempt = opa_record_repository.get_attempt(approval_id)
    if attempt is None:
        # 数据不一致属于服务端问题，直接抛让 500 暴露出来，不要假装成功
        raise RuntimeError(f"审批单 {approval_id} 缺少申请快照，数据不一致")

    grant = opa_record_repository.create_grant(record, scope.actor)
    write_back = _write_back(attempt, record.decision_id)
    approved = opa_record_repository.update_approval(
        record.with_status("approved", scope.actor, comment)
    )

    if write_back.status == "failed":
        message = f"审批已通过并签发授权，但写回失败（{write_back.error_type}），可用同一幂等键重试。"
    else:
        message = "审批通过：授权已签发，写回完成。"

    return ApprovalDecisionOut(
        approval=_to_approval_out(approved),
        grant=_to_grant_out(grant),
        write_back=_to_write_back_out(write_back),
        message=message,
    )


# ── 内部：建单与写回 ──────────────────────────────────────────────


def _create_approval(
    attempt: ToolAttempt,
    decision: PolicyDecisionOut,
    scope: PolicyScope,
    risk_level: str,
) -> ApprovalOut:
    record = ApprovalRequest(
        approval_id=opa_record_repository.next_approval_id(),
        decision_id=decision.decision_id,
        tenant_id=scope.tenant_id,
        task_id=attempt.task_id,
        tool_name=attempt.tool_name,
        risk_level=risk_level,  # type: ignore[arg-type]
        evidence_refs=attempt.evidence_refs,
        idempotency_key=attempt.idempotency_key,
        status="pending",
        requested_by=scope.actor,
        created_at=utc_now(),
    )
    saved = opa_record_repository.save_approval(record, attempt)
    return _to_approval_out(saved)


def _write_back(attempt: ToolAttempt, decision_id: str) -> WriteBackResult:
    """写回的唯一入口：先查幂等缓存，再调外部系统。

    这个顺序不能反：先写再查，等于每次重放都真的往 ERP 里插一条单。
    """
    existing = opa_record_repository.find_write_back(attempt.idempotency_key)
    if existing is not None:
        return opa_record_repository.mark_idempotent_hit(existing)

    result = opa_record_repository.simulate_write(attempt, decision_id)
    return opa_record_repository.save_write_back(result)


def default_idempotency_key(material_id: str, task_id: str, supplier_id: str) -> str:
    """给前端/教学页用的默认幂等键生成器（与领域层同一实现，不另写一份）。"""
    return build_idempotency_key(material_id, task_id, supplier_id)
