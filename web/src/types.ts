// 与后端 app/schemas/evidence.py 一一对应的类型。
// 后端用 Literal / Enum 约束取值，这里用联合类型表达，效果相同：写错就编译报错。

export type EvidenceSourceType =
  | "inventory"
  | "contract"
  | "budget"
  | "document"
  | "metric";

export type Operation = "create" | "update" | "close";

export type RiskLevel = "low" | "medium" | "high";

export type PatchStatus =
  | "drafted"
  | "pending_approval"
  | "approved"
  | "rejected"
  | "written"
  | "failed";

export interface EvidenceRef {
  evidence_id: string;
  source_system: string;
  source_type: EvidenceSourceType;
  summary: string;
  /** 后端有默认空列表，入参可以不传 */
  permission_tags?: string[];
}

/** 采购变更负载。unit_price 是字符串：后端用 Decimal，JSON 里不做浮点转换。 */
export interface PurchaseRequestChange {
  material_id: string;
  supplier_id: string;
  quantity: number;
  unit_price: string;
  budget_owner: string;
}

/** 起草入参：只能提供“业务意图”。patch_id / 风险 / 审批 / 状态都由后端算。 */
export interface PatchDraftIn {
  task_id?: string | null;
  title?: string | null;
  target_system: string;
  target_object: string;
  operation: Operation;
  proposed_change: PurchaseRequestChange;
  evidence_refs: EvidenceRef[];
  summary?: string | null;
}

/** 出参：完整业务变更单，字段全部由后端填好后返回。 */
export interface BusinessPatch {
  patch_id: string;
  task_id: string | null;
  title: string | null;
  target_system: string;
  target_object: string;
  operation: Operation;
  proposed_change: PurchaseRequestChange;
  evidence_refs: EvidenceRef[];
  risk_level: RiskLevel;
  approval_required: boolean;
  idempotency_key: string;
  status: PatchStatus;
  summary: string | null;
  schema_version: string;
  created_at: string;
}

// ---------- 采购异常处理（对应后端 app/schemas/purchase.py） ----------

/** 决策动作：只有这两种，写错就编译报错 */
export type ActionName = "create_purchase_request" | "hold";

/** POST /purchases/agent/handle 的入参 */
export interface PurchaseRequestIn {
  action: ActionName;
  material_id: string;
  supplier_id: string;
  quantity: number;
  requester: string;
}

/** 决策出参：total_amount 是字符串，后端用 Decimal 避免浮点误差 */
export interface PurchaseDecisionOut {
  action: ActionName;
  reason: string;
  purchase_no: string | null;
  total_amount: string | null;
}

// ---------- 采购工作流（对应后端 app/schemas/workflow.py / app/graphs/purchase_graph.py） ----------

/** 工作流整体状态：前端据此决定渲染「审批按钮」还是「结果卡片」 */
export type WorkflowStatus =
  | "pending_approval"
  | "completed"
  | "denied"
  | "rejected"
  | "failed";

/** 审批动作：与后端 WorkflowDecision 一一对应 */
export type WorkflowDecision = "approved" | "rejected";

/** 审批节点的结果，由后端图内部判定 */
export type WorkflowApprovalStatus =
  | "not_started"
  | "pending"
  | "not_required"
  | "approved"
  | "rejected";

/** POST /workflows/purchase/run 的入参：只给业务意图，走哪条分支由图决定 */
export interface WorkflowRunIn {
  task_id: string;
  material_id: string;
  supplier_id: string;
  quantity: number;
}

/** 审批节点移交给外部系统的信息（interrupt 的载荷） */
export interface WorkflowApprovalPayload {
  task_id: string;
  title: string;
  patch: {
    target_system: string;
    operation: string;
    material_id: string;
    supplier_id: string;
    quantity: number;
    idempotency_key: string;
  };
}

/** 写回 ERP 的结果：success / timeout */
export interface WorkflowWritebackResult {
  status: "success" | "timeout";
  external_id?: string;
  idempotency_key: string;
}

/** 工作流运行结果：node_path 是已经过的节点，按执行顺序 */
export interface WorkflowRunOut {
  run_id: string;
  task_id: string;
  status: WorkflowStatus;
  node_path: string[];
  approval_status: WorkflowApprovalStatus;
  approval_payload: WorkflowApprovalPayload | null;
  writeback_result: WorkflowWritebackResult | null;
}
