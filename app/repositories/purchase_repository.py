"""采购相关的外部数据访问层。

本 Demo 用固定数据模拟"库存系统 / 合同系统 / 预算系统"。
真实项目里这一层换成 HTTP 调用、数据库查询或消息队列，
上层 service 的代码完全不用改——这就是分层的价值。
"""

from decimal import Decimal
from itertools import count

from app.models.purchase import Budget, Contract, Inventory

# 单号自增序列。模块级状态：进程重启后回到 PR-0001（与需求"不持久化"一致）
_order_seq = count(1)


def get_inventory(material_id: str) -> Inventory:
    return Inventory(available=3, safety_stock=10)


def get_contract(supplier_id: str, material_id: str) -> Contract:
    return Contract(valid=True, unit_price=Decimal("2850"))


def get_budget(material_id: str) -> Budget:
    return Budget(available=True, owner="procurement_manager")


def next_purchase_no() -> str:
    """占用下一个采购单号。

    单号的生成规则属于"基础设施"职责：真实项目是数据库序列或外部系统，
    所以放在仓储层，而不是写在业务判断里。
    """
    return f"PR-{next(_order_seq):04d}"
