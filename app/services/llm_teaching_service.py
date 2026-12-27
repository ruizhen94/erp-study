"""教学版演示服务：固定样例走同一套网关，并附带分层与规则说明。

与实战接口的区别只有两点：
1. 输入固定，不接收前端参数；
2. 返回值多带 layers / rules 两份讲解数据。

底层仍然调用 llm_summary_service.summarize，
也就是同一个 ModelRouter、同一个 LLMGateway、同一个 dry-run 客户端。
"""

from app.schemas.llm_summary import PurchaseSummaryIn
from app.schemas.llm_teaching import TeachingDemoOut, TeachingLayer, TeachingRule
from app.services import llm_summary_service

# 与 app/models/llm.py 的 __main__ 演示同源：内部数据、标准质量、预算充足。
TEACHING_SAMPLE = PurchaseSummaryIn(
    task_id="task_motor_42001",
    tenant_id="tenant_motor_42001",
    data_sensitivity="internal",
    evidence_text=(
        "MOTOR-42 可用库存 2 台，安全库存 10 台；"
        "供应商合同仍在有效期，近 30 天无延期交付记录。"
    ),
    context_tokens=2048,
    expected_output_tokens=256,
    budget_limit="0.05",
    minimum_quality="standard",
    allowed_quality_degradation=False,
    risk_level="high",
)

LAYERS: list[TeachingLayer] = [
    TeachingLayer(
        order=1,
        name="领域契约",
        responsibility="Literal 限定状态，frozen dataclass 保证不可变，Decimal 保证金额精确；不 import 任何 SDK。",
        anchor="Sensitivity / RouteRequest / RouteDecision / CostTag",
    ),
    TeachingLayer(
        order=2,
        name="路由策略",
        responsibility="ModelRouter 只做判断：敏感级别、上下文、预算、质量与降级、审批；不发请求、不读环境变量。",
        anchor="ModelRouter.route",
    ),
    TeachingLayer(
        order=3,
        name="应用网关",
        responsibility="LLMGateway 控制副作用时机：先路由，blocked / approval_required 提前返回，允许时才调用模型并记账。",
        anchor="LLMGateway.summarize",
    ),
    TeachingLayer(
        order=4,
        name="基础设施",
        responsibility="DryRunModelClient 与 LiteLLMModelClient 实现同一个 ModelClient 端口，业务层不认识 SDK 响应结构。",
        anchor="ModelClient / DryRunModelClient / LiteLLMModelClient",
    ),
    TeachingLayer(
        order=5,
        name="组合入口",
        responsibility="build_gateway 读取配置并选择实现，默认 dry-run；演示代码只放在 __main__ 中。",
        anchor="build_gateway / _demo",
    ),
]

RULES: list[TeachingRule] = [
    TeachingRule(
        order=1,
        name="敏感级别",
        question="有哪些模型有资格处理这份数据？",
        failure="没有合规模型 → blocked，且不进入后续预算计算",
    ),
    TeachingRule(
        order=2,
        name="上下文容量",
        question="合规模型装得下预计输入吗？",
        failure="全部装不下 → blocked，避免向 Provider 发无效请求",
    ),
    TeachingRule(
        order=3,
        name="预算",
        question="预估成本在本次预算内吗？",
        failure="全部超预算 → blocked，并说明最低预估成本",
    ),
    TeachingRule(
        order=4,
        name="质量与降级",
        question="满足最低质量档吗？不允许降级时还剩下什么？",
        failure="质量不足且禁止降级 → blocked；允许降级 → 先选最高可用质量档",
    ),
    TeachingRule(
        order=5,
        name="审批",
        question="高风险任务是否命中了需要审批的模型？",
        failure="命中 → approval_required，返回模型但不调用、不计费",
    ),
    TeachingRule(
        order=6,
        name="稳定选择",
        question="同档候选里选哪个？",
        failure="按“成本、模型别名”排序，保证相同输入得到相同结论",
    ),
]


def demo() -> TeachingDemoOut:
    """运行固定样例，返回讲解数据与真实路由结果。"""
    return TeachingDemoOut(
        title="教学版：单文件五段分层",
        story="固定样例：MOTOR-42 库存低于安全线，需要生成采购摘要；数据为 internal，预算 0.05 USD。",
        layers=LAYERS,
        rules=RULES,
        sample=TEACHING_SAMPLE,
        result=llm_summary_service.summarize(TEACHING_SAMPLE),
    )
