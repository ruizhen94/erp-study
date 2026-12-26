"""采购工作流的接口契约：启动入参、审批入参、运行结果出参。

与 `schemas/purchase.py` 的分工一致：这里只描述边界数据，不写图逻辑。
`status` 用 Literal 收口，前端据此做联合类型，不解析文案。
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

# 工作流的整体状态（前端据此决定渲染哪种卡片）
WorkflowStatus = Literal["pending_approval", "completed", "denied", "rejected", "failed"]

# 审批动作：只有通过 / 驳回两种
WorkflowDecision = Literal["approved", "rejected"]

# 审批节点的结果
ApprovalStatus = Literal["not_started", "pending", "not_required", "approved", "rejected"]


class WorkflowRunIn(BaseModel):
    """启动一次采购工作流的入参：只提供业务意图，流程路径由后端图决定。"""

    model_config = ConfigDict(extra="forbid")

    task_id: str = Field(min_length=1, max_length=64, description="任务编号")
    material_id: str = Field(min_length=1, max_length=64, description="物料编号")
    supplier_id: str = Field(min_length=1, max_length=64, description="供应商编号")
    quantity: int = Field(gt=0, le=10_000, description="采购数量")


class WorkflowApprovalIn(BaseModel):
    """人工审批入参：decision 只有 approved / rejected。"""

    model_config = ConfigDict(extra="forbid")

    decision: WorkflowDecision


class WorkflowRunOut(BaseModel):
    """工作流运行结果。

    - pending_approval：图已暂停，approval_payload 是移交给审批系统的信息；
    - completed / denied / rejected / failed：四种终态。
    """

    run_id: str = Field(description="本次运行实例 ID，审批时回传")
    task_id: str
    status: WorkflowStatus
    node_path: list[str] = Field(description="已经过的节点，按执行顺序")
    approval_status: ApprovalStatus
    approval_payload: dict | None = Field(default=None, description="仅暂停等待审批时有值")
    writeback_result: dict | None = Field(default=None, description="仅写回后才有值")
