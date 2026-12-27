"""LLM 采购摘要的接口契约：只描述 HTTP 边界数据，不写路由规则、不 import SDK。

与 `schemas/purchase.py` 的分工一致：
- 入参只收业务事实，模型名、单价、审批结论都由后端决定；
- 出参用 Literal 收口状态，前端据此做联合类型，不解析文案。

这里的 Literal 词表复用 `app/models/llm.py`，避免接口契约与领域规则各写一套。
"""

from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field

from app.models.llm import (
    QualityTier,
    RiskLevel,
    RouteStatus,
    Sensitivity,
    SummaryStatus,
)


class PurchaseSummaryIn(BaseModel):
    """生成采购证据摘要的入参。"""

    model_config = ConfigDict(extra="forbid")

    task_id: str = Field(min_length=1, max_length=64, description="任务编号")
    tenant_id: str = Field(min_length=1, max_length=64, description="租户编号")
    data_sensitivity: Sensitivity = Field(
        default="internal", description="数据敏感级别：决定哪些模型有资格处理"
    )
    evidence_text: str = Field(
        min_length=1, max_length=8_000, description="采购证据原文，作为不可信数据处理"
    )
    context_tokens: int = Field(
        default=2_048, gt=0, le=200_000, description="预计上下文 Token，用于容量判断"
    )
    expected_output_tokens: int = Field(
        default=256, gt=0, le=4_096, description="预计输出 Token，用于成本预估"
    )
    budget_limit: Decimal = Field(
        default=Decimal("0.05"), gt=0, description="本次调用预算上限（USD）"
    )
    minimum_quality: QualityTier = Field(
        default="standard", description="最低质量档"
    )
    allowed_quality_degradation: bool = Field(
        default=False, description="预算不足时是否允许降低质量档"
    )
    risk_level: RiskLevel = Field(
        default="high", description="业务风险级别：高风险 + 需审批模型会进入审批"
    )


class RouteDecisionOut(BaseModel):
    """路由结论。blocked / approval_required 都是正常业务结果，不是异常。"""

    status: RouteStatus
    model_alias: str | None = Field(default=None, description="blocked 时为空")
    reason: str = Field(description="给人看的路由原因，程序不要据此分分支")
    estimated_cost: Decimal = Field(description="调用前预估成本，JSON 中为字符串")
    requested_quality: QualityTier
    selected_quality: QualityTier | None = Field(default=None, description="blocked 时为空")
    quality_degraded: bool


class CostTagOut(BaseModel):
    """调用后的真实用量与成本。只有 completed 才有。"""

    model_alias: str
    route_status: RouteStatus
    prompt_tokens: int
    completion_tokens: int
    total_tokens: int
    cost: Decimal = Field(description="实际成本，JSON 中为字符串，避免浮点误差")


class PurchaseSummaryOut(BaseModel):
    """摘要用例结果：状态 + 路由结论 + 可选内容 + 可选成本。"""

    status: SummaryStatus
    decision: RouteDecisionOut
    content: str | None = Field(default=None, description="仅 completed 时有值")
    cost_tag: CostTagOut | None = Field(default=None, description="仅 completed 时有值")
