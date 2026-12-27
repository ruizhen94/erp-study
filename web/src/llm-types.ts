// 与后端 app/schemas/llm_summary.py 一一对应。
// 单独放一个文件：不改动现有的 types.ts，新增功能只新增文件。
// 通用类型仍复用 types.ts，避免两套 RiskLevel 漂移。

import type { RiskLevel } from "./types";

/** 数据敏感级别：决定哪些模型有资格处理 */
export type LlmSensitivity = "public" | "internal" | "confidential" | "restricted";

/** 质量档：降级时后端返回实际选中的档位 */
export type LlmQualityTier = "fast" | "standard" | "high" | "regulated";

/** 路由状态：blocked / approval_required 都是 200 的业务结果 */
export type LlmRouteStatus = "allowed" | "degraded" | "approval_required" | "blocked";

/** 摘要用例状态：只有 completed 才有内容和成本 */
export type LlmSummaryStatus = "completed" | "approval_required" | "blocked";

/** POST /llm/purchase-summary 的入参 */
export interface PurchaseSummaryIn {
  task_id: string;
  tenant_id: string;
  data_sensitivity: LlmSensitivity;
  evidence_text: string;
  context_tokens?: number;
  expected_output_tokens?: number;
  /** 后端是 Decimal，JSON 里用字符串避免浮点误差 */
  budget_limit?: string;
  minimum_quality?: LlmQualityTier;
  allowed_quality_degradation?: boolean;
  risk_level?: RiskLevel;
}

/** 路由结论：前端只按 status 分支，reason 只用于展示 */
export interface LlmRouteDecision {
  status: LlmRouteStatus;
  model_alias: string | null;
  reason: string;
  estimated_cost: string;
  requested_quality: LlmQualityTier;
  selected_quality: LlmQualityTier | null;
  quality_degraded: boolean;
}

/** 真实用量与成本：仅 completed 时有值 */
export interface LlmCostTag {
  model_alias: string;
  route_status: LlmRouteStatus;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  cost: string;
}

/** 摘要结果：content / cost_tag 为 null 表示没有调用模型，不是加载失败 */
export interface PurchaseSummaryOut {
  status: LlmSummaryStatus;
  decision: LlmRouteDecision;
  content: string | null;
  cost_tag: LlmCostTag | null;
}

// ---------- 教学版演示（对应后端 app/schemas/llm_teaching.py） ----------

/** 单文件五段分层中的一段 */
export interface TeachingLayer {
  order: number;
  name: string;
  responsibility: string;
  anchor: string;
}

/** 路由规则链中的一条 */
export interface TeachingRule {
  order: number;
  name: string;
  question: string;
  failure: string;
}

/** GET /llm/teaching-demo 的出参：讲解数据 + 固定样例 + 真实结论 */
export interface TeachingDemoOut {
  title: string;
  story: string;
  layers: TeachingLayer[];
  rules: TeachingRule[];
  sample: PurchaseSummaryIn;
  result: PurchaseSummaryOut;
}

// ---------- 示例库（对应后端 app/schemas/llm_examples.py） ----------

export type ExampleCategory = "purchase" | "patch" | "workflow" | "llm";

export interface ExampleStep {
  method: "GET" | "POST";
  /** 后端路径，可能含 {patch_id} 这类占位符 */
  path: string;
  payload: Record<string, unknown> | null;
}

/** 一条可重放的示例：请求定义 + 验收断言 */
export interface ExampleCase {
  key: string;
  category: ExampleCategory;
  title: string;
  story: string;
  focus: string;
  steps: ExampleStep[];
  expected_http: number;
  status_path: string;
  expect_status: string;
}

export interface ExampleCatalogOut {
  total: number;
  cases: ExampleCase[];
}

/** 单步执行结果：http 是状态码，value 是按 status_path 取到的结论 */
export interface ExampleRunResult {
  http: number;
  body: unknown;
  value: string | null;
}
