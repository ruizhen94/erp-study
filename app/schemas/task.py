"""任务相关的请求/响应结构。

Pydantic 会在进业务代码之前就校验字段，非法请求直接 422 返回。
"""

from pydantic import BaseModel, ConfigDict, Field


class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=100)


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=100)
    done: bool | None = None


class TaskRead(BaseModel):
    # from_attributes：允许直接拿 Task 对象（而不是 dict）来序列化
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    done: bool
    created_at: str
