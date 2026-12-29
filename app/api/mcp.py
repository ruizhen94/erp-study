"""MCP 路由：把同一份能力注册表暴露成 HTTP 调试口，方便浏览器直接验证。

真实 MCP 客户端走 stdio（见 app/mcp_server.py），浏览器不能直接说 stdio，
所以这里做一个 HTTP 桥：语义不变，只是换了传输方式。

两条约定：
1. 工具调用的 HTTP 状态码恒为 200，成功失败看响应体里的 ok / error.code，
   与 JSON-RPC 一致；只有「路径写错」「资源不存在」这类路由问题才用 4xx。
2. 租户和角色来自请求头 X-Mcp-Tenant / X-Mcp-Role，不放在 body 里——
   身份是传输层的事，放进入参等于让调用方自报权限。
"""

from typing import Annotated

from fastapi import APIRouter, Header, HTTPException, Query

from app.schemas.mcp import (
    McpAuditLogOut,
    McpCatalogOut,
    McpPromptOut,
    McpPromptRenderIn,
    McpResourceOut,
    McpRole,
    McpTeachingDemoOut,
    McpToolCallIn,
    McpToolCallOut,
)
from app.services import mcp_service

router = APIRouter(prefix="/mcp", tags=["mcp"])


@router.get("/teaching-demo", response_model=McpTeachingDemoOut)
def teaching_demo():
    """教学版：固定样例 + 四层结构 + 六个概念 + 六条规则，顺带跑一次真实调用。"""
    return mcp_service.demo()


@router.get("/catalog", response_model=McpCatalogOut)
def catalog(role: McpRole = "buyer"):
    """能力清单：按角色过滤工具，返回 Pydantic 生成的输入输出 Schema。"""
    # role 用查询参数而不是请求头：清单是只读展示，切角色属于「换视角」，不是一次业务调用
    return mcp_service.catalog(role)


@router.post("/tools/{tool_name}/call", response_model=McpToolCallOut)
def call_tool(
    tool_name: str,
    payload: McpToolCallIn,
    # 没有默认值：缺 X-Mcp-Tenant 时 FastAPI 直接 422，请求根本进不到业务层
    tenant_id: Annotated[str, Header(alias="X-Mcp-Tenant", description="租户 ID，模拟鉴权身份")],
    # 角色给了默认值只为本地调试方便；生产应由鉴权中间件注入，不要依赖这个默认
    role: Annotated[McpRole, Header(alias="X-Mcp-Role", description="调用角色")] = "buyer",
):
    """调用工具：未知工具 / 越权 / 参数不合法都返回 200 + error.code。"""
    return mcp_service.invoke_tool(
        tool_name,
        payload.arguments,
        tenant_id=tenant_id,
        role=role,
    )


@router.get("/resources/read", response_model=McpResourceOut)
def read_resource(uri: str = Query(description="资源 URI，如 contract://schema")):
    """读取资源：URI 不在清单里返回 404。"""
    try:
        return mcp_service.read_resource(uri)
    except mcp_service.McpLookupError as exc:
        # 资源不存在属于路由问题，用 404；工具调用的业务失败才用 200 + error.code
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/prompts/{prompt_name}/render", response_model=McpPromptOut)
def render_prompt(prompt_name: str, payload: McpPromptRenderIn):
    """渲染提示词：名字不存在 404，参数不匹配 422。"""
    try:
        return mcp_service.render_prompt(prompt_name, payload.arguments)
    except mcp_service.McpLookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except mcp_service.McpArgumentError as exc:
        # 422 表示参数结构不对（请求本身合法），和 400 的语义区分开
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/audit", response_model=McpAuditLogOut)
def audit():
    """最近的审计记录，用于说明「生产环境的每一次调用都要留痕」。"""
    return mcp_service.audit_log()
