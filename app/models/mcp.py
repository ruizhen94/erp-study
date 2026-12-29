"""MCP 合同服务：单文件分层的教学稿，不依赖任何 MCP SDK。

分层顺序：
    1. 协议常量与领域契约：JSON-RPC 错误码、调用上下文、工具/资源/提示词的描述对象
    2. 工具实现：纯函数，只读合同库，不认识 HTTP、stdio 或 FastMCP
    3. 能力注册表：工具名 → 鉴权 → 参数校验 → 执行，异常统一映射成 JSON-RPC 错误码
    4. 组装：build_registry() 把工具、资源、提示词装成一个可列举、可调用的对象
    5. 入口：__main__ 打印清单并跑一次真实调用（不启动服务，不阻塞终端）

为什么把 SDK 隔离在外：MCP 只是「能力怎么被调用」的协议，业务规则不该依赖某个 SDK 的版本。
传输层在 app/mcp_server.py（真实 stdio 服务）与 app/api/mcp.py（浏览器调试口），
两者共用同一份注册表——换 SDK 或加传输方式，业务层一行都不用改。

直接运行：
    .\\.venv\\Scripts\\python.exe -m app.models.mcp

配套笔记：note/14.MCP分层重构与教学实战实现.md、note/15.MCP完整学习教程.md。
"""

from dataclasses import dataclass
from typing import Any, Callable, Final

from pydantic import BaseModel, ValidationError

from app.repositories.contract_repository import contract_db
from app.schemas.evidence import EvidenceRef
from app.schemas.mcp import (
    ContractQuery,
    ContractStatusResult,
    ContractToolResult,
    McpRole,
    McpToolName,
)

# =============================================================================
# 1. 协议常量与领域契约：只描述协议词汇与业务数据，不出现 SDK、HTTP 或环境变量
# =============================================================================

# 以下三项会在握手（initialize）时声明给客户端：版本不一致或名字对不上，客户端会直接断开
MCP_PROTOCOL_VERSION: Final[str] = "2025-06-18"
SERVER_NAME: Final[str] = "erp-contract-mcp"
SERVER_VERSION: Final[str] = "1.0.0"

# JSON-RPC 2.0 标准错误码；-32000 ~ -32099 是 MCP 自定义区
# 不用 IntEnum：错误码要原样出现在 JSON 报文里，用 int 常量最直观，也方便和前端对照
PARSE_ERROR: Final[int] = -32700
INVALID_REQUEST: Final[int] = -32600
METHOD_NOT_FOUND: Final[int] = -32601  # 工具/方法不存在，重试没有意义
INVALID_PARAMS: Final[int] = -32602  # 参数没通过契约校验，附带字段级错误
INTERNAL_ERROR: Final[int] = -32603  # 服务端未预期异常，只记审计不回传堆栈
RESOURCE_NOT_FOUND: Final[int] = -32002  # 资源 URI 不存在
FORBIDDEN: Final[int] = -32001  # 角色越权，本项目自定义


class McpToolError(Exception):
    """协议级失败：一定带 JSON-RPC 错误码，由传输层原样交给客户端。

    业务结论（例如合同查不到）不要用这个异常，它属于正常返回。
    """

    def __init__(self, code: int, message: str, data: dict[str, Any] | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.data = data


@dataclass(frozen=True, slots=True)
class ToolContext:
    """一次调用的身份上下文。

    tenant_id / role 由传输层决定：HTTP 调试口从请求头取，stdio 服务从进程环境取。
    工具入参里没有这两个字段，所以调用方无法自报权限。
    """

    tenant_id: str
    role: McpRole
    request_id: str

    @property
    def tenant_tag(self) -> str:
        """权限标签由服务端派生，下游系统据此做租户级过滤。"""
        return f"tenant:{self.tenant_id}"


# =============================================================================
# 2. 工具实现：纯函数。同样的合同数据永远得到同样的结果，单测不用起服务
# =============================================================================


def _merge_tags(*groups: list[str]) -> list[str]:
    """合并权限标签并去重，保持首次出现的顺序。"""
    merged: list[str] = []
    for group in groups:
        for tag in group:
            if tag and tag not in merged:
                merged.append(tag)
    return merged


def lookup_contract(query: ContractQuery, context: ToolContext) -> ContractToolResult:
    """查合同：查不到时返回 status=not_found 的占位结果，而不是抛异常。"""
    row = contract_db.find(supplier_id=query.supplier_id, material_id=query.material_id)

    if row is None:
        # 字段仍然填齐（unit_price=None）：下游不用为「查不到」单独写判空分支
        return ContractToolResult(
            contract_id="",
            supplier_id=query.supplier_id,
            material_id=query.material_id,
            status="not_found",
            unit_price=None,
            version="",
            source_uri="",
            permission_tags=[context.tenant_tag],
            summary="没有查到有效合同，采购前需要人工确认",
        )

    # 数据库里的 status 是自由文本，只有枚举内的值才可信，其余按 not_found 处理
    status = row["status"] if row["status"] in ("active", "expired") else "not_found"

    return ContractToolResult(
        contract_id=row["contract_id"],
        supplier_id=row["supplier_id"],
        material_id=row["material_id"],
        status=status,
        unit_price=row["unit_price"],
        currency=row["currency"],
        version=row["version"],
        source_uri=row["source_uri"],
        # 租户标签由服务端注入，数据库里的角色标签原样保留
        permission_tags=_merge_tags([context.tenant_tag], row["permission_tags"]),
        summary=row["summary"],
    )


def _handle_lookup(query: ContractQuery, context: ToolContext) -> dict[str, Any]:
    """工具入口：返回可直接序列化的 JSON，金额走 Decimal → 字符串。"""
    # mode="json" 是这里的关键：Decimal 变成 "2850" 而不是 2850.0，避免浮点误差
    return lookup_contract(query, context).model_dump(mode="json")


def _handle_status(query: ContractQuery, context: ToolContext) -> dict[str, Any]:
    """轻量工具：只暴露状态，价格字段不出现在输出契约里。"""
    result = lookup_contract(query, context)
    # 只挑四个字段返回：viewer 因此拿不到价格，权限差异由「输出契约」保证
    return ContractStatusResult(
        supplier_id=result.supplier_id,
        material_id=result.material_id,
        status=result.status,
        version=result.version,
        summary=result.summary,
    ).model_dump(mode="json")


def _handle_evidence(query: ContractQuery, context: ToolContext) -> dict[str, Any]:
    """把合同结果转成 EvidenceRef：输出必须落在已有证据契约内，不能另造字段。"""
    result = lookup_contract(query, context)
    return EvidenceRef(
        # evidence_id 由业务键拼出：同样的查询永远得到同一个 ID，下游可据此做幂等
        evidence_id=f"ev_contract_{result.supplier_id}_{result.material_id}".lower(),
        source_system="ContractHub",
        source_type="contract",
        summary=f"合同 {result.contract_id or '(未找到)'} 状态 {result.status}：{result.summary}",
        # 标签直接复用查询结果：租户标签已在 lookup_contract 里由服务端注入
        permission_tags=result.permission_tags,
    ).model_dump(mode="json")


def contract_schema_text() -> str:
    """资源 readers：只读上下文，客户端按 URI 读取，不占用工具调用。"""
    return (
        "contract 字段说明（contract://schema）\n"
        "contract_id   合同编号，如 CON-2026-ACME-MOTOR42\n"
        "supplier_id   供应商编码\n"
        "material_id   物料编码\n"
        "status        active / expired / not_found\n"
        "unit_price    合同单价，字符串序列化，币种见 currency\n"
        "version       合同版本，写回 ERP 时用于乐观锁\n"
        "permission_tags  权限标签，至少包含 tenant:<租户>"
    )


def contract_policy_text() -> str:
    """资源 readers：权限策略说明，避免把规则散落在代码注释里。"""
    return (
        "合同工具权限策略（contract://policy/permission）\n"
        "viewer  只能调用 contract_status，看不到价格\n"
        "buyer   可调用三个工具，用于采购判断与证据生成\n"
        "admin   与 buyer 相同，另可读取审计日志\n"
        "任何角色的输出都带 tenant:<租户> 标签，跨租户读取视为越权（-32001）"
    )


def summarize_contract_prompt(contract_summary: str) -> str:
    """提示词模板：由用户显式触发，服务端只负责渲染，不代替模型做判断。"""
    return (
        "请用三句话说明这份合同对采购任务的影响：\n"
        "1. 合同状态是否允许继续下单；\n"
        "2. 单价与币种；\n"
        "3. 需要人工确认的点。\n"
        f"合同摘要：{contract_summary}"
    )


# =============================================================================
# 3. 能力注册表：把「能做什么」和「谁可以调用」集中到一处
# =============================================================================

Handler = Callable[[ContractQuery, ToolContext], dict[str, Any]]


@dataclass(frozen=True, slots=True)
class ToolSpec:
    """一个工具的完整描述：协议元数据 + 契约 + 权限 + 实现。"""

    name: McpToolName            # 协议里的工具名，必须满足 ^[a-zA-Z0-9_-]{1,64}$
    title: str                   # 给人看的中文名，不参与模型选择
    description: str             # 给模型看：什么场景该调用它
    input_model: type[BaseModel]  # 入参契约，同时用于生成 input_schema
    output_model: type[BaseModel]  # 出参契约，同时用于生成 output_schema
    allowed_roles: frozenset[str]  # 权限矩阵：不在集合里的角色既看不到也调不到
    handler: Handler             # 真正的实现，纯函数，不碰传输层
    read_only: bool = True       # 只读工具才允许客户端在自动模式下批量调用


@dataclass(frozen=True, slots=True)
class ResourceSpec:
    """只读上下文：按 URI 读取，不占工具调用，也不产生副作用。"""

    uri: str            # 唯一标识，建议 scheme://path，例如 contract://schema
    name: str           # 资源名，展示用
    description: str    # 什么时候该读它
    mime_type: str      # text/plain 或 application/json，客户端据此选择渲染方式
    reader: Callable[[], str]  # 读取实现：必须无参、无副作用，便于缓存


@dataclass(frozen=True, slots=True)
class PromptSpec:
    """提示词模板：只负责渲染，真正调用模型的是客户端。"""

    name: str                    # 模板名，同一服务内唯一
    description: str             # 这个模板适合什么场景
    arguments: tuple[str, ...]    # 参数名清单，调用时多传少传都视为契约过期
    renderer: Callable[..., str]  # 渲染函数，关键字参数名必须与 arguments 一致


@dataclass(frozen=True, slots=True)
class McpRegistry:
    """不可变的注册表：启动时组装一次，运行期只读。

    所有调用都经过这里，所以鉴权、参数校验、错误码映射只有一份实现，
    stdio 服务和 HTTP 调试口不会各自演化出不同的行为。
    """

    tools: tuple[ToolSpec, ...]
    resources: tuple[ResourceSpec, ...]
    prompts: tuple[PromptSpec, ...]

    def find_tool(self, name: str) -> ToolSpec | None:
        # 工具只有个位数，线性查找足够；上百个再换字典索引，现在没必要提前优化
        return next((spec for spec in self.tools if spec.name == name), None)

    def find_resource(self, uri: str) -> ResourceSpec | None:
        return next((spec for spec in self.resources if spec.uri == uri), None)

    def find_prompt(self, name: str) -> PromptSpec | None:
        return next((spec for spec in self.prompts if spec.name == name), None)

    def visible_tools(self, role: str) -> tuple[ToolSpec, ...]:
        """能力清单按角色过滤：无权的工具不出现，而不是出现了再报错。"""
        return tuple(spec for spec in self.tools if role in spec.allowed_roles)

    def call_tool(self, name: str, arguments: dict[str, Any], context: ToolContext) -> dict[str, Any]:
        """工具调用的唯一入口：未知工具、越权、参数不合法都在这里拦下。"""
        # ① 工具是否存在：名字写错属于协议错误，不该走到业务层
        spec = self.find_tool(name)
        if spec is None:
            raise McpToolError(METHOD_NOT_FOUND, f"没有名为 {name} 的工具", {"tool": name})

        # ② 角色是否有权：必须在参数校验之前，避免用参数报错反推契约细节
        if context.role not in spec.allowed_roles:
            raise McpToolError(
                FORBIDDEN,
                f"角色 {context.role} 无权调用 {name}",
                {"tool": name, "required_roles": sorted(spec.allowed_roles)},
            )

        # ③ 参数是否合法：合约由 Pydantic 兜底，extra="forbid" 会挡住多余字段
        try:
            query = spec.input_model.model_validate(arguments)
        except ValidationError as exc:
            raise McpToolError(
                INVALID_PARAMS,
                f"{name} 参数不合法",
                {"errors": _format_errors(exc)},
            ) from exc

        # ④ 执行：到这一步参数类型已被保证，handler 里不再做重复校验
        return spec.handler(query, context)


def _format_errors(exc: ValidationError) -> list[dict[str, str]]:
    """把 Pydantic 的校验错误压成前端可读的列表，不回传整段异常文本。"""
    return [
        {"loc": ".".join(str(part) for part in error["loc"]), "msg": error["msg"]}
        for error in exc.errors()
    ]


# =============================================================================
# 4. 组装：注册表就是「这个服务对外承诺的全部能力」
# =============================================================================

ALL_ROLES: Final[frozenset[str]] = frozenset({"viewer", "buyer", "admin"})
WRITER_ROLES: Final[frozenset[str]] = frozenset({"buyer", "admin"})


def build_registry() -> McpRegistry:
    """创建注册表；纯内存操作，不连库、不读环境变量，可反复调用。"""
    return McpRegistry(
        # 三个工具共用同一个输入契约 ContractQuery，权限差异只体现在 allowed_roles
        tools=(
            ToolSpec(
                name="contract_lookup",
                title="查询合同",
                description="按供应商 + 物料查询合同全文，包含单价、版本与权限标签",
                input_model=ContractQuery,
                output_model=ContractToolResult,
                allowed_roles=WRITER_ROLES,
                handler=_handle_lookup,
            ),
            ToolSpec(
                name="contract_evidence",
                title="生成合同证据",
                description="把合同结果转成 EvidenceRef，供变更单审批引用",
                input_model=ContractQuery,
                output_model=EvidenceRef,
                allowed_roles=WRITER_ROLES,
                handler=_handle_evidence,
            ),
            ToolSpec(
                name="contract_status",
                title="查询合同状态",
                description="只返回合同状态与版本，不暴露价格，最小权限工具",
                input_model=ContractQuery,
                output_model=ContractStatusResult,
                allowed_roles=ALL_ROLES,
                handler=_handle_status,
            ),
        ),
        resources=(
            ResourceSpec(
                uri="contract://schema",
                name="合同字段说明",
                description="合同对象每个字段的含义与取值",
                mime_type="text/plain",
                reader=contract_schema_text,
            ),
            ResourceSpec(
                uri="contract://policy/permission",
                name="合同权限策略",
                description="各角色可调用的工具与标签规则",
                mime_type="text/plain",
                reader=contract_policy_text,
            ),
        ),
        prompts=(
            PromptSpec(
                name="summarize_contract",
                description="让模型用三句话解释合同对采购任务的影响",
                arguments=("contract_summary",),
                renderer=summarize_contract_prompt,
            ),
        ),
    )


# =============================================================================
# 5. 入口：只做演示与自检，不启动服务（stdio 服务见 app/mcp_server.py）
# =============================================================================

if __name__ == "__main__":
    # 这里刻意不调用 mcp.run()：装上真 SDK 后那会阻塞在 stdio 循环，
    # 学习时看不到任何输出。真实服务在 app/mcp_server.py。
    from app.repositories.contract_repository import connection_status

    print(f"数据库连接：{connection_status()}")

    registry = build_registry()
    print(f"{SERVER_NAME} v{SERVER_VERSION}（MCP {MCP_PROTOCOL_VERSION}）")
    print(f"工具 {len(registry.tools)} 个、资源 {len(registry.resources)} 个、提示词 {len(registry.prompts)} 个")

    for spec in registry.tools:
        roles = "/".join(sorted(spec.allowed_roles))
        print(f"  tool     {spec.name:<18} 角色 {roles:<18} 只读 {spec.read_only}")
    for spec in registry.resources:
        print(f"  resource {spec.uri}")
    for spec in registry.prompts:
        print(f"  prompt   {spec.name}{spec.arguments}")

    context = ToolContext(tenant_id="tenant-demo", role="buyer", request_id="req-demo-001")
    arguments = {"supplier_id": "SUPPLIER-123", "material_id": "MOTOR-42"}

    print("\n[1] 正常调用 contract_lookup")
    print(registry.call_tool("contract_lookup", arguments, context))

    print("\n[2] viewer 调 contract_evidence：越权")
    viewer = ToolContext(tenant_id="tenant-demo", role="viewer", request_id="req-demo-002")
    try:
        registry.call_tool("contract_evidence", arguments, viewer)
    except McpToolError as exc:
        print(f"  code={exc.code} message={exc.message}")

    print("\n[3] 参数不合法：越权之前先过契约")
    try:
        registry.call_tool("contract_lookup", {"supplier_id": ""}, context)
    except McpToolError as exc:
        print(f"  code={exc.code} message={exc.message} data={exc.data}")

    print("\n[4] 不存在的合同：业务结论，不是异常")
    print(
        registry.call_tool(
            "contract_status",
            {"supplier_id": "SUPPLIER-999", "material_id": "MOTOR-99"},
            context,
        )
    )

    print("\n[5] 渲染提示词")
    print(registry.find_prompt("summarize_contract").renderer("合同有效，单价 2850 CNY"))
