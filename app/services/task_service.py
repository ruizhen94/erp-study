"""任务业务层：校验和规则在这里，仓储层只认 SQL，路由层只管 HTTP。"""

from app.models.task import Task
from app.repositories import task_repository


class TaskNotFound(Exception):
    """任务不存在，由路由层翻译成 404。"""

    def __init__(self, task_id: int):
        super().__init__(f"task {task_id} not found")
        self.task_id = task_id


def list_tasks() -> list[Task]:
    return task_repository.list_tasks()


def get_task(task_id: int) -> Task:
    task = task_repository.get_task(task_id)
    if task is None:
        raise TaskNotFound(task_id)
    return task


def create_task(title: str) -> Task:
    title = title.strip()
    if not title:
        raise ValueError("title 不能为空")
    return task_repository.create_task(title)


def update_task(task_id: int, title: str | None, done: bool | None) -> Task:
    clean_title = title.strip() if title is not None else None
    if clean_title == "":
        raise ValueError("title 不能为空")
    task = task_repository.update_task(task_id, clean_title, done)
    if task is None:
        raise TaskNotFound(task_id)
    return task


def delete_task(task_id: int) -> None:
    if not task_repository.delete_task(task_id):
        raise TaskNotFound(task_id)
