"""OPA 策略网关的跨边界契约。

这一层只回答「数据长什么样」，与 LLM / MCP / RAG 三个模块保持同一套约定：

- 固定取值一律用 `Literal`，前端 TypeScript 直接拿到字面量联合类型，不需要映射层；
- 入参 `extra="forbid"`：调用方不能偷偷多传 `tenant_id`、`risk_level` 之类字段改写结论；
- **风险等级不从入参读**：工具的风险由服务端 `ToolContract` 决定。原始 OPA 示例
  直接信任 `input.tool.risk_level`，调用方把写工具标成 `read` 就能绕过审批，
  这是本次重构修掉的头号安全缺陷（详见 note/19、note/20）；
- 教学契约（`OpaStep / OpaConcept / OpaRule / OpaCase`）也放这里，前端只认这一份字段。
"""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

# ── 词汇表 ────────────────────────────────────────────────────────

# 角色决定「能调哪个工具」和「能不能审批」，不是界面上的装饰
OpaRole = Literal["viewer", "buyer", "purchase_manager", "admin"]

# 工具名固定取值：写错工具名在契约层就是 422，不需要进业务层再判「工具不存在」
OpaToolName = Literal[
    "erp.purchase.create_request",
    "erp.purchase.cancel",
    "erp.inventory.read",
    "erp.purchase.bulk_write",
]

ToolMode = Literal["read", "write"]

# 工具风险档位：blocked 表示「永远拒绝」，服务于「默认拒绝」这条规则
ToolRiskLevel = Literal["read", "low", "medium", "high", "blocked"]

# 策略结论只有三种，与 Rego 里的 allow / approval_required / deny 一一对应
PolicyAction = Literal["allow", "approval_required", "deny"]

# 结论之后的动作：跑工具 / 要审批 / 结束并拒绝
PolicyNextStep = Literal["run_tool", "request_approval", "finish_denied"]

# 任务路由节点：演示「决策 → 路由」是两张表，不要混为一个字段
WorkflowNode = Literal["write_back_erp", "request_approval", "finish_denied"]

# 写回状态：idempotent_hit 表示本次命中了幂等缓存，没有真的再写一次
WriteBackStatus = Literal["written", "idempotent_hit", "failed"]

ApprovalStatus = Literal["pending", "approved", "rejected"]

ApprovalAction = Literal["approve", "reject"]

# 拒绝原因码：前端按码映射中文，不要靠 message 做判断
DenyReason = Literal[
    "tool_blocked",
    "role_not_allowed",
    "missing_evidence",
    "missing_idempotency_key",
]


# ── 入参：一次工具调用尝试 ────────────────────────────────────────


class PolicyAttemptIn(BaseModel):
    """一次「想调用某个工具」的申请。

    这里没有 tenant_id / role / user_id：身份来自请求头（见 app/api/opa.py）。
    也没有 tool_risk_level：调用方自报风险等于让被审对象自己定罪名。
    """

    model_config = ConfigDict(extra="forbid")

    task_id: str = Field(min_length=3, max_length=64, description="任务 ID，审计主键之一")
    scenario: Literal["purchase_exception"] = Field(
        default="purchase_exception", description="业务场景，当前只覆盖采购异常写回"
    )
    tool_name: OpaToolName = Field(description="要调用的工具名，必须在服务端契约内")
    target_system: str = Field(default="ERP", min_length=1, max_length=32)
    operation: Literal["create", "update", "cancel"] = Field(
        default="create", description="对目标系统的操作类型"
    )
    material_id: str | None = Field(default=None, max_length=64, description="物料编码")
    supplier_id: str | None = Field(default=None, max_length=64, description="供应商编码")
    quantity: int | None = Field(default=None, gt=0, le=1_000, description="数量")
    # 允许为空：空证据正是 deny 的触发条件之一，不能由契约直接挡掉
    evidence_refs: list[str] = Field(
        default_factory=list, max_length=20, description="支撑证据 ID，可以为空（会被拒绝）"
    )
    # 允许为空：缺幂等键同样是拒绝原因，业务层要能给出明确的 deny_reason
    idempotency_key: str = Field(
        default="",
        max_length=200,
        description="业务幂等键；留空表示调用方没提供，写工具会被拒绝",
    )

    @model_validator(mode="after")
    def _write_tool_needs_business_fields(self) -> "PolicyAttemptIn":
        """写回类工具必须带齐业务字段，读工具不强制。

        放在契约层而不是业务层：字段缺失属于「请求不合法」，应该 422 拦在门口，
        而不是进了策略评估再返回一个语义模糊的 deny。
        """
        if self.tool_name in ("erp.purchase.create_request", "erp.purchase.cancel"):
            missing = [
                name
                for name in ("material_id", "supplier_id", "quantity")
                if getattr(self, name) in (None, "")
            ]
            if missing:
                raise ValueError(
                    f"写回工具 {self.tool_name} 必须提供 {', '.join(missing)}"
                )
        return self


class ApprovalDecideIn(BaseModel):
    """审批动作：只允许 approve / reject，不允许直接改状态字符串。"""

    model_config = ConfigDict(extra="forbid")

    action: ApprovalAction = Field(description="approve 或 reject")
    comment: str | None = Field(default=None, max_length=200, description="审批意见")


# ── 出参：策略评估 ────────────────────────────────────────────────


class RuleHitOut(BaseModel):
    """一条策略规则的评估结果。

    把「哪条规则过了、哪条没过」返回给前端，是为了让拒绝原因可解释：
    只说 deny 不说为什么，排障的人只能去读 Rego。
    """

    order: int = Field(ge=1)
    name: str = Field(min_length=1)
    passed: bool
    detail: str = Field(min_length=1)


class PolicyDecisionOut(BaseModel):
    """策略决策：可审计、可复现、可路由。"""

    decision_id: str = Field(min_length=1, description="由输入哈希派生，同一输入得到同一 ID")
    task_id: str
    decision: PolicyAction
    next_step: PolicyNextStep
    route: WorkflowNode = Field(description="决策对应的任务路由节点")
    policy_version: str = Field(description="策略版本，策略升级必须能追溯")
    input_hash: str = Field(description="规范化输入的 sha256，用于审计与复现")
    deny_reasons: list[DenyReason]
    rule_hits: list[RuleHitOut]
    message: str = Field(min_length=1, description="给人看的一句话结论")


class PolicyAttemptOut(BaseModel):
    """回显本次被评估的申请：教学页要能对照「输入 → 规则 → 结论」。"""

    task_id: str
    tool_name: OpaToolName
    target_system: str
    operation: str
    material_id: str | None
    supplier_id: str | None
    quantity: int | None
    evidence_refs: list[str]
    idempotency_key: str


# ── 出参：审批、授权、写回 ────────────────────────────────────────


class ApprovalOut(BaseModel):
    approval_id: str
    task_id: str
    decision_id: str
    tool_name: str
    risk_level: ToolRiskLevel
    evidence_refs: list[str]
    status: ApprovalStatus
    requested_by: str = Field(description="发起人：由请求头身份派生")
    decided_by: str | None = None
    comment: str | None = None
    created_at: datetime


class ApprovalGrantOut(BaseModel):
    """审批通过后的授权凭证。

    `token_ref` 只是「密钥在哪」的指针，不是密钥本身——把真实 token 写进响应体，
    等于让日志、前端缓存、浏览器历史都拿到一把钥匙。
    """

    grant_id: str
    approval_id: str
    decision_id: str
    tool_name: str
    approved_by: str
    token_ref: str
    issued_at: datetime


class WriteBackOut(BaseModel):
    write_back_id: str
    task_id: str
    decision_id: str
    tool_name: str
    target_system: str
    external_id: str
    idempotency_key: str
    status: WriteBackStatus
    error_type: str | None = None


class PolicyExecutionOut(BaseModel):
    """执行结果：结论 + 三种可能的产物（写回 / 待审批 / 什么都没有）。"""

    decision: PolicyDecisionOut
    write_back: WriteBackOut | None = None
    approval: ApprovalOut | None = None
    message: str = Field(min_length=1)


class ApprovalDecisionOut(BaseModel):
    approval: ApprovalOut
    grant: ApprovalGrantOut | None = None
    write_back: WriteBackOut | None = None
    message: str


# ── 出参：策略目录 ────────────────────────────────────────────────


class ToolContractOut(BaseModel):
    tool_name: str
    mode: ToolMode
    risk_level: ToolRiskLevel
    requires_approval: bool
    requires_idempotency_key: bool
    requires_evidence: bool
    required_roles: list[str]
    description: str


class OpaCatalogOut(BaseModel):
    """策略目录：规则原文 + 版本 + 工具契约，前端据此渲染工具下拉与说明。"""

    policy_version: str
    package: str
    rego: str = Field(description="Rego 策略原文，方便对照 Python 实现")
    tools: list[ToolContractOut]


# ── 出参：教学版 ──────────────────────────────────────────────────


class OpaStep(BaseModel):
    order: int
    name: str
    action: str
    result: str


class OpaConcept(BaseModel):
    name: str
    meaning: str
    why: str
    example: str


class OpaRule(BaseModel):
    order: int
    name: str
    question: str
    failure: str


class OpaCaseOut(BaseModel):
    """教学样例：同一个策略，三种输入走三条不同路由。"""

    label: str
    note: str
    attempt: PolicyAttemptOut
    decision: PolicyDecisionOut


class OpaTeachingDemoOut(BaseModel):
    """教学版出参。

    `cases` 不是写死的文案，而是用固定输入真实调用 `opa_service.evaluate` 的结果，
    否则「教学页的结论」和「实战页的结论」迟早会对不上。
    """

    title: str
    story: str
    steps: list[OpaStep]
    concepts: list[OpaConcept]
    rules: list[OpaRule]
    cases: list[OpaCaseOut]
    catalog: OpaCatalogOut
