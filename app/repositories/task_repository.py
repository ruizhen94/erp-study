"""任务仓储：所有 SQL 都在这一层，换数据库只需要改这里。"""

from datetime import datetime, timezone

from app.db.database import get_conn
from app.models.task import Task


def list_tasks() -> list[Task]:
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM tasks ORDER BY id").fetchall()
    return [Task.from_row(row) for row in rows]


def get_task(task_id: int) -> Task | None:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
    return Task.from_row(row) if row else None


def create_task(title: str) -> Task:
    created_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with get_conn() as conn:
        cur = conn.execute(
            "INSERT INTO tasks (title, done, created_at) VALUES (?, 0, ?)",
            (title, created_at),
        )
        new_id = cur.lastrowid
    return Task(id=new_id, title=title, done=False, created_at=created_at)


def update_task(task_id: int, title: str | None, done: bool | None) -> Task | None:
    current = get_task(task_id)
    if current is None:
        return None
    new_title = title if title is not None else current.title
    new_done = done if done is not None else current.done
    with get_conn() as conn:
        conn.execute(
            "UPDATE tasks SET title = ?, done = ? WHERE id = ?",
            (new_title, 1 if new_done else 0, task_id),
        )
    return get_task(task_id)


def delete_task(task_id: int) -> bool:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM tasks WHERE id = ?", (task_id,))
    return cur.rowcount > 0
