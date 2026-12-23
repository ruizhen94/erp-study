"""任务路由：收请求 → 调 service → 返回结果，不写业务也不写 SQL。"""

from fastapi import APIRouter, HTTPException, status

from app.schemas.task import TaskCreate, TaskRead, TaskUpdate
from app.services import task_service

router = APIRouter(prefix="/tasks", tags=["tasks"])


@router.get("", response_model=list[TaskRead])
def list_tasks():
    return task_service.list_tasks()


@router.post("", response_model=TaskRead, status_code=status.HTTP_201_CREATED)
def create_task(payload: TaskCreate):
    return task_service.create_task(payload.title)


@router.get("/{task_id}", response_model=TaskRead)
def get_task(task_id: int):
    try:
        return task_service.get_task(task_id)
    except task_service.TaskNotFound:
        raise HTTPException(status_code=404, detail="task not found")


@router.patch("/{task_id}", response_model=TaskRead)
def update_task(task_id: int, payload: TaskUpdate):
    try:
        return task_service.update_task(task_id, payload.title, payload.done)
    except task_service.TaskNotFound:
        raise HTTPException(status_code=404, detail="task not found")


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(task_id: int):
    try:
        task_service.delete_task(task_id)
    except task_service.TaskNotFound:
        raise HTTPException(status_code=404, detail="task not found")
