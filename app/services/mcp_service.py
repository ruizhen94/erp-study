"""MCP 服务层：教学版讲解包、能力清单、工具调用编排。

和 llm_summary_service 一样，这里只做编排：
- 调注册表（models 层）完成鉴权、参数校验、执行；
- 把协议错误翻译成调用信封（ok=false + error.code），不让异常穿透到 HTTP 层；
- 每次调用写一条审计记录，供前端和排障使用。

不做的事：不 import FastAPI，不读请求头——身份由路由层传进来。
"""

import time
from collections import deque
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from app.models.mcp import (
    FORBIDDEN,
    INTERNAL_ERROR,
    INVALID_PARAMS,
    MCP_PROTOCOL_VERSION,
    METHOD_NOT_FOUND,
    SERVER_NAME,
    SERVER_VERSION,
    McpRegistry,
    McpToolError,
    ToolContext,
    ToolSpec,
    build_registry,
)
from app.schemas.mcp import (
    ContractQuery,
    McpAuditEntry,
    McpAuditLogOut,
    McpCapabilities,
    McpCatalogOut,
    McpConcept,
    McpLayer,
    McpOutcome,
    McpPromptInfo,
    McpPromptOut,
    McpResourceInfo,
    McpResourceOut,
    McpRole,
    McpRpcError,
    McpRpcExample,
    McpRule,
    McpServerInfo,
    McpTeachingDemoOut,
    McpToolCallOut,
    McpToolInfo,
)

# 注册表是纯内存对象，进程内建一次即可；运行期只读，天然并发安全
_REGISTRY: McpRegistry = build_registry()

# 审计缓冲：演示够用。生产环境换成落库 + 异步写入，接口形状不变
AUDIT_LIMIT = 50
_AUDIT: deque[McpAuditEntry] = deque(maxlen=AUDIT_LIMIT)

# 错误码 → 审计结论：让前端不用记数字也能分支
OUTCOME_BY_CODE: dict[int, McpOutcome] = {
    METHOD_NOT_FOUND: "unsupported",
    INVALID_PARAMS: "invalid_params",
    FORBIDDEN: "forbidden",
    INTERNAL_ERROR: "internal_error",
}


class McpLookupError(LookupError):
    """资源 / 提示词不存在。HTTP 层翻译成 404，不是协议错误码。"""


class McpArgumentError(ValueError):
    """提示词参数与模板声明不一致。HTTP 层翻译成 422。"""


# ── 教学版讲解数据 ────────────────────────────────────────────────

LAYERS: list[McpLayer] = [
    McpLayer(
        order=1,
        name="协议常量与领域契约",
        responsibility="Literal 限定工具名与状态，Pydantic 定义输入输出；不 import 任何 MCP SDK。",
        anchor="MCP_PROTOCOL_VERSION / ContractQuery / ContractToolResult / ToolContext",
    ),
    McpLayer(
        order=2,
        name="工具实现",
        responsibility="纯函数：查合同、转证据、出状态。查不到返回 not_found，不抛异常。",
        anchor="lookup_contract / _handle_evidence / _handle_status",
    ),
    McpLayer(
        order=3,
        name="能力注册表",
        responsibility="未知工具、越权、参数不合法都在这里拦下，并映射成 JSON-RPC 错误码。",
        anchor="McpRegistry.call_tool / visible_tools",
    ),
    McpLayer(
        order=4,
        name="组装与传输",
        responsibility="build_registry() 组装能力；stdio 服务与 HTTP 调试口共用同一份注册表。",
        anchor="build_registry / app/mcp_server.py / app/api/mcp.py",
    ),
]

CONCEPTS: list[McpConcept] = [
    McpConcept(
        name="Tool（工具）",
        protocol_role="模型可以主动调用的函数，有明确入参出参",
        why="需要实时数据或要产生副作用时，模型不该靠猜，而应调用工具取事实。",
        example="contract_lookup / contract_evidence / contract_status",
    ),
    McpConcept(
        name="Resource（资源）",
        protocol_role="只读上下文，客户端按 URI 读取，不进模型工具调用链",
        why="字段说明、权限策略这类稳定文本适合当资源，读一次就能放进上下文。",
        example="contract://schema、contract://policy/permission",
    ),
    McpConcept(
        name="Prompt（提示词模板）",
        protocol_role="由用户显式触发的模板，服务端只渲染不执行",
        why="把「怎么问」沉淀在服务端，多个客户端共用一致的口径。",
        example="summarize_contract(contract_summary)",
    ),
    McpConcept(
        name="initialize（握手）",
        protocol_role="协商协议版本与能力集，客户端据此决定后续能调什么",
        why="能力声明在前，调用在后；没声明的能力客户端不应尝试。",
        example="capabilities = {tools: true, resources: true, prompts: true}",
    ),
    McpConcept(
        name="传输层身份",
        protocol_role="stdio 进程环境 / HTTP 请求头提供租户与角色",
        why="身份来自部署与鉴权链路，不能由工具入参自报，否则等于没有权限控制。",
        example="X-Mcp-Tenant / X-Mcp-Role 请求头",
    ),
]

RULES: list[McpRule] = [
    McpRule(
        order=1,
        name="工具名与参数",
        question="名字合法、入参能通过契约校验吗？",
        failure="名字未知 → -32601；参数不合法 → -32602，且不执行任何业务逻辑",
    ),
    McpRule(
        order=2,
        name="身份鉴权",
        question="这个角色有权调用这个工具吗？",
        failure="越权 → -32001；能力清单里也不会出现该工具",
    ),
    McpRule(
        order=3,
        name="业务结论",
        question="合同查不到算错误吗？",
        failure="不算：返回 status=not_found 的正常结果，不占用错误码",
    ),
    McpRule(
        order=4,
        name="输出契约",
        question="返回值能直接喂给下游系统吗？",
        failure="证据必须落在 EvidenceRef 契约内；多余字段一律不返回",
    ),
    McpRule(
        order=5,
        name="租户标签",
        question="结果能被跨租户读到吗？",
        failure="服务端注入 tenant:<租户>；调用方无法通过入参伪造或去掉标签",
    ),
    McpRule(
        order=6,
        name="审计",
        question="出问题时能还原调用现场吗？",
        failure="缺 request_id / 租户 / 角色 / 结果 / 耗时的调用不允许上线",
    ),
]

TEACHING_SAMPLE = ContractQuery(supplier_id="SUPPLIER-123", material_id="MOTOR-42")

RPC_EXAMPLES: list[McpRpcExample] = [
    McpRpcExample(
        title="成功调用（stdio 上的 JSON-RPC）",
        payload=(
            '{"jsonrpc": "2.0", "id": 1, "method": "tools/call",\n'
            ' "params": {"name": "contract_lookup",\n'
            '            "arguments": {"supplier_id": "SUPPLIER-123", "material_id": "MOTOR-42"}}}'
        ),
    ),
    McpRpcExample(
        title="参数不合法（HTTP 调试口仍是 200，错误在信封里）",
        payload=(
            '{"ok": false, "error": {"code": -32602, "message": "contract_lookup 参数不合法",\n'
            ' "data": {"errors": [{"loc": "supplier_id", "msg": "String should have at least 1 character"}]}}}'
        ),
    ),
]


# ── 能力清单 ──────────────────────────────────────────────────────


def _tool_info(spec: ToolSpec) -> McpToolInfo:
    # Schema 是现算的：契约改了这里自动跟着变，不需要另外维护一份 JSON Schema 常量
    return McpToolInfo(
        name=spec.name,
        title=spec.title,
        description=spec.description,
        input_schema=spec.input_model.model_json_schema(),
        output_schema=spec.output_model.model_json_schema(),
        # frozenset 的遍历顺序不稳定，排序后保证能力清单每次返回的字段顺序一致
        allowed_roles=sorted(spec.allowed_roles),
        read_only=spec.read_only,
    )


def catalog(role: McpRole = "buyer") -> McpCatalogOut:
    """返回按角色过滤后的能力清单。role 只影响工具，资源和提示词对所有角色可见。"""
    return McpCatalogOut(
        server=McpServerInfo(
            name=SERVER_NAME,
            version=SERVER_VERSION,
            protocol_version=MCP_PROTOCOL_VERSION,
            transport="stdio（真实客户端）+ http（浏览器调试口）",
            capabilities=McpCapabilities(),
        ),
        tools=[_tool_info(spec) for spec in _REGISTRY.visible_tools(role)],
        resources=[
            McpResourceInfo(
                uri=spec.uri,
                name=spec.name,
                description=spec.description,
                mime_type=spec.mime_type,
            )
            for spec in _REGISTRY.resources
        ],
        prompts=[
            McpPromptInfo(
                name=spec.name,
                description=spec.description,
                arguments=list(spec.arguments),
            )
            for spec in _REGISTRY.prompts
        ],
    )


# ── 工具调用 ──────────────────────────────────────────────────────


def _execute(
    tool: str,
    arguments: dict[str, Any],
    *,
    tenant_id: str,
    role: McpRole,
    request_id: str | None = None,
) -> tuple[dict[str, Any] | None, McpRpcError | None, McpAuditEntry]:
    """唯一执行路径：调用 → 捕获协议错误 → 记账。HTTP 与 stdio 都走这里。"""
    # 调用方传了 request_id 就沿用（教学样例用固定值，便于在审计里认出），否则新生成一个
    resolved_id = request_id or f"req_{uuid4().hex[:12]}"
    context = ToolContext(tenant_id=tenant_id, role=role, request_id=resolved_id)
    # perf_counter 单调递增，算耗时不受系统时钟回拨影响
    started = time.perf_counter()

    result: dict[str, Any] | None = None
    error: McpRpcError | None = None
    outcome: McpOutcome = "ok"

    try:
        result = _REGISTRY.call_tool(tool, arguments, context)
    except McpToolError as exc:
        # 协议错误：错误码原样保留，前端/客户端按码分支
        error = McpRpcError(code=exc.code, message=exc.message, data=exc.data)
        outcome = OUTCOME_BY_CODE.get(exc.code, "internal_error")
    except Exception:  # noqa: BLE001 - 兜底：未预期异常只记审计，不回传堆栈
        # 兜底：任何未预期异常都收敛成 -32603，细节只留在审计里，避免泄露实现
        error = McpRpcError(code=INTERNAL_ERROR, message="工具执行异常，已记录审计")
        outcome = "internal_error"

    latency_ms = round((time.perf_counter() - started) * 1000, 3)
    audit = McpAuditEntry(
        request_id=resolved_id,
        tool=tool,
        tenant_id=tenant_id,
        role=role,
        outcome=outcome,
        latency_ms=latency_ms,
        tags=[f"tenant:{tenant_id}", f"tool:{tool}"],
        created_at=datetime.now(timezone.utc),
    )
    # 失败调用也要记账，否则「为什么失败」永远查不到；左端入队保证最新在前
    _AUDIT.appendleft(audit)
    return result, error, audit


def invoke_tool(
    tool: str,
    arguments: dict[str, Any],
    *,
    tenant_id: str,
    role: McpRole,
    request_id: str | None = None,
) -> McpToolCallOut:
    """HTTP 调试口的形状：成功与失败都返回同一种信封，HTTP 状态码恒为 200。"""
    result, error, audit = _execute(
        tool, arguments, tenant_id=tenant_id, role=role, request_id=request_id
    )
    return McpToolCallOut(
        ok=error is None,
        request_id=audit.request_id,
        tool=tool,
        result=result,
        error=error,
        audit=audit,
    )


def invoke_tool_strict(
    tool: str,
    arguments: dict[str, Any],
    *,
    tenant_id: str,
    role: McpRole,
) -> dict[str, Any]:
    """stdio 服务的形状：失败必须抛 McpToolError，由 SDK 转成 JSON-RPC error。"""
    result, error, _audit = _execute(tool, arguments, tenant_id=tenant_id, role=role)
    if error is not None:
        # stdio 没有 HTTP 状态码可用，失败只能抛异常，让 SDK 包成 JSON-RPC error
        raise McpToolError(error.code, error.message, error.data)
    return result or {}


def read_resource(uri: str) -> McpResourceOut:
    """读取资源文本：URI 未知时抛 McpLookupError，由路由翻译成 404。"""
    spec = _REGISTRY.find_resource(uri)
    if spec is None:
        raise McpLookupError(f"没有 {uri} 这个资源，先看 /mcp/catalog")
    return McpResourceOut(uri=spec.uri, mime_type=spec.mime_type, text=spec.reader())


def render_prompt(name: str, arguments: dict[str, str]) -> McpPromptOut:
    """渲染提示词：参数集合必须与模板声明完全一致，多传少传都报错。"""
    spec = _REGISTRY.find_prompt(name)
    if spec is None:
        raise McpLookupError(f"没有 {name} 这个提示词，先看 /mcp/catalog")

    expected = set(spec.arguments)
    provided = set(arguments)
    # 用集合严格比较：少传会让模板残留 {占位符}，多传说明客户端契约已过期
    if expected != provided:
        raise McpArgumentError(
            f"参数不匹配：需要 {sorted(expected)}，收到 {sorted(provided)}"
        )

    return McpPromptOut(
        name=spec.name,
        text=spec.renderer(**arguments),
        arguments=list(spec.arguments),
    )


def audit_log() -> McpAuditLogOut:
    """最近的审计记录，最新的在前。"""
    entries = list(_AUDIT)
    return McpAuditLogOut(total=len(entries), entries=entries)


# ── 教学版演示 ────────────────────────────────────────────────────


def demo() -> McpTeachingDemoOut:
    """固定样例走同一套注册表：先查合同，再转证据，最后渲染提示词。"""
    arguments = TEACHING_SAMPLE.model_dump()

    lookup = invoke_tool(
        "contract_lookup",
        arguments,
        tenant_id="tenant-demo",
        role="buyer",
        request_id="req-teaching-lookup",
    )
    evidence = invoke_tool(
        "contract_evidence",
        arguments,
        tenant_id="tenant-demo",
        role="buyer",
        request_id="req-teaching-evidence",
    )

    summary = "没有查到有效合同"
    if lookup.result:
        summary = str(lookup.result.get("summary", summary))

    prompt = render_prompt("summarize_contract", {"contract_summary": summary})

    return McpTeachingDemoOut(
        title="教学版：一个 MCP 服务的四层结构与六条规则",
        story=(
            "固定样例：采购员要判断 SUPPLIER-123 能否供应 MOTOR-42。"
            "客户端先握手拿到能力清单，再调用合同工具，最后把结果转成证据与提示词。"
        ),
        layers=LAYERS,
        concepts=CONCEPTS,
        rules=RULES,
        sample=TEACHING_SAMPLE,
        tool_call=lookup,
        evidence=evidence.result,
        prompt_text=prompt.text,
        rpc_examples=RPC_EXAMPLES,
    )
