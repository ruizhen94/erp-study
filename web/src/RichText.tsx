// 轻量高亮：**红字** 重点 / 面试高频，__青字__ 难点 / 易错，`代码` 行内代码。
// 用 split 保留分隔符，避免引入 markdown 依赖。
const PATTERN = /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`)/g;

export function RichText({ text }: { text: string }) {
  return (
    <>
      {text.split(PATTERN).map((part, index) => {
        if (part.startsWith("**") && part.endsWith("**")) {
          return (
            <span key={index} style={{ color: "#d63384", fontWeight: 600 }}>
              {part.slice(2, -2)}
            </span>
          );
        }
        if (part.startsWith("__") && part.endsWith("__")) {
          return (
            <span key={index} style={{ color: "#0b7285" }}>
              {part.slice(2, -2)}
            </span>
          );
        }
        if (part.startsWith("`") && part.endsWith("`")) {
          return <code key={index}>{part.slice(1, -1)}</code>;
        }
        return <span key={index}>{part}</span>;
      })}
    </>
  );
}
