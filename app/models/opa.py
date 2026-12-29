"""OPA 策略领域模型：工具契约、默认拒绝、决策路由、审批与幂等写回。

这是原来 `app/models/opa.py` 的重构结果。原文件把「示例 JSON、Rego 文本、
dataclass、路由函数、print」全堆在一个模块里，既跑不起来，也说不清哪段是规则、
哪段是数据。现在这一层只描述 <span>「策略判断本身的规则」</span>，边界只有三条：

- 不认识 HTTP：租户、角色由路由层读请求头后构造 `PolicyScope` 传进来；
- 不认识 OPA / Rego 运行时：`evaluate_attempt()` 与 Rego 规则同语义，
  真实项目把这一层换成 `POST /v1/data/agentos/purchase` 的 HTTP 客户端即可；
- 不碰外部系统：写回由仓储层模拟，领域层只产出「要不要写、凭什么写」的结论。

全是不可变值对象 + 纯函数：同样的输入一定得到同样的结论，
所以 `input_hash` 与 `decision_id` 可以直接当审计主键。

直接运行（不启服务、不联网、无依赖）：
    .\\.venv\\Scripts\\python.exe -m app.models.opa
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, replace
from datetime import datetime, timezone
from typing import Any, Final

from app.schemas.opa import (
    ApprovalStatus,
    DenyReason,
    OpaRole,
    PolicyAction,
    PolicyNextStep,
    ToolMode,
    ToolRiskLevel,
    WorkflowNode,
    WriteBackStatus,
)

# 策略包名与版本：版本必须进决策记录，否则「策略改了、结论变了」无法归因
POLICY_PACKAGE: Final[str] = "agentos.purchase"
POLICY_VERSION: Final[str] = "purchase_policy.v2"

# 谁能审批：审批人角色与调用工具的角色是两件事，不能共用一个列表
APPROVER_ROLES: Final[tuple[OpaRole, ...]] = ("purchase_manager", "admin")

# 拒绝原因 → 中文说明：文案集中在领域层，路由与教学层共用同一份
DENY_REASON_TEXT: Final[dict[DenyReason, str]] = {
    "tool_blocked": "工具被策略标记为 blocked，任何角色都不可调用",
    "role_not_allowed": "当前角色不在该工具允许的角色列表内",
    "missing_evidence": "缺少支撑证据，高风险写回不允许无凭据执行",
    "missing_idempotency_key": "缺少幂等键，重复提交将无法去重",
}


# ── 值对象 ────────────────────────────────────────────────────────


@dataclass(frozen=True, slots=True)
class PolicyScope:
    """一次策略评估的身份范围。

    由路由层从 `X-Opa-Tenant` / `X-Opa-Role` 构造，之后只读传递。
    frozen=True：身份一旦确定就不能被下游改写，否则审计日志里的「谁批准的」会失真。
    """

    tenant_id: str
    role: OpaRole

    @property
    def tenant_tag(self) -> str:
        return f"tenant:{self.tenant_id}"

    @property
    def actor(self) -> str:
        """审计里的操作人：真实项目用登录账号，这里由身份头派生。"""
        return f"{self.role}@{self.tenant_id}"


@dataclass(frozen=True, slots=True)
class ToolAttempt:
    """一次工具调用尝试（相当于 OPA 的 `input`）。

    注意这里**没有** `risk_level` 字段：风险来自服务端的 `ToolContract`。
    原 Rego 读 `input.tool.risk_level`，调用方把写工具标成 read 就能 allow，
    这个字段被刻意删掉，从类型层面堵住「自报风险」。
    """

    task_id: str
    tool_name: str
    target_system: str
    operation: str
    material_id: str | None
    supplier_id: str | None
    quantity: int | None
    evidence_refs: tuple[str, ...]
    idempotency_key: str

    @property
    def has_evidence(self) -> bool:
        return len(self.evidence_refs) > 0

    @property
    def has_idempotency_key(self) -> bool:
        return bool(self.idempotency_key.strip())

    def as_payload(self) -> dict[str, Any]:
        """写回 ERP 的业务负载：只带真正要写的字段，不带身份和策略元数据。"""
        return {
            "task_id": self.task_id,
            "material_id": self.material_id,
            "supplier_id": self.supplier_id,
            "quantity": self.quantity,
            "operation": self.operation,
        }


@dataclass(frozen=True, slots=True)
class ToolContract:
    """工具契约：策略评估的唯一事实来源。

    原文件的 `ToolContract` 定义了 `required_roles`，但没有任何代码使用它；
    这里把它接进 `evaluate_attempt()`，让「写了字段却没人用」的漏洞闭嘴。
    """

    tool_name: str
    mode: ToolMode
    risk_level: ToolRiskLevel
    requires_approval: bool
    requires_idempotency_key: bool
    requires_evidence: bool
    required_roles: tuple[OpaRole, ...]
    description: str


@dataclass(frozen=True, slots=True)
class RuleHit:
    """一条规则的命中情况：前端表格逐行渲染，拒绝原因可解释。"""

    order: int
    name: str
    passed: bool
    detail: str


@dataclass(frozen=True, slots=True)
class PolicyEvaluation:
    """策略评估的纯结果，不含 ID、时间等审计字段（那些由服务层补）。"""

    decision: PolicyAction
    next_step: PolicyNextStep
    route: WorkflowNode
    deny_reasons: tuple[DenyReason, ...]
    rule_hits: tuple[RuleHit, ...]


@dataclass(frozen=True, slots=True)
class ApprovalRequest:
    """审批请求：一条待处理的「高风险写回」凭据。

    frozen + `with_status()`：状态流转只能通过 `replace()` 产生新对象，
    避免「同一个审批单对象被两处同时改」的经典并发 bug。
    """

    approval_id: str
    decision_id: str
    tenant_id: str
    task_id: str
    tool_name: str
    risk_level: ToolRiskLevel
    evidence_refs: tuple[str, ...]
    idempotency_key: str
    status: ApprovalStatus
    requested_by: str
    created_at: datetime
    decided_by: str | None = None
    comment: str | None = None

    def with_status(self, status: ApprovalStatus, decided_by: str, comment: str | None) -> "ApprovalRequest":
        return replace(self, status=status, decided_by=decided_by, comment=comment)


@dataclass(frozen=True, slots=True)
class ApprovalGrant:
    """审批通过后的授权记录。

    `token_ref` 是「密钥在哪」的指针，不是密钥本身：真实值放 KMS / Vault，
    这里只存 `secret://approval/...` 形式的引用，避免审计日志泄露凭证。
    """

    grant_id: str
    approval_id: str
    decision_id: str
    tool_name: str
    approved_by: str
    token_ref: str
    issued_at: datetime


@dataclass(frozen=True, slots=True)
class WriteBackResult:
    """写回结果。status 三态：written / idempotent_hit / failed。"""

    write_back_id: str
    task_id: str
    decision_id: str
    tool_name: str
    target_system: str
    external_id: str
    idempotency_key: str
    status: WriteBackStatus
    error_type: str | None = None


# ── 纯函数：评估、路由、哈希、幂等键 ──────────────────────────────


def evaluate_attempt(
    contract: ToolContract,
    attempt: ToolAttempt,
    role: OpaRole,
) -> PolicyEvaluation:
    """按「默认拒绝 → 逐条规则 → 给出结论」的顺序评估一次调用。

    顺序是刻意的：先看工具是否被封禁，再看角色，再看凭据，最后才决定是否需要审批。
    如果先判审批再判角色，就会出现「越权的人拿到了审批单」这种更危险的中间态。
    """
    blocked = contract.risk_level == "blocked"
    role_ok = role in contract.required_roles
    evidence_ok = attempt.has_evidence or not contract.requires_evidence
    key_ok = attempt.has_idempotency_key or not contract.requires_idempotency_key

    rule_hits = (
        RuleHit(
            order=1,
            name="tool_not_blocked",
            passed=not blocked,
            detail=(
                f"{contract.tool_name} 的风险档位为 {contract.risk_level}"
                if not blocked
                else f"{contract.tool_name} 被标记为 blocked，任何角色都不可调用"
            ),
        ),
        RuleHit(
            order=2,
            name="role_allowed",
            passed=role_ok,
            detail=(
                f"角色 {role} 在允许列表 {list(contract.required_roles)} 内"
                if role_ok
                else f"角色 {role} 不在允许列表 {list(contract.required_roles)} 内"
            ),
        ),
        RuleHit(
            order=3,
            name="evidence_present",
            passed=evidence_ok,
            detail=(
                f"证据 {len(attempt.evidence_refs)} 条"
                if contract.requires_evidence
                else "该工具不要求证据"
            ),
        ),
        RuleHit(
            order=4,
            name="idempotency_key_present",
            passed=key_ok,
            detail=(
                f"幂等键 {attempt.idempotency_key}"
                if contract.requires_idempotency_key and attempt.has_idempotency_key
                else (
                    "缺少幂等键"
                    if contract.requires_idempotency_key
                    else "该工具不要求幂等键"
                )
            ),
        ),
    )

    deny_reasons: list[DenyReason] = []
    if blocked:
        deny_reasons.append("tool_blocked")
    if not role_ok:
        deny_reasons.append("role_not_allowed")
    if not evidence_ok:
        deny_reasons.append("missing_evidence")
    if not key_ok:
        deny_reasons.append("missing_idempotency_key")

    if deny_reasons:
        decision: PolicyAction = "deny"
    elif contract.requires_approval:
        decision = "approval_required"
    else:
        # 只读工具、低风险写工具：凭据齐全即可直接执行
        decision = "allow"

    return PolicyEvaluation(
        decision=decision,
        next_step=next_step_for(decision),
        route=route_after_decision(decision),
        deny_reasons=tuple(deny_reasons),
        rule_hits=rule_hits,
    )


def next_step_for(decision: PolicyAction) -> PolicyNextStep:
    """决策 → 动作。单独抽函数，是为了让映射只有一处，前端不用猜。"""
    return {
        "allow": "run_tool",
        "approval_required": "request_approval",
        "deny": "finish_denied",
    }[decision]


def route_after_decision(decision: PolicyAction) -> WorkflowNode:
    """决策 → 任务路由节点。

    原文件用 `next_step` 字符串再判一次（`route_after_policy`），两套映射各自维护；
    这里合并成一张表，避免「决策说 allow、路由去了 request_approval」的错位。
    """
    return {
        "allow": "write_back_erp",
        "approval_required": "request_approval",
        "deny": "finish_denied",
    }[decision]


def canonical_input_hash(attempt: ToolAttempt, scope: PolicyScope) -> str:
    """把「身份 + 申请」规范化后哈希，作为审计与复现的锚点。

    原文件写死 `input_hash="sha256:policy-input-demo"`，等于没有审计。
    `sort_keys=True` + 固定分隔符保证同一输入在任何机器上得到同一哈希。
    """
    payload = {
        "tenant": scope.tenant_id,
        "role": scope.role,
        "attempt": {
            "task_id": attempt.task_id,
            "tool_name": attempt.tool_name,
            "target_system": attempt.target_system,
            "operation": attempt.operation,
            "material_id": attempt.material_id,
            "supplier_id": attempt.supplier_id,
            "quantity": attempt.quantity,
            "evidence_refs": list(attempt.evidence_refs),
            "idempotency_key": attempt.idempotency_key,
        },
    }
    encoded = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return "sha256:" + hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def decision_id_for(input_hash: str) -> str:
    """决策 ID 由输入哈希派生：同一份输入重放时 ID 不变，便于对账。"""
    return "pd_" + input_hash.removeprefix("sha256:")[:12]


def build_idempotency_key(material_id: str, task_id: str, supplier_id: str) -> str:
    """用业务字段生成幂等键。

    原文件参数顺序是 (material_id, task_id, supplier_id)，输出却是
    `purchase:{task_id}:{material_id}:{supplier_id}`，按位置传参必然错位；
    这里统一成「输出顺序 = 参数顺序」，并要求调用方用关键字参数。
    """
    return f"purchase:{task_id}:{material_id}:{supplier_id}"


def utc_now() -> datetime:
    """审计时间统一用 UTC：跨时区部署时，本地时间会让日志无法排序。"""
    return datetime.now(timezone.utc)


# ── 自检：直接运行本文件时执行，被 import 时不跑（零副作用） ──────

if __name__ == "__main__":
    purchase_contract = ToolContract(
        tool_name="erp.purchase.create_request",
        mode="write",
        risk_level="high",
        requires_approval=True,
        requires_idempotency_key=True,
        requires_evidence=True,
        required_roles=("buyer", "purchase_manager"),
        description="创建采购申请（高风险写回）",
    )
    read_contract = ToolContract(
        tool_name="erp.inventory.read",
        mode="read",
        risk_level="read",
        requires_approval=False,
        requires_idempotency_key=False,
        requires_evidence=False,
        required_roles=("viewer", "buyer", "purchase_manager", "admin"),
        description="读取库存（只读）",
    )

    scope = PolicyScope(tenant_id="hy-equipment", role="buyer")
    high_risk = ToolAttempt(
        task_id="task_motor42_001",
        tool_name="erp.purchase.create_request",
        target_system="ERP",
        operation="create",
        material_id="MOTOR-42",
        supplier_id="SUP-ACME",
        quantity=12,
        evidence_refs=("ev_inventory", "ev_contract"),
        idempotency_key=build_idempotency_key("MOTOR-42", "task_motor42_001", "SUP-ACME"),
    )
    # slots=True 的 dataclass 没有 __dict__，复制出新对象要用 replace
    no_evidence = replace(high_risk, evidence_refs=())
    inventory_read = ToolAttempt(
        task_id="task_read_001",
        tool_name="erp.inventory.read",
        target_system="ERP",
        operation="create",
        material_id="MOTOR-42",
        supplier_id=None,
        quantity=None,
        evidence_refs=(),
        idempotency_key="",
    )

    for label, contract, attempt, role in (
        ("高风险写回", purchase_contract, high_risk, "buyer"),
        ("缺证据", purchase_contract, no_evidence, "buyer"),
        ("越权角色", purchase_contract, high_risk, "viewer"),
        ("只读查询", read_contract, inventory_read, "viewer"),
    ):
        result = evaluate_attempt(contract, attempt, role)
        print(f"{label}: decision={result.decision} route={result.route}")
        print(f"  deny_reasons={list(result.deny_reasons)}")
        print(f"  input_hash={canonical_input_hash(attempt, scope)}")
