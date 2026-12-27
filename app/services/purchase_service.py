"""采购业务层：收集证据 → 规则判断 → 组装决策。

约束（这就是"后端实际开发"的分工）：
- 不接收 HTTP 对象，不返回状态码
- 不 print、不写库、不直接调用 ERP，副作用留给路由层或后续的写回流程
- 判断规则写成纯函数，同样的输入永远得到同样的输出，单测不需要连数据库
"""

from typing import Final

from app.models.purchase import Evidence
from app.repositories import purchase_repository
from app.schemas.purchase import ActionName, PurchaseDecisionOut, PurchaseRequestIn

ACTION_CREATE: Final[ActionName] = "create_purchase_request"
ACTION_HOLD: Final[ActionName] = "hold"


def collect_evidence(payload: PurchaseRequestIn) -> Evidence:
    """把判断要用的外部数据一次性取齐，后续流程不再关心数据来源。"""
    return Evidence(
        material_id=payload.material_id,
        inventory=purchase_repository.get_inventory(payload.material_id),
        contract=purchase_repository.get_contract(
            payload.supplier_id, payload.material_id
        ),
        budget=purchase_repository.get_budget(payload.material_id),
        quantity=payload.quantity,
    )


def decide(evidence: Evidence) -> tuple[ActionName, str]:
    """纯规则函数：只读证据，返回动作和原因，不做任何副作用。"""
    if not evidence.inventory.below_safety:
        return (
            ACTION_HOLD,
            f"可用库存 {evidence.inventory.available} 不低于安全库存 "
            f"{evidence.inventory.safety_stock}，无需采购",
        )
    if not evidence.contract.valid:
        return ACTION_HOLD, "合同已失效，不能下单"
    if not evidence.budget.available:
        return ACTION_HOLD, f"预算不足，预算归属 {evidence.budget.owner}"
    return ACTION_CREATE, "库存低于安全库存，合同有效，预算可用"


def handle(payload: PurchaseRequestIn) -> PurchaseDecisionOut:
    """对外唯一入口：把三步串起来。"""
    evidence = collect_evidence(payload)
    action, reason = decide(evidence)

    if action != ACTION_CREATE:
        # 不建单，就不占用单号
        return PurchaseDecisionOut(action=action, reason=reason)

    return PurchaseDecisionOut(
        action=action,
        reason=reason,
        purchase_no=purchase_repository.next_purchase_no(),
        total_amount=evidence.contract.unit_price * payload.quantity,
    )
