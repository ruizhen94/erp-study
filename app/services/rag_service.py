"""RAG 编排：检索 → 证据 → 风险 → 建议动作。

这一层只做编排，四个决定都刻意留在别处：

| 关注点 | 放在哪 | 原因 |
| --- | --- | --- |
| 语料与召回 | `repositories/rag_corpus_repository.py` | 换向量库只改这一层 |
| 打分/切块/风险阈值 | `models/rag.py` | 纯函数，可单测、可复现 |
| 数据结构 | `schemas/rag.py` | 前后端共用同一份契约 |
| 身份 | `api/rag.py` | 从请求头来，业务层不读 Header |

另外注意：这里**没有调用大模型**。答案由证据模板合成（`_synthesize`），
换成真实 LLM 只需替换这一个函数，检索、证据、风险的逻辑一行都不用动。
原文件把「查资料」和「生成答案」揉在一起，结果是装不上 SDK 就整段跑不起来。
"""

from __future__ import annotations

from app.models.rag import SUGGESTED_ACTIONS, RagChunk, RetrievalScope, decide_risk
from app.repositories import rag_corpus_repository
from app.schemas.evidence import EvidenceRef
from app.schemas.rag import RagAnswerOut, RagChunkOut, RagRetrievalOut

# 证据来源系统：本 Demo 语料全部来自 ERP；真实项目按 doc 上的 source_system 取
SOURCE_SYSTEM = "ERP"

# 空结果不是异常：知识库没命中是正常业务结论，HTTP 仍然 200
NO_EVIDENCE_ANSWER = "未检索到可引用证据：请确认资料是否已入库，或当前角色是否有权查看该类资料。"


def _to_evidence(chunk: RagChunk) -> EvidenceRef:
    """片段 → 证据引用。

    只映射共享契约里有的字段（evidence_id / source_system / source_type /
    summary / permission_tags），title、version、source_uri 留在 chunk 里。
    原文件给 EvidenceRef 传了它没有的 `source_uri`，运行时直接 TypeError。
    """
    return EvidenceRef(
        evidence_id=chunk.chunk_id,
        source_system=SOURCE_SYSTEM,
        source_type=chunk.source_type,
        summary=f"{chunk.title}（{chunk.version}）：{chunk.summary}",
        permission_tags=list(chunk.permission_tags),
    )


def _to_chunk_out(chunk: RagChunk) -> RagChunkOut:
    return RagChunkOut(
        chunk_id=chunk.chunk_id,
        doc_id=chunk.doc_id,
        title=chunk.title,
        version=chunk.version,
        source_uri=chunk.source_uri,
        summary=chunk.summary,
        score=chunk.score,
    )


def _synthesize(question: str, chunks: tuple[RagChunk, ...]) -> str:
    """把命中片段拼成一段可读结论。

    刻意保守：只复述证据原文，不补充任何证据之外的事实。
    「宁可少说，也不能编」是 RAG 的第一原则——幻觉比答不出来代价更高。
    """
    if not chunks:
        return NO_EVIDENCE_ANSWER

    lines = [f"{index}. {chunk.summary.rstrip('。')}" for index, chunk in enumerate(chunks, start=1)]
    return (
        f"问题：{question}。根据 {len(chunks)} 条证据："
        + "；".join(lines)
        + "。以上结论仅基于所列证据，引用时请带上对应的 chunk_id。"
    )


def answer(question: str, scope: RetrievalScope, top_k: int = 3) -> RagAnswerOut:
    """一次完整问答。

    参数里没有 tenant/role 的默认值：范围必须由调用方显式给出，
    这样「忘记传身份」在类型层面就暴露，而不是悄悄用某个默认租户跑通。
    """
    chunks, skipped = rag_corpus_repository.search(scope, question, top_k)

    evidence = [_to_evidence(chunk) for chunk in chunks]
    top_score = chunks[0].score if chunks else 0.0
    risk_level = decide_risk(len(evidence), top_score)

    return RagAnswerOut(
        answer=_synthesize(question, chunks),
        risk_level=risk_level,
        suggested_actions=list(SUGGESTED_ACTIONS[risk_level]),
        evidence=evidence,
        retrieval=RagRetrievalOut(
            question=question,
            top_k=top_k,
            matched=len(chunks),
            skipped_by_permission=skipped,
            degraded=rag_corpus_repository.DEGRADED,
            chunks=[_to_chunk_out(chunk) for chunk in chunks],
        ),
    )
