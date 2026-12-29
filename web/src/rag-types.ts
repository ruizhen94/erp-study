// 与后端 app/schemas/rag.py 一一对应。
// 新增功能只新增文件：不改 types.ts / llm-types.ts / mcp-types.ts。
// 所有固定取值都用字面量联合类型，与后端 Literal 直接对齐，不需要映射层。

/** 检索角色：决定能检索到哪些语料（不是界面装饰） */
export type RagRole = "viewer" | "buyer" | "admin";

/** 风险等级：与 LLM、变更单模块共用同一组取值 */
export type RiskLevel = "low" | "medium" | "high";

/** 证据引用：复用后端 EvidenceRef 契约，字段一个不多一个不少 */
export interface RagEvidence {
  evidence_id: string;
  source_system: string;
  source_type: string;
  summary: string;
  permission_tags: string[];
}

/** 一条命中的语料片段 */
export interface RagChunk {
  chunk_id: string;
  doc_id: string;
  title: string;
  version: string;
  source_uri: string;
  summary: string;
  /** 关键词命中得分，只用于排查，不是概率，前端不做归一化 */
  score: number;
}

/** 检索过程回执：答不出来时先看这三个数 */
export interface RagRetrieval {
  question: string;
  top_k: number;
  matched: number;
  skipped_by_permission: number;
  /** true 表示没接向量库，走的是本地关键词召回 */
  degraded: boolean;
  chunks: RagChunk[];
}

export interface RagAnswer {
  answer: string;
  risk_level: RiskLevel;
  suggested_actions: string[];
  evidence: RagEvidence[];
  retrieval: RagRetrieval;
}

export interface RagCorpusItem {
  doc_id: string;
  title: string;
  version: string;
  source_uri: string;
  source_type: string;
  permission_tags: string[];
  chars: number;
}

export interface RagCorpus {
  total: number;
  items: RagCorpusItem[];
}

// ---------- 教学版（对应 RagTeachingDemoOut） ----------

export interface RagStep {
  order: number;
  name: string;
  action: string;
  result: string;
}

export interface RagConcept {
  name: string;
  meaning: string;
  why: string;
  example: string;
}

export interface RagRule {
  order: number;
  name: string;
  question: string;
  failure: string;
}

export interface RagTeachingDemo {
  title: string;
  story: string;
  question: string;
  steps: RagStep[];
  concepts: RagConcept[];
  rules: RagRule[];
  answer: RagAnswer;
  corpus: RagCorpus;
}

/** 身份：真实项目从登录态取，这里由表单模拟 */
export interface RagIdentity {
  tenantId: string;
  role: RagRole;
}
