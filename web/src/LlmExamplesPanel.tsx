import { useCallback, useEffect, useState } from "react";

import { LlmApiError, fetchExamples, runExample } from "./llm-api";
import type { ExampleCase, ExampleCatalogOut, ExampleRunResult } from "./llm-types";

import "./llm-panel.css";

/** 分组顺序：从业务到模型，和笔记的学习顺序一致 */
const CATEGORY_ORDER = ["purchase", "patch", "workflow", "llm"] as const;

const CATEGORY_TEXT: Record<(typeof CATEGORY_ORDER)[number], string> = {
  purchase: "采购决策",
  patch: "变更单",
  workflow: "工作流（LangGraph）",
  llm: "LLM 教学版与实战版",
};

interface LlmExamplesPanelProps {
  /** 只展示某一类示例；不传则展示全部 */
  category?: ExampleCase["category"];
  /** 面板标题，默认“示例库” */
  title?: string;
}

export default function LlmExamplesPanel({
  category,
  title = "示例库：所有演示过的例子",
}: LlmExamplesPanelProps) {
  const [catalog, setCatalog] = useState<ExampleCatalogOut | null>(null);
  const [outcomes, setOutcomes] = useState<Record<string, ExampleRunResult[]>>({});
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setCatalog(await fetchExamples());
    } catch (exc) {
      setCatalog(null);
      setError(
        exc instanceof LlmApiError
          ? `请求失败（${exc.status}）：${exc.message}`
          : "网络异常：确认后端用 app.llm_app:app 启动在 8000 端口。",
      );
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(example: ExampleCase) {
    setActiveKey(example.key);
    setError(null);

    try {
      const steps = await runExample(example);
      setOutcomes((prev) => ({ ...prev, [example.key]: steps }));
    } catch {
      setError(`样例“${example.title}”执行中断：检查后端是否在 8000 端口运行。`);
    } finally {
      setActiveKey(null);
    }
  }

  const visibleCases: ExampleCase[] =
    catalog?.cases.filter((item) => !category || item.category === category) ?? [];

  async function runAll() {
    for (const example of visibleCases) {
      await run(example);
    }
  }

  /** 只认两个证据：HTTP 状态码一致；业务结论与期望一致（错误码只看状态码） */
  function passed(example: ExampleCase, steps: ExampleRunResult[]): boolean {
    const last = steps[steps.length - 1];
    if (!last || last.http !== example.expected_http) {
      return false;
    }
    return last.http >= 400 || last.value === example.expect_status;
  }

  return (
    <section className="card">
      <div className="card__head">
        <h2>{title}</h2>
        <div className="toolbar">
          <button type="button" onClick={load}>
            重新加载
          </button>
          <button type="button" onClick={runAll} disabled={!catalog || activeKey !== null}>
            全部运行
          </button>
        </div>
      </div>

      <p className="hint">
        共 {catalog ? visibleCases.length : 0} 条
        {category ? "，只显示当前模块的示例" : "，覆盖采购决策、变更单、工作流与 LLM"}。
        点“运行”会真实调用后端接口；带占位符的步骤用上一步响应里的 patch_id / run_id 填充。
      </p>

      {error && (
        <div className="notice notice--error" role="alert">
          {error}
        </div>
      )}

      {(category ? [category] : CATEGORY_ORDER).map((group) => {
        const items = visibleCases.filter((item) => item.category === group);
        if (items.length === 0) {
          return null;
        }

        return (
          <div key={group}>
            <h3>{CATEGORY_TEXT[group]}</h3>
            <div className="examples">
              {items.map((example) => {
                const steps = outcomes[example.key];
                const last = steps ? steps[steps.length - 1] : undefined;
                const ok = steps ? passed(example, steps) : false;

                return (
                  <article className="example" key={example.key}>
                    <div className="example__head">
                      <strong>{example.title}</strong>
                      <button
                        type="button"
                        onClick={() => run(example)}
                        disabled={activeKey === example.key}
                      >
                        {activeKey === example.key ? "运行中…" : "运行"}
                      </button>
                    </div>

                    <p>{example.story}</p>
                    <p className="hint-inline">记住：{example.focus}</p>
                    <p className="example__meta mono">
                      期望 HTTP {example.expected_http} · {example.status_path}=
                      {example.expect_status}
                    </p>

                    {steps && (
                      <div
                        className={`example__result ${
                          ok ? "example__result--ok" : "example__result--fail"
                        }`}
                      >
                        <p>{ok ? "通过：实际结果与期望一致" : "不一致：检查接口或样例定义"}</p>
                        {steps.map((step, index) => (
                          <p className="mono" key={`${example.key}-${index}`}>
                            第 {index + 1} 步 HTTP {step.http}
                            {step.value ? ` · ${step.value}` : ""}
                          </p>
                        ))}
                        <details>
                          <summary>查看最后一步响应</summary>
                          <pre>{JSON.stringify(last?.body ?? null, null, 2)}</pre>
                        </details>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </div>
        );
      })}
    </section>
  );
}
