"""LLM 摘要独立入口：不修改 app/main.py，也能把新接口挂到同一套服务里。

运行（在 erp-study 目录）：
    .\\.venv\\Scripts\\python.exe -m uvicorn app.llm_app:app --reload --port 8000

它与 `app.main:app` 的关系：
- 先导入原有应用，原有接口全部保留；
- 再追加 `/llm` 路由，所以不需要改动 main.py；
- 撤销本功能只需删掉这个入口文件与它引用的新模块。

配套独立页面：web/llm.html（Vite 开发服务器下访问 /llm.html）。
"""

from app.api.llm import router as llm_router
from app.api.llm_examples import router as llm_examples_router
from app.api.llm_teaching import router as llm_teaching_router
from app.main import app

app.include_router(llm_router)
app.include_router(llm_teaching_router)
app.include_router(llm_examples_router)
