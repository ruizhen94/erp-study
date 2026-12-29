import { useState } from "react";

import { decideApproval, describeOpaError, evaluatePolicy, executePolicy } from "./opa-api";
import type {
  ApprovalDecision,
  DenyReason,
  OpaIdentity,
  OpaRole,
  OpaToolName,
  PolicyAction,
  PolicyAttempt,
  PolicyDecision,
  PolicyExecution,
} from "./opa-types";

import "./llm-panel.css";
import "./opa-panel.css";

const DECISION_TEXT: Record<PolicyAction, string> = {
  allow: "允许执行",
  approval_required: "需要审批",
  deny: "拒绝",
};

const DENY_TEXT: Record<DenyReason, string> = {
  tool_blocked: "工具被永久封禁",
  role_not_allowed: "角色不在允许列表",
  missing_evidence: "缺少证据",
  missing_idempotency_key: "缺少幂等键",
};

const ROLE_TEXT: Record<OpaRole, string> = {
  viewer: "viewer（只读，不能写回）",
  buyer: "buyer（可发起写回，不能审批）",
  purchase_manager: "purchase_manager（可审批）",
  admin: "admin（可审批）",
};

const TOOL_TEXT: Record<OpaToolName, string> = {
  "erp.purchase.create_request": "创建采购申请（high，需审批）",
  "erp.purchase.cancel": "取消采购申请（medium，免审批）",
  "erp.inventory.read": "读取库存（read，只读）",
  "erp.purchase.bulk_write": "批量写回（blocked，永久拒绝）",
};

const TOOL_NAMES = Object.keys(TOOL_TEXT) as OpaToolName[];

/** 预设：把三条路由 + 两个拒绝原因摆到一键可达的位置 */
const PRESETS: {
  label: string;
  tool: OpaToolName;
  role: OpaRole;
  evidence: boolean;
  key: boolean;
  taskId: string;
}[] = [
  {
    label: "高风险写回（审批）",
    tool: "erp.purchase.create_request",
    role: "buyer",
    evidence: true,
    key: true,
    taskId: "task_motor42_001",
  },
  {
    label: "中风险取消（直接写回）",
    tool: "erp.purchase.cancel",
    role: "buyer",
    evidence: true,
    key: true,
    taskId: "task_cancel_001",
  },
  {
    label: "缺证据（拒绝）",
    tool: "erp.purchase.create_request",
    role: "buyer",
    evidence: false,
    key: true,
    taskId: "task_no_evidence_001",
  },
  {
    label: "blocked 工具（拒绝）",
    tool: "erp.purchase.bulk_write",
    role: "admin",
    evidence: true,
    key: true,
    taskId: "task_blocked_001",
  },
  {
    label: "只读库存（允许）",
    tool: "erp.inventory.read",
    role: "viewer",
    evidence: false,
    key: false,
    taskId: "task_read_001",
  },
];

function buildAttempt(
  toolName: OpaToolName,
  taskId: string,
  materialId: string,
  supplierId: string,
  quantity: string,
  withEvidence: boolean,
  withKey: boolean,
): PolicyAttempt {
  const material = materialId.trim();
  const supplier = supplierId.trim();
  const parsed = Number(quantity);
  return {
    task_id: taskId.trim(),
    tool_name: toolName,
    target_system: "ERP",
    operation: toolName === "erp.purchase.cancel" ? "cancel" : "create",
    material_id: material || null,
    supplier_id: supplier || null,
    quantity: Number.isFinite(parsed) && parsed > 0 ? parsed : null,
    evidence_refs: withEvidence ? ["ev_inventory", "ev_contract"] : [],
    // 幂等键由业务字段生成，和后端 build_idempotency_key 的输出格式一致
    idempotency_key: withKey ? `purchase:${taskId.trim()}:${material}:${supplier}` : "",
  };
}

/**
 * 实战版面板：改身份、改工具、改凭据，真实调用后端。
 *
 * 三个 React 细节：
 * 1. 结论 / 执行结果 / 审批结果分三块存，避免「有决策没执行」的中间态被误读；
 * 2. 任何输入变化都清空旧结果——否则会出现「表单是 viewer、结论来自 buyer」的假象；
 * 3. 规则表格用规则名做 key，不用数组下标，规则增减时行状态不会错位。
 */
export default function OpaConsolePanel() {
  const [identity, setIdentity] = useState<OpaIdentity>({ tenantId: "hy-equipment", role: "buyer" });
  const [toolName, setToolName] = useState<OpaToolName>("erp.purchase.create_request");
  const [taskId, setTaskId] = useState("task_motor42_001");
  const [materialId, setMaterialId] = useState("MOTOR-42");
  const [supplierId, setSupplierId] = useState("SUP-ACME");
  const [quantity, setQuantity] = useState("12");
  const [withEvidence, setWithEvidence] = useState(true);
  const [withKey, setWithKey] = useState(true);

  const [decision, setDecision] = useState<PolicyDecision | null>(null);
  const [execution, setExecution] = useState<PolicyExecution | null>(null);
  const [approvalResult, setApprovalResult] = useState<ApprovalDecision | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function clearResults() {
    setDecision(null);
    setExecution(null);
    setApprovalResult(null);
    setError(null);
  }

  function currentAttempt(): PolicyAttempt {
    return buildAttempt(toolName, taskId, materialId, supplierId, quantity, withEvidence, withKey);
  }

  async function runEvaluate() {
    setPending(true);
    setError(null);
    setApprovalResult(null);
    try {
      const result = await evaluatePolicy(currentAttempt(), identity);
      setDecision(result);
      setExecution(null);
    } catch (exc) {
      setDecision(null);
      setExecution(null);
      setError(describeOpaError(exc));
    } finally {
      setPending(false);
    }
  }

  async function runExecute() {
    setPending(true);
    setError(null);
    setApprovalResult(null);
    try {
      const result = await executePolicy(currentAttempt(), identity);
      setDecision(result.decision);
      setExecution(result);
    } catch (exc) {
      setExecution(null);
      setError(describeOpaError(exc));
    } finally {
      setPending(false);
    }
  }

  async function runDecide(action: "approve" | "reject") {
    const approvalId = execution?.approval?.approval_id;
    if (!approvalId) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      setApprovalResult(await decideApproval(approvalId, action, identity));
    } catch (exc) {
      setError(describeOpaError(exc));
    } finally {
      setPending(false);
    }
  }

  function applyPreset(preset: (typeof PRESETS)[number]) {
    setToolName(preset.tool);
    setIdentity((current) => ({ ...current, role: preset.role }));
    setTaskId(preset.taskId);
    setWithEvidence(preset.evidence);
    setWithKey(preset.key);
    clearResults();
  }

  const approval = execution?.approval;
  const canDecide = approval?.status === "pending" && approvalResult === null;

  return (
    <section className="card">
      <div className="card__head">
        <h2>实战版：评估 → 执行 → 审批</h2>
        <span className="hint-inline">POST /opa/evaluate、/opa/execute、/opa/approvals/:id/decide</span>
      </div>

      <div className="grid">
        <label>
          租户（X-Opa-Tenant）
          <input
            value={identity.tenantId}
            onChange={(event) => {
              setIdentity((current) => ({ ...current, tenantId: event.target.value }));
              clearResults();
            }}
          />
        </label>
        <label>
          角色（X-Opa-Role）
          <select
            value={identity.role}
            onChange={(event) => {
              setIdentity((current) => ({ ...current, role: event.target.value as OpaRole }));
              clearResults();
            }}
          >
            {(Object.keys(ROLE_TEXT) as OpaRole[]).map((role) => (
              <option key={role} value={role}>
                {ROLE_TEXT[role]}
              </option>
            ))}
          </select>
        </label>
        <label>
          工具
          <select
            value={toolName}
            onChange={(event) => {
              setToolName(event.target.value as OpaToolName);
              clearResults();
            }}
          >
            {TOOL_NAMES.map((name) => (
              <option key={name} value={name}>
                {TOOL_TEXT[name]}
              </option>
            ))}
          </select>
        </label>
        <label>
          任务 ID
          <input
            value={taskId}
            onChange={(event) => {
              setTaskId(event.target.value);
              clearResults();
            }}
          />
        </label>
        <label>
          物料编码
          <input
            value={materialId}
            onChange={(event) => {
              setMaterialId(event.target.value);
              clearResults();
            }}
          />
        </label>
        <label>
          供应商编码
          <input
            value={supplierId}
            onChange={(event) => {
              setSupplierId(event.target.value);
              clearResults();
            }}
          />
        </label>
        <label>
          数量
          <input
            value={quantity}
            onChange={(event) => {
              setQuantity(event.target.value);
              clearResults();
            }}
          />
        </label>
      </div>

      <div className="actions">
        <label className="opa-check">
          <input
            type="checkbox"
            checked={withEvidence}
            onChange={(event) => {
              setWithEvidence(event.target.checked);
              clearResults();
            }}
          />
          带证据（2 条）
        </label>
        <label className="opa-check">
          <input
            type="checkbox"
            checked={withKey}
            onChange={(event) => {
              setWithKey(event.target.checked);
              clearResults();
            }}
          />
          带幂等键
        </label>
      </div>

      <div className="actions">
        <button type="button" onClick={runEvaluate} disabled={pending}>
          {pending ? "请求中…" : "① 评估"}
        </button>
        <button type="button" onClick={runExecute} disabled={pending}>
          ② 执行
        </button>
        {PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            className="opa-preset"
            onClick={() => applyPreset(preset)}
            disabled={pending}
          >
            {preset.label}
          </button>
        ))}
      </div>

      <p className="hint">
        身份走请求头，两个头都必填：漏传会 422（不是空结果）。<br />
        连点两次「执行」：第一次生成审批单，第二次返回同一张单；审批通过后再执行会命中幂等缓存。
      </p>

      {error && (
        <div className="notice notice--error" role="alert">
          {error}
        </div>
      )}

      {decision && (
        <>
          <h3>
            策略决策
            <span className={`badge opa-decision--${decision.decision}`}>
              {decision.decision} · {DECISION_TEXT[decision.decision]}
            </span>
          </h3>
          <p className="opa-answer">{decision.message}</p>

          <dl className="kv">
            <dt>decision_id</dt>
            <dd className="mono">{decision.decision_id}</dd>
            <dt>next_step → route</dt>
            <dd className="mono">
              {decision.next_step} → {decision.route}
            </dd>
            <dt>策略版本</dt>
            <dd className="mono">{decision.policy_version}</dd>
            <dt>input_hash</dt>
            <dd className="mono opa-hash">{decision.input_hash}</dd>
            <dt>拒绝原因</dt>
            <dd>
              {decision.deny_reasons.length === 0
                ? "无"
                : decision.deny_reasons.map((reason) => (
                    <span className="opa-deny" key={reason}>
                      {reason}（{DENY_TEXT[reason]}）
                    </span>
                  ))}
            </dd>
          </dl>

          <table className="opa-table">
            <thead>
              <tr>
                <th>#</th>
                <th>规则</th>
                <th>结果</th>
                <th>说明</th>
              </tr>
            </thead>
            <tbody>
              {decision.rule_hits.map((hit) => (
                <tr key={hit.name}>
                  <td>{hit.order}</td>
                  <td className="mono">{hit.name}</td>
                  <td>
                    <span className={hit.passed ? "opa-pass" : "opa-fail"}>
                      {hit.passed ? "通过" : "不通过"}
                    </span>
                  </td>
                  <td>{hit.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {execution && (
        <>
          <h3>执行结果</h3>
          <p className="opa-answer">{execution.message}</p>

          {execution.write_back && (
            <dl className="kv">
              <dt>写回状态</dt>
              <dd>
                <span className={`badge opa-write--${execution.write_back.status}`}>
                  {execution.write_back.status}
                </span>
              </dd>
              <dt>外部单号</dt>
              <dd className="mono">{execution.write_back.external_id || "（失败，无单号）"}</dd>
              <dt>幂等键</dt>
              <dd className="mono">{execution.write_back.idempotency_key}</dd>
              {execution.write_back.error_type && (
                <>
                  <dt>错误类型</dt>
                  <dd className="mono">{execution.write_back.error_type}</dd>
                </>
              )}
            </dl>
          )}

          {approval && (
            <>
              <h3>审批单</h3>
              <dl className="kv">
                <dt>approval_id</dt>
                <dd className="mono">{approval.approval_id}</dd>
                <dt>状态</dt>
                <dd>
                  <span className={`badge opa-approval--${approval.status}`}>{approval.status}</span>
                </dd>
                <dt>风险 / 发起人</dt>
                <dd>
                  {approval.risk_level} / {approval.requested_by}
                </dd>
                <dt>证据</dt>
                <dd className="opa-tags">
                  {approval.evidence_refs.map((ref) => (
                    <span className="opa-tag" key={ref}>
                      {ref}
                    </span>
                  ))}
                </dd>
              </dl>

              {canDecide && (
                <div className="actions">
                  <button type="button" onClick={() => runDecide("approve")} disabled={pending}>
                    批准（需 purchase_manager / admin）
                  </button>
                  <button
                    type="button"
                    className="opa-preset"
                    onClick={() => runDecide("reject")}
                    disabled={pending}
                  >
                    拒绝
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}

      {approvalResult && (
        <>
          <h3>审批处理</h3>
          <p className="opa-answer">{approvalResult.message}</p>
          <dl className="kv">
            <dt>审批状态</dt>
            <dd>
              <span className={`badge opa-approval--${approvalResult.approval.status}`}>
                {approvalResult.approval.status}
              </span>
            </dd>
            <dt>处理人</dt>
            <dd>{approvalResult.approval.decided_by ?? "—"}</dd>
            {approvalResult.grant && (
              <>
                <dt>授权</dt>
                <dd className="mono">
                  {approvalResult.grant.grant_id}（{approvalResult.grant.token_ref}）
                </dd>
              </>
            )}
            {approvalResult.write_back && (
              <>
                <dt>写回</dt>
                <dd>
                  <span className={`badge opa-write--${approvalResult.write_back.status}`}>
                    {approvalResult.write_back.status}
                  </span>
                  <span className="mono">　{approvalResult.write_back.external_id}</span>
                </dd>
              </>
            )}
          </dl>
        </>
      )}

      {(execution || approvalResult) && (
        <details>
          <summary>查看后端返回的原始 JSON</summary>
          <pre className="json-box">
            {JSON.stringify(approvalResult ?? execution, null, 2)}
          </pre>
        </details>
      )}
    </section>
  );
}
