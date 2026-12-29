"""OPA 教学版：固定样例 + 五步拆解 + 概念与规则。

教学版和实战版的唯一区别是「输入固定、附带讲解」，业务路径完全相同：
两者都调用 `opa_service.evaluate`，所以页面上的教学结论不会和实战结论分叉。

这也是原 `opa.py` 最大的问题所在——它把「示例 JSON、Rego 文本、dataclass、
路由函数、print」写在一屏里，既当教程又当实现，既跑不起来，也无法验证。
"""

from __future__ import annotations

from app.models.opa import PolicyScope
from app.schemas.opa import (
    OpaCaseOut,
    OpaConcept,
    OpaRule,
    OpaStep,
    OpaTeachingDemoOut,
    PolicyAttemptIn,
)
from app.services import opa_service

# 固定身份：采购员，属于「能发起写回、但不能自己审批」的角色
SCOPE = PolicyScope(tenant_id="hy-equipment", role="buyer")

# 固定样例：覆盖三条决策路径 + 两个典型拒绝原因
_EVIDENCE = ["ev_inventory", "ev_contract"]
_KEY = "purchase:task_motor42_001:MOTOR-42:SUP-ACME"

CASES: tuple[tuple[str, str, PolicyAttemptIn], ...] = (
    (
        "高风险写回：走审批",
        "证据 2 条 + 幂等键齐全，但工具要求审批，所以停在 request_approval。",
        PolicyAttemptIn(
            task_id="task_motor42_001",
            tool_name="erp.purchase.create_request",
            material_id="MOTOR-42",
            supplier_id="SUP-ACME",
            quantity=12,
            evidence_refs=_EVIDENCE,
            idempotency_key=_KEY,
        ),
    ),
    (
        "中风险写回：直接允许",
        "同一套凭据，工具不需要审批，于是路由到 write_back_erp。",
        PolicyAttemptIn(
            task_id="task_motor42_002",
            tool_name="erp.purchase.cancel",
            operation="cancel",
            material_id="MOTOR-42",
            supplier_id="SUP-ACME",
            quantity=1,
            evidence_refs=_EVIDENCE,
            idempotency_key="purchase:task_motor42_002:MOTOR-42:SUP-ACME",
        ),
    ),
    (
        "缺证据：拒绝",
        "把证据清空，deny_reason 会给出 missing_evidence，而不是一个没有原因的 deny。",
        PolicyAttemptIn(
            task_id="task_motor42_003",
            tool_name="erp.purchase.create_request",
            material_id="MOTOR-42",
            supplier_id="SUP-ACME",
            quantity=12,
            evidence_refs=[],
            idempotency_key=_KEY,
        ),
    ),
    (
        "越权角色：拒绝",
        "只读账号想发起写回，role_allowed 规则不通过。",
        PolicyAttemptIn(
            task_id="task_motor42_004",
            tool_name="erp.purchase.create_request",
            material_id="MOTOR-42",
            supplier_id="SUP-ACME",
            quantity=12,
            evidence_refs=_EVIDENCE,
            idempotency_key=_KEY,
        ),
    ),
    (
        "blocked 工具：永久拒绝",
        "批量写回被策略标记 blocked，即使是 admin 也不能调用。",
        PolicyAttemptIn(
            task_id="task_motor42_005",
            tool_name="erp.purchase.bulk_write",
            material_id="MOTOR-42",
            supplier_id="SUP-ACME",
            quantity=50,
            evidence_refs=_EVIDENCE,
            idempotency_key=_KEY,
        ),
    ),
)

# 第 4 个样例用 viewer 身份评估，第 5 个用 admin：身份在 _case_scope 中按题型选择


def _case_scope(index: int) -> PolicyScope:
    """前三个样例用 buyer，越权样例用 viewer，blocked 样例用 admin。"""
    role = {3: "viewer", 4: "admin"}.get(index, "buyer")
    return PolicyScope(tenant_id=SCOPE.tenant_id, role=role)  # type: ignore[arg-type]


CONCEPTS: list[OpaConcept] = [
    OpaConcept(
        name="Policy as Code（策略即代码）",
        meaning="把「谁能做什么」从业务代码的 if 里抽出来，写成可评审、可测试、可版本化的策略。",
        why="权限规则散落在各个接口里，改一次要翻十个文件，也无法回答「上周谁能写回」。",
        example="本页 package agentos.purchase，版本 purchase_policy.v2",
    ),
    OpaConcept(
        name="默认拒绝（default deny）",
        meaning="没有规则明确允许的一律拒绝，而不是「没匹配上就先放行」。",
        why="漏写一条规则时，默认允许等于给未知调用开了一扇门，而且没人会收到告警。",
        example="Rego 里 default allow := false；本页 blocked 工具直接 deny",
    ),
    OpaConcept(
        name="决策与路由分离",
        meaning="decision 说明「能不能做」，route 说明「接下来去哪个节点」。",
        why="两个概念混成一个字段，前端就只能猜字符串；策略改了路由，界面文案会跟着错。",
        example="approval_required → request_approval，deny → finish_denied",
    ),
    OpaConcept(
        name="审批闸门与授权（grant）",
        meaning="高风险动作先停住，由有权限的人批准，批准后签发一张一次性授权。",
        why="审批不是一句「同意」，而是「谁、依据哪张单、批准了哪次操作」的可追溯记录。",
        example="approval_id=ar_0001 → grant_0001，token_ref 只存指针不存密钥",
    ),
    OpaConcept(
        name="幂等键（idempotency key）",
        meaning="由业务字段生成的唯一键，同一个键无论提交多少次，外部系统只生效一次。",
        why="超时重试、用户连点、消息重投都会导致重复写回，重复采购单比失败更难收拾。",
        example="purchase:{task_id}:{material_id}:{supplier_id} → 重放返回 idempotent_hit",
    ),
    OpaConcept(
        name="输入哈希与审计",
        meaning="把身份 + 申请规范化后哈希，作为决策 ID 与审计锚点。",
        why="出了问题要能回答「当时到底审的是什么」，写死一个 demo 哈希等于没有审计。",
        example="input_hash=sha256:...，decision_id 由它派生",
    ),
]

RULES: list[OpaRule] = [
    OpaRule(
        order=1,
        name="工具必须在注册表内",
        question="调用方能不能自己声明工具和风险等级？",
        failure="工具名不在 Literal 里 → 422；风险等级只从服务端 ToolContract 读，入参没有这个字段",
    ),
    OpaRule(
        order=2,
        name="blocked 工具一律拒绝",
        question="高风险工具能靠审批放行吗？",
        failure="risk_level=blocked → deny，reason=tool_blocked，连审批单都不生成",
    ),
    OpaRule(
        order=3,
        name="角色必须在允许列表",
        question="viewer 能发起写回吗？",
        failure="不在 required_roles → deny，reason=role_not_allowed",
    ),
    OpaRule(
        order=4,
        name="证据按契约要求",
        question="没有证据能写回吗？",
        failure="requires_evidence=true 且 evidence_refs 为空 → deny，reason=missing_evidence",
    ),
    OpaRule(
        order=5,
        name="幂等键按契约要求",
        question="没设计幂等键能写回吗？",
        failure="requires_idempotency_key=true 且键为空 → deny，reason=missing_idempotency_key",
    ),
    OpaRule(
        order=6,
        name="审批人角色与状态",
        question="谁能批、能批几次？",
        failure="非 purchase_manager/admin → 403；非 pending → 409；跨租户 → 404",
    ),
]


def _steps(approval_case: OpaCaseOut) -> list[OpaStep]:
    """把这次真实评估的关键数字填进五步说明，避免「讲解」和「结果」各说各的。"""
    decision = approval_case.decision
    passed = sum(1 for hit in decision.rule_hits if hit.passed)
    return [
        OpaStep(
            order=1,
            name="构造身份与工具契约",
            action="路由层从 X-Opa-Tenant / X-Opa-Role 读身份；工具风险从服务端注册表读取",
            result=f"tenant={SCOPE.tenant_id}，role=buyer，工具={approval_case.attempt.tool_name}",
        ),
        OpaStep(
            order=2,
            name="逐条规则评估",
            action="evaluate_attempt() 按 blocked → 角色 → 证据 → 幂等键 的顺序检查",
            result=f"{passed}/{len(decision.rule_hits)} 条规则通过，"
            f"拒绝原因 {decision.deny_reasons or '无'}",
        ),
        OpaStep(
            order=3,
            name="产出决策与路由",
            action="decision 说明能不能做，route 说明下一个节点，两者由同一张映射表派生",
            result=f"decision={decision.decision} → route={decision.route}",
        ),
        OpaStep(
            order=4,
            name="审批闸门",
            action="需要审批时生成 pending 审批单，仅 purchase_manager / admin 可处理，通过才签发 grant",
            result=f"本例结论 {decision.decision}："
            + ("会生成待审批单" if decision.decision == "approval_required" else "不生成审批单"),
        ),
        OpaStep(
            order=5,
            name="幂等写回",
            action="先按 idempotency_key 查历史写回，命中就返回 idempotent_hit，不再调用外部系统",
            result="第一次写回 written；同一键重放 idempotent_hit，外部单号不变",
        ),
    ]


def demo() -> OpaTeachingDemoOut:
    """教学版：固定样例真实跑一遍，再把过程拆成五步。"""
    cases: list[OpaCaseOut] = []
    for index, (label, note, payload) in enumerate(CASES):
        decision = opa_service.evaluate(payload, _case_scope(index))
        cases.append(
            OpaCaseOut(
                label=label,
                note=note,
                attempt=opa_service.to_attempt_out(opa_service.to_attempt(payload)),
                decision=decision,
            )
        )

    return OpaTeachingDemoOut(
        title="教学版：一次高风险写回的五步与六个概念",
        story=(
            "固定样例：采购员想为 MOTOR-42 创建采购申请。系统先用服务端工具契约确认风险，"
            "再逐条检查角色、证据与幂等键，最后把结论映射到「写回 / 审批 / 拒绝」三条路由。"
            "同一套策略换一个输入，就走到另一条分支。"
        ),
        steps=_steps(cases[0]),
        concepts=CONCEPTS,
        rules=RULES,
        cases=cases,
        catalog=opa_service.catalog(),
    )
