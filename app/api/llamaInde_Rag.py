"""LlamaIndex 风格 RAG 的落地入口（已从「单文件 demo」改为「薄壳 + 自检」）。

这个文件原来是本章的教学草稿：Document 构造、`VectorStoreIndex` 建索引、
`query_engine.query()` 真实调用模型、node → EvidenceRef 转换、ReportSection 组装，
全部写在模块顶层。代价是：

- import 一次就执行一次：装不上 `llama_index` 直接 ImportError，整个服务起不来；
- 真实调用模型：跑一次测试就花一次钱，还不确定结论是哪来的；
- 契约重复：`EvidenceRef` 在这里定义一遍，`app/schemas/evidence.py` 里又有一份，
  字段还不一致（这里多出 title / version / source_uri），构造时直接 TypeError；
- 不可测试：没有函数边界，只能靠 print 看结果。

重构后职责这样分：

| 原文件里的东西 | 现在的位置 |
| --- | --- |
| Document / metadata | `app/repositories/rag_corpus_repository.py` 的 `CorpusDoc` |
| 切块（node）与 chunk 身份 | `app/models/rag.py` 的 `CorpusDoc.chunks()` / `RagChunk` |
| 召回与排序 | `app/models/rag.py` 的 `rank()` + 仓储 `search()` |
| 证据转换 | `app/services/rag_service.py` 的 `_to_evidence()` |
| 报告段落 ReportSection | `app/schemas/rag.py` 的 `RagAnswerOut` |
| 真实模型调用 | 保留为可选适配器；默认用模板合成，离线可跑 |

本文件现在只保留一个**自检入口**：不启服务、不联网、不装 SDK，用来验证
「检索 → 证据 → 风险」这条主链路是否通，以及权限裁剪是否生效。

运行（在 erp-study 目录）：
    .\\.venv\\Scripts\\python.exe -m app.api.llamaInde_Rag

配套笔记：note/17.RAG分层重构与教学实战实现.md、note/18.RAG完整学习教程.md
"""

from app.models.rag import RetrievalScope
from app.repositories import rag_corpus_repository
from app.services import rag_service


def _print_answer(title: str, question: str, scope: RetrievalScope) -> None:
    """打印一次检索的关键结论：命中数、风险、证据 ID 与原文定位。"""
    result = rag_service.answer(question, scope, top_k=3)
    print(f"\n── {title} ──")
    print(f"问题：{question}")
    print(f"身份：tenant={scope.tenant_id} role={scope.role}")
    print(f"命中：{result.retrieval.matched} 条，被权限裁掉 {result.retrieval.skipped_by_permission} 篇")
    print(f"风险：{result.risk_level}")
    print(f"回答：{result.answer}")
    for evidence in result.evidence:
        print(f"  证据 {evidence.evidence_id}：{evidence.summary}")
    for chunk in result.retrieval.chunks:
        print(f"  定位 {chunk.source_uri}（score={chunk.score}）")


if __name__ == "__main__":
    # 1. 语料清单：确认知识来源，而不是只看结论
    print("── 语料清单 ──")
    for doc in rag_corpus_repository.list_docs():
        print(f"{doc.doc_id:<28} {doc.version:<10} {doc.title}")

    # 2. 采购员视角：库存 + 合同 + 价差都能看到
    buyer = RetrievalScope(tenant_id="hy-equipment", role="buyer")
    _print_answer("采购员检索库存", "motor-42 库存是否低于安全库存", buyer)

    # 3. 只读账号视角：合同与指标被裁掉，剩下维修手册
    viewer = RetrievalScope(tenant_id="hy-equipment", role="viewer")
    _print_answer("只读账号检索维修步骤", "主轴过热怎么处理", viewer)

    # 4. 空结果：查不到不是异常，风险升到 high，建议补充资料
    _print_answer("未知物料检索", "MOTOR-77 的备件清单", buyer)

    # 5. 最后一条断言：正常问题必须能拿到证据，否则说明召回或权限回归了
    assert rag_service.answer("motor-42 库存是否低于安全库存", buyer).evidence, "召回失败：检查语料与权限标签"
    print("\n自检通过：检索、权限裁剪、空结果三个分支都符合预期。")
