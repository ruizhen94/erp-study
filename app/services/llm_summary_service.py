"""LLM 采购摘要的应用服务：HTTP 契约 → 网关用例 → 接口出参。

职责边界（与 purchase_service 一致）：
- 不接收 HTTP 对象，不返回状态码，不抛 HTTPException；
- 不重复路由规则，规则在 app/models/llm.py 的 ModelRouter 里；
- 网关懒加载成单例：第一次请求才构造，默认 dry-run，不在 import 时连模型。
"""

import os

from app.models.llm import (
    CostTag,
    LLMGateway,
    RouteDecision,
    RouteRequest,
    SummaryRequest,
    build_gateway,
)
from app.schemas.llm_summary import (
    CostTagOut,
    PurchaseSummaryIn,
    PurchaseSummaryOut,
    RouteDecisionOut,
)

_gateway: LLMGateway | None = None


def get_gateway() -> LLMGateway:
    """懒加载单例：默认 dry-run；只有显式 LLM_DRY_RUN=false 才走真实模型。"""
    global _gateway
    if _gateway is None:
        dry_run = os.getenv("LLM_DRY_RUN", "true").strip().lower() != "false"
        _gateway = build_gateway(dry_run=dry_run)
    return _gateway


def _to_decision_out(decision: RouteDecision) -> RouteDecisionOut:
    return RouteDecisionOut(
        status=decision.status,
        model_alias=decision.model_alias,
        reason=decision.reason,
        estimated_cost=decision.estimated_cost,
        requested_quality=decision.requested_quality,
        selected_quality=decision.selected_quality,
        quality_degraded=decision.quality_degraded,
    )


def _to_cost_tag_out(cost_tag: CostTag) -> CostTagOut:
    return CostTagOut(
        model_alias=cost_tag.model_alias,
        route_status=cost_tag.route_status,
        prompt_tokens=cost_tag.prompt_tokens,
        completion_tokens=cost_tag.completion_tokens,
        total_tokens=cost_tag.total_tokens,
        cost=cost_tag.cost,
    )


def summarize(payload: PurchaseSummaryIn) -> PurchaseSummaryOut:
    """把接口入参翻译成路由请求，执行用例，再把领域结果翻译成出参。"""
    result = get_gateway().summarize(
        SummaryRequest(
            route=RouteRequest(
                task_id=payload.task_id,
                tenant_id=payload.tenant_id,
                # 这两个字段由后端固定，不让前端传无意义的流程词
                scenario="purchase_exception",
                task_type="evidence_summary",
                risk_level=payload.risk_level,
                data_sensitivity=payload.data_sensitivity,
                context_tokens=payload.context_tokens,
                expected_output_tokens=payload.expected_output_tokens,
                budget_limit=payload.budget_limit,
                minimum_quality=payload.minimum_quality,
                allowed_quality_degradation=payload.allowed_quality_degradation,
            ),
            evidence_text=payload.evidence_text,
        )
    )

    return PurchaseSummaryOut(
        status=result.status,
        decision=_to_decision_out(result.decision),
        content=result.content,
        cost_tag=_to_cost_tag_out(result.cost_tag) if result.cost_tag else None,
    )
