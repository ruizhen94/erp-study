// 接口封装：对应后端 app/api/evidence.py 的三个接口。
// 走 Vite 代理 /api → http://127.0.0.1:8000，所以这里不写完整域名。

import type {
  BusinessPatch,
  PatchDraftIn,
  PurchaseDecisionOut,
  PurchaseRequestIn,
  WorkflowDecision,
  WorkflowRunIn,
  WorkflowRunOut,
} from "./types";

const BASE = "/api";

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** FastAPI 的错误体有两种形状：{detail: "文案"} 和 {detail: [{loc, msg}]} */
function formatDetail(body: unknown): string {
  if (typeof body === "object" && body !== null && "detail" in body) {
    const detail = (body as { detail: unknown }).detail;
    if (typeof detail === "string") {
      return detail;
    }
    if (Array.isArray(detail)) {
      return detail
        .map((item) => {
          const loc = Array.isArray(item?.loc) ? item.loc.slice(1).join(".") : "";
          return loc ? `${loc}: ${item?.msg}` : String(item?.msg ?? "");
        })
        .join("；");
    }
  }
  return "请求失败";
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiError(response.status, formatDetail(body));
  }

  return (await response.json()) as T;
}

/** 起草业务变更单：201 */
export function createPatch(payload: PatchDraftIn): Promise<BusinessPatch> {
  return request<BusinessPatch>("/evidence/patches", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/** 查询单张变更单：404 表示不存在 */
export function getPatch(patchId: string): Promise<BusinessPatch> {
  return request<BusinessPatch>(`/evidence/patches/${patchId}`);
}

/** 提交审批：状态机不合法时后端返回 409 */
export function submitPatch(patchId: string): Promise<BusinessPatch> {
  return request<BusinessPatch>(`/evidence/patches/${patchId}/submit`, {
    method: "POST",
  });
}

/** 判断决策：状态机不合法时后端返回 409 */
/** 采购异常处理决策：库存 / 合同 / 预算三条规则由后端判断，前端只读结果 */
export function handlePurchase(payload: PurchaseRequestIn): Promise<PurchaseDecisionOut> {
  return request<PurchaseDecisionOut>("/purchases/agent/handle", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/** 启动采购工作流（LangGraph）：可能直接跑完，也可能停在人工审批 */
export function runPurchaseWorkflow(payload: WorkflowRunIn): Promise<WorkflowRunOut> {
  return request<WorkflowRunOut>("/workflows/purchase/run", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/** 审批暂停中的工作流：run_id 过期或流程已结束会返回 404 */
export function decidePurchaseWorkflow(
  runId: string,
  decision: WorkflowDecision,
): Promise<WorkflowRunOut> {
  return request<WorkflowRunOut>(`/workflows/purchase/${runId}/approve`, {
    method: "POST",
    body: JSON.stringify({ decision }),
  });
}
