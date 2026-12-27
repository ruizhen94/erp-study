"""LLM 摘要路由：只做 HTTP 翻译，规则在网关与路由策略里。

注意：blocked / approval_required 都返回 200。
它们是可预期的业务结论，不是接口故障；前端按 `status` 分支，不解析文案。
"""

from fastapi import APIRouter

from app.schemas.llm_summary import PurchaseSummaryIn, PurchaseSummaryOut
from app.services import llm_summary_service

router = APIRouter(prefix="/llm", tags=["llm"])


@router.post("/purchase-summary", response_model=PurchaseSummaryOut)
def summarize_purchase_evidence(payload: PurchaseSummaryIn):
    """根据采购证据生成摘要。默认 dry-run，不配置密钥也能联调。"""
    return llm_summary_service.summarize(payload)
