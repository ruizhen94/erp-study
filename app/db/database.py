"""数据库连接层：只管"连上 SQLite"和"建表"，不写业务 SQL。

用标准库 sqlite3，所以 requirements.txt 里不需要额外装数据库驱动。
"""

import sqlite3
from contextlib import contextmanager

from app.core.config import settings

CREATE_TASKS_SQL = """
CREATE TABLE IF NOT EXISTS tasks (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    title      TEXT    NOT NULL,
    done       INTEGER NOT NULL DEFAULT 0,
    created_at TEXT    NOT NULL
)
"""


@contextmanager
def get_conn():
    """借出一个连接，用完自动提交并关闭。

    等价于前端 try/finally 里手动释放资源：yield 之后的代码保证一定执行。
    """
    conn = sqlite3.connect(settings.DB_PATH)
    conn.row_factory = sqlite3.Row  # 查询结果可以按列名取值：row["title"]
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db():
    """应用启动时调用：表不存在就建，已存在则什么都不做。"""
    with get_conn() as conn:
        conn.execute(CREATE_TASKS_SQL)
