"""真实 MCP 服务适配层：把 app/models/mcp.py 的注册表挂到 FastMCP 上，走 stdio。

没装 fastmcp 时不报错，只打印安装与启动提示：没有依赖也能看懂结构，
装好依赖后同一条命令就是真正的 MCP 服务。

运行：
    .\\.venv\\Scripts\\python.exe -m pip install fastmcp
    .\\.venv\\Scripts\\python.exe -m app.mcp_server

租户与角色来自进程环境（部署方注入的身份）：
    MCP_TENANT_ID=tenant-demo  MCP_ROLE=buyer

为什么身份不进工具入参：工具参数是模型可以自由生成的，
把租户/角色放进去等于让模型替自己申请权限。HTTP 调试口从请求头取身份，是同一原则。
"""

import os
from typing import cast

from app.models.mcp import MCP_PROTOCOL_VERSION, SERVER_NAME, SERVER_VERSION, McpRole
from app.services import mcp_service

try:
    from fastmcp import FastMCP
except ModuleNotFoundError:  # 依赖缺失时保持模块可导入，方便查看结构
    FastMCP = None


def identity() -> tuple[str, McpRole]:
    """从进程环境读身份；生产环境应换成鉴权中间件解析出的令牌信息。"""
    # 默认值只为了让本地演示能直接跑；真实部署必须显式注入，否则所有调用都落在同一个租户
    tenant_id = os.getenv("MCP_TENANT_ID", "tenant-demo")
    # cast 只是告诉类型检查器「环境变量里的字符串一定是合法角色」，越界值仍会被注册表拒绝
    role = cast(McpRole, os.getenv("MCP_ROLE", "buyer"))
    return tenant_id, role


def _call(name: str, arguments: dict[str, object]) -> dict:
    """把身份补齐后走统一的执行路径，审计与错误码和 HTTP 口完全一致。"""
    tenant_id, role = identity()
    return mcp_service.invoke_tool_strict(name, arguments, tenant_id=tenant_id, role=role)


def build_server():
    """组装真实服务；未安装 fastmcp 时返回 None，由 main() 打印指引。"""
    if FastMCP is None:
        return None

    server = FastMCP(SERVER_NAME)

    # 传输层只做「签名翻译」：参数名、类型、docstring 就是客户端看到的 schema。
    # 这里刻意不写业务逻辑，三个工具全部委托给 _call，保证与 HTTP 口行为一致。
    @server.tool
    async def contract_lookup(supplier_id: str, material_id: str) -> dict:
        """按供应商 + 物料查询合同全文，含单价、版本与权限标签"""
        return _call("contract_lookup", {"supplier_id": supplier_id, "material_id": material_id})

    @server.tool
    async def contract_status(supplier_id: str, material_id: str) -> dict:
        """只返回合同状态与版本，不暴露价格"""
        return _call("contract_status", {"supplier_id": supplier_id, "material_id": material_id})

    @server.tool
    async def contract_evidence(supplier_id: str, material_id: str) -> dict:
        """把合同结果转成 EvidenceRef，供变更单审批引用"""
        return _call("contract_evidence", {"supplier_id": supplier_id, "material_id": material_id})

    @server.resource("contract://schema")
    async def contract_schema() -> str:
        """合同字段说明"""
        return mcp_service.read_resource("contract://schema").text

    @server.resource("contract://policy/permission")
    async def contract_policy() -> str:
        """合同工具的权限策略"""
        return mcp_service.read_resource("contract://policy/permission").text

    @server.prompt
    def summarize_contract(contract_summary: str) -> str:
        """让模型用三句话解释合同对采购任务的影响"""
        # 提示词同样走服务层：参数集合与模板声明不一致时，这里会直接抛错
        return mcp_service.render_prompt(
            "summarize_contract", {"contract_summary": contract_summary}
        ).text

    return server


def main() -> None:
    server = build_server()

    if server is None:
        # 没装依赖时也把能力清单打出来：看结构不需要先装包
        print(f"[未安装 fastmcp] {SERVER_NAME} v{SERVER_VERSION}（MCP {MCP_PROTOCOL_VERSION}）")
        print("结构与工具已经就绪，安装依赖后同一条命令即可启动真实服务：")
        print(r"  .\.venv\Scripts\python.exe -m pip install fastmcp")
        print(r"  .\.venv\Scripts\python.exe -m app.mcp_server")
        print("当前注册的能力：")
        for tool in mcp_service.catalog().tools:
            print(f"  tool     {tool.name}")
        for resource in mcp_service.catalog().resources:
            print(f"  resource {resource.uri}")
        return

    print(f"{SERVER_NAME} v{SERVER_VERSION} 已启动（stdio，MCP {MCP_PROTOCOL_VERSION}）", flush=True)
    # run() 会阻塞在标准输入输出循环里，只能由 MCP 客户端拉起，不能当普通脚本执行后看输出
    server.run()


if __name__ == "__main__":
    main()
