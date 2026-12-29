"""MCP 合同服务的跨边界契约。

三组模型，对应三种「边界」：

1. 工具契约：ContractQuery / ContractToolResult / ContractStatusResult
   工具输入输出长什么样。客户端 `tools/list` 拿到的就是这份 JSON Schema，
   模型也是照着它生成参数，所以字段约束必须写在契约里，不能只写在函数注释里。
2. 协议契约：McpServerInfo / McpCatalogOut / McpToolCallOut
   能力清单与调用信封。成功失败看 `ok` / `error.code`，与 HTTP 状态码解耦。
3. 教学契约：McpTeachingDemoOut
   把分层、概念、规则讲给前端，保证「读笔记」和「看页面」是同一套东西。

本文件没有模块级执行代码：被 import 时零副作用。
"""

from datetime import datetime
from decimal import Decimal
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

# ── 词汇表 ────────────────────────────────────────────────────────
# 工具名同时受 MCP 协议约束（^[a-zA-Z0-9_-]{1,64}$）和前端类型约束，
# 用 Literal 只定义一次，前端 TypeScript 直接拿到字面量联合类型。
McpToolName = Literal["contract_lookup", "contract_evidence", "contract_status"]
McpRole = Literal["viewer", "buyer", "admin"]
ContractStatus = Literal["active", "expired", "not_found"]
McpOutcome = Literal["ok", "invalid_params", "forbidden", "unsupported", "internal_error"]


# ── 一、工具契约 ──────────────────────────────────────────────────


class ContractQuery(BaseModel):
    """三个工具共用的输入契约：只描述业务参数。

    注意这里没有 tenant_id / role：身份来自传输层（请求头或进程环境），
    让调用方在参数里自报身份，等于把权限校验交给调用方自己。
    """

    model_config = ConfigDict(extra="forbid")

    supplier_id: str = Field(min_length=1, max_length=64, description="供应商编码")
    material_id: str = Field(min_length=1, max_length=64, description="物料编码")


class ContractToolResult(BaseModel):
    """合同查询的完整结果：字段与证据契约对齐，可直接转成 EvidenceRef。"""

    contract_id: str = Field(default="", description="合同编号；查不到时为空字符串")
    supplier_id: str
    material_id: str
    status: ContractStatus = Field(description="合同状态；not_found 是业务结论，不是异常")
    unit_price: Decimal | None = Field(default=None, description="合同单价，序列化为字符串")
    currency: str = Field(default="CNY")
    version: str = Field(default="")
    source_uri: str = Field(default="")
    permission_tags: list[str] = Field(default_factory=list, description="服务端注入的租户标签")
    summary: str


class ContractStatusResult(BaseModel):
    """轻量结果：viewer 角色只能拿到状态，拿不到价格。"""

    supplier_id: str
    material_id: str
    status: ContractStatus
    version: str
    summary: str


# ── 二、协议契约：能力清单 ────────────────────────────────────────


class McpToolInfo(BaseModel):
    """`tools/list` 的单项：名称、说明、输入输出 Schema、可用角色。"""

    name: McpToolName
    title: str
    description: str
    input_schema: dict[str, Any] = Field(description="由 Pydantic 模型生成，客户端据此生成表单")
    output_schema: dict[str, Any] = Field(description="输出结构，前端可据此渲染结果")
    allowed_roles: list[McpRole]
    read_only: bool = Field(description="只读工具可以放心让模型自动调用")


class McpResourceInfo(BaseModel):
    """`resources/list` 的单项：按 URI 读取的只读上下文。"""

    uri: str
    name: str
    description: str
    mime_type: str


class McpPromptInfo(BaseModel):
    """`prompts/list` 的单项：由用户显式触发的提示词模板。"""

    name: str
    description: str
    arguments: list[str]


class McpCapabilities(BaseModel):
    """握手时声明的能力集：没声明的能力，客户端不应调用。"""

    tools: bool = True
    resources: bool = True
    prompts: bool = True


class McpServerInfo(BaseModel):
    name: str
    version: str
    protocol_version: str
    transport: str = Field(description="stdio 给真实客户端，http 给浏览器调试")
    capabilities: McpCapabilities


class McpCatalogOut(BaseModel):
    """一次拿全：服务信息 + 按角色过滤后的工具、资源、提示词。"""

    server: McpServerInfo
    tools: list[McpToolInfo]
    resources: list[McpResourceInfo]
    prompts: list[McpPromptInfo]


# ── 二、协议契约：调用信封 ────────────────────────────────────────


class McpToolCallIn(BaseModel):
    """HTTP 调试口的请求体：只有业务参数，身份从请求头取。"""

    model_config = ConfigDict(extra="forbid")

    arguments: dict[str, Any] = Field(default_factory=dict, description="工具入参，按 input_schema 校验")


class McpRpcError(BaseModel):
    """JSON-RPC 风格错误：code 是协议码，message 给人看。"""

    code: int
    message: str
    data: dict[str, Any] | None = None


class McpAuditEntry(BaseModel):
    """一次调用的审计记录：谁、在哪个租户、调了什么、结果、耗时。"""

    request_id: str
    tool: str
    tenant_id: str
    role: McpRole
    outcome: McpOutcome
    latency_ms: float
    tags: list[str]
    created_at: datetime


class McpToolCallOut(BaseModel):
    """调用信封：HTTP 永远 200，成功失败看 ok / error.code。"""

    ok: bool
    request_id: str
    tool: str
    result: dict[str, Any] | None = None
    error: McpRpcError | None = None
    audit: McpAuditEntry


class McpAuditLogOut(BaseModel):
    total: int
    entries: list[McpAuditEntry]


class McpResourceOut(BaseModel):
    """resources/read 的结果：一段文本 + MIME 类型。"""

    uri: str
    mime_type: str
    text: str


class McpPromptRenderIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    arguments: dict[str, str] = Field(default_factory=dict)


class McpPromptOut(BaseModel):
    name: str
    text: str
    arguments: list[str]


# ── 三、教学契约 ──────────────────────────────────────────────────


class McpLayer(BaseModel):
    """单文件分层里的一段。"""

    order: int
    name: str
    responsibility: str
    anchor: str = Field(description="对应 app/models/mcp.py 中的类型或函数，便于对照源码")


class McpConcept(BaseModel):
    """协议概念：名词 + 协议中的角色 + 为什么需要它 + 本项目的例子。"""

    name: str
    protocol_role: str
    why: str
    example: str


class McpRule(BaseModel):
    """服务端必须遵守的规则，按 order 顺序执行。"""

    order: int
    name: str
    question: str
    failure: str


class McpRpcExample(BaseModel):
    """一条原始 JSON-RPC 报文，用于对照 HTTP 调试口。"""

    title: str
    payload: str


class McpTeachingDemoOut(BaseModel):
    """教学版演示：讲解数据 + 固定样例 + 真实调用结果。"""

    title: str
    story: str
    layers: list[McpLayer]
    concepts: list[McpConcept]
    rules: list[McpRule]
    sample: ContractQuery
    tool_call: McpToolCallOut
    evidence: dict[str, Any] | None = None
    prompt_text: str
    rpc_examples: list[McpRpcExample]
