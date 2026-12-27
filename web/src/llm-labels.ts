// 状态文案的唯一来源：教学版与实战版共用，避免两处各写一套。
// 只用于展示；页面分支必须按 status 判断，不能解析 reason。

import type { LlmRouteStatus, LlmSummaryStatus } from "./llm-types";

/** 摘要状态文案：Record 让后端新增状态时前端编译报错 */
export const SUMMARY_TEXT: Record<LlmSummaryStatus, string> = {
  completed: "已生成摘要",
  approval_required: "等待人工审批",
  blocked: "路由拦截",
};

/** 路由状态文案 */
export const ROUTE_TEXT: Record<LlmRouteStatus, string> = {
  allowed: "允许调用",
  degraded: "已降级",
  approval_required: "需要审批",
  blocked: "已拦截",
};
