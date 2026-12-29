"""合同数据库访问层：直接读写 SQLite 的 contracts 表。

和 purchase_repository 里的固定假数据不同，这里真实落库：
第一次访问时建表并写入一条种子数据，之后都从数据库查询。
表就建在 app.db.database 用的同一个库里（tasks.db）。

连接策略：每次查询前先探活，不通就自动初始化（建目录、建表、写种子），
初始化后仍不通才抛错——避免"库文件被删 / 表被清空"后整个服务挂掉。
"""

import sqlite3
from decimal import Decimal
from pathlib import Path

from app.core.config import settings
from app.db.database import get_conn

CREATE_CONTRACTS_SQL = """
CREATE TABLE IF NOT EXISTS contracts (
    contract_id     TEXT PRIMARY KEY,
    supplier_id     TEXT NOT NULL,
    material_id     TEXT NOT NULL,
    status          TEXT NOT NULL,
    unit_price      TEXT NOT NULL,
    currency        TEXT NOT NULL,
    version         TEXT NOT NULL,
    source_uri      TEXT NOT NULL,
    permission_tags TEXT NOT NULL,
    summary         TEXT NOT NULL,
    UNIQUE (supplier_id, material_id)
)
"""

SEED_SQL = """
INSERT OR IGNORE INTO contracts (
    contract_id, supplier_id, material_id, status, unit_price,
    currency, version, source_uri, permission_tags, summary
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
"""

SEED_ROW = (
    "CON-2026-ACME-MOTOR42",
    "SUPPLIER-123",
    "MOTOR-42",
    "active",
    "2850",
    "CNY",
    "V3",
    "contract/SUPPLIER-123/MOTOR-42/V3",
    "tenant:hy-equipment,role:buyer",
    "供应商可供应该物料，单价 2850 元/个。",
)


def check_connection() -> bool:
    """探活：能读到 contracts 表就说明连接可用（库文件不存在时 sqlite 会建空库，但没有表）。"""
    try:
        with get_conn() as conn:
            conn.execute("SELECT 1 FROM contracts LIMIT 1").fetchone()
        return True
    except (sqlite3.Error, OSError):
        return False


def _init_schema() -> None:
    """初始化：建目录 + 建表 + 写种子数据，全部幂等。"""
    Path(settings.DB_PATH).parent.mkdir(parents=True, exist_ok=True)
    with get_conn() as conn:
        conn.execute(CREATE_CONTRACTS_SQL)
        conn.execute(SEED_SQL, SEED_ROW)


def connect_database() -> None:
    """判断连接是否可用；不可用就先初始化再重试，仍失败时抛出带路径的错误。"""
    if check_connection():
        return

    _init_schema()
    if not check_connection():
        raise RuntimeError(f"数据库连接失败：{settings.DB_PATH}")


def connection_status() -> str:
    """返回一句可读的连接状态，供演示脚本打印。"""
    try:
        connect_database()
    except RuntimeError as exc:
        return f"失败（{exc}）"
    return f"正常（{settings.DB_PATH}）"


def find_contract(supplier_id: str, material_id: str) -> dict | None:
    """按供应商 + 物料查合同；查不到返回 None。"""
    connect_database()
    with get_conn() as conn:
        row = conn.execute(
            "SELECT * FROM contracts WHERE supplier_id = ? AND material_id = ?",
            (supplier_id, material_id),
        ).fetchone()

    if row is None:
        return None

    return {
        "contract_id": row["contract_id"],
        "supplier_id": row["supplier_id"],
        "material_id": row["material_id"],
        "status": row["status"],
        "unit_price": Decimal(row["unit_price"]),
        "currency": row["currency"],
        "version": row["version"],
        "source_uri": row["source_uri"],
        "permission_tags": row["permission_tags"].split(","),
        "summary": row["summary"],
    }


class ContractDB:
    """把仓储包成对象，让 `contract_db.find(...)` 这种写法成立。"""

    def find(self, supplier_id: str, material_id: str) -> dict | None:
        return find_contract(supplier_id, material_id)


contract_db = ContractDB()
