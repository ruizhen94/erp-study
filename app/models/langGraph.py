"""LangGraph 教学稿：用两个最小例子吃透「状态 / 节点 / 控制流」。

阅读顺序（配套文档 note/8.langGraph详细讲解.md）：
    1. 最小审核图   ReviewState   —— 三节点 + 一条条件边，先看懂机制
    2. 采购工作流   PurchaseState —— 证据 → 草稿 → 决策 → 审批 → 写回 → 审计
    3. 人工审批     interrupt + checkpointer —— 让图「暂停」，等外部审批后再「恢复」

三句话心智模型：
    State = 在节点之间流动的共享数据表；TypedDict 只服务类型检查，运行时就是 dict。
    Node  = 只读 state、返回「增量 dict」的普通函数；不是类，也不用装饰器。
    Edge  = 控制流；add_conditional_edges 让一个返回字符串的函数决定下一步去哪。

运行（在 erp-study 目录）：
    .\\.venv\\Scripts\\python.exe -m app.models.langGraph

说明：本文件是**教材**，目标是可读、可跑、可对照。
     生产实现见 app/graphs/purchase_graph.py（逻辑一致、去掉教学注释），
     改业务规则时以生产版为准，再同步回本文件。
"""

import operator
from typing import Annotated, Literal, TypedDict

from langgraph.checkpoint.memory import MemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt

# =============================================================================
# 1. 最小审核图：把「状态 / 节点 / 条件边」各看一遍
# =============================================================================


class ReviewState(TypedDict):
    """图的共享状态。

    为什么用 TypedDict 而不是 Pydantic？
    - 它只是**类型标注**，运行时就是普通 dict，零开销；
    - 它不做校验、不生成 OpenAPI，也不会被 assignment 校验；
    - 需要校验/序列化的场景（进出系统的边界）才用 Pydantic（见 app/schemas/）。

    注意：所有会被节点写入的 key 都要在这里声明 —— 原稿漏了 review_status，
    节点返回它时类型检查就会报错。
    """

    question: str  # 输入：要回答的问题
    answer: str  # 输出：模型生成的说明文字
    risk_level: Literal["low", "high"]  # 风险等级只有两种取值
    review_status: Literal["required", "not_required", "approved"]  # 是否需要人工复核


def call_model(state: ReviewState) -> dict:
    """节点 1：生成回答与风险等级。

    节点约定（三条，记住就不会写错）：
    1) 参数是**完整 state**，节点之间不直接传参；
    2) 返回值是**增量 dict**，只写要改的 key，没写的 key 保持原样；
    3) 节点是普通函数，不继承类、不加装饰器，方便单测。

    真实项目里这里是一次 LLM 调用；教学里直接返回固定结果，方便观察流程。
    """
    print("  [call_model] 收到问题:", state["question"])
    return {"answer": "这是 MOTOR-42 的补货申请", "risk_level": "high"}


def decide_review(state: ReviewState) -> dict:
    """节点 2：只做判断，不执行审批 —— 判断和动作必须分开。"""
    return {"review_status": "required" if state["risk_level"] == "high" else "not_required"}


def human_review(state: ReviewState) -> dict:
    """节点 3：人工复核。

    教学版直接给「通过」；真实场景应像第 3 节的 request_approval 那样用 interrupt()
    把图挂起，等外部审批系统回传结果。
    """
    return {"review_status": "approved"}


def finish(state: ReviewState) -> dict:
    """节点 4：收尾。返回空 dict 也合法 —— 节点允许只做副作用（记日志、发通知）。"""
    return {}


def router_after_decide(state: ReviewState) -> str:
    """条件边函数：只负责「选路」，不负责做事。

    返回值必须是 add_conditional_edges 里 path_map 的 key。
    原稿有两个坑：
    1) 返回 set 字面量 {"human_review"} —— langgraph 按字符串查分支，会直接报错；
    2) 写成 graph.add_condition_edge —— 正确 API 是 add_conditional_edges（复数）。
    """
    return "human_review" if state["review_status"] == "required" else "finish"


def build_review_graph():
    """组装 + 编译。compile() 会检查图结构：孤立节点、指向不存在的边都会报错。

    必须接住 compile() 的返回值（CompiledStateGraph）——
    原稿只写了 graph.compile() 没赋值，后面 invoke 的还是未编译的图，运行必失败。
    """
    graph = StateGraph(ReviewState)

    graph.add_node("call_model", call_model)
    graph.add_node("decide_review", decide_review)
    graph.add_node("human_review", human_review)
    graph.add_node("finish", finish)

    graph.add_edge(START, "call_model")  # START / END 是虚拟节点，不是真正的函数
    graph.add_edge("call_model", "decide_review")

    # 条件边 = 「判断函数 + 返回值到节点名的映射表」
    graph.add_conditional_edges(
        "decide_review",
        router_after_decide,
        {"human_review": "human_review", "finish": "finish"},
    )

    graph.add_edge("human_review", "finish")
    graph.add_edge("finish", END)

    return graph.compile()


# =============================================================================
# 2. 采购工作流：把「证据 → 草稿 → 决策 → 审批 → 写回 → 审计」画成图
# =============================================================================


class PurchaseState(TypedDict):
    """采购任务的共享状态。

    字段分两类，理解这一点就理解了图的状态设计：
    - 输入类：task_id / material_id / supplier_id / quantity，从第一次 invoke 传入；
    - 过程类：evidence_refs / business_patch / policy_decision / approval_status /
             writeback_result，由各节点逐步补齐。

    「当前节点」这种派生值**不落地**：node_path[-1] 就是当前节点，
    单独存一份 current_node 只会多一个忘记同步的机会（原稿的 corrent_node 还拼错了）。
    """

    task_id: str
    material_id: str
    supplier_id: str
    quantity: int

    evidence_refs: list[dict]  # 证据快照：库存 / 合同 / 预算
    business_patch: dict | None  # 准备写回 ERP 的变更单草稿
    policy_decision: dict | None  # 策略结论：allowed / approval_required / denied
    approval_status: str  # not_started / pending / approved / rejected
    writeback_result: dict | None  # 写回结果：success / timeout

    retry_count: int  # 写回重试次数（原稿拼成 rentry_count，字段名对不上会静默取不到值）
    # Annotated[类型, reducer]：多个节点都往这个 key 写时，用 operator.add 做「拼接」。
    # 不加 reducer 的 key 是「覆盖写」，后写的赢 —— node_path 用覆盖写就只剩最后一个节点。
    node_path: Annotated[list[str], operator.add]


# 审批阈值：写成语义化常量，别在节点里散落魔法数字
APPROVAL_QUANTITY_THRESHOLD = 50


def collect_evidence(state: PurchaseState) -> dict:
    """节点 1：把判断要用的外部数据一次性取齐，后续节点不再关心数据来源。

    真实项目这里调用 repository / 外部系统；教学里用固定数据模拟。
    """
    return {
        "evidence_refs": [
            {"type": "inventory", "summary": "可用库存 2 台，安全库存 10 台"},
            {"type": "contract", "summary": "供应商合同有效"},
            {"type": "budget", "summary": "预算可用"},
        ],
        "node_path": ["collect_evidence"],
    }


def draft_business_patch(state: PurchaseState) -> dict:
    """节点 2：生成变更单草稿（只描述「想改什么」，不执行写回）。

    idempotency_key 是写回幂等的前提：同一物料 + 同一供应商 + 同一意图只允许生效一次。
    """
    patch = {
        "target_system": "ERP",
        "operation": "create_purchase_request",
        "material_id": state["material_id"],
        "supplier_id": state["supplier_id"],
        "quantity": state["quantity"],
        "idempotency_key": f"purchase:{state['material_id']}:{state['supplier_id']}",
    }
    return {"business_patch": patch, "node_path": ["draft_business_patch"]}


def policy_check(state: PurchaseState) -> dict:
    """节点 3：策略判断 —— 只给结论，不执行审批，也不写回。

    三条规则对应三条分支（deterministic，便于前端演示所有状态）：
    - 物料在黑名单  → denied（直接结束）
    - 数量达到阈值  → approval_required（进入人工审批）
    - 其余          → allowed（直接写回）
    """
    if state["material_id"].upper().startswith("BLOCKED"):
        decision = {"status": "denied", "reason": "物料在黑名单，禁止采购"}
    elif state["quantity"] >= APPROVAL_QUANTITY_THRESHOLD:
        decision = {"status": "approval_required", "reason": "数量达到审批阈值，需要人工审批"}
    else:
        decision = {"status": "allowed", "reason": "低风险采购，可直接写回"}

    return {
        "policy_decision": decision,
        "approval_status": "pending" if decision["status"] == "approval_required" else "not_required",
        "node_path": ["policy_check"],
    }


def request_approval(state: PurchaseState) -> dict:
    """节点 4：人工审批 —— 用 interrupt() 把图挂起，等外部系统回传结果。

    interrupt(payload) 的执行过程：
    · 第一次走到这一行：图暂停，invoke() 返回 {... , "__interrupt__": (Interrupt(value=payload),)}；
    · 外部调用 Command(resume=xxx) 后：这一行**返回** xxx，函数从下一行继续执行。

    坑：interrupt 之前的代码在恢复时会被**重新执行**，
    所以这之前的逻辑必须可重复执行（不要在这里建单、发消息、扣库存）。
    """
    payload = {
        "task_id": state["task_id"],
        "title": f"{state['material_id']} 高风险采购审批",
        "patch": state["business_patch"],
    }

    decision = interrupt(payload)  # 挂起点：恢复后拿到 {"status": "approved"} 之类的字典

    return {
        "approval_status": "approved" if decision.get("status") == "approved" else "rejected",
        "node_path": ["request_approval"],
    }


def write_back_erp(state: PurchaseState) -> dict:
    """节点 5：把变更单写回 ERP。

    教学开关：supplier_id 为 SUP-TIMEOUT 时模拟超时，用来演示「失败重试」回路；
    其他情况一律成功。真实项目里这是外部调用，必须靠 idempotency_key 保证幂等。
    """
    idempotency_key = f"purchase:{state['material_id']}:{state['supplier_id']}"

    if state["supplier_id"] == "SUP-TIMEOUT":
        retry_count = state["retry_count"] + 1
        return {
            "writeback_result": {"status": "timeout", "idempotency_key": idempotency_key},
            "retry_count": retry_count,  # 重试计数必须自己 +1，否则路由会无限回到本节点
            "node_path": ["write_back_erp"],
        }

    return {
        "writeback_result": {
            "status": "success",
            "external_id": f"ERP-{state['task_id']}",
            "idempotency_key": idempotency_key,
        },
        "node_path": ["write_back_erp"],
    }


def record_audit(state: PurchaseState) -> dict:
    """节点 6：落审计日志（只追加，不改业务数据）。"""
    return {"node_path": ["record_audit"]}


def finish_denied(state: PurchaseState) -> dict:
    """终点 A：策略拒绝（黑名单）。"""
    return {"node_path": ["finish_denied"]}


def finish_rejected(state: PurchaseState) -> dict:
    """终点 B：审批驳回 —— 驳回后绝不能继续写回 ERP。"""
    return {"node_path": ["finish_rejected"]}


def finish_failed(state: PurchaseState) -> dict:
    """终点 C：写回重试耗尽，转人工排查。"""
    return {"node_path": ["finish_failed"]}


def router_after_policy(state: PurchaseState) -> str:
    """策略后的分支：审批 / 直接写回 / 拒绝，三选一。"""
    status = (state["policy_decision"] or {}).get("status")
    if status == "approval_required":
        return "request_approval"
    if status == "allowed":
        return "write_back_erp"
    return "finish_denied"


def router_after_approval(state: PurchaseState) -> str:
    """审批后的分支：只有 approved 才允许写回，其余一律结束。"""
    return "write_back_erp" if state["approval_status"] == "approved" else "finish_rejected"


def router_after_write_back(state: PurchaseState) -> str:
    """写回后的分支：成功记审计；超时且未重试满 2 次回写回节点；其余失败收尾。"""
    result = state["writeback_result"] or {}
    if result.get("status") == "success":
        return "record_audit"
    if result.get("status") == "timeout" and state["retry_count"] < 2:
        return "write_back_erp"
    return "finish_failed"


def build_purchase_graph():
    """组装采购工作流。

    与审核图的区别只有两点：节点更多、条件边有三处。
    compile(checkpointer=MemorySaver()) 让图具备「暂停 / 恢复」能力：
    interrupt 的进度必须有地方存，MemorySaver 就是进程内的存档点（重启即丢）。
    """
    graph = StateGraph(PurchaseState)

    for name, node in [
        ("collect_evidence", collect_evidence),
        ("draft_business_patch", draft_business_patch),
        ("policy_check", policy_check),
        ("request_approval", request_approval),
        ("write_back_erp", write_back_erp),
        ("record_audit", record_audit),
        ("finish_denied", finish_denied),
        ("finish_rejected", finish_rejected),
        ("finish_failed", finish_failed),
    ]:
        graph.add_node(name, node)

    graph.add_edge(START, "collect_evidence")
    graph.add_edge("collect_evidence", "draft_business_patch")
    graph.add_edge("draft_business_patch", "policy_check")

    graph.add_conditional_edges(
        "policy_check",
        router_after_policy,
        {
            "request_approval": "request_approval",
            "write_back_erp": "write_back_erp",
            "finish_denied": "finish_denied",
        },
    )
    graph.add_conditional_edges(
        "request_approval",
        router_after_approval,
        {"write_back_erp": "write_back_erp", "finish_rejected": "finish_rejected"},
    )
    graph.add_conditional_edges(
        "write_back_erp",
        router_after_write_back,
        {
            "record_audit": "record_audit",
            "write_back_erp": "write_back_erp",
            "finish_failed": "finish_failed",
        },
    )

    graph.add_edge("record_audit", END)
    graph.add_edge("finish_denied", END)
    graph.add_edge("finish_rejected", END)
    graph.add_edge("finish_failed", END)

    return graph.compile(checkpointer=MemorySaver())


# =============================================================================
# 3. 演示：全部收在 __main__ 里，import 本文件时不会执行任何流程
# =============================================================================


def _initial_purchase_state() -> PurchaseState:
    """初始状态：所有 key 都给默认值，节点里就不用到处写 state.get。"""
    return {
        "task_id": "MOTOR-42",
        "material_id": "MOTOR-42",
        "supplier_id": "SUPPLIER-1",
        "quantity": 100,  # >= 阈值 50，会走人工审批分支
        "evidence_refs": [],
        "business_patch": None,
        "policy_decision": None,
        "approval_status": "not_started",
        "writeback_result": None,
        "retry_count": 0,
        "node_path": [],
    }


def _demo_review() -> None:
    review_app = build_review_graph()

    initial: ReviewState = {
        "question": "MOTOR-42 是否需要补货",
        "answer": "",
        "risk_level": "high",
        "review_status": "not_required",  # 先随便给个值，看 decide_review 如何覆盖它
    }

    final = review_app.invoke(initial)
    print("最终状态:", final)

    print("--- stream：每个节点执行后的增量（事件流，调试神器）---")
    for event in review_app.stream(initial):
        print(" ", event)


def _demo_purchase() -> None:
    workflow = build_purchase_graph()

    # thread_id 是存档点的钥匙：同一个 thread_id 才能 resume 回同一个暂停点
    config = {"configurable": {"thread_id": "teach-purchase-001"}}

    paused = workflow.invoke(_initial_purchase_state(), config=config)
    print("暂停时的节点路径:", paused["node_path"])

    interrupts = paused.get("__interrupt__") or ()
    if not interrupts:
        print("本次无需审批，已直接跑完:", paused["writeback_result"])
        return

    print("等待审批，移交给外部系统的信息:", interrupts[0].value)

    final = workflow.invoke(Command(resume={"status": "approved"}), config=config)
    print("审批后的节点路径:", final["node_path"])
    print("写回结果:", final["writeback_result"])


if __name__ == "__main__":
    print("=" * 24, "1. 最小审核图", "=" * 24)
    _demo_review()
    print("=" * 24, "2/3. 采购工作流 + 人工审批", "=" * 24)
    _demo_purchase()
