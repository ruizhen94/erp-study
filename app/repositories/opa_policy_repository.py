"""OPA 策略仓储：Rego 策略原文 + 工具契约注册表（只读）。

这一层回答「策略和数据长什么样」，对应真实项目里的两个来源：

- Rego 原文与会话包：真实项目由 OPA 进程从 bundle / ConfigMap 加载，
  这里作为字符串随服务返回，教学页可以直接对照 Python 实现；
- 工具契约：真实项目来自「工具网关」的注册表（谁定义工具谁登记风险），
  <span>绝不能让调用方在请求里自带 risk_level</span>。

本文件无副作用：import 不会执行任何规则，也不会读磁盘。
"""

from __future__ import annotations

from typing import Final

from app.models.opa import POLICY_PACKAGE, POLICY_VERSION, ToolContract

# ── Rego 策略原文（v2） ───────────────────────────────────────────
# 与 app/models/opa.py 的 evaluate_attempt() 同语义，改动任何一边都要同步另一边。
# 相比原始示例的三处修正：
#   1. 风险与角色来自 data.tool_contracts（服务端注册表），不读 input 自报值；
#   2. 低/中风险写工具也有明确结论，不再静默落到 default deny 且没有原因；
#   3. 拒绝原因是 reason 集合，可同时命中多条，排查时不用猜。
REGO_SOURCE: Final[str] = """\
package agentos.purchase

import future.keywords.contains
import future.keywords.if
import future.keywords.in

default allow := false
default approval_required := false
default deny_reason := set()

# 工具契约只从服务端注册表取：input 里没有 risk_level，调用方无法自报
contract := data.tool_contracts[input.tool.name]

deny_reason contains "tool_blocked" if {
    contract.risk_level == "blocked"
}

any_role_allowed if {
    some role in input.user.roles
    role in contract.required_roles
}

deny_reason contains "role_not_allowed" if {
    not any_role_allowed
}

deny_reason contains "missing_evidence" if {
    contract.requires_evidence
    count(input.patch.evidence_refs) == 0
}

deny_reason contains "missing_idempotency_key" if {
    contract.requires_idempotency_key
    input.patch.idempotency_key == ""
}

allow if {
    count(deny_reason) == 0
    not contract.requires_approval
}

approval_required if {
    count(deny_reason) == 0
    contract.requires_approval
}
"""


# ── 工具契约注册表 ────────────────────────────────────────────────
# 四个工具覆盖三条路径：直接允许 / 必须审批 / 永久拒绝，外加一条越权拒绝。
TOOL_CONTRACTS: Final[dict[str, ToolContract]] = {
    "erp.purchase.create_request": ToolContract(
        tool_name="erp.purchase.create_request",
        mode="write",
        risk_level="high",
        requires_approval=True,
        requires_idempotency_key=True,
        requires_evidence=True,
        required_roles=("buyer", "purchase_manager"),
        description="创建采购申请：高风险写回，必须审批 + 幂等键 + 证据",
    ),
    "erp.purchase.cancel": ToolContract(
        tool_name="erp.purchase.cancel",
        mode="write",
        risk_level="medium",
        requires_approval=False,
        requires_idempotency_key=True,
        requires_evidence=True,
        required_roles=("buyer", "purchase_manager"),
        description="取消采购申请：中风险写回，无需审批但仍要幂等键与证据",
    ),
    "erp.inventory.read": ToolContract(
        tool_name="erp.inventory.read",
        mode="read",
        risk_level="read",
        requires_approval=False,
        requires_idempotency_key=False,
        requires_evidence=False,
        required_roles=("viewer", "buyer", "purchase_manager", "admin"),
        description="读取库存：只读工具，任何角色可用",
    ),
    "erp.purchase.bulk_write": ToolContract(
        tool_name="erp.purchase.bulk_write",
        mode="write",
        risk_level="blocked",
        requires_approval=True,
        requires_idempotency_key=True,
        requires_evidence=True,
        required_roles=("admin",),
        description="批量写回：被策略永久封禁，用来演示 blocked 规则",
    ),
}


def get_contract(tool_name: str) -> ToolContract:
    """按工具名取契约。

    工具名在 `PolicyAttemptIn` 里已用 Literal 限死，这里理论上不会 KeyError；
    真出现说明「契约层放行了、注册表没登记」，属于部署不一致，直接抛错比兜底更安全。
    """
    return TOOL_CONTRACTS[tool_name]


def list_contracts() -> tuple[ToolContract, ...]:
    """工具清单：顺序固定，前端下拉、教学页、文档都按这个顺序展示。"""
    return tuple(TOOL_CONTRACTS.values())


def policy_version() -> str:
    return POLICY_VERSION


def policy_package() -> str:
    return POLICY_PACKAGE
