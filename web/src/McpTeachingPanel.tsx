import { useEffect, useState } from "react";

import { describeMcpError, fetchMcpTeachingDemo } from "./mcp-api";
import type { McpTeachingDemoOut } from "./mcp-types";

import "./llm-panel.css";
import "./mcp-panel.css";

/**
 * 教学版面板：固定样例 + 讲解数据，打开即加载。
 *
 * 请求写法刻意用一个 effect 管一次请求：
 * - 依赖数组只放 reloadKey，按钮点一次就自增一次，不会因为状态变化重复发请求；
 * - 返回的清理函数把 cancelled 置真，卸载后回来的响应直接丢掉，
 *   避免「切模块后旧请求把新页面的结论覆盖掉」这种竞态。
 */
export default function McpTeachingPanel() {
  const [demo, setDemo] = useState<McpTeachingDemoOut | null>(null);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    // 一个 effect 管一次请求：reloadKey 变化就重跑，卸载时用 cancelled 丢弃晚到的响应
    let cancelled = false;

    setPending(true);
    setError(null);

    fetchMcpTeachingDemo()
      .then((data) => {
        if (!cancelled) {
          setDemo(data);
        }
      })
      .catch((exc: unknown) => {
        if (!cancelled) {
          setDemo(null);
          setError(describeMcpError(exc));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setPending(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  return (
    <section className="card">
      <div className="card__head">
        <h2>教学版：固定样例 + 协议讲解</h2>
        <button type="button" onClick={() => setReloadKey((key) => key + 1)} disabled={pending}>
          {pending ? "运行中…" : "重新运行"}
        </button>
      </div>

      <p className="hint">
        与下方实战版共用同一份能力注册表。区别是输入固定，并附带分层、概念与规则说明，
        适合先看懂协议，再自己调工具。
      </p>

      {error && (
        <div className="notice notice--error" role="alert">
          {error}
        </div>
      )}

      {demo && (
        <>
          <p>{demo.story}</p>

          <h3>四层结构（对应 app/models/mcp.py）</h3>
          <ol className="plain-list">
            {demo.layers.map((layer) => (
              <li key={layer.order}>
                <strong>{layer.name}</strong>：{layer.responsibility}
                <span className="hint-inline">源码锚点：{layer.anchor}</span>
              </li>
            ))}
          </ol>

          <h3>六个协议概念</h3>
          <dl className="mcp-concepts">
            {demo.concepts.map((concept) => (
              <div key={concept.name}>
                <dt>{concept.name}</dt>
                <dd>
                  <span className="mcp-role">{concept.protocol_role}</span>
                  <span className="hint-inline">{concept.why}</span>
                  <span className="hint-inline">
                    本例：<code>{concept.example}</code>
                  </span>
                </dd>
              </div>
            ))}
          </dl>

          <h3>六条服务端规则（按执行顺序）</h3>
          <ol className="plain-list">
            {demo.rules.map((rule) => (
              <li key={rule.order}>
                <strong>{rule.name}</strong>：{rule.question}
                <span className="hint-inline">不满足时：{rule.failure}</span>
              </li>
            ))}
          </ol>

          <h3>固定样例与真实调用</h3>
          <dl className="kv">
            <dt>查询条件</dt>
            <dd className="mono">
              {demo.sample.supplier_id} / {demo.sample.material_id}
            </dd>
            <dt>调用工具</dt>
            <dd className="mono">{demo.tool_call.tool}</dd>
            <dt>是否成功</dt>
            <dd>{demo.tool_call.ok ? "成功（ok=true）" : `失败（${demo.tool_call.error?.code}）`}</dd>
            <dt>request_id</dt>
            <dd className="mono">{demo.tool_call.request_id}</dd>
            <dt>租户身份</dt>
            <dd className="mono">
              {demo.tool_call.audit.tenant_id} / {demo.tool_call.audit.role}
            </dd>
          </dl>

          <h3>工具返回</h3>
          <pre className="json-box">{JSON.stringify(demo.tool_call.result, null, 2)}</pre>

          {demo.evidence && (
            <>
              <h3>转成证据（EvidenceRef）</h3>
              <pre className="json-box">{JSON.stringify(demo.evidence, null, 2)}</pre>
            </>
          )}

          <h3>渲染提示词（服务端只渲染，不执行）</h3>
          <pre className="json-box">{demo.prompt_text}</pre>

          <h3>原始报文对照</h3>
          {demo.rpc_examples.map((item) => (
            <div key={item.title}>
              <p className="hint">{item.title}</p>
              <pre className="json-box">{item.payload}</pre>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
