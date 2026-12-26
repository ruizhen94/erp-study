"""应用入口：把各层拼起来，uvicorn 找的就是这里的 app 变量。

运行：
    uvicorn app.main:app --reload
    python -m app.main
"""

from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.api.evidence import router as evidence_router
from app.api.purchases import router as purchases_router
from app.api.tasks import router as tasks_router
from app.api.workflows import router as workflows_router
from app.db.database import init_db


@asynccontextmanager
async def lifespan(app: FastAPI):
    # 启动时建表：表已存在不会重复建，目录下会生成 tasks.db
    init_db()
    yield


app = FastAPI(
    title="erp",
    version="0.1.0",
    description="任务管理演示接口：分层结构 api → services → repositories → db。",
    lifespan=lifespan,
)
app.include_router(tasks_router)
app.include_router(purchases_router)
app.include_router(evidence_router)
app.include_router(workflows_router)


@app.get("/health", tags=["meta"])
def health():
    return {"status": "ok"}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app.main:app", host="127.0.0.1", port=8000, reload=True)
