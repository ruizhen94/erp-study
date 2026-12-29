"""全站入口：主站 + LLM + MCP + RAG 挂在同一个 FastAPI 应用上。

运行（在 erp-study 目录）：
    .\\.venv\\Scripts\\python.exe -m uvicorn app.rag_app:app --reload --port 8000

为什么再写一个入口，而不是改 main.py / mcp_app.py：
- 先 import `app.mcp_app:app`，原有任务 / 采购 / 证据 / 工作流 / LLM / MCP 接口全部保留；
- 本文件只做一件事：把 `/rag` 路由挂上去；
- 撤销 RAG 功能只需删掉本文件与 app/api/rag.py、app/services/rag_*.py、
  app/models/rag.py、app/schemas/rag.py、app/repositories/rag_corpus_repository.py。

配套页面：/rag.html（RAG 教学版 + 实战版），学习站首页新增「RAG 检索」模块。
"""

from app.api.rag import router as rag_router
from app.mcp_app import app

app.include_router(rag_router)
