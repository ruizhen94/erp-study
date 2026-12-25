"""采购的接口契约：入参校验 + 出参结构。

只描述"跨进程边界上数据长什么样"，不写业务规则、不查数据。

文件末尾的 `if __name__ == "__main__":` 是 Pydantic 练习区：
直接运行本文件才会执行，被 app 导入时不会跑。
"""

from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


# 动作只有两种取值，写成一个类型，service 和出参共用同一份定义
# hold 是暂停采购，create_purchase_request 是创建采购请求
ActionName = Literal["create_purchase_request", "hold"]



class PurchaseRequestIn(BaseModel):
    """采购异常处理入参。字段不合法时 FastAPI 直接返回 422，进不了业务层。"""
    # description 是给 Swagger 看的说明；gt=0 表示大于 0，le=10_000 表示小于等于 10000

    model_config = ConfigDict(extra="forbid")  # 禁止额外字段 模型或者工具多传了不认识的字段pydantic会报错
    action: ActionName = Field(description="采购操作类型")
    material_id: str = Field(min_length=1, max_length=64, description="物料编号")
    supplier_id: str = Field(min_length=1, max_length=64, description="供应商编号")
    quantity: int = Field(gt=0, le=10_000, description="申请采购数量")
    requester: str = Field(min_length=1, max_length=64, description="申请人")


class PurchaseDecisionOut(BaseModel):
    """决策出参。前端只根据 action 决定渲染哪种卡片，不看文案。"""

    action: ActionName
    reason: str = Field(description="给人看的判断依据")
    purchase_no: str | None = Field(default=None, description="仅建单时有值")
    total_amount: Decimal | None = Field(default=None, description="总金额，仅建单时有值")



if __name__ == "__main__":
    from pydantic import ValidationError

    # 校验通过：用属性访问，比 raw_request["material_id"] 更安全
    raw_request = {
        "action": "create_purchase_request",
        "material_id": "MOTOR-42",
        "supplier_id": "SUPPLIER-123",
        "quantity": 10,
        "requester": "user1",
    }

    request = PurchaseRequestIn.model_validate(raw_request)
    print(request.material_id)
    print(request.quantity)

    # 导出字典和 Schema
    print(request.model_dump(mode="json"))
    print(PurchaseRequestIn.model_json_schema())

    # 校验失败：quantity 不满足 gt=0，且多传了 extra="forbid" 禁止的字段
    bad_request = {**raw_request, "quantity": 0, "unknown_field": "should not appear"}
    try:
        PurchaseRequestIn.model_validate(bad_request)
    except ValidationError as exc:
        for error in exc.errors():
            print(error["loc"], error["msg"])




