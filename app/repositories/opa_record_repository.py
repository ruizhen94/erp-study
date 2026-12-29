"""OPA 审批与写回记录仓储（内存实现）。

这一层回答「审批单、授权、写回结果存在哪」。学习环境用进程内字典，
真实项目对应三张表，且必须有两个数据库级约束：

| 记录 | 真实表的关键约束 |
| --- | --- |
| 审批单 approval | `approval_id` 主键，`status` 只允许 pending/approved/rejected |
| 授权 grant | `approval_id` 唯一索引：一张审批单最多换一张授权 |
| 写回 write_back | <span>`idempotency_key` 唯一索引</span>：幂等的最后一道防线 |

为什么幂等一定要落在数据库而不是内存判断：多进程部署时，两个进程同时
`find → 不存在 → 各写一次`，只在应用层判空挡不住。唯一索引才能把并发收口。
本文件里的 `find_write_back + save_write_back` 仅用于单进程演示。

另外两个刻意设计：

- 失败写回**不进入**幂等缓存：超时是「结果未知」，允许用同一个键重试；
- 审批单要保存当次 `ToolAttempt` 快照：审批通过后写回的是「当时申请的那一次」，
  不是「此刻重新拼出来的一次」。
"""

from __future__ import annotations

import hashlib
from dataclasses import replace
from typing import Final

from app.models.opa import ApprovalGrant, ApprovalRequest, ToolAttempt, WriteBackResult, utc_now

# ── 进程内存储（仅演示；重启即清空） ──────────────────────────────
_APPROVALS: dict[str, ApprovalRequest] = {}
_APPROVAL_ATTEMPTS: dict[str, ToolAttempt] = {}
_GRANTS: dict[str, ApprovalGrant] = {}
_WRITE_BACKS: dict[str, WriteBackResult] = {}
_APPROVAL_SEQ: int = 0

# 演示用「外部系统必然超时」的供应商前缀：让 failed 分支可复现，而不是靠偶发网络错误
_TIMEOUT_SUPPLIER_PREFIX: Final[str] = "SUP-TIMEOUT"


def next_approval_id() -> str:
    """审批单号：进程内自增。真实项目用数据库序列或雪花 ID。"""
    global _APPROVAL_SEQ
    _APPROVAL_SEQ += 1
    return f"ar_{_APPROVAL_SEQ:04d}"


def save_approval(record: ApprovalRequest, attempt: ToolAttempt) -> ApprovalRequest:
    _APPROVALS[record.approval_id] = record
    _APPROVAL_ATTEMPTS[record.approval_id] = attempt
    return record


def get_approval(approval_id: str) -> ApprovalRequest | None:
    return _APPROVALS.get(approval_id)


def get_attempt(approval_id: str) -> ToolAttempt | None:
    return _APPROVAL_ATTEMPTS.get(approval_id)


def update_approval(record: ApprovalRequest) -> ApprovalRequest:
    _APPROVALS[record.approval_id] = record
    return record


def create_grant(record: ApprovalRequest, approved_by: str) -> ApprovalGrant:
    """审批通过 → 生成授权记录。

    `token_ref` 只存引用不存真值：真实 token 由 KMS/Vault 按引用换取，
    这样审计日志、前端响应、浏览器缓存里都不会出现可用凭证。
    """
    grant = ApprovalGrant(
        grant_id=f"grant_{record.approval_id.removeprefix('ar_')}",
        approval_id=record.approval_id,
        decision_id=record.decision_id,
        tool_name=record.tool_name,
        approved_by=approved_by,
        token_ref=f"secret://approval/{record.approval_id}",
        issued_at=utc_now(),
    )
    _GRANTS[grant.grant_id] = grant
    return grant


def list_grants() -> tuple[ApprovalGrant, ...]:
    return tuple(_GRANTS.values())


def list_approvals() -> tuple[ApprovalRequest, ...]:
    return tuple(_APPROVALS.values())


def find_pending_approval(tenant_id: str, idempotency_key: str) -> ApprovalRequest | None:
    """按「租户 + 幂等键」找待审批单。

    没有这一步，用户连点两次「执行」就会生成两张审批单，审批人批完第一张、
    第二张还挂着——重复建单和重复写回一样，都是幂等要解决的问题。
    """
    if not idempotency_key:
        return None
    for record in _APPROVALS.values():
        if (
            record.tenant_id == tenant_id
            and record.idempotency_key == idempotency_key
            and record.status == "pending"
        ):
            return record
    return None


def find_write_back(idempotency_key: str) -> WriteBackResult | None:
    """按幂等键查历史写回：命中就返回记录，不再调用外部系统。"""
    if not idempotency_key:
        return None
    return _WRITE_BACKS.get(idempotency_key)


def save_write_back(result: WriteBackResult) -> WriteBackResult:
    """只缓存成功写回；失败允许用同一个键重试（见模块 docstring）。"""
    if result.status == "written":
        _WRITE_BACKS[result.idempotency_key] = result
    return result


def simulate_write(attempt: ToolAttempt, decision_id: str) -> WriteBackResult:
    """模拟调用 ERP 写回。

    真实实现是一个带超时、重试和熔断的 HTTP 客户端；这里用确定性哈希生成 external_id，
    保证「同样的幂等键 → 同样的外部单号」，方便教学页对照，也让重放可断言。
    """
    key = attempt.idempotency_key
    digest = hashlib.sha256(key.encode("utf-8")).hexdigest()[:10].upper()

    if attempt.supplier_id and attempt.supplier_id.upper().startswith(_TIMEOUT_SUPPLIER_PREFIX):
        # 超时 = 结果未知：不缓存，调用方可以用同一个幂等键重试
        return WriteBackResult(
            write_back_id=f"wb_{digest}",
            task_id=attempt.task_id,
            decision_id=decision_id,
            tool_name=attempt.tool_name,
            target_system=attempt.target_system,
            external_id="",
            idempotency_key=key,
            status="failed",
            error_type="timeout",
        )

    return WriteBackResult(
        write_back_id=f"wb_{digest}",
        task_id=attempt.task_id,
        decision_id=decision_id,
        tool_name=attempt.tool_name,
        target_system=attempt.target_system,
        external_id=f"PR-{digest}",
        idempotency_key=key,
        status="written",
    )


def mark_idempotent_hit(existing: WriteBackResult) -> WriteBackResult:
    """命中缓存时返回「同一笔外部单号 + 本次状态 idempotent_hit」。

    只改返回值，不改已存记录：历史记录代表真实发生过的那一次写回，不能被后续调用改写。
    """
    return replace(existing, status="idempotent_hit")


def reset() -> None:
    """清空演示数据：自检脚本和测试用，避免上一次审批单影响下一次断言。"""
    global _APPROVAL_SEQ
    _APPROVALS.clear()
    _APPROVAL_ATTEMPTS.clear()
    _GRANTS.clear()
    _WRITE_BACKS.clear()
    _APPROVAL_SEQ = 0
