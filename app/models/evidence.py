"""证据与业务变更单的领域规则。

这一层回答“业务上允不允许”，不关心 HTTP、不关心数据存哪：
- 状态能怎么流转
- 风险怎么算
- 要不要审批
- 幂等键怎么推导

全是纯函数：同样的输入永远同样的输出，单测不需要起服务、不需要连数据库。
"""

from datetime import date
from decimal import Decimal
from hashlib import sha256

from app.schemas.evidence import (
    Operation,
    PatchStatus,
    PurchaseRequestChange,
    RiskLevel,
)

# 状态机：当前状态 → 允许流转到的状态
TRANSITIONS: dict[PatchStatus, frozenset[PatchStatus]] = {
    PatchStatus.DRAFTED: frozenset({PatchStatus.PENDING_APPROVAL, PatchStatus.REJECTED}),
    PatchStatus.PENDING_APPROVAL: frozenset({PatchStatus.APPROVED, PatchStatus.REJECTED}),
    PatchStatus.APPROVED: frozenset({PatchStatus.WRITTEN, PatchStatus.FAILED}),
    # 写回失败可以重试，所以 FAILED 能回到 APPROVED
    PatchStatus.FAILED: frozenset({PatchStatus.APPROVED}),
    # 终态
    PatchStatus.WRITTEN: frozenset(),
    PatchStatus.REJECTED: frozenset(),
}

# 金额分档：真实项目会放配置或数据库，这里写常量便于阅读
AMOUNT_MEDIUM = Decimal("10000")
AMOUNT_HIGH = Decimal("50000")


class InvalidTransition(ValueError):
    """状态流转不合法。领域层只抛业务异常，由 api 层翻译成 HTTP 409。"""


def ensure_transition(current: PatchStatus, target: PatchStatus) -> None:
    """校验一次状态流转是否合法，不合法直接抛领域异常。"""
    if target not in TRANSITIONS[current]:
        raise InvalidTransition(
            f"不允许从 {current.value} 流转到 {target.value}"
        )


def compute_risk_level(change: PurchaseRequestChange) -> RiskLevel:
    """按金额分档算风险：金额越大，审批链越长。"""
    total = change.total_amount
    if total >= AMOUNT_HIGH:
        return RiskLevel.HIGH
    if total >= AMOUNT_MEDIUM:
        return RiskLevel.MEDIUM
    return RiskLevel.LOW


def approval_required_for(risk: RiskLevel) -> bool:
    """审批要求由系统按风险算，不接受调用方自报。"""
    return risk is not RiskLevel.LOW


def build_idempotency_key(
    change: PurchaseRequestChange,
    operation: Operation,
    today: date | None = None,
) -> str:
    """幂等键绑定业务意图：同一物料 + 供应商 + 数量 + 操作 + 当天，键必然相同。

    这样接口超时重试不会建出两张单，而“明天再买 10 个”会得到不同的键。
    """
    day = today or date.today()
    raw = (
        f"{operation.value}|{change.material_id}|{change.supplier_id}"
        f"|{change.quantity}|{day.isoformat()}"
    )
    return sha256(raw.encode("utf-8")).hexdigest()[:32]
