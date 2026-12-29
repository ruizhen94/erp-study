"""RAG 领域模型：检索范围、语料、切块、打分与风险规则。

分层位置：位于 `schemas`（跨边界契约）和 `repositories`（数据来源）之间，
只描述「检索这件事本身的规则」，三条边界：

- 不 import 任何检索 SDK（llama_index / 向量库都不出现），换实现不影响这一层；
- 不认识 HTTP：租户、角色由路由层读请求头后构造成 `RetrievalScope` 传进来；
- 全是不可变值对象 + 纯函数：同样的输入一定得到同样的输出，方便单测和复盘。

对照原 `app/api/llamaInde_Rag.py`：那里把 Document 构造、索引构建、模型调用、
证据转换、报告拼装全写在一个模块的顶层，import 一次就执行一次、跑一次就花钱。
这里同一件事被拆成「值对象（本文件）+ 检索（仓储）+ 编排（service）」。
"""

from __future__ import annotations

import re
from dataclasses import dataclass, replace
from typing import Final

from app.schemas.evidence import EvidenceSourceType
from app.schemas.rag import RiskLevel

# 权限标签前缀：与 MCP 模块的 tag 约定一致，任何一层都用同一套写法
TENANT_TAG_PREFIX: Final[str] = "tenant:"
ROLE_TAG_PREFIX: Final[str] = "role:"

# 打分权重：标题命中比正文命中更能说明「这篇就是你要的」
TITLE_WEIGHT: Final[float] = 2.0
BODY_WEIGHT: Final[float] = 1.0

# 风险阈值：Top1 得分越高，说明证据越贴题
#   ≥ 2.5 证据充分（low）｜1.0 ~ 2.5 需要人工确认（medium）｜< 1.0 证据薄弱（high）
# 阈值集中在这里，是因为它属于业务规则，不该散落在 service 的 if 里
LOW_RISK_SCORE: Final[float] = 2.5
MEDIUM_RISK_SCORE: Final[float] = 1.0

# 每个风险档位对应的建议动作：前端只负责展示，不自己拼文案
SUGGESTED_ACTIONS: Final[dict[RiskLevel, tuple[str, ...]]] = {
    "low": ("按证据执行", "执行后在变更单里回填证据 ID"),
    "medium": ("人工复核证据后再执行",),
    "high": ("补充资料后再评估",),
}


# ── 值对象 ────────────────────────────────────────────────────────


@dataclass(frozen=True, slots=True)
class RetrievalScope:
    """一次检索的可见范围。

    由路由层从请求头构造，之后在各层间只读传递。
    frozen=True：范围一旦确定就不能被下游篡改，否则「越权」会变得很难追。
    """

    tenant_id: str
    role: str

    @property
    def tenant_tag(self) -> str:
        """租户标签：拼接规则只写一次，避免各处自己拼字符串拼错。"""
        return f"{TENANT_TAG_PREFIX}{self.tenant_id}"

    @property
    def role_tag(self) -> str:
        return f"{ROLE_TAG_PREFIX}{self.role}"


@dataclass(frozen=True, slots=True)
class CorpusDoc:
    """一篇语料（相当于 LlamaIndex 的 Document）。

    原文件的 `Document(metadata={...})` 用 dict 存元数据，字段名靠记忆、
    拼错只在运行时 KeyError 才暴露；这里改成有类型的字段，拼错直接编译期（IDE）报错。
    """

    doc_id: str
    title: str
    version: str
    source_uri: str
    source_type: EvidenceSourceType
    permission_tags: tuple[str, ...]
    text: str
    chunk_size: int = 120

    def visible_to(self, scope: RetrievalScope) -> bool:
        """是否对该检索范围可见：先看租户，再看角色。

        顺序很重要：先做权限裁剪再打分，越权文档连分数都不该产生。
        原文件完全没有这一步，任何调用方都能检索到全部资料。
        """
        if scope.tenant_tag not in self.permission_tags:
            return False

        role_tags = [tag for tag in self.permission_tags if tag.startswith(ROLE_TAG_PREFIX)]
        # 没有角色标签的文档视为「本租户内公开」
        if not role_tags:
            return True
        return scope.role_tag in role_tags

    def chunks(self) -> tuple[RagChunk, ...]:
        """按句子边界切块，再按 chunk_size 装箱（相当于 LlamaIndex 的 SentenceSplitter）。

        为什么不按字符硬切：硬切会把「建议在本周内补货」切成「建议在本周内」，
        证据摘要读起来像断句错误，模型也更容易误读。
        先按标点断句、再装箱，既保证片段完整，又保证结果可复现。
        """
        pieces: list[str] = []
        buffer = ""
        for sentence in _SENTENCE.findall(self.text):
            sentence = sentence.strip()
            if not sentence:
                continue
            # 装不下就先把当前箱封口，新句子另起一箱
            if buffer and len(buffer) + len(sentence) > self.chunk_size:
                pieces.append(buffer)
                buffer = sentence
            else:
                buffer += sentence
        if buffer:
            pieces.append(buffer)
        return tuple(
            RagChunk(
                chunk_id=f"{self.doc_id}:chunk_{index:04d}",
                doc_id=self.doc_id,
                title=self.title,
                version=self.version,
                # 带上 #chunk_xxxx 才能定位到原文的哪一段，这是「可追溯」的最低要求
                source_uri=f"{self.source_uri}#chunk_{index:04d}",
                source_type=self.source_type,
                summary=_clip(piece, SUMMARY_LIMIT),
                text=piece,
                permission_tags=self.permission_tags,
            )
            for index, piece in enumerate(pieces)
            if piece
        )


@dataclass(frozen=True, slots=True)
class RagChunk:
    """一个可被引用、可被打分的片段（相当于 LlamaIndex 的 Node）。"""

    chunk_id: str
    doc_id: str
    title: str
    version: str
    source_uri: str
    source_type: EvidenceSourceType
    summary: str
    text: str
    permission_tags: tuple[str, ...]
    score: float = 0.0

    def with_score(self, score: float) -> RagChunk:
        """返回带分数的新对象，而不是就地改。

        就地改会让「同一次检索里两个片段共用状态」的 bug 极难复现。
        """
        return replace(self, score=round(score, 2))


# ── 纯函数：切词、打分、排序、判风险 ──────────────────────────────


_LATIN_TOKEN = re.compile(r"[a-z0-9][a-z0-9\-]{1,}")
# 中文没有空格：先取连续汉字串，再拆成二元组，"库存够吗" → 库存 / 存够 / 够吗
_CJK_RUN = re.compile(r"[\u4e00-\u9fa5]{2,}")
# 断句：中文标点后一切，用于切块时保持句子完整
_SENTENCE = re.compile(r"[^。！？；]+[。！？；]?")

# 摘要长度：页面上只展示前这么多字，完整原文仍可通过 source_uri 定位
SUMMARY_LIMIT: Final[int] = 80


def _clip(text: str, limit: int) -> str:
    """按整句截断摘要。

    直接 `text[:80]` 会切出「建议在本周内」这种半句，读起来像 Bug；
    宁可少给几个字，也要停在标点上。
    """
    if len(text) <= limit:
        return text
    head = text[:limit]
    cut = max((head.rfind(mark) for mark in "。！？；"), default=-1)
    return head[: cut + 1] if cut >= 0 else head.rstrip() + "…"


def extract_terms(text: str) -> tuple[str, ...]:
    """把一句话拆成可比较的关键词集合。

    这是「关键词召回」的替代品：真实项目这里换成 embedding，
    但接口形状不变——输入一句话，输出一串可比较的 token。
    """
    lowered = text.lower()
    terms = set(_LATIN_TOKEN.findall(lowered))
    for run in _CJK_RUN.findall(lowered):
        terms.update(run[index : index + 2] for index in range(len(run) - 1))
    # 排序保证遍历顺序稳定，否则同分片段的先后会随 Python 哈希种子变化
    return tuple(sorted(terms))


def score_chunk(terms: tuple[str, ...], chunk: RagChunk) -> float:
    """给一个片段打分：标题命中权重更高，正文命中累计。"""
    title = chunk.title.lower()
    body = chunk.text.lower()
    score = 0.0
    for term in terms:
        if term in title:
            score += TITLE_WEIGHT
        elif term in body:
            score += BODY_WEIGHT
    return score


def rank(question: str, chunks: tuple[RagChunk, ...], top_k: int) -> tuple[RagChunk, ...]:
    """召回 + 粗排：先算分，再按「分数降序、chunk_id 升序」取前 top_k。

    加 chunk_id 做第二排序键，是为了让同分时的顺序也确定——
    分页、diff、回归测试都依赖「同样的输入返回同样的顺序」。
    """
    terms = extract_terms(question)
    scored = (chunk.with_score(score_chunk(terms, chunk)) for chunk in chunks)
    hits = [chunk for chunk in scored if chunk.score > 0]
    hits.sort(key=lambda chunk: (-chunk.score, chunk.chunk_id))
    return tuple(hits[:top_k])


def decide_risk(evidence_count: int, top_score: float) -> RiskLevel:
    """由「命中几条 + 最好一条多贴题」决定风险。

    对应原文件第 154 行写死的 `risk_level="medium"`：
    风险应该是算出来的结论，不是作者随手填的常量。
    """
    if evidence_count == 0:
        return "high"
    if top_score >= LOW_RISK_SCORE:
        return "low"
    if top_score >= MEDIUM_RISK_SCORE:
        return "medium"
    return "high"
