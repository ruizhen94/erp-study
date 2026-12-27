"""教学版 LLM 演示路由：只读、固定样例、无副作用参数。

GET 而不是 POST：样例固定，不接收外部输入，也不产生真实模型费用（默认 dry-run）。
"""

from fastapi import APIRouter

from app.schemas.llm_teaching import TeachingDemoOut
from app.services import llm_teaching_service

router = APIRouter(prefix="/llm", tags=["llm"])


@router.get("/teaching-demo", response_model=TeachingDemoOut)
def teaching_demo():
    """运行教学版固定样例，返回五层说明、六条规则和真实路由结论。"""
    return llm_teaching_service.demo()
