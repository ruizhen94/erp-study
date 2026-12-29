"""RAG 语料仓储：权限裁剪 + 关键词召回。

这一层回答「资料从哪来、能召回哪些」，对应 LlamaIndex 里的
`VectorStoreIndex` / `retriever`，但**不引入 llama_index 依赖**：

- 学习环境不需要装 SDK、不需要 API Key、不联网，`python -m app.api.llamaInde_Rag` 就能跑；
- 真实项目把 `search()` 换成「向量召回 + 关键词召回」的混合检索即可，
  上层 `rag_service` 的调用方式一行都不用改（端口 / 适配器分离）。

顺序约定：**先按 permission_tags 裁剪，再打分**。
反过来的话，越权文档会先被算出分数、再被过滤，日志和缓存里就留下了不该看到的内容。
"""

from __future__ import annotations

from app.models.rag import CorpusDoc, RagChunk, RetrievalScope, rank

# 本 Demo 没有接向量库，结果里用 degraded=true 明说，避免前端误以为是真实语义检索
DEGRADED = True


# ── 种子语料：与采购 / 证据 / 工作流模块的数据口径保持一致 ──────────

CORPUS: tuple[CorpusDoc, ...] = (
    CorpusDoc(
        doc_id="erp-inventory-MOTOR-42",
        title="MOTOR-42 库存水位",
        version="2026.05.28",
        source_uri="erp://inventory/MOTOR-42/2026-05-28",
        source_type="inventory",
        permission_tags=("tenant:hy-equipment", "role:buyer", "role:admin"),
        text=(
            "MOTOR-42 伺服电机当前可用库存 2 台，安全库存为 10 台。"
            "近 30 天日均出库 0.8 台，按当前消耗速度约 2.5 天消耗完安全库存，"
            "建议在本周内补货，补货数量参考经济批量 12 台。"
        ),
    ),
    CorpusDoc(
        doc_id="erp-contract-SUPPLIER-123",
        title="SUPPLIER-123 采购合同",
        version="v2026.04",
        source_uri="erp://contract/SUPPLIER-123/2026-04",
        source_type="contract",
        permission_tags=("tenant:hy-equipment", "role:buyer"),
        text=(
            "SUPPLIER-123 与本公司签订框架采购合同，合同编号 CT-2026-0412，"
            "有效期至 2026-12-31。MOTOR-42 合同单价 2850 USD，"
            "最小起订量 5 台，标准交期 14 天，账期为货到验收后 30 天。"
        ),
    ),
    CorpusDoc(
        doc_id="manual-HY-CNC-900",
        title="HY-CNC-900 维修手册",
        version="v2026.04",
        source_uri="erp://manual/HY-CNC-900/2026-04",
        source_type="document",
        # 维修手册对采购员和只读账号都开放，所以有两个角色标签
        permission_tags=("tenant:hy-equipment", "role:buyer", "role:viewer"),
        text=(
            "HY-CNC-900 主轴过热时，先停机 10 分钟并检查冷却循环液位，"
            "液位低于 MIN 线时补充同型号冷却液。若温度仍高于 75 摄氏度，"
            "检查风道是否被铁屑堵塞，清理后空载运行 5 分钟再复测。"
            "涉及主轴拆装的操作必须由持证维修人员执行，并先创建现场检查工单。"
        ),
    ),
    CorpusDoc(
        doc_id="erp-metric-price-diff",
        title="MOTOR-42 采购价差指标",
        version="2026.05",
        source_uri="erp://metric/motor_price_diff/2026-05",
        source_type="metric",
        permission_tags=("tenant:hy-equipment", "role:buyer"),
        text=(
            "指标 motor_price_diff 统计 MOTOR-42 近 30 天采购单价与合同单价的差值。"
            "2026 年 5 月均价 2980 USD，高于合同单价 2850 USD，价差 130 USD，"
            "涉及 3 张采购单，价差总额 1560 USD，建议核对是否走了紧急采购流程。"
        ),
    ),
    CorpusDoc(
        doc_id="erp-budget-Q3",
        title="2026 Q3 采购预算",
        version="2026.Q3",
        source_uri="erp://budget/2026-Q3",
        source_type="budget",
        # 只有 admin 能看：用来演示「同一句问题，不同角色结果不同」
        permission_tags=("tenant:hy-equipment", "role:admin"),
        text=(
            "2026 年第三季度采购预算总额 120000 USD，已使用 78000 USD，"
            "剩余 42000 USD。单笔超过 30000 USD 的采购需预算负责人二次审批。"
        ),
    ),
)


def list_docs() -> tuple[CorpusDoc, ...]:
    """全部语料（只读）。教学版的「语料清单」直接来自这里，不另写一份说明。"""
    return CORPUS


def search(
    scope: RetrievalScope,
    question: str,
    top_k: int,
) -> tuple[tuple[RagChunk, ...], int]:
    """按范围检索，返回（命中片段, 被权限裁掉的文档数）。

    第二个返回值专门给前端解释「为什么查不到」：
    0 条命中且裁掉了 2 篇，说明大概率是权限问题，不是知识库没有资料。
    """
    visible = tuple(doc for doc in CORPUS if doc.visible_to(scope))
    skipped = len(CORPUS) - len(visible)

    chunks = tuple(chunk for doc in visible for chunk in doc.chunks())
    return rank(question, chunks, top_k), skipped
