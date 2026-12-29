// RAG 请求层：只新增文件，不改动 api.ts / llm-api.ts / mcp-api.ts。
//
// 三个和后端约定绑定的细节（也是前端最容易写错的地方）：
// 1. 身份放请求头 X-Rag-Tenant / X-Rag-Role，不放 body——后端没给默认值，漏传就是 422；
// 2. 「查不到资料」是 HTTP 200 的正常返回（matched=0、risk_level=high），
//    不能用 !response.ok 当「没查到」；只有缺头 / 参数非法才是 4xx；
// 3. top_k 的上限在后端契约里（1~5），前端只做下拉选择，不自己再定一套规则。

import type { RagAnswer, RagIdentity, RagTeachingDemo } from "./rag-types";

const BASE = "/api";

export class RagApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** 统一错误文案：把「连不上」「路由不存在」「参数不合法」三种情况分开，两个面板共用一份 */
export function describeRagError(exc: unknown): string {
  if (exc instanceof RagApiError) {
    // 404 不是「查不到资料」（那是 200），而是 /rag 路由没挂上：
    // 常见原因是启动成了 app.main:app 或 app.mcp_app:app
    if (exc.status === 404) {
      return `路由不存在（404）：确认后端用 app.rag_app:app 启动（app.main / app.mcp_app 里没有 /rag）。`;
    }
    return `请求失败（${exc.status}）：${exc.message}`;
  }
  // fetch 抛错只可能是连不上：后端没起、端口不对、Vite 代理没生效
  const detail = exc instanceof Error ? exc.message : String(exc);
  return `网络异常（${detail}）：确认后端已用 app.rag_app:app 启动在 8000 端口，且前端由 npm run dev 在 5173 提供。`;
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
          // loc 第一段是 "header" / "body"，去掉后展示的是真正出错的字段
          const loc = Array.isArray(item?.loc) ? item.loc.slice(1).join(".") : "";
          return loc ? `${loc}: ${item?.msg}` : String(item?.msg ?? "");
        })
        .join("；");
    }
  }
  return "请求失败";
}

/** 只有 4xx / 5xx 才抛错；200 里的业务结论交给调用方渲染 */
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${BASE}${path}`, init);

  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    throw new RagApiError(response.status, formatDetail(body));
  }

  return (await response.json()) as T;
}

function identityHeaders(identity: RagIdentity): Record<string, string> {
  // 身份头集中生成：漏一个头后端就 422，不要在每个请求里各写一遍
  return {
    "Content-Type": "application/json",
    "X-Rag-Tenant": identity.tenantId,
    "X-Rag-Role": identity.role,
  };
}

/** 教学版固定样例：四步拆解 + 六个概念 + 六条规则 + 一次真实检索 */
export function fetchRagTeachingDemo(): Promise<RagTeachingDemo> {
  return request<RagTeachingDemo>("/rag/teaching-demo");
}

/** 实战版检索：question / top_k 进 body，身份进请求头 */
export function askRag(
  question: string,
  topK: number,
  identity: RagIdentity,
): Promise<RagAnswer> {
  return request<RagAnswer>("/rag/query", {
    method: "POST",
    headers: identityHeaders(identity),
    body: JSON.stringify({ question, top_k: topK }),
  });
}
