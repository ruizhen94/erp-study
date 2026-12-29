"""全站演示入口：主站路由 + LLM 路由 + MCP 路由挂在一起，前端所有页面共用一个后端。

运行（在 erp-study 目录）：
    .\\.venv\\Scripts\\python.exe -m uvicorn app.mcp_app:app --reload --port 8000

它与 app.main:app 的关系：
- 先导入原有应用，任务 / 采购 / 证据 / 工作流接口全部保留；
- 再追加 LLM 与 MCP 两组路由，所以不需要改动 main.py；
- 撤销 MCP 功能只需删掉本文件与 app/api/mcp.py、app/services/mcp_service.py、
  app/models/mcp.py、app/schemas/mcp.py、app/mcp_server.py。

配套页面：/mcp.html（MCP 教学版 + 实战版）、/（学习站五模块）、/llm.html。
"""

from app.api.llm import router as llm_router
from app.api.llm_examples import router as llm_examples_router
from app.api.llm_teaching import router as llm_teaching_router
from app.api.mcp import router as mcp_router
from app.main import app

for router in (llm_router, llm_teaching_router, llm_examples_router, mcp_router):
    app.include_router(router)
