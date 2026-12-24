"""采购的接口契约：入参校验 + 出参结构。

只描述"跨进程边界上数据长什么样"，不写业务规则、不查数据。

文件末尾的 `if __name__ == "__main__":` 是 Pydantic 练习区：
直接运行本文件才会执行，被 app 导入时不会跑。
"""

from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


# 动作只有两种取值，写成一个类型，service 和出参共用同一份定义
ActionName = Literal["create_purchase_request", "hold"]


class PurchaseRequestIn(BaseModel):
    """采购异常处理入参。字段不合法时 FastAPI 直接返回 422，进不了业务层。"""

    model_config = ConfigDict(extra="forbid")  # 禁止额外字段 模型或者工具多传了不认识的字段pydantic会报错
    # 严格模式，模型字段必须在模型定义中定义，不能多传
    # model_config = ConfigDict(case_sensitive=True)
    # Field(min_length=1, description="物料ID") 表示字符串不能为空
    # Field(gt=0, description="可用库存") 表示数值必须大于 0
    # description 不只有给人看，也会进入 JSON schema，供工具说明 / 前端页面 / 模型结构化输出使用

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

    # 校验输入并观察输出
    # model_validate 是最好的入门方法：把普通字典转换成对象
    # 校验通过后可以用属性访问 inventory.material_id，比 raw_request["material_id"] 更方便
    # 也不用每次都猜 quantity 是否大于 0、material_id 是否为空
    raw_request = {
        "material_id": "MOTOR-42",
        "supplier_id": "SUPPLIER-123",
        "quantity": 10,
        "requester": "user1",
    }
    inventory = PurchaseRequestIn.model_validate(raw_request)
    print(inventory.material_id)
    print(inventory.quantity)

    # 校验失败：quantity 不满足 gt=0，另多传一个模型没定义的字段
    bad_request = {
        **raw_request,
        "quantity": -3,
        "unknown_field": "should not appear",
    }
    try:
        inventory = PurchaseRequestIn.model_validate(bad_request)
    except ValidationError as exc:
        for error in exc.errors():
            print(error["loc"], error["type"], error["msg"])

    # 导出字典和 Schema
    print(inventory.model_dump(mode="json"))        
    print(PurchaseRequestIn.model_json_schema())

