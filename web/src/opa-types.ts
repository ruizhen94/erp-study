// 与后端 app/schemas/opa.py 一一对应。
// 新增功能只新增文件：不改 types.ts / llm-types.ts / mcp-types.ts / rag-types.ts。
// 所有固定取值都用字面量联合类型，与后端 Literal 直接对齐，不需要映射层。

/** 调用角色：决定能调哪个工具、能不能审批 */
export type OpaRole = "viewer" | "buyer" | "purchase_manager" | "admin";

/** 工具名：与后端 OpaToolName 完全一致，写错在契约层就是 422 */
export type OpaToolName =
  | "erp.purchase.create_request"
  | "erp.purchase.cancel"
  | "erp.inventory.read"
  | "erp.purchase.bulk_write";

export type ToolRiskLevel = "read" | "low" | "medium" | "high" | "blocked";

export type PolicyAction = "allow" | "approval_required" | "deny";

export type PolicyNextStep = "run_tool" | "request_approval" | "finish_denied";

export type WorkflowNode = "write_back_erp" | "request_approval" | "finish_denied";

export type WriteBackStatus = "written" | "idempotent_hit" | "failed";

export type ApprovalStatus = "pending" | "approved" | "rejected";

/** 拒绝原因码：页面按码映射中文，不要拿 message 做判断 */
export type DenyReason =
  | "tool_blocked"
  | "role_not_allowed"
  | "missing_evidence"
  | "missing_idempotency_key";

/** 一条策略规则的命中情况 */
export interface RuleHit {
  order: number;
  name: string;
  passed: boolean;
  detail: string;
}

export interface PolicyDecision {
  decision_id: string;
  task_id: string;
  decision: PolicyAction;
  next_step: PolicyNextStep;
  route: WorkflowNode;
  policy_version: string;
  input_hash: string;
  deny_reasons: DenyReason[];
  rule_hits: RuleHit[];
  message: string;
}

/** 请求体：与 PolicyAttemptIn 对应（不含身份字段，身份走请求头） */
export interface PolicyAttempt {
  task_id: string;
  tool_name: OpaToolName;
  target_system: string;
  operation: "create" | "update" | "cancel";
  material_id: string | null;
  supplier_id: string | null;
  quantity: number | null;
  evidence_refs: string[];
  idempotency_key: string;
}

/** 后端回显的申请（字段与 PolicyAttemptOut 一致） */
export interface PolicyAttemptEcho extends PolicyAttempt {
  tool_name: OpaToolName;
}

export interface Approval {
  approval_id: string;
  task_id: string;
  decision_id: string;
  tool_name: string;
  risk_level: ToolRiskLevel;
  evidence_refs: string[];
  status: ApprovalStatus;
  requested_by: string;
  decided_by: string | null;
  comment: string | null;
  created_at: string;
}

export interface ApprovalGrant {
  grant_id: string;
  approval_id: string;
  decision_id: string;
  tool_name: string;
  approved_by: string;
  /** 只是「密钥在哪」的指针，不是密钥本身 */
  token_ref: string;
  issued_at: string;
}

export interface WriteBack {
  write_back_id: string;
  task_id: string;
  decision_id: string;
  tool_name: string;
  target_system: string;
  external_id: string;
  idempotency_key: string;
  status: WriteBackStatus;
  error_type: string | null;
}

export interface PolicyExecution {
  decision: PolicyDecision;
  write_back: WriteBack | null;
  approval: Approval | null;
  message: string;
}

export interface ApprovalDecision {
  approval: Approval;
  grant: ApprovalGrant | null;
  write_back: WriteBack | null;
  message: string;
}

export interface ToolContract {
  tool_name: string;
  mode: "read" | "write";
  risk_level: ToolRiskLevel;
  requires_approval: boolean;
  requires_idempotency_key: boolean;
  requires_evidence: boolean;
  required_roles: string[];
  description: string;
}

export interface PolicyCatalog {
  policy_version: string;
  package: string;
  rego: string;
  tools: ToolContract[];
}

// ---------- 教学版（对应 OpaTeachingDemoOut） ----------

export interface OpaStep {
  order: number;
  name: string;
  action: string;
  result: string;
}

export interface OpaConcept {
  name: string;
  meaning: string;
  why: string;
  example: string;
}

export interface OpaRule {
  order: number;
  name: string;
  question: string;
  failure: string;
}

export interface OpaCase {
  label: string;
  note: string;
  attempt: PolicyAttemptEcho;
  decision: PolicyDecision;
}

export interface OpaTeachingDemo {
  title: string;
  story: string;
  steps: OpaStep[];
  concepts: OpaConcept[];
  rules: OpaRule[];
  cases: OpaCase[];
  catalog: PolicyCatalog;
}

/** 身份：真实项目从登录态取，这里由表单模拟 */
export interface OpaIdentity {
  tenantId: string;
  role: OpaRole;
}
