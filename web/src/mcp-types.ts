// 与后端 app/schemas/mcp.py 一一对应。
// 单独放一个文件：不改动 types.ts / llm-types.ts，新增功能只新增文件。
// 工具名、角色、状态全部用字面量联合类型，和后端 Literal 一一对齐，不需要映射层。

/** 工具名：与 MCP 协议要求的 ^[a-zA-Z0-9_-]{1,64}$ 一致 */
export type McpToolName = "contract_lookup" | "contract_evidence" | "contract_status";

/** 调用角色：能力清单按角色过滤 */
export type McpRole = "viewer" | "buyer" | "admin";

/** 合同状态：not_found 是业务结论，不是错误 */
export type ContractStatus = "active" | "expired" | "not_found";

/** 审计结论：前端按这个分支，不用解析 error.code */
export type McpOutcome = "ok" | "invalid_params" | "forbidden" | "unsupported" | "internal_error";

/** Pydantic 生成的 JSON Schema 片段：只用到的字段 */
export interface JsonSchemaProperty {
  type?: string;
  title?: string;
  description?: string;
  minLength?: number;
  maxLength?: number;
}

export interface JsonSchemaObject {
  title?: string;
  type?: string;
  properties?: Record<string, JsonSchemaProperty>;
  required?: string[];
}

/** 工具元数据：input_schema 用来动态生成表单 */
export interface McpToolInfo {
  name: McpToolName;
  title: string;
  description: string;
  input_schema: JsonSchemaObject;
  output_schema: JsonSchemaObject;
  allowed_roles: McpRole[];
  read_only: boolean;
}

export interface McpResourceInfo {
  uri: string;
  name: string;
  description: string;
  mime_type: string;
}

export interface McpPromptInfo {
  name: string;
  description: string;
  arguments: string[];
}

export interface McpServerInfo {
  name: string;
  version: string;
  protocol_version: string;
  transport: string;
  capabilities: { tools: boolean; resources: boolean; prompts: boolean };
}

export interface McpCatalogOut {
  server: McpServerInfo;
  tools: McpToolInfo[];
  resources: McpResourceInfo[];
  prompts: McpPromptInfo[];
}

/** JSON-RPC 风格错误：code 是协议码 */
export interface McpRpcError {
  code: number;
  message: string;
  data: Record<string, unknown> | null;
}

export interface McpAuditEntry {
  request_id: string;
  tool: string;
  tenant_id: string;
  role: McpRole;
  outcome: McpOutcome;
  latency_ms: number;
  tags: string[];
  created_at: string;
}

/** 调用信封：HTTP 恒为 200，成功失败看 ok */
export interface McpToolCallOut {
  ok: boolean;
  request_id: string;
  tool: string;
  result: Record<string, unknown> | null;
  error: McpRpcError | null;
  audit: McpAuditEntry;
}

export interface McpAuditLogOut {
  total: number;
  entries: McpAuditEntry[];
}

export interface McpResourceOut {
  uri: string;
  mime_type: string;
  text: string;
}

export interface McpPromptOut {
  name: string;
  text: string;
  arguments: string[];
}

/** 身份：真实项目从登录态取，这里由表单模拟 */
export interface McpIdentity {
  tenantId: string;
  role: McpRole;
}

// ---------- 教学版（对应 McpTeachingDemoOut） ----------

export interface McpLayer {
  order: number;
  name: string;
  responsibility: string;
  anchor: string;
}

export interface McpConcept {
  name: string;
  protocol_role: string;
  why: string;
  example: string;
}

export interface McpRule {
  order: number;
  name: string;
  question: string;
  failure: string;
}

export interface McpRpcExample {
  title: string;
  payload: string;
}

export interface McpTeachingDemoOut {
  title: string;
  story: string;
  layers: McpLayer[];
  concepts: McpConcept[];
  rules: McpRule[];
  sample: { supplier_id: string; material_id: string };
  tool_call: McpToolCallOut;
  evidence: Record<string, unknown> | null;
  prompt_text: string;
  rpc_examples: McpRpcExample[];
}
