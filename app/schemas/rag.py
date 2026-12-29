"""RAG 检索的跨边界契约。

这一层只回答「数据长什么样」，与 MCP / LLM 两个模块保持同一套约定：

- 固定取值一律用 `Literal`，前端 TypeScript 直接拿到字面量联合类型，不需要映射层；
- 入参 `extra="forbid"`：调用方不能偷偷多传 `tenant_id` 之类的字段改变行为；
- 证据复用 `app/schemas/evidence.EvidenceRef`，不另造同名模型——
  「能写进变更单的证据」和「RAG 返回的引用」必须是同一个结构，否则下游接不上；
- 检索过程本身也返回（`RagRetrievalOut`）：命中几条、被权限裁掉几条、是否降级，
  这些是排查「为什么答不出来」的依据，不该只留在日志里。
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.evidence import EvidenceRef

# ── 词汇表 ────────────────────────────────────────────────────────

# 角色决定能检索到哪些语料，不是界面上的装饰
RagRole = Literal["viewer", "buyer", "admin"]

# 风险等级与 LLM 模块、变更单模块保持同一组取值
RiskLevel = Literal["low", "medium", "high"]


# ── 入参 ──────────────────────────────────────────────────────────


class RagQuestionIn(BaseModel):
    """一次检索提问。

    这里没有 tenant_id / role：身份来自请求头（见 app/api/rag.py）。
    身份放进业务入参，等于让调用方自己声明能看什么，权限就形同虚设。
    """

    model_config = ConfigDict(extra="forbid")

    question: str = Field(min_length=2, max_length=200, description="自然语言问题")
    # 上限 5：召回越多，合成答案时越容易被无关片段带偏，也越难人工核对
    top_k: int = Field(default=3, ge=1, le=5, description="最多返回几条证据")


# ── 出参：检索过程 ────────────────────────────────────────────────


class RagChunkOut(BaseModel):
    """一条命中的语料片段（切块）。

    `chunk_id` 是稳定标识：同一条证据在页面上、日志里、变更单里都用它引用，
    所以不要用数组下标代替。
    """

    chunk_id: str = Field(min_length=1)
    doc_id: str = Field(min_length=1)
    title: str = Field(min_length=1)
    version: str = Field(min_length=1)
    source_uri: str = Field(min_length=1, description="带 #chunk_xxxx 的原文定位")
    summary: str = Field(min_length=1, description="按整句截断到 80 字的摘要")
    score: float = Field(ge=0, description="关键词命中得分，仅供排查，不是概率")


class RagRetrievalOut(BaseModel):
    """检索过程回执：回答不出来时，先看这里的三个数。"""

    question: str
    top_k: int
    matched: int = Field(ge=0, description="命中的片段数")
    skipped_by_permission: int = Field(ge=0, description="因租户/角色被裁掉的文档数")
    degraded: bool = Field(description="true 表示没接真实向量库，用的是本地关键词召回")
    chunks: list[RagChunkOut]


class RagAnswerOut(BaseModel):
    """一次问答的完整结果：结论 + 证据 + 过程。"""

    answer: str
    risk_level: RiskLevel
    suggested_actions: list[str]
    evidence: list[EvidenceRef]
    retrieval: RagRetrievalOut


# ── 出参：语料清单 ────────────────────────────────────────────────


class RagCorpusItem(BaseModel):
    """语料元数据：不含正文，用来在页面上说明「知识从哪来」。"""

    doc_id: str
    title: str
    version: str
    source_uri: str
    source_type: str
    permission_tags: list[str]
    chars: int


class RagCorpusOut(BaseModel):
    total: int
    items: list[RagCorpusItem]


# ── 出参：教学版 ──────────────────────────────────────────────────


class RagStep(BaseModel):
    """教学版的四步拆解：每一步都对应一个真实函数。"""

    order: int
    name: str
    action: str
    result: str


class RagConcept(BaseModel):
    """RAG 的核心概念：含义、为什么需要、在本项目里的例子。"""

    name: str
    meaning: str
    why: str
    example: str


class RagRule(BaseModel):
    """服务端规则：按执行顺序，说明不满足时会发生什么。"""

    order: int
    name: str
    question: str
    failure: str


class RagTeachingDemoOut(BaseModel):
    """教学版出参。

    `answer` 不是硬编码文案，而是用固定问题真实跑一遍 `rag_service.answer` 的结果，
    否则「教学版的结论」和「实战版的结论」迟早会对不上。
    """

    title: str
    story: str
    question: str
    steps: list[RagStep]
    concepts: list[RagConcept]
    rules: list[RagRule]
    answer: RagAnswerOut
    corpus: RagCorpusOut
