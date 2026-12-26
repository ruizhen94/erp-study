"""采购工作流图（生产版）。

与 app/models/langGraph.py 的教学稿逻辑一致，区别只在于：
- 去掉讲解性注释，只留约束说明；
- 编译后作为模块级单例，供 service 复用（checkpointer 需要全局唯一，否则无法 resume）。

流程：
    收集证据 → 生成变更单草稿 → 策略判断 ─┬─ approval_required → 人工审批 ─┬─ approved → 写回
                                          │                              └─ rejected → finish_rejected
                                          ├─ allowed → 写回
                                          └─ denied  → finish_denied
    写回 ─┬─ success            → 记录审计 → END
          ├─ timeout 且可重试   → 回到写回
          └─ 其余失败           → finish_failed → END
"""

import operator
from typing import Annotated, Literal, TypedDict

from langgraph.checkpoint.memory import MemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import interrupt

PolicyStatus = Literal["allowed", "approval_required", "denied"]
ApprovalStatus = Literal["not_started", "pending", "not_required", "approved", "rejected"]

# 数量达到该阈值需要人工审批；写成语义化常量，避免节点里散落魔法数字
APPROVAL_QUANTITY_THRESHOLD = 50
# 写回超时的最大重试次数
MAX_WRITE_BACK_RETRY = 2


class PurchaseWorkflowState(TypedDict):
    """采购工作流的状态。

    过程字段全部可选地由节点逐步补齐；node_path 用 operator.add 做追加，
    这样多个节点写入不会互相覆盖，最终得到完整执行路径。
    """

    task_id: str
    material_id: str
    supplier_id: str
    quantity: int

    evidence_refs: list[dict]
    business_patch: dict | None
    policy_decision: dict | None
    approval_status: ApprovalStatus
    writeback_result: dict | None
    retry_count: int
    node_path: Annotated[list[str], operator.add]


def collect_evidence(state: PurchaseWorkflowState) -> dict:
    return {
        "evidence_refs": [
            {"type": "inventory", "summary": "可用库存 2 台，安全库存 10 台"},
            {"type": "contract", "summary": "供应商合同有效"},
            {"type": "budget", "summary": "预算可用"},
        ],
        "node_path": ["collect_evidence"],
    }


def draft_business_patch(state: PurchaseWorkflowState) -> dict:
    patch = {
        "target_system": "ERP",
        "operation": "create_purchase_request",
        "material_id": state["material_id"],
        "supplier_id": state["supplier_id"],
        "quantity": state["quantity"],
        "idempotency_key": f"purchase:{state['material_id']}:{state['supplier_id']}",
    }
    return {"business_patch": patch, "node_path": ["draft_business_patch"]}


def policy_check(state: PurchaseWorkflowState) -> dict:
    """策略判断：只给结论，不执行审批、不写回。

    Demo 规则（deterministic，便于前端演示所有分支）：
    - 物料编号以 BLOCKED 开头 → denied
    - 数量 >= 阈值            → approval_required
    - 其余                    → allowed
    """
    if state["material_id"].upper().startswith("BLOCKED"):
        decision = {"status": "denied", "reason": "物料在黑名单，禁止采购"}
        approval_status: ApprovalStatus = "not_required"
    elif state["quantity"] >= APPROVAL_QUANTITY_THRESHOLD:
        decision = {"status": "approval_required", "reason": "数量达到审批阈值，需要人工审批"}
        approval_status = "pending"
    else:
        decision = {"status": "allowed", "reason": "低风险采购，可直接写回"}
        approval_status = "not_required"

    return {
        "policy_decision": decision,
        "approval_status": approval_status,
        "node_path": ["policy_check"],
    }


def request_approval(state: PurchaseWorkflowState) -> dict:
    """人工审批：interrupt() 暂停图，等待外部通过 Command(resume=...) 回传结果。

    interrupt 之前的代码在恢复时会重新执行，因此这里只做纯计算。
    """
    payload = {
        "task_id": state["task_id"],
        "title": f"{state['material_id']} 采购审批",
        "patch": state["business_patch"],
    }

    decision = interrupt(payload)
    status: ApprovalStatus = "approved" if decision.get("status") == "approved" else "rejected"

    return {"approval_status": status, "node_path": ["request_approval"]}


def write_back_erp(state: PurchaseWorkflowState) -> dict:
    """写回 ERP，靠 idempotency_key 保证重复调用不会重复建单。

    supplier_id 为 SUP-TIMEOUT 时模拟超时，用于演示重试回路。
    """
    idempotency_key = f"purchase:{state['material_id']}:{state['supplier_id']}"

    if state["supplier_id"] == "SUP-TIMEOUT":
        return {
            "writeback_result": {"status": "timeout", "idempotency_key": idempotency_key},
            "retry_count": state["retry_count"] + 1,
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


def record_audit(state: PurchaseWorkflowState) -> dict:
    return {"node_path": ["record_audit"]}


def finish_denied(state: PurchaseWorkflowState) -> dict:
    return {"node_path": ["finish_denied"]}


def finish_rejected(state: PurchaseWorkflowState) -> dict:
    return {"node_path": ["finish_rejected"]}


def finish_failed(state: PurchaseWorkflowState) -> dict:
    return {"node_path": ["finish_failed"]}


def route_after_policy(state: PurchaseWorkflowState) -> str:
    status = (state["policy_decision"] or {}).get("status")
    if status == "approval_required":
        return "request_approval"
    if status == "allowed":
        return "write_back_erp"
    return "finish_denied"


def route_after_approval(state: PurchaseWorkflowState) -> str:
    return "write_back_erp" if state["approval_status"] == "approved" else "finish_rejected"


def route_after_write_back(state: PurchaseWorkflowState) -> str:
    result = state["writeback_result"] or {}
    if result.get("status") == "success":
        return "record_audit"
    if result.get("status") == "timeout" and state["retry_count"] < MAX_WRITE_BACK_RETRY:
        return "write_back_erp"
    return "finish_failed"


def build_purchase_workflow():
    """组装并编译采购工作流。

    checkpointer 负责保存每个 thread_id 的进度：interrupt 的暂停点、resume 的历史，
    没有它就无法「暂停后恢复」。MemorySaver 是进程内实现，重启即丢。
    """
    graph = StateGraph(PurchaseWorkflowState)

    graph.add_node("collect_evidence", collect_evidence)
    graph.add_node("draft_business_patch", draft_business_patch)
    graph.add_node("policy_check", policy_check)
    graph.add_node("request_approval", request_approval)
    graph.add_node("write_back_erp", write_back_erp)
    graph.add_node("record_audit", record_audit)
    graph.add_node("finish_denied", finish_denied)
    graph.add_node("finish_rejected", finish_rejected)
    graph.add_node("finish_failed", finish_failed)

    graph.add_edge(START, "collect_evidence")
    graph.add_edge("collect_evidence", "draft_business_patch")
    graph.add_edge("draft_business_patch", "policy_check")

    graph.add_conditional_edges(
        "policy_check",
        route_after_policy,
        {
            "request_approval": "request_approval",
            "write_back_erp": "write_back_erp",
            "finish_denied": "finish_denied",
        },
    )
    graph.add_conditional_edges(
        "request_approval",
        route_after_approval,
        {"write_back_erp": "write_back_erp", "finish_rejected": "finish_rejected"},
    )
    graph.add_conditional_edges(
        "write_back_erp",
        route_after_write_back,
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


# 模块级单例：checkpointer 必须全局唯一，否则 resume 找不到暂停点
purchase_workflow = build_purchase_workflow()
