"""RAG 教学版：固定样例 + 四步拆解 + 概念与规则。

教学版和实战版的唯一区别是「输入固定、附带讲解」，业务路径完全相同：
两者都调用 `rag_service.answer`，所以页面上的教学结论不会和实战结论分叉。

这也是原文件最大的问题所在——它把「文档 → 索引 → 查询 → 证据 → 报告」
五个阶段写成一屏 demo 代码，既当教程又当实现，装不上依赖就全跑不了。
"""

from __future__ import annotations

from app.models.rag import RetrievalScope
from app.repositories import rag_corpus_repository
from app.schemas.rag import (
    RagConcept,
    RagCorpusItem,
    RagCorpusOut,
    RagRule,
    RagStep,
    RagTeachingDemoOut,
)
from app.services import rag_service

# 固定样例：采购员问库存，命中库存 + 合同 + 价差三篇语料
QUESTION = "motor-42 库存是否低于安全库存"
SCOPE = RetrievalScope(tenant_id="hy-equipment", role="buyer")


CONCEPTS: list[RagConcept] = [
    RagConcept(
        name="Document（文档）",
        meaning="一篇完整的资料，带 doc_id、版本、来源 URI、权限标签。",
        why="没有元数据就没有「引用」，也没法做版本比对和权限控制。",
        example="erp-inventory-MOTOR-42 / erp-contract-SUPPLIER-123",
    ),
    RagConcept(
        name="Node / 切块（chunk）",
        meaning="把长文档切成可独立召回的片段，每块有自己的 chunk_id。",
        why="整篇塞进上下文既超长又噪声大；切块后才能只带真正相关的那几句。",
        example="erp-inventory-MOTOR-42:chunk_0000",
    ),
    RagConcept(
        name="召回（retrieval）",
        meaning="按问题找出候选片段：向量召回看语义相似，关键词召回看字面命中。",
        why="召回决定上限：没召回的内容，后面的模型再强也答不出来。",
        example="rank() 用关键词命中打分，真实项目换成 embedding + 混合检索",
    ),
    RagConcept(
        name="重排与 top_k",
        meaning="对候选片段再排一次序，只把最好的几条交给生成环节。",
        why="top_k 越大噪声越多，越小越容易漏；必须显式给上限并允许调整。",
        example="契约里 top_k 限制在 1~5，默认 3",
    ),
    RagConcept(
        name="引用（citation）",
        meaning="答案里每条结论都能指回 chunk_id + source_uri + 版本。",
        why="可追溯才能审计；不能追溯的答案在业务系统里等于没有答案。",
        example="EvidenceRef.evidence_id = chunk_id",
    ),
    RagConcept(
        name="权限裁剪",
        meaning="检索之前先按租户与角色过滤文档，越权文档不参与打分。",
        why="RAG 最容易泄露数据的地方就是「检索到了但不该看」，必须先裁后算。",
        example="viewer 看不到 role:buyer 的合同与指标，admin 才能看预算",
    ),
]


RULES: list[RagRule] = [
    RagRule(
        order=1,
        name="输入契约",
        question="问题长度、top_k 是否合法？",
        failure="问题少于 2 字或 top_k 越界 → 422，请求进不到业务层",
    ),
    RagRule(
        order=2,
        name="身份来源",
        question="租户和角色从哪来？",
        failure="来自请求头 X-Rag-Tenant / X-Rag-Role；缺任一项 → 422，且不给默认值",
    ),
    RagRule(
        order=3,
        name="先裁后算",
        question="越权文档会参与打分吗？",
        failure="不会：visible_to() 在召回之前过滤，被裁数量会写进响应体",
    ),
    RagRule(
        order=4,
        name="空结果",
        question="查不到资料算错误吗？",
        failure="不算：返回 200 + matched=0 + risk_level=high，前端展示「补充资料」而不是报错",
    ),
    RagRule(
        order=5,
        name="证据可追溯",
        question="答案能回到原文哪一段？",
        failure="每条证据必须带 chunk_id 与带 #chunk_xxxx 的 source_uri，缺一不可",
    ),
    RagRule(
        order=6,
        name="风险由证据算",
        question="风险等级谁决定？",
        failure="由 decide_risk(证据数, 最高分) 计算，调用方不能自报 low/medium/high",
    ),
]


def _steps(result) -> list[RagStep]:
    """把这次真实执行的关键数字填进四步说明，避免「讲解」和「结果」各说各的。"""
    top_score = result.retrieval.chunks[0].score if result.retrieval.chunks else 0.0
    return [
        RagStep(
            order=1,
            name="构造检索范围",
            action="路由层从 X-Rag-Tenant / X-Rag-Role 读身份，构造不可变的 RetrievalScope",
            result=f"tenant_id={SCOPE.tenant_id}，role={SCOPE.role}",
        ),
        RagStep(
            order=2,
            name="权限裁剪",
            action="CorpusDoc.visible_to() 按 tenant: / role: 标签过滤，越权文档不参与打分",
            result=(
                f"{len(rag_corpus_repository.list_docs())} 篇语料中裁掉 "
                f"{result.retrieval.skipped_by_permission} 篇"
            ),
        ),
        RagStep(
            order=3,
            name="切块与召回",
            action="CorpusDoc.chunks() 定长切块，rank() 关键词打分并按分数取 top_k",
            result=f"命中 {result.retrieval.matched} 条，Top1 得分 {top_score}",
        ),
        RagStep(
            order=4,
            name="证据与风险",
            action="chunk 转 EvidenceRef，decide_risk(证据数, 最高分) 判风险并给建议动作",
            result=f"risk_level={result.risk_level}，建议动作 {len(result.suggested_actions)} 条",
        ),
    ]


def corpus() -> RagCorpusOut:
    """语料清单：让页面上能看到「知识从哪来」，而不是只看到一个答案。"""
    items = [
        RagCorpusItem(
            doc_id=doc.doc_id,
            title=doc.title,
            version=doc.version,
            source_uri=doc.source_uri,
            source_type=doc.source_type,
            permission_tags=list(doc.permission_tags),
            chars=len(doc.text),
        )
        for doc in rag_corpus_repository.list_docs()
    ]
    return RagCorpusOut(total=len(items), items=items)


def demo() -> RagTeachingDemoOut:
    """教学版：固定问题真实跑一遍，再把过程拆成四步。"""
    result = rag_service.answer(QUESTION, SCOPE, top_k=3)
    return RagTeachingDemoOut(
        title="教学版：一次 RAG 检索的四步与六个概念",
        story=(
            "固定样例：采购员问「MOTOR-42 库存够不够」。系统先按租户与角色裁剪语料，"
            "再切块召回、打分排序，最后把命中片段转成可追溯的证据并判定风险。"
        ),
        question=QUESTION,
        steps=_steps(result),
        concepts=CONCEPTS,
        rules=RULES,
        answer=result,
        corpus=corpus(),
    )
