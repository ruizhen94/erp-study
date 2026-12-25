"""采购领域对象。

这一层只描述"业务里有哪些概念、它们自己能判断什么"：
- 不关心 HTTP（没有状态码、没有 JSON）
- 不关心数据从哪来（不查库、不发请求）
- 不做入参校验（那是 schemas 层的事）

用 @dataclass(frozen=True)：创建后不可修改，等价 TypeScript 的 readonly interface。
"""

from dataclasses import dataclass
from decimal import Decimal

# 采购领域对象

# 库存快照
@dataclass(frozen=True, slots=True)
class Inventory:
    """库存快照。"""

    available: int
    safety_stock: int

    @property
    def below_safety(self) -> bool:
        """可用库存是否低于安全库存。
           把"低于安全库存"的判断收进对象本身，
           避免 service 里到处出现 available < safety_stock 这种裸比较。
        """

        return self.available < self.safety_stock


# 合同快照
@dataclass(frozen=True, slots=True)
class Contract:
    """合同快照。金额用 Decimal，避免 float 的精度误差。"""

    valid: bool
    unit_price: Decimal


# 预算快照
@dataclass(frozen=True, slots=True)
class Budget:
    """预算快照。"""

    available: bool
    owner: str


# 证据快照
@dataclass(frozen=True, slots=True)
class Evidence:
    """一次判断所需的全部证据，收集齐了再交给规则。"""

    material_id: str
    inventory: Inventory
    contract: Contract
    budget: Budget
    quantity: int