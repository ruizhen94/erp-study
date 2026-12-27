"""示例库：把笔记里演示过的请求固化下来，保证“文档里的例子”随时可重放。

约束：
- 这里只保存请求定义与预期结论，不调用任何业务代码；
- 真正执行由前端点“运行”触发，走的是真实接口，所以结论不会与实现分叉；
- 多步样例用 steps 描述，占位符由前端用上一步响应的字段填充。
"""

from app.schemas.llm_examples import ExampleCase, ExampleCatalogOut, ExampleStep


def _patch_payload(quantity: int, title: str) -> dict:
    """变更单起草入参。2 × 2850 = 5700（低风险），30 × 2850 = 85500（高风险）。"""
    return {
        "task_id": "task_motor_42001",
        "title": title,
        "target_system": "ERP",
        "target_object": "purchase_request",
        "operation": "create",
        "proposed_change": {
            "material_id": "MOTOR-42",
            "supplier_id": "SUPPLIER-123",
            "quantity": quantity,
            "unit_price": "2850",
            "budget_owner": "procurement_manager",
        },
        "evidence_refs": [
            {
                "evidence_id": "ev_inventory_motor42",
                "source_system": "ERP",
                "source_type": "inventory",
                "summary": "可用库存 2 台，安全库存 10 台",
            }
        ],
        "summary": title,
    }


def _llm_payload(**overrides: object) -> dict:
    """LLM 摘要入参基线，各样例只覆盖自己关心的字段。"""
    base: dict = {
        "task_id": "task_motor_42001",
        "tenant_id": "tenant_motor_42001",
        "data_sensitivity": "internal",
        "evidence_text": "MOTOR-42 可用库存 2 台，安全库存 10 台，供应商合同有效",
        "context_tokens": 2048,
        "expected_output_tokens": 256,
        "budget_limit": "0.05",
        "minimum_quality": "standard",
        "allowed_quality_degradation": False,
        "risk_level": "high",
    }
    return {**base, **overrides}


def _workflow_payload(quantity: int, material_id: str = "MOTOR-42", supplier_id: str = "SUPPLIER-123") -> dict:
    return {
        "task_id": "task_motor_42001",
        "material_id": material_id,
        "supplier_id": supplier_id,
        "quantity": quantity,
    }


CASES: list[ExampleCase] = [
    # ── 采购决策：分层样板 + 边界校验 ────────────────────────────────
    ExampleCase(
        key="purchase-create",
        category="purchase",
        title="采购决策：库存低于安全线，直接建单",
        story="固定数据：可用 3 台、安全库存 10 台，合同有效、预算可用，所以命中“建单”分支。",
        focus="service 只做判断与组装，单号由仓储层发，金额用 Decimal。",
        steps=[
            ExampleStep(
                method="POST",
                path="/purchases/agent/handle",
                payload={
                    "action": "create_purchase_request",
                    "material_id": "MOTOR-42",
                    "supplier_id": "SUPPLIER-123",
                    "quantity": 10,
                    "requester": "user1",
                },
            )
        ],
        expected_http=200,
        status_path="action",
        expect_status="create_purchase_request",
    ),
    ExampleCase(
        key="purchase-invalid-quantity",
        category="purchase",
        title="采购决策：数量为 0 被契约拦下",
        story="quantity 的约束是 gt=0，请求进不了业务层，FastAPI 直接返回 422。",
        focus="非法输入用 422，业务结论用 200，两者不要混。",
        steps=[
            ExampleStep(
                method="POST",
                path="/purchases/agent/handle",
                payload={
                    "action": "create_purchase_request",
                    "material_id": "MOTOR-42",
                    "supplier_id": "SUPPLIER-123",
                    "quantity": 0,
                    "requester": "user1",
                },
            )
        ],
        expected_http=422,
        expect_status="422",
    ),
    ExampleCase(
        key="purchase-extra-field",
        category="purchase",
        title="采购决策：多传字段被 extra=forbid 拒绝",
        story="契约只接受声明过的字段，调用方不能偷偷塞 model_alias 之类的参数。",
        focus="边界契约越严格，越不容易被上游“顺带”改行为。",
        steps=[
            ExampleStep(
                method="POST",
                path="/purchases/agent/handle",
                payload={
                    "action": "create_purchase_request",
                    "material_id": "MOTOR-42",
                    "supplier_id": "SUPPLIER-123",
                    "quantity": 10,
                    "requester": "user1",
                    "unknown_field": "should not appear",
                },
            )
        ],
        expected_http=422,
        expect_status="422",
    ),
    ExampleCase(
        key="purchase-large-quantity",
        category="purchase",
        title="采购决策：大批量建单，金额由后端算",
        story="数量 100、单价 2850，total_amount 由后端计算返回，前端不做乘法。",
        focus="金额是服务端派生值，前端只负责展示，避免两处算法不一致。",
        steps=[
            ExampleStep(
                method="POST",
                path="/purchases/agent/handle",
                payload={
                    "action": "create_purchase_request",
                    "material_id": "MOTOR-42",
                    "supplier_id": "SUPPLIER-123",
                    "quantity": 100,
                    "requester": "user1",
                },
            )
        ],
        expected_http=200,
        status_path="action",
        expect_status="create_purchase_request",
    ),
    ExampleCase(
        key="purchase-over-limit",
        category="purchase",
        title="采购决策：数量超过上限 10000 被拒绝",
        story="quantity 的约束是 gt=0 且 le=10000，10001 在契约层就失败。",
        focus="上限写在契约里，业务层不需要再判一次。",
        steps=[
            ExampleStep(
                method="POST",
                path="/purchases/agent/handle",
                payload={
                    "action": "create_purchase_request",
                    "material_id": "MOTOR-42",
                    "supplier_id": "SUPPLIER-123",
                    "quantity": 10001,
                    "requester": "user1",
                },
            )
        ],
        expected_http=422,
        expect_status="422",
    ),
    ExampleCase(
        key="purchase-missing-field",
        category="purchase",
        title="采购决策：缺少申请人字段",
        story="requester 是必填，缺字段和值非法一样返回 422。",
        focus="必填字段缺失属于契约问题，不要指望业务层兜底。",
        steps=[
            ExampleStep(
                method="POST",
                path="/purchases/agent/handle",
                payload={
                    "action": "create_purchase_request",
                    "material_id": "MOTOR-42",
                    "supplier_id": "SUPPLIER-123",
                    "quantity": 10,
                },
            )
        ],
        expected_http=422,
        expect_status="422",
    ),
    ExampleCase(
        key="purchase-bad-action",
        category="purchase",
        title="采购决策：action 不在词表里",
        story="action 只允许 create_purchase_request 与 hold，传 approve 直接 422。",
        focus="固定取值一律用 Literal，别用裸 str 加 if 判断。",
        steps=[
            ExampleStep(
                method="POST",
                path="/purchases/agent/handle",
                payload={
                    "action": "approve",
                    "material_id": "MOTOR-42",
                    "supplier_id": "SUPPLIER-123",
                    "quantity": 10,
                    "requester": "user1",
                },
            )
        ],
        expected_http=422,
        expect_status="422",
    ),
    # ── 变更单：金额分档与状态机 ────────────────────────────────────
    ExampleCase(
        key="patch-low",
        category="patch",
        title="变更单：5700 USD 属于低风险，不需要审批",
        story="2 × 2850 = 5700，低于 10000 的分档线，approval_required=false。",
        focus="风险等级与审批要求都由系统计算，调用方无权自报。",
        steps=[
            ExampleStep(method="POST", path="/evidence/patches", payload=_patch_payload(2, "低风险补货"))
        ],
        expected_http=201,
        status_path="risk_level",
        expect_status="low",
    ),
    ExampleCase(
        key="patch-high",
        category="patch",
        title="变更单：85500 USD 属于高风险，必须审批",
        story="30 × 2850 = 85500，超过 50000 的高风险线，approval_required=true。",
        focus="金额分档是策略常量，改阈值只改一处。",
        steps=[
            ExampleStep(method="POST", path="/evidence/patches", payload=_patch_payload(30, "高风险补货"))
        ],
        expected_http=201,
        status_path="risk_level",
        expect_status="high",
    ),
    ExampleCase(
        key="patch-duplicate-submit",
        category="patch",
        title="变更单：重复提交命中状态机，返回 409",
        story="先起草，再提交一次（成功），再提交第二次（冲突）。",
        focus="状态机不合法流转要报 409，而不是假装成功。",
        steps=[
            ExampleStep(method="POST", path="/evidence/patches", payload=_patch_payload(5, "幂等与状态机")),
            ExampleStep(method="POST", path="/evidence/patches/{patch_id}/submit"),
            ExampleStep(method="POST", path="/evidence/patches/{patch_id}/submit"),
        ],
        expected_http=409,
        expect_status="409",
    ),
    ExampleCase(
        key="patch-medium",
        category="patch",
        title="变更单：14250 USD 属于中风险",
        story="5 × 2850 = 14250，落在 10000～50000 之间，approval_required=true。",
        focus="三个风险档位对应三套审批策略，阈值集中在领域层。",
        steps=[
            ExampleStep(method="POST", path="/evidence/patches", payload=_patch_payload(5, "中风险补货"))
        ],
        expected_http=201,
        status_path="risk_level",
        expect_status="medium",
    ),
    ExampleCase(
        key="patch-submit",
        category="patch",
        title="变更单：提交审批，状态从 drafted 前进",
        story="先起草拿到 patch_id，再提交；状态变成 pending_approval，等待审批人处理。",
        focus="状态由后端推进，前端不自己改 status。",
        steps=[
            ExampleStep(method="POST", path="/evidence/patches", payload=_patch_payload(2, "提交审批")),
            ExampleStep(method="POST", path="/evidence/patches/{patch_id}/submit"),
        ],
        expected_http=200,
        expect_status="pending_approval",
    ),
    ExampleCase(
        key="patch-no-evidence",
        category="patch",
        title="变更单：一条证据都不给，被契约拒绝",
        story="evidence_refs 的约束是 min_length=1，空数组直接 422。",
        focus="没有证据的业务变更不该进入审批流。",
        steps=[
            ExampleStep(
                method="POST",
                path="/evidence/patches",
                payload={**_patch_payload(2, "缺少证据"), "evidence_refs": []},
            )
        ],
        expected_http=422,
        expect_status="422",
    ),
    ExampleCase(
        key="patch-over-limit",
        category="patch",
        title="变更单：数量超过 1000 被拒绝",
        story="变更单的数量上限是 1000，比采购接口的 10000 更严，因为要写回 ERP。",
        focus="不同边界的约束可以不同，按各自风险定。",
        steps=[
            ExampleStep(
                method="POST",
                path="/evidence/patches",
                payload=_patch_payload(1001, "超上限"),
            )
        ],
        expected_http=422,
        expect_status="422",
    ),
    # ── 工作流：四个分支 ───────────────────────────────────────────
    ExampleCase(
        key="workflow-complete",
        category="workflow",
        title="工作流：低风险直接写回并完成",
        story="数量 10 低于审批阈值 50，策略判断为 allowed，写回后记录审计。",
        focus="node_path 能还原整条执行路径，排查时先看它。",
        steps=[
            ExampleStep(method="POST", path="/workflows/purchase/run", payload=_workflow_payload(10))
        ],
        expected_http=201,
        expect_status="completed",
    ),
    ExampleCase(
        key="workflow-approve",
        category="workflow",
        title="工作流：数量 60 触发审批，批准后完成",
        story="第一步启动后图暂停在 request_approval，第二步用 run_id 回传 approved 继续跑。",
        focus="interrupt + checkpointer 才能做到“暂停—恢复”。",
        steps=[
            ExampleStep(method="POST", path="/workflows/purchase/run", payload=_workflow_payload(60)),
            ExampleStep(
                method="POST",
                path="/workflows/purchase/{run_id}/approve",
                payload={"decision": "approved"},
            ),
        ],
        expected_http=200,
        expect_status="completed",
    ),
    ExampleCase(
        key="workflow-denied",
        category="workflow",
        title="工作流：黑名单物料直接拒绝",
        story="material_id 以 BLOCKED 开头，策略节点判定 denied，不进入审批也不写回。",
        focus="拒绝发生在策略层，越早拦截成本越低。",
        steps=[
            ExampleStep(
                method="POST",
                path="/workflows/purchase/run",
                payload=_workflow_payload(10, material_id="BLOCKED-MOTOR-42"),
            )
        ],
        expected_http=201,
        expect_status="denied",
    ),
    ExampleCase(
        key="workflow-timeout",
        category="workflow",
        title="工作流：写回超时重试两次后失败",
        story="supplier_id 为 SUP-TIMEOUT 时模拟超时，重试达到上限后进入 finish_failed。",
        focus="重试要有上限，否则失败会变成死循环。",
        steps=[
            ExampleStep(
                method="POST",
                path="/workflows/purchase/run",
                payload=_workflow_payload(10, supplier_id="SUP-TIMEOUT"),
            )
        ],
        expected_http=201,
        expect_status="failed",
    ),
    ExampleCase(
        key="workflow-reject",
        category="workflow",
        title="工作流：审批人拒绝，流程进入 rejected",
        story="数量 60 先挂起，第二步传 rejected；图走到 finish_rejected，不再写回 ERP。",
        focus="denied 是策略直接拒绝，rejected 是人工审批后的拒绝，两者别混。",
        steps=[
            ExampleStep(method="POST", path="/workflows/purchase/run", payload=_workflow_payload(60)),
            ExampleStep(
                method="POST",
                path="/workflows/purchase/{run_id}/approve",
                payload={"decision": "rejected"},
            ),
        ],
        expected_http=200,
        expect_status="rejected",
    ),
    # ── LLM：教学版 + 实战版所有分支 ───────────────────────────────
    ExampleCase(
        key="llm-teaching-demo",
        category="llm",
        title="LLM 教学版：固定样例 + 五层六规则",
        story="GET 请求，不需要任何入参；返回 5 条分层说明、6 条路由规则和真实结论。",
        focus="教学版是固定输入的薄壳，规则仍然由 ModelRouter 给出。",
        steps=[ExampleStep(method="GET", path="/llm/teaching-demo")],
        expected_http=200,
        status_path="result.status",
        expect_status="completed",
    ),
    ExampleCase(
        key="llm-completed",
        category="llm",
        title="LLM 实战版：internal + 预算充足 → 生成摘要",
        story="敏感级别 internal、预算 0.05，选中 standard 模型，返回摘要与真实成本。",
        focus="只有 completed 才有 content 与 cost_tag。",
        steps=[ExampleStep(method="POST", path="/llm/purchase-summary", payload=_llm_payload())],
        expected_http=200,
        expect_status="completed",
    ),
    ExampleCase(
        key="llm-approval-required",
        category="llm",
        title="LLM 实战版：restricted 数据命中审批模型",
        story="只有 regulated 模型能处理 restricted 数据，而它要求高风险任务先审批。",
        focus="approval_required 也是 HTTP 200，且不产生费用。",
        steps=[
            ExampleStep(
                method="POST",
                path="/llm/purchase-summary",
                payload=_llm_payload(data_sensitivity="restricted"),
            )
        ],
        expected_http=200,
        expect_status="approval_required",
    ),
    ExampleCase(
        key="llm-blocked",
        category="llm",
        title="LLM 实战版：预算低于最低成本 → 拦截",
        story="预算 0.00001 USD，连最便宜的预估成本都不够，直接 blocked。",
        focus="拦截发生在调用之前，所以 cost_tag 为 null。",
        steps=[
            ExampleStep(
                method="POST",
                path="/llm/purchase-summary",
                payload=_llm_payload(budget_limit="0.00001"),
            )
        ],
        expected_http=200,
        expect_status="blocked",
    ),
    ExampleCase(
        key="llm-degraded",
        category="llm",
        title="LLM 实战版：要求 regulated 但预算不够，允许降级",
        story="最低质量 regulated、预算 0.01、允许降级，路由选择可用的最高档 standard。",
        focus="降级是显式授权的策略，不是悄悄换模型。",
        steps=[
            ExampleStep(
                method="POST",
                path="/llm/purchase-summary",
                payload=_llm_payload(
                    minimum_quality="regulated",
                    budget_limit="0.01",
                    allowed_quality_degradation=True,
                ),
            )
        ],
        expected_http=200,
        status_path="decision.status",
        expect_status="degraded",
    ),
    ExampleCase(
        key="llm-invalid-input",
        category="llm",
        title="LLM 实战版：context_tokens=0 被契约拒绝",
        story="context_tokens 的约束是 gt=0，非法输入在进入路由前就返回 422。",
        focus="422 与 blocked 的区别：前者是请求非法，后者是策略拒绝。",
        steps=[
            ExampleStep(
                method="POST",
                path="/llm/purchase-summary",
                payload=_llm_payload(context_tokens=0),
            )
        ],
        expected_http=422,
        expect_status="422",
    ),
    ExampleCase(
        key="llm-fast",
        category="llm",
        title="LLM 实战版：public 数据选最便宜的 fast 模型",
        story="public + 最低质量 fast + 预算 0.05，fast 与 standard 都合规，按成本选 fast。",
        focus="合规范围内先比成本，同样便宜再按别名排序，保证结果稳定。",
        steps=[
            ExampleStep(
                method="POST",
                path="/llm/purchase-summary",
                payload=_llm_payload(data_sensitivity="public", minimum_quality="fast"),
            )
        ],
        expected_http=200,
        status_path="decision.status",
        expect_status="allowed",
    ),
    ExampleCase(
        key="llm-confidential",
        category="llm",
        title="LLM 实战版：confidential 数据只能用 standard 及以上",
        story="fast 的上限是 internal，被敏感级别过滤掉，standard 与 regulated 中选便宜的 standard。",
        focus="敏感级别是第一道过滤，先合规再谈成本。",
        steps=[
            ExampleStep(
                method="POST",
                path="/llm/purchase-summary",
                payload=_llm_payload(data_sensitivity="confidential"),
            )
        ],
        expected_http=200,
        status_path="decision.status",
        expect_status="allowed",
    ),
    ExampleCase(
        key="llm-regulated-low-risk",
        category="llm",
        title="LLM 实战版：restricted + 低风险，可直接用私有模型",
        story="restricted 只有 regulated 合规；风险 low，不需要额外审批，直接 allowed。",
        focus="审批触发条件是“高风险 + 模型要求审批”，缺一不可。",
        steps=[
            ExampleStep(
                method="POST",
                path="/llm/purchase-summary",
                payload=_llm_payload(
                    data_sensitivity="restricted",
                    minimum_quality="regulated",
                    risk_level="low",
                ),
            )
        ],
        expected_http=200,
        status_path="decision.status",
        expect_status="allowed",
    ),
    ExampleCase(
        key="llm-context-too-large",
        category="llm",
        title="LLM 实战版：上下文超过所有模型上限",
        story="context_tokens=200000，超过合规模型 131072 的上限，直接 blocked。",
        focus="上下文容量是第二道过滤，和预算互不替代。",
        steps=[
            ExampleStep(
                method="POST",
                path="/llm/purchase-summary",
                payload=_llm_payload(context_tokens=200000),
            )
        ],
        expected_http=200,
        status_path="decision.status",
        expect_status="blocked",
    ),
    ExampleCase(
        key="llm-no-degradation",
        category="llm",
        title="LLM 实战版：预算不够且不允许降级",
        story="最低质量 regulated、预算 0.01、不允许降级：买得起的模型质量不够，只能拦截。",
        focus="“不允许降级”是业务承诺，不能为了跑通就悄悄降质量。",
        steps=[
            ExampleStep(
                method="POST",
                path="/llm/purchase-summary",
                payload=_llm_payload(minimum_quality="regulated", budget_limit="0.01"),
            )
        ],
        expected_http=200,
        status_path="decision.status",
        expect_status="blocked",
    ),
]


def catalog() -> ExampleCatalogOut:
    """返回全部样例。样例是静态数据，重复调用结果完全一致。"""
    return ExampleCatalogOut(total=len(CASES), cases=CASES)
