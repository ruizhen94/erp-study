"""示例库的接口契约：把项目里演示过的请求固化成可重放的样例。

设计要求：
- 样例是数据，不是代码。前端拿到后可以逐条重放，也可以只读；
- 多步样例（如先建单再重复提交）用 steps 描述，路径里的 `{字段}` 由前端用
  上一步响应的同名字段填充，后端不做任何编排；
- `expected_http` / `expect_status` 是验收断言，不是提示文案。
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

# 四类功能，对应前端示例库的四个分组
ExampleCategory = Literal["purchase", "patch", "workflow", "llm"]


class ExampleStep(BaseModel):
    """一步请求。path 可包含 {patch_id} 这类占位符。"""

    model_config = ConfigDict(extra="forbid")

    method: Literal["GET", "POST"]
    path: str = Field(min_length=1, description="不带 /api 前缀的后端路径")
    payload: dict | None = Field(default=None, description="POST 请求体，GET 为空")


class ExampleCase(BaseModel):
    """一条可重放的示例。"""

    model_config = ConfigDict(extra="forbid")

    key: str = Field(min_length=1, description="稳定标识，前端用作列表 key")
    category: ExampleCategory
    title: str
    story: str = Field(description="这个例子在讲什么")
    focus: str = Field(description="看完要记住的一句话")
    steps: list[ExampleStep] = Field(min_length=1)
    expected_http: int = Field(description="最后一步期望的 HTTP 状态码")
    status_path: str = Field(
        default="status",
        description="从响应体提取结论的字段路径，支持 a.b；取不到时前端展示 HTTP 码",
    )
    expect_status: str = Field(description="期望的业务结论，如 completed / high")


class ExampleCatalogOut(BaseModel):
    """示例库出参：总数 + 全部样例。"""

    total: int
    cases: list[ExampleCase]
