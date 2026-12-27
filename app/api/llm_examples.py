"""示例库接口：把演示过的请求交给前端重放。

挂载在独立入口 `app/llm_app.py` 上，不改 `app/main.py`。
"""

from fastapi import APIRouter

from app.schemas.llm_examples import ExampleCatalogOut
from app.services import llm_examples_service

router = APIRouter(prefix="/llm", tags=["llm"])


@router.get("/examples", response_model=ExampleCatalogOut)
def list_examples():
    """返回全部示例（采购 / 变更单 / 工作流 / LLM），供前端逐条运行。"""
    return llm_examples_service.catalog()
