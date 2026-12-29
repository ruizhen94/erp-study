# 变更单前端工程：从"能跑"到"可维护"

> 配套代码在 `web/`，后端契约见 `3.证据与变更单分层重构.md`。
> 本文按"架构决策 → 重难点拆解 → 踩坑 → 演进"的顺序写，适合有 React 基础、想补工程化视角的同学。

## 0. 这个工程要解决什么

一个页面，三个动作：**起草 → 查看 → 提交审批**。
背后只有一条契约链：

```text
types.ts（契约）  →  api.ts（请求）  →  App.tsx（页面）
```

**依赖方向只有一个方向**，和 `schemas → repositories → services → api` 是同一个道理：契约在最底层，谁都可以依赖它，它不依赖任何人。

## 1. 分层与依赖

```text
src/App.tsx        页面：表单状态、按钮、渲染
        │  调用
        ▼
src/api.ts         请求：URL、方法、错误体解析
        │  依赖
        ▼
src/types.ts       契约：字段、枚举取值（零依赖）

构建期：vite.config.ts（代理）+ tsconfig.json（类型检查）
```

| 文件 | 只干这件事 | 不该出现 |
| --- | --- | --- |
| `types.ts` | 描述数据结构 | 请求、组件、逻辑 |
| `api.ts` | 一次请求一件事 | 组件状态、JSX |
| `App.tsx` | 交互与渲染 | 拼接 URL、解析错误体 |
| `vite.config.ts` | 开发期代理 | 业务代码 |

## 2. 七个架构决策

### 2.1 类型即契约：单一真相源

后端 `Literal["inventory", ...]`、`class PatchStatus(str, Enum)` 在 TS 里就是联合类型：

```ts
export type PatchStatus =
  | "drafted" | "pending_approval" | "approved"
  | "rejected" | "written" | "failed";
```

<span style="color:#d63384">关键收益：拼错字符串在编译期就报错，不用等运行时 422。</span>

| 做法 | 结果 |
| --- | --- |
| `status: string` | 写 `"aprove"` 也能编译，上线才发现 |
| `status: PatchStatus` | 编辑器直接标红 |

### 2.2 入参和出参类型必须分开

```ts
PatchDraftIn      // 前端能传的：业务意图
BusinessPatch     // 后端返回的：多了 patch_id / risk_level / status
```

后端的 `PatchDraftIn` 用了 `extra="forbid"`，所以<span style="color:#d63384">前端如果顺手把 `approval_required: false` 一起提交，会直接 422</span>。
类型分开，就等于把这个约束写进了编辑器提示里。

### 2.3 金额用 `string`，不用 `number`

```ts
unit_price: string;   // 后端是 Decimal，JSON 里就是字符串
```

<span style="color:#d63384">IEEE 754 的 `0.1 + 0.2 !== 0.3`，金额一旦走浮点就可能错一分钱。</span>
前端只做展示（原样显示），不做金额运算——**计算归后端**。

### 2.4 请求层收口：一个 `request()` 管所有请求

```ts
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${BASE}${path}`, { headers, ...init });
  if (!response.ok) throw new ApiError(response.status, formatDetail(body));
  return (await response.json()) as T;
}
```

三个收益：

1. URL 前缀、请求头只写一次；
2. 错误统一转成 `ApiError`，页面只认一种异常；
3. 将来加 token、重试、埋点，只改这一个函数。

### 2.5 代理代替 CORS

```ts
server: { proxy: { "/api": { target: "http://127.0.0.1:8000", rewrite: p => p.replace(/^\/api/, "") } } }
```

<span style="color:#d63384">浏览器只认同源：5173 的页面直接请求 8000 会被拦。走 `/api` 代理后浏览器看到的是 5173，同源，后端一行 CORS 代码都不用加。</span>

生产环境同理：网关把 `/api` 转发到后端，前端代码不改。

### 2.6 状态最小化：能算出来的不要存

```tsx
disabled={loading || patch.status !== "drafted"}
```

没有 `canSubmit` 这个 state——它完全由 `patch.status` 推导。
<span style="color:#d63384">存一份推导值，就多一个"忘了同步"的 bug。</span>

### 2.7 不做"未来才需要"的抽象

没有路由、没有 Redux、没有请求库——一个页面三个请求，`useState` 就够。
<span style="color:#d63384">过度设计比不做设计更常见：先跑通，第二个页面出现时再抽。</span>

## 3. 重难点逐条拆解

### 3.1 【难点】`fetch` 不会因为 4xx 而报错

```ts
const res = await fetch(url);   // 500、422 都会正常 resolve
res.ok                          // false 才是失败
```

`fetch` 只在**网络层失败**（断网、DNS）时 reject。业务错误必须自己判 `response.ok`。
<span style="color:#d63384">这是从 axios 迁过来最容易踩的坑：忘记判 `ok`，422 会被当成成功数据渲染。</span>

### 3.2 【难点】FastAPI 的错误体有两种形状

| 状态码 | 形状 | 来源 |
| --- | --- | --- |
| 422 | `{"detail": [{"loc": ["body","quantity"], "msg": "..."}]}` | Pydantic 校验 |
| 404 / 409 | `{"detail": "变更单 xx 不存在"}` | `HTTPException` |

所以 `formatDetail()` 必须两种都处理，否则 422 时会打印 `[object Object]`。

```ts
if (typeof detail === "string") return detail;      // 单条
if (Array.isArray(detail)) return detail.map(...);  // 多条
```

### 3.3 【细节】为什么是 `loc.slice(1)`

Pydantic 的 `loc` 第一个元素永远是数据来源（`"body"` / `"query"` / `"path"`）：

```text
["body", "proposed_change", "quantity"]  →  proposed_change.quantity
```

<span style="color:#d63384">`slice(1)` 去掉 `body`，剩下的才是用户能看懂的字段路径。</span>

### 3.4 【重点】`Record<PatchStatus, string>` 是穷尽性检查

```ts
const STATUS_TEXT: Record<PatchStatus, string> = { drafted: "草稿", ... };
```

后端新增一个状态，这个对象<span style="color:#d63384">立刻编译报错</span>，强制你补文案。
如果用 `Record<string, string>`，新状态会静默显示 `undefined`。

### 3.5 【细节】函数式 `setState`

```tsx
setForm((prev) => ({ ...prev, [field]: event.target.value }));
```

用 `prev` 而不是直接读 `form`，避免闭包里拿到旧值（连续快速输入时最容易复现）。

### 3.6 【重点】副作用不能写在渲染里

`React.StrictMode` 在开发环境会**故意执行两次**渲染/副作用，用来暴露不纯的代码。
本工程的请求都发生在按钮回调里，所以重复执行不会重复建单；
如果写成 `useEffect(() => createPatch(...), [])`，开发环境就会建两张单。

### 3.7 【难点】`as T` 是"信任"，不是"校验"

```ts
return (await response.json()) as T;
```

`json()` 返回 `any`，`as T` 只是让编译器闭嘴。
<span style="color:#d63384">后端字段改名，前端不会报错，只会拿到 undefined。真正的运行时校验要用 Zod，见第 6 节。</span>

## 4. 一次起草的完整链路

```text
点「起草」
   │  buildPayload()：只填业务意图（无 patch_id / 无风险 / 无审批标记）
   ▼
api.createPatch()  →  POST /api/evidence/patches
   │                        │ Vite 代理去掉 /api
   │                        ▼
   │                  POST :8000/evidence/patches
   │                        │ Pydantic 校验 → 服务算风险/审批/幂等键/单号
   ▼                        ▼
setPatch(BusinessPatch)  ←  201 + 完整对象
   │
   ▼
卡片渲染：状态「草稿」，按钮可用
```

提交审批同理，只是后端可能回 **409**（状态机拒绝），前端把 `detail` 显示在错误卡片里。

## 5. 前端最容易踩的 6 个坑

| # | 坑 | 错误写法 | 正确做法 |
| --- | --- | --- | --- |
| 1 | 忘了判 `response.ok` | 直接 `res.json()` | 先判 `ok` 再解析 |
| 2 | 只处理一种错误体 | 假设 `detail` 是字符串 | 字符串 / 数组都处理 |
| 3 | 提交系统字段 | 连带 `approval_required` 一起传 | 入参类型只放业务意图 |
| 4 | 金额转 `number` 运算 | `Number(unit_price) * qty` | 展示用原字符串，计算交后端 |
| 5 | 状态拼写手写 | `status === "pending"` | 用 `PatchStatus` 联合类型 |
| 6 | 把请求写进 `useEffect` | 打开页面就建单 | 请求放在用户动作回调里 |

## 6. 演进方向（按优先级）

| 优先级 | 事项 | 解决什么问题 |
| --- | --- | --- |
| 高 | Zod 校验响应 | `as T` 的信任风险，字段漂移能立刻发现 |
| 高 | 按 `idempotency_key` 去重 | 双击/重试造成重复建单 |
| 中 | React Query | 缓存、重试、loading/error 状态不用手写 |
| 中 | 从 OpenAPI 生成类型 | 后端改字段，前端类型自动同步（`openapi-typescript`） |
| 低 | 表单库（react-hook-form） | 字段变多后的校验与性能 |
| 低 | 错误码枚举 | 现在靠状态码区分，将来靠 `code` 更稳 |

## 7. 运行与文件速查

```powershell
# 终端 1
.\.venv\Scripts\python.exe -m uvicorn app.main:app --port 8000

# 终端 2
cd web
npm install
npm run dev      # http://localhost:5173
npm run build    # tsc --noEmit + vite build，提交前跑一遍
```

| 文件 | 关注点 |
| --- | --- |
| `web/src/types.ts` | 联合类型、`unit_price: string` |
| `web/src/api.ts` | `response.ok`、`formatDetail`、`loc.slice(1)` |
| `web/src/App.tsx` | `buildPayload`、派生 disabled、`Record<PatchStatus, string>` |
| `web/vite.config.ts` | `/api` 代理与 rewrite |
| `web/tsconfig.json` | `strict`、`noUnusedLocals`、`noEmit` |
