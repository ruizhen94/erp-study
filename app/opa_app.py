"""全站入口：主站 + LLM + MCP + RAG + OPA 挂在同一个 FastAPI 应用上。

运行（在 erp-study 目录）：
    .\\.venv\\Scripts\\python.exe -m uvicorn app.opa_app:app --reload --port 8000

为什么再写一个入口，而不是改 main.py / mcp_app.py / rag_app.py：
- 先 import `app.mcp_app:app`，原有任务 / 采购 / 证据 / 工作流 / LLM / MCP 接口全部保留；
- 再挂 `/rag` 与 `/opa` 两组路由，一个进程跑全站，前端所有页面共用；
- 撤销 OPA 功能只需删掉本文件与 app/api/opa.py、app/services/opa_*.py、
  app/models/opa.py、app/schemas/opa.py、app/repositories/opa_*.py。

配套页面：/opa.html（OPA 教学版 + 实战版）、/rag.html、/mcp.html、/llm.html，
学习站首页新增「OPA 策略」第 7 个模块。
"""

from app.api.opa import router as opa_router
from app.api.rag import router as rag_router
from app.mcp_app import app

app.include_router(rag_router)
app.include_router(opa_router)
