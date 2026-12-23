"""任务模型。"""

from dataclasses import dataclass


@dataclass
class Task:
    """一条任务。@dataclass 只是省掉 __init__，等价前端的 interface + 普通对象。"""

    id: int
    title: str
    done: bool
    created_at: str

    @classmethod
    def from_row(cls, row) -> "Task":
        """把 sqlite3.Row 转成 Task，顺便把 0/1 换成 False/True。"""
        return cls(
            id=row["id"],
            title=row["title"],
            done=bool(row["done"]),
            created_at=row["created_at"],
        )
