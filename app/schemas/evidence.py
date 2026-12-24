"""证据与业务变更单的跨边界契约。

这一层只回答一个问题：**数据长什么样**。
- 入参：外部传进来，需要校验
- 出参：要交给审批系统 / ERP / 前端

不写业务规则（风险怎么算、状态能不能流转，都在 models 和 services）。
本文件没有模块级执行代码：被 import 时零副作用。
"""

from datetime import datetime
from decimal import Decimal
from enum import Enum
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

# ── 词汇表：取值固定的字段一律用 Literal / Enum，不用裸 str ──────────

# 少量固定取值用 Literal：不需要 import，也不产生新的类
EvidenceSourceType = Literal["inventory", "contract", "budget", "document", "metric"]


class Operation(str, Enum):
    """业务变更的操作类型。"""

    CREATE = "create"
    UPDATE = "update"
    CLOSE = "close"


class RiskLevel(str, Enum):
    """风险等级。审批规则、模型路由、测试样本都复用这三个值。"""

    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"


class PatchStatus(str, Enum):
    """变更单状态。注意：这和 ERP 的写回状态不是一回事。"""

    DRAFTED = "drafted"
    PENDING_APPROVAL = "pending_approval"
    APPROVED = "approved"
    REJECTED = "rejected"
    WRITTEN = "written"
    FAILED = "failed"


# ── 证据 ──────────────────────────────────────────────────────────


class EvidenceRef(BaseModel):
    """证据引用：一条“为什么可以改”的凭据。"""

    # 证据来自外部系统，对方加字段不应让我们整体失败，所以用 ignore
    model_config = ConfigDict(extra="ignore")

    evidence_id: str = Field(min_length=1, description="证据 ID")
    source_system: str = Field(min_length=1, description="来源系统")
    source_type: EvidenceSourceType = Field(description="证据类型")
    summary: str = Field(min_length=1, description="证据摘要，人和模型都能读懂")
    permission_tags: list[str] = Field(
        default_factory=list, description="访问权限标签，合同/预算类资料不是人人可看"
    )


# ── 采购变更负载 ──────────────────────────────────────────────────


class PurchaseRequestChange(BaseModel):
    """采购变更负载：真正要写进 ERP 的字段。

    Pydantic 只能校验字段形状，判断不了“供应商是否真实存在”“合同是否有效”，
    那些要靠仓储层取数 + 策略审批。
    """

    model_config = ConfigDict(extra="forbid")

    material_id: str = Field(min_length=1, max_length=64, description="物料编码")
    supplier_id: str = Field(min_length=1, max_length=64, description="供应商编码")
    quantity: int = Field(gt=0, le=1_000, description="采购数量")
    unit_price: Decimal = Field(gt=0, description="合同单价，金额必须用 Decimal")
    budget_owner: str = Field(min_length=1, max_length=64, description="预算负责人")

    @property
    def total_amount(self) -> Decimal:
        """总金额是派生值：由数量 × 单价算出，不单独存字段，避免两处数字打架。"""
        return self.unit_price * self.quantity


# ── 入参：起草请求 ────────────────────────────────────────────────


class PatchDraftIn(BaseModel):
    """起草请求的入参：外部只能提供“业务意图”。

    patch_id / risk_level / approval_required / status 全部由系统计算，
    调用方无权声明“我不需要审批”。
    """

    model_config = ConfigDict(extra="forbid")

    task_id: str | None = Field(default=None, description="所属任务 ID")
    title: str | None = Field(default=None, max_length=100, description="变更单标题")
    target_system: str = Field(min_length=1, max_length=32, description="目标系统，如 ERP")
    target_object: str = Field(
        min_length=1, max_length=64, description="目标对象，如 purchase_request"
    )
    operation: Operation = Field(description="操作类型")
    proposed_change: PurchaseRequestChange = Field(description="拟变更字段")
    evidence_refs: list[EvidenceRef] = Field(min_length=1, description="支撑证据，至少一条")
    summary: str | None = Field(
        default=None, max_length=200, description="给审批人看的一句话摘要"
    )


# ── 出参：业务变更单 ──────────────────────────────────────────────


class BusinessPatch(BaseModel):
    """业务变更单：可审批、可存档、可写回的完整对象。

    它本身就是要跨系统传输的数据，所以用 Pydantic 而不是 dataclass——
    这是“领域对象用 dataclass”的一个合理例外，取舍写在笔记里。
    """

    model_config = ConfigDict(extra="forbid")

    patch_id: str = Field(min_length=1, description="业务变更单 ID，由系统生成")
    task_id: str | None = Field(default=None, description="所属任务 ID")
    title: str | None = Field(default=None, description="变更单标题")
    target_system: str = Field(min_length=1, description="目标系统，如 ERP")
    target_object: str = Field(min_length=1, description="目标对象，如 purchase_request")
    operation: Operation = Field(description="操作类型")
    proposed_change: PurchaseRequestChange = Field(description="拟变更字段")
    evidence_refs: list[EvidenceRef] = Field(min_length=1, description="支撑证据")
    risk_level: RiskLevel = Field(description="风险等级，由系统计算")
    approval_required: bool = Field(description="是否需要审批，由系统计算")
    idempotency_key: str = Field(min_length=8, description="业务幂等键，绑定业务意图")
    status: PatchStatus = Field(default=PatchStatus.DRAFTED, description="当前状态")
    summary: str | None = Field(default=None, description="审批摘要")
    schema_version: str = Field(default="business_patch_v1", description="对象版本")
    created_at: datetime = Field(description="创建时间，审计必需")


# ── 练习区 ────────────────────────────────────────────────────────
# 直接运行本文件才会执行，被 app 导入时不跑（import 零副作用）

if __name__ == "__main__":
    from pydantic import ValidationError

    # 1. 校验一条证据
    evidence = EvidenceRef.model_validate(
        {
            "evidence_id": "ev_inventory_motor42",
            "source_system": "ERP",
            "source_type": "inventory",
            "summary": "可用库存 2 台，安全库存 10 台",
        }
    )
    print(evidence)

    # 2. 校验失败：source_type 不在 Literal 允许的取值里
    try:
        EvidenceRef.model_validate(
            {
                "evidence_id": "ev_1",
                "source_system": "ERP",
                "source_type": "spreadsheet",
                "summary": "表格里的库存",
            }
        )
    except ValidationError as exc:
        for error in exc.errors():
            print(error["loc"], error["type"], error["msg"])

    # 3. 导出 BusinessPatch 的 JSON Schema（会进入 OpenAPI 文档）
    schema = BusinessPatch.model_json_schema()
    print(schema["title"])
    print(schema["properties"]["target_system"])
    print(schema["properties"]["risk_level"])
    print(list(schema["required"]))
