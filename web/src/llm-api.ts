// LLM 摘要的请求层：只新增文件，不改动现有 api.ts。
//
// 代价说明：这里重复了 api.ts 里“错误体解析”的一小段逻辑。
// 等允许修改 api.ts 时，优先把 request() 与 formatDetail() 导出复用，
// 而不是让两个请求层各自演化。

import type {
  ExampleCase,
  ExampleCatalogOut,
  ExampleRunResult,
  PurchaseSummaryIn,
  PurchaseSummaryOut,
  TeachingDemoOut,
} from "./llm-types";

const BASE = "/api";

export class LlmApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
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
          const loc = Array.isArray(item?.loc) ? item.loc.slice(1).join(".") : "";
          return loc ? `${loc}: ${item?.msg}` : String(item?.msg ?? "");
        })
        .join("；");
    }
  }
  return "请求失败";
}

/** 生成采购证据摘要：blocked / approval_required 也是 200，按 status 分支 */
export async function summarizePurchase(
  payload: PurchaseSummaryIn,
): Promise<PurchaseSummaryOut> {
  const response = await fetch(`${BASE}/llm/purchase-summary`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new LlmApiError(response.status, formatDetail(body));
  }

  return (await response.json()) as PurchaseSummaryOut;
}

/** 教学版固定样例：不传参数，返回五层说明、六条规则和真实路由结论 */
export async function fetchTeachingDemo(): Promise<TeachingDemoOut> {
  const response = await fetch(`${BASE}/llm/teaching-demo`);

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new LlmApiError(response.status, formatDetail(body));
  }

  return (await response.json()) as TeachingDemoOut;
}

/** 示例库：返回项目里所有演示过的样例 */
export async function fetchExamples(): Promise<ExampleCatalogOut> {
  const response = await fetch(`${BASE}/llm/examples`);

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new LlmApiError(response.status, formatDetail(body));
  }

  return (await response.json()) as ExampleCatalogOut;
}

/** 按点号路径从响应体取结论，如 decision.status */
function readPath(body: unknown, path: string): string | null {
  let current: unknown = body;

  for (const part of path.split(".")) {
    if (typeof current !== "object" || current === null || !(part in current)) {
      return null;
    }
    current = (current as Record<string, unknown>)[part];
  }

  return typeof current === "string" ? current : null;
}

/**
 * 依次执行一条样例的所有步骤。
 * 路径里的 {patch_id} 用上一步响应的同名字段填充，后端不参与编排。
 */
export async function runExample(example: ExampleCase): Promise<ExampleRunResult[]> {
  const context: Record<string, string> = {};
  const results: ExampleRunResult[] = [];

  for (const step of example.steps) {
    const path = step.path.replace(/\{(\w+)\}/g, (_match: string, key: string) => {
      return context[key] ?? "missing";
    });

    const response = await fetch(`${BASE}${path}`, {
      method: step.method,
      headers: step.payload ? { "Content-Type": "application/json" } : undefined,
      body: step.payload ? JSON.stringify(step.payload) : undefined,
    });
    const body: unknown = await response.json().catch(() => null);

    if (typeof body === "object" && body !== null) {
      const record = body as Record<string, unknown>;
      for (const key of ["patch_id", "run_id"]) {
        if (typeof record[key] === "string") {
          context[key] = record[key] as string;
        }
      }
    }

    results.push({ http: response.status, body, value: readPath(body, example.status_path) });
  }

  return results;
}
