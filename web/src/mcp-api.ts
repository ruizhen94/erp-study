// MCP 请求层：只新增文件，不改动 api.ts / llm-api.ts。
//
// 两个和 LLM 请求层不同的地方（都是 React / 浏览器侧的坑）：
// 1. 身份放在请求头 X-Mcp-Tenant / X-Mcp-Role，不放 body——后端就是这么约定的；
// 2. 工具调用的 HTTP 状态码恒为 200，业务失败在 ok 与 error.code 里，
//    所以这里不能只用 response.ok 判断成功，必须把响应体读出来再分支。

import type {
  McpAuditLogOut,
  McpCatalogOut,
  McpIdentity,
  McpPromptOut,
  McpResourceOut,
  McpRole,
  McpTeachingDemoOut,
  McpToolCallOut,
} from "./mcp-types";

const BASE = "/api";

export class McpApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** 统一错误文案：把 4xx 与网络异常分开，三个面板共用一份，避免文案各写各的 */
export function describeMcpError(exc: unknown): string {
  if (exc instanceof McpApiError) {
    return `请求失败（${exc.status}）：${exc.message}`;
  }
  return "网络异常：确认后端用 app.mcp_app:app 启动在 8000 端口。";
}

/** FastAPI 错误体：{detail: "文案"} 或 {detail: [{loc, msg}]} */
function formatDetail(body: unknown): string {
  if (typeof body === "object" && body !== null && "detail" in body) {
    const detail = (body as { detail: unknown }).detail;
    if (typeof detail === "string") {
      return detail;
    }
    if (Array.isArray(detail)) {
      return detail
        .map((item) => {
          // loc 的第一段是 "body" / "header"，去掉后前端展示的是真正出错的字段名
          const loc = Array.isArray(item?.loc) ? item.loc.slice(1).join(".") : "";
          return loc ? `${loc}: ${item?.msg}` : String(item?.msg ?? "");
        })
        .join("；");
    }
  }
  return "请求失败";
}

/** 只有 4xx / 5xx 才抛错；200 里的业务失败交给调用方按 ok 分支 */
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${BASE}${path}`, init);

  if (!response.ok) {
    // 走到这里说明是路由 / 请求头 / 资源不存在这类问题，不是工具的业务结论
    const body: unknown = await response.json().catch(() => null);
    throw new McpApiError(response.status, formatDetail(body));
  }

  // 200 不代表成功：返回体里 ok=false 的情况由调用方判断
  return (await response.json()) as T;
}

function identityHeaders(identity: McpIdentity): Record<string, string> {
  // 身份头集中生成，避免某个请求漏带租户，被后端 422 挡住
  return {
    "Content-Type": "application/json",
    "X-Mcp-Tenant": identity.tenantId,
    "X-Mcp-Role": identity.role,
  };
}

/** 教学版固定样例：四层结构 + 六个概念 + 六条规则 + 一次真实调用 */
export function fetchMcpTeachingDemo(): Promise<McpTeachingDemoOut> {
  return request<McpTeachingDemoOut>("/mcp/teaching-demo");
}

/** 能力清单：role 影响返回的工具集合（viewer 看不到带价格的工具） */
export function fetchMcpCatalog(role: McpRole): Promise<McpCatalogOut> {
  return request<McpCatalogOut>(`/mcp/catalog?role=${encodeURIComponent(role)}`);
}

/** 调用工具：arguments 是业务参数，身份走请求头 */
export function callMcpTool(
  tool: string,
  arguments_: Record<string, string>,
  identity: McpIdentity,
): Promise<McpToolCallOut> {
  return request<McpToolCallOut>(`/mcp/tools/${encodeURIComponent(tool)}/call`, {
    method: "POST",
    headers: identityHeaders(identity),
    body: JSON.stringify({ arguments: arguments_ }),
  });
}

/** 读取资源：URI 里的 :// 必须 encodeURIComponent，否则会被当成路径分隔 */
export function readMcpResource(uri: string): Promise<McpResourceOut> {
  return request<McpResourceOut>(`/mcp/resources/read?uri=${encodeURIComponent(uri)}`);
}

/** 渲染提示词：参数集合必须和模板声明一致，否则 422 */
export function renderMcpPrompt(
  name: string,
  arguments_: Record<string, string>,
): Promise<McpPromptOut> {
  return request<McpPromptOut>(`/mcp/prompts/${encodeURIComponent(name)}/render`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ arguments: arguments_ }),
  });
}

/** 服务端审计记录：证明每次调用都留痕 */
export function fetchMcpAudit(): Promise<McpAuditLogOut> {
  return request<McpAuditLogOut>("/mcp/audit");
}
