"""采购路由：收 HTTP → 调 service → 返回出参结构，不写规则也不查数据。"""

from fastapi import APIRouter

from app.schemas.purchase import PurchaseDecisionOut, PurchaseRequestIn
from app.services import purchase_service

router = APIRouter(prefix="/purchases", tags=["purchases"])


@router.post("/agent/handle", response_model=PurchaseDecisionOut)
def handle_purchase(payload: PurchaseRequestIn):
    """采购异常处理。入参不合法（如 quantity=0）由 Pydantic 拦下并返回 422。"""
    return purchase_service.handle(payload)
