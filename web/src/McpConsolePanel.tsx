import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import { describeMcpError, callMcpTool, fetchMcpCatalog } from "./mcp-api";
import type {
  JsonSchemaProperty,
  McpCatalogOut,
  McpRole,
  McpToolCallOut,
  McpToolInfo,
} from "./mcp-types";

import "./llm-panel.css";
import "./mcp-panel.css";

// 演示用默认值：真实项目里这些来自路由参数或上一次查询结果，不该写死在组件里
const DEMO_DEFAULTS: Record<string, string> = {
  supplier_id: "SUPPLIER-123",
  material_id: "MOTOR-42",
};

function seedArguments(properties: Record<string, JsonSchemaProperty>): Record<string, string> {
  const next: Record<string, string> = {};
  for (const key of Object.keys(properties)) {
    next[key] = DEMO_DEFAULTS[key] ?? "";
  }
  return next;
}

/**
 * 实战版面板：身份 + 能力清单 + 工具调用。
 *
 * 三个 React 侧的关键点：
 * 1. 能力清单随角色变化 → 用 role 做 effect 依赖，切换角色自动重新 list_tools；
 * 2. 表单按 input_schema 动态生成 → 工具换成别的字段结构也能用，不用改组件；
 * 3. HTTP 200 也可能失败（ok=false）→ 结果区必须按 ok / error.code 分支，不能只看网络。
 */
export default function McpConsolePanel() {
  const [role, setRole] = useState<McpRole>("buyer");
  const [tenant, setTenant] = useState("tenant-demo");
  const [catalog, setCatalog] = useState<McpCatalogOut | null>(null);
  const [catalogPending, setCatalogPending] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [arguments_, setArguments] = useState<Record<string, string>>({});
  const [call, setCall] = useState<McpToolCallOut | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // 卸载或角色切换后，晚到的响应会被丢弃，避免旧角色的清单覆盖新角色
    let cancelled = false;

    setCatalogPending(true);
    setCatalogError(null);

    fetchMcpCatalog(role)
      .then((data) => {
        if (cancelled) {
          return;
        }
        setCatalog(data);
        // 角色切换后原来的工具可能已经不可见，回退到第一个可用工具
        setSelectedName((current) => {
          if (current && data.tools.some((tool) => tool.name === current)) {
            return current;
          }
          return data.tools[0]?.name ?? null;
        });
      })
      .catch((exc: unknown) => {
        if (!cancelled) {
          setCatalog(null);
          setCatalogError(describeMcpError(exc));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setCatalogPending(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [role]);

  const selected: McpToolInfo | undefined = catalog?.tools.find(
    (tool) => tool.name === selectedName,
  );
  // 表单字段完全来自后端 schema，前端不硬编码 supplier_id / material_id
  const properties = selected?.input_schema.properties ?? {};

  // 换工具 = 换输入契约，旧参数与旧结论必须一起清掉，否则会出现「参数对不上工具」的假结果
  useEffect(() => {
    setArguments(seedArguments(selected?.input_schema.properties ?? {}));
    setCall(null);
    setError(null);
  }, [selected]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) {
      return;
    }

    setPending(true);
    setError(null);

    try {
      // 信封照收：ok=false 不抛异常，交给结果区按 error.code 展示
      const result = await callMcpTool(selected.name, arguments_, { tenantId: tenant, role });
      setCall(result);
    } catch (exc) {
      setCall(null);
      setError(describeMcpError(exc));
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="card">
      <div className="card__head">
        <h2>实战版：能力清单 + 工具调用</h2>
        <span className="hint-inline">
          {catalog
            ? `${catalog.server.name} v${catalog.server.version}（MCP ${catalog.server.protocol_version}）`
            : "等待能力清单…"}
        </span>
      </div>

      <p className="hint">
        身份走请求头 <code>X-Mcp-Tenant</code> / <code>X-Mcp-Role</code>。切换角色会重新拉取能力清单：
        viewer 只能看到 <code>contract_status</code>，看不到带价格的工具。
      </p>

      <div className="grid">
        <label>
          租户（X-Mcp-Tenant）
          <input value={tenant} onChange={(event) => setTenant(event.target.value)} required />
        </label>
        <label>
          角色（X-Mcp-Role）
          <select value={role} onChange={(event) => setRole(event.target.value as McpRole)}>
            <option value="viewer">viewer：只读状态，最小权限</option>
            <option value="buyer">buyer：采购判断与证据生成</option>
            <option value="admin">admin：与 buyer 相同，可看审计</option>
          </select>
        </label>
      </div>

      {catalogError && (
        <div className="notice notice--error" role="alert">
          {catalogError}
        </div>
      )}

      {catalogPending && <p className="hint">正在拉取能力清单…</p>}

      {catalog && (
        <>
          <h3>可用工具（{catalog.tools.length} 个，按角色过滤）</h3>
          <div className="mcp-tools">
            {catalog.tools.map((tool) => (
              <button
                key={tool.name}
                type="button"
                className={tool.name === selectedName ? "mcp-tool is-active" : "mcp-tool"}
                onClick={() => setSelectedName(tool.name)}
              >
                <strong>{tool.name}</strong>
                <small>
                  {tool.title} · 角色 {tool.allowed_roles.join(" / ")}
                  {tool.read_only ? " · 只读" : ""}
                </small>
              </button>
            ))}
          </div>

          {selected && (
            <form onSubmit={handleSubmit}>
              <h3>{selected.title}：按 input_schema 生成表单</h3>
              <p className="hint">{selected.description}</p>

              <div className="grid">
                {Object.entries(properties).map(([key, property]) => (
                  <label key={key}>
                    {key}
                    {property.description ? `（${property.description}）` : ""}
                    <input
                      value={arguments_[key] ?? ""}
                      onChange={(event) =>
                        setArguments((current) => ({ ...current, [key]: event.target.value }))
                      }
                      maxLength={property.maxLength}
                      required={selected.input_schema.required?.includes(key)}
                    />
                  </label>
                ))}
              </div>

              <div className="actions">
                <button type="submit" disabled={pending || catalogPending}>
                  {pending ? "调用中…" : `调用 ${selected.name}`}
                </button>
              </div>
            </form>
          )}

          <details>
            <summary>这个工具的输入 Schema（后端 Pydantic 生成）</summary>
            <pre className="json-box">{JSON.stringify(selected?.input_schema, null, 2)}</pre>
          </details>
        </>
      )}

      {error && (
        <div className="notice notice--error" role="alert">
          {error}
        </div>
      )}

      {call && (
        <div className={call.ok ? "example__result example__result--ok" : "example__result example__result--fail"}>
          <p>
            <strong>HTTP 200 · ok={String(call.ok)}</strong> · request_id{" "}
            <span className="mono">{call.request_id}</span> · 耗时 {call.audit.latency_ms} ms
          </p>
          <p className="hint">
            审计结论 {call.audit.outcome} · tags {call.audit.tags.join(", ")}
          </p>

          {call.error ? (
            <>
              <p>
                错误码 <span className="mono">{call.error.code}</span>：{call.error.message}
              </p>
              <pre className="json-box">{JSON.stringify(call.error.data, null, 2)}</pre>
            </>
          ) : (
            <pre className="json-box">{JSON.stringify(call.result, null, 2)}</pre>
          )}
        </div>
      )}
    </section>
  );
}
