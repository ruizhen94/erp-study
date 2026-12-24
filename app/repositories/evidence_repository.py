"""业务变更单的存取层。

Demo 用内存字典模拟数据库；真实项目换成 SQL / KV / 外部单号服务。
这一层只做“存、取、发号”，不含任何业务判断。
"""

from datetime import date
from itertools import count

from app.schemas.evidence import BusinessPatch

_patches: dict[str, BusinessPatch] = {}
_sequence = count(1)


def next_patch_id() -> str:
    """变更单号：日期 + 当日序号。

    发号属于基础设施职责，不放业务层；真实项目用数据库序列或单号服务。
    模块级 count 是进程内状态，重启回到 0001——正好对上 Demo 不持久化的口径。
    """
    return f"patch-{date.today():%Y%m%d}-{next(_sequence):04d}"


def save(patch: BusinessPatch) -> BusinessPatch:
    _patches[patch.patch_id] = patch
    return patch


def get(patch_id: str) -> BusinessPatch | None:
    return _patches.get(patch_id)


def list_all() -> list[BusinessPatch]:
    return list(_patches.values())
