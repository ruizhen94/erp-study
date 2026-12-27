"""教学版 LLM 演示的接口契约：固定样例 + 分层说明 + 路由规则说明。

它不定义任何新的业务规则，只把 `app/models/llm.py` 的结构转成前端可展示的数据，
让“读笔记”和“看页面”讲的是同一套东西。
"""

from pydantic import BaseModel, Field

from app.schemas.llm_summary import PurchaseSummaryIn, PurchaseSummaryOut


class TeachingLayer(BaseModel):
    """单文件五段分层中的一段。"""

    order: int
    name: str
    responsibility: str
    anchor: str = Field(description="对应 app/models/llm.py 中的类型或函数，便于对照源码")


class TeachingRule(BaseModel):
    """路由规则链中的一条，按 order 顺序执行。"""

    order: int
    name: str
    question: str = Field(description="这一步在回答什么问题")
    failure: str = Field(description="不满足时的结论或处理方式")


class TeachingDemoOut(BaseModel):
    """教学版演示结果：讲解数据 + 固定样例 + 真实网关结论。"""

    title: str
    story: str
    layers: list[TeachingLayer]
    rules: list[TeachingRule]
    sample: PurchaseSummaryIn
    result: PurchaseSummaryOut
