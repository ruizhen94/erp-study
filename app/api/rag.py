"""RAG 路由：教学版、语料清单、实战检索三个接口。

与 MCP 模块保持同一套 HTTP 约定：

1. 身份来自请求头 `X-Rag-Tenant` / `X-Rag-Role`，不放进 body——
   放进 body 等于让调用方自己声明「我有权看哪些资料」；
2. 两个头都**不给默认值**：漏传直接 422。MCP 的 role 给了默认值只是本地调试方便，
   RAG 的结果直接带证据原文，默认身份会把「忘传身份」变成「用错身份」；
3. 「查不到资料」是业务结论（200），不是 404；只有路径写错、缺头这类请求问题才 4xx。
"""

from typing import Annotated

from fastapi import APIRouter, Header

from app.models.rag import RetrievalScope
from app.schemas.rag import (
    RagAnswerOut,
    RagCorpusOut,
    RagQuestionIn,
    RagRole,
    RagTeachingDemoOut,
)
from app.services import rag_service, rag_teaching_service

router = APIRouter(prefix="/rag", tags=["rag"])


@router.get("/teaching-demo", response_model=RagTeachingDemoOut)
def teaching_demo():
    """教学版：固定问题 + 四步拆解 + 六个概念 + 六条规则，附一次真实检索结果。"""
    return rag_teaching_service.demo()


@router.get("/corpus", response_model=RagCorpusOut)
def corpus():
    """语料清单：只返回元数据（不含正文），用来说明知识来源与权限标签。"""
    return rag_teaching_service.corpus()


@router.post("/query", response_model=RagAnswerOut)
def query(
    payload: RagQuestionIn,
    # 没有默认值：缺 X-Rag-Tenant 时 FastAPI 直接 422，请求进不到业务层
    tenant_id: Annotated[str, Header(alias="X-Rag-Tenant", description="租户 ID，模拟鉴权身份")],
    # 角色同样必填：它决定能检索到哪些语料，不该有「默认能看全部」的兜底
    role: Annotated[RagRole, Header(alias="X-Rag-Role", description="调用角色")],
):
    """实战版：按身份检索并返回答案、证据、检索过程。"""
    return rag_service.answer(
        payload.question,
        RetrievalScope(tenant_id=tenant_id, role=role),
        payload.top_k,
    )
