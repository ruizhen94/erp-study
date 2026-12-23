#针对采购订单的模型 定义相关字段
from dataclasses import dataclass
from decimal import Decimal



@dataclass
class PurchaseRequest:
    """采购异常请求模型"""
    material_id: str  # 物料ID
    supplier_id: str  # 供应商ID
    quantity: int  # 采购数量
    requester: str  # 采购人ID

def query_inventory(material_id: str) -> dict:
    """查询库存"""
    return {
        "material_id": material_id,
        "available": 2,
        "safety_stock": 10,
    }


def query_contract(supplier_id: str, material_id: str) -> dict:
    """查询合同"""
    return {
        "supplier_id": supplier_id,
        "material_id": material_id,
        "contract_valid": True,
        "unit_price": Decimal("2850"),
    }

def query_budget(material_id: str) -> dict:
    """查询预算"""
    return {
        "material_id": material_id,
        "budget_available": True,
        "budget_owner": "procurement_manager",
    }


def collect_evidence(request: PurchaseRequest) -> dict:
    """收集证据"""
    return {
        "inventory": query_inventory(request.material_id),
        "contract": query_contract(request.supplier_id, request.material_id),
        "budget": query_budget(request.material_id),
        "material_id": request.material_id,
    }


def call_llm(evidence: dict) -> str:
    """返回自然语言建议"""
    inventory = evidence["inventory"]
    contract = evidence["contract"]
    budget = evidence["budget"]

    if (
        inventory["available"] < inventory["safety_stock"]
        and contract["contract_valid"]
        and budget["budget_available"]
    ):
        return f"建议创建采购申请: {evidence['material_id']}补货10台，风险等级：高"
  
        

    return "暂时不建议采购，请继续观察库存"

def handle_purchase_exception(request: PurchaseRequest) -> str:
    """处理采购异常"""
    evidence = collect_evidence(request)
    answer = call_llm(evidence)
    if "建议创建采购申请" in answer:
        #这里只打印动作 不直接写erp
        print("准备调用ERP:create_purchase_request")
        print({
            "material_id": request.material_id,
            "supplier_id": request.supplier_id,
            "quantity": request.quantity,
            "requester": request.requester,
        })
        return answer

    return answer


if __name__ == "__main__":
    # 只在"直接运行这个文件"时执行；被别的模块 import 时不会跑
    request = PurchaseRequest(
        material_id="MOTOR-42",
        supplier_id="sup-acme",
        quantity=10,
        requester="user1",
    )

    print(handle_purchase_exception(request))
