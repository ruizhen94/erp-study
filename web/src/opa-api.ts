// OPA 请求层：只新增文件，不改动 api.ts / llm-api.ts / mcp-api.ts / rag-api.ts。
//
// 三个和后端约定绑定的细节（也是前端最容易写错的地方）：
// 1. 身份放请求头 X-Opa-Tenant / X-Opa-Role，不放 body——后端没给默认值，漏传就是 422；
// 2. deny / approval_required / allow 都是 HTTP 200 的业务结论，
//    不能用 !response.ok 当「被拒绝」；只有 422 / 403 / 404 / 409 才是请求层错误；
// 3. 审批接口的错误码各有含义：403 没审批权、409 已处理过、404 单子不存在，文案不能混用。

import type {
  ApprovalDecision,
  OpaIdentity,
  OpaTeachingDemo,
  PolicyAttempt,
  PolicyDecision,
  PolicyExecution,
} from "./opa-types";

const BASE = "/api";

export class OpaApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** 统一错误文案：把「连不上」「路由不存在」「没权限」「状态冲突」分开 */
export function describeOpaError(exc: unknown): string {
  if (exc instanceof OpaApiError) {
    if (exc.status === 404) {
      return "路由不存在或审批单不存在（404）：确认后端用 app.opa_app:app 启动；审批单不存在时请重新执行一次。";
    }
    if (exc.status === 403) {
      return `没有审批权（403）：${exc.message}。把角色切到 purchase_manager 或 admin 再试。`;
    }
    if (exc.status === 409) {
      return `状态冲突（409）：${exc.message}。同一张审批单只能处理一次。`;
    }
    if (exc.status === 422) {
      return `请求不合法（422）：${exc.message}`;
    }
    return `请求失败（${exc.status}）：${exc.message}`;
  }
  // fetch 抛错只可能是连不上：后端没起、端口不对、Vite 代理没生效
  const detail = exc instanceof Error ? exc.message : String(exc);
  return `网络异常（${detail}）：确认后端已用 app.opa_app:app 启动在 8000 端口，且前端由 npm run dev 在 5173 提供。`;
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
          // loc 第一段是 "header" / "body"，去掉后展示真正出错的字段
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
    throw new OpaApiError(response.status, formatDetail(body));
  }

  return (await response.json()) as T;
}

function identityHeaders(identity: OpaIdentity): Record<string, string> {
  // 身份头集中生成：漏一个头后端就 422，不要在每个请求里各写一遍
  return {
    "Content-Type": "application/json",
    "X-Opa-Tenant": identity.tenantId,
    "X-Opa-Role": identity.role,
  };
}

/** 教学版固定样例：五步拆解 + 六个概念 + 六条规则 + 五个真实评估 */
export function fetchOpaTeachingDemo(): Promise<OpaTeachingDemo> {
  return request<OpaTeachingDemo>("/opa/teaching-demo");
}

/** 只评估：返回决策、拒绝原因与规则命中 */
export function evaluatePolicy(
  attempt: PolicyAttempt,
  identity: OpaIdentity,
): Promise<PolicyDecision> {
  return request<PolicyDecision>("/opa/evaluate", {
    method: "POST",
    headers: identityHeaders(identity),
    body: JSON.stringify(attempt),
  });
}

/** 评估并执行：allow 写回、approval_required 建审批单、deny 什么都不做 */
export function executePolicy(
  attempt: PolicyAttempt,
  identity: OpaIdentity,
): Promise<PolicyExecution> {
  return request<PolicyExecution>("/opa/execute", {
    method: "POST",
    headers: identityHeaders(identity),
    body: JSON.stringify(attempt),
  });
}

/** 处理审批单：action 只允许 approve / reject */
export function decideApproval(
  approvalId: string,
  action: "approve" | "reject",
  identity: OpaIdentity,
  comment?: string,
): Promise<ApprovalDecision> {
  return request<ApprovalDecision>(`/opa/approvals/${approvalId}/decide`, {
    method: "POST",
    headers: identityHeaders(identity),
    body: JSON.stringify({ action, comment }),
  });
}
