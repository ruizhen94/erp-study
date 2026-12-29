import { useEffect, useState } from "react";

import {
  describeMcpError,
  fetchMcpAudit,
  fetchMcpCatalog,
  readMcpResource,
  renderMcpPrompt,
} from "./mcp-api";
import type { McpAuditLogOut, McpCatalogOut, McpResourceOut } from "./mcp-types";

import "./llm-panel.css";
import "./mcp-panel.css";

const OUTCOME_TEXT: Record<string, string> = {
  ok: "成功",
  invalid_params: "参数不合法",
  forbidden: "越权",
  unsupported: "工具不存在",
  internal_error: "服务异常",
};

/**
 * 资源、提示词与审计面板。
 *
 * 这三样在 MCP 里分工不同，前端不能一把梭：
 * - 资源是只读文本，按 URI 读，不产生业务副作用；
 * - 提示词只渲染文本，真正调用模型的是上层应用；
 * - 审计是服务端记录，前端只读，用来还原「谁在什么时候调了什么」。
 */
export default function McpAssetsPanel() {
  const [catalog, setCatalog] = useState<McpCatalogOut | null>(null);
  const [resource, setResource] = useState<McpResourceOut | null>(null);
  const [promptText, setPromptText] = useState<string | null>(null);
  const [summary, setSummary] = useState("合同有效，单价 2850 CNY，版本 V3");
  const [audit, setAudit] = useState<McpAuditLogOut | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    // 资源和审计互不依赖，用 Promise.all 并发拉取，少一次串行等待
    let cancelled = false;

    Promise.all([fetchMcpCatalog("buyer"), fetchMcpAudit()])
      .then(([catalogData, auditData]) => {
        if (!cancelled) {
          setCatalog(catalogData);
          setAudit(auditData);
        }
      })
      .catch((exc: unknown) => {
        if (!cancelled) {
          setError(describeMcpError(exc));
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  async function handleReadResource(uri: string) {
    setPending(true);
    setError(null);

    try {
      // 资源是只读文本：读到就替换展示，不做缓存也不改业务状态
      setResource(await readMcpResource(uri));
    } catch (exc) {
      setResource(null);
      setError(describeMcpError(exc));
    } finally {
      setPending(false);
    }
  }

  async function handleRenderPrompt() {
    setPending(true);
    setError(null);

    try {
      // 只渲染成文本，不在这里调用模型：真正的模型调用属于上层应用
      const result = await renderMcpPrompt("summarize_contract", { contract_summary: summary });
      setPromptText(result.text);
    } catch (exc) {
      setPromptText(null);
      setError(describeMcpError(exc));
    } finally {
      setPending(false);
    }
  }

  async function handleRefreshAudit() {
    setPending(true);
    setError(null);

    try {
      setAudit(await fetchMcpAudit());
    } catch (exc) {
      setError(describeMcpError(exc));
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="card">
      <div className="card__head">
        <h2>资源、提示词与审计</h2>
        <button type="button" onClick={handleRefreshAudit} disabled={pending}>
          刷新审计
        </button>
      </div>

      {error && (
        <div className="notice notice--error" role="alert">
          {error}
        </div>
      )}

      <h3>资源（resources/list → resources/read）</h3>
      <div className="mcp-tools">
        {(catalog?.resources ?? []).map((item) => (
          <button
            key={item.uri}
            type="button"
            className="mcp-tool"
            onClick={() => void handleReadResource(item.uri)}
            disabled={pending}
          >
            <strong>{item.name}</strong>
            <small>
              {item.uri} · {item.mime_type}
            </small>
          </button>
        ))}
      </div>
      {resource && <pre className="json-box">{resource.text}</pre>}

      <h3>提示词（渲染不执行）</h3>
      <label>
        合同摘要参数
        <input value={summary} onChange={(event) => setSummary(event.target.value)} required />
      </label>
      <div className="actions">
        <button type="button" onClick={() => void handleRenderPrompt()} disabled={pending}>
          渲染 summarize_contract
        </button>
      </div>
      {promptText && <pre className="json-box">{promptText}</pre>}

      <h3>审计日志（最新 {audit?.total ?? 0} 条，读服务端记录）</h3>
      {audit && audit.entries.length > 0 ? (
        <table className="mcp-audit">
          <thead>
            <tr>
              <th>时间</th>
              <th>工具</th>
              <th>租户 / 角色</th>
              <th>结论</th>
              <th>耗时</th>
            </tr>
          </thead>
          <tbody>
            {audit.entries.slice(0, 8).map((entry) => (
              <tr key={entry.request_id}>
                <td className="mono">
                  {new Date(entry.created_at).toLocaleTimeString("zh-CN", { hour12: false })}
                </td>
                <td className="mono">{entry.tool}</td>
                <td className="mono">
                  {entry.tenant_id} / {entry.role}
                </td>
                <td>
                  <span className={`badge mcp-outcome mcp-outcome--${entry.outcome}`}>
                    {OUTCOME_TEXT[entry.outcome] ?? entry.outcome}
                  </span>
                </td>
                <td className="mono">{entry.latency_ms} ms</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="hint">还没有调用记录。先在上面的实战版调一次工具，再回来刷新。</p>
      )}
    </section>
  );
}
