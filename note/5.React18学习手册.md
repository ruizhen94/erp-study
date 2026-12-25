# React 18.3 学习手册（贴合本项目）

> 版本：`react` / `react-dom` **18.3.1**，TypeScript **5.9.3**，Vite **5.4.21**
> 用法：第 1-2 章建立心智模型 → 第 3-4 章当字典查 API → 第 5-7 章攻重难点 → 第 9 章自测是否"熟练"。

## 1. 四条心智模型（比背 API 重要）

| # | 模型 | 一句话 | 常见误解 |
| --- | --- | --- | --- |
| 1 | UI 是状态的函数 | `UI = f(state)`，界面是算出来的 | 以为要"操作 DOM 改界面" |
| 2 | 状态是快照 | 一次渲染内 `state` 不会变 | `setCount(count+1)` 连写两次还是 +1 |
| 3 | 单向数据流 | props 向下，事件向上 | 子组件直接改父组件的 state |
| 4 | 渲染必须纯 | 渲染函数里不能有副作用 | 在渲染中发请求、改外部变量 |

<span style="color:#d63384">第 2 条是新手第一大坑：`setCount(count + 1)` 两次仍然是 +1，因为 `count` 是本次渲染的快照。要连续更新用函数式写法。</span>

```tsx
setCount(count + 1);       // ❌ 两次都基于旧快照，结果 +1
setCount((c) => c + 1);    // ✅ 基于最新值，结果 +2
setCount((c) => c + 1);
```

## 2. 组件、JSX、props

```tsx
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  
// 组件就是一个返回 JSX 的函数，首字母必须大写
function Badge({ text }: { text: string }) {
  return <span className="badge">{text}</span>;
}
```

四条规则：

- <span style="color:#d63384">props 只读</span>：`props.x = 1` 直接报错，要改就由父组件改。
- <span style="color:#d63384">条件渲染用短路</span>：`{items.length > 0 && <List />}`，注意 `0 && ...` 会渲染出 `0`，用 `items.length > 0` 避免。
- <span style="color:#d63384">列表必须有稳定 key</span>：用业务 ID，不要用数组下标（排序/删除时会错位复用）。
- 组件复用优先用**组合**（`children`）而不是继承。

## 3. Hooks 全表（18.3 共 15 个）

### 3.1 高频六个

| Hook | 一句话作用 | 什么时候用 | 主要坑 |
| --- | --- | --- | --- |
| `useState` | 存组件自己的状态 | 任何会变的输入 | 别直接改对象，要新建 |
| `useEffect` | 渲染后执行副作用 | 订阅、定时器、非 React 资源 | 依赖数组漏写/多写 |
| `useRef` | 存可变值 / 拿 DOM | 定时器 id、渲染次数、DOM 引用 | 改 `.current` 不触发重渲染 |
| `useMemo` | 缓存**计算结果** | 昂贵计算、稳定引用 | 滥用比不用更慢 |
| `useCallback` | 缓存**函数引用** | 传给 `memo` 子组件 | 只在配合 memo 时有意义 |
| `useContext` | 读跨层共享值 | 主题、登录用户、语言 | 值一变，所有消费者重渲染 |

```tsx
// useState：惰性初始化，只算一次
const [form, setForm] = useState<FormState>(INITIAL_FORM);

// useEffect：三种依赖写法
useEffect(() => { ... });            // 每次渲染后都跑（几乎不用）
useEffect(() => { ... }, []);        // 只在挂载后跑一次
useEffect(() => { ... }, [id]);      // id 变才跑

// useRef：不触发渲染的可变容器
const timer = useRef<number | null>(null);
```

### 3.2 进阶四个

| Hook | 作用 | 典型场景 |
| --- | --- | --- |
| `useReducer` | 把状态变更收进一个 reducer | 状态多、变更逻辑复杂（可测） |
| `useLayoutEffect` | 在浏览器绘制**前**同步执行 | 测量 DOM 尺寸后立刻改样式 |
| `useImperativeHandle` | 自定义 `ref` 对外暴露什么 | 封装输入框的 `focus()` |
| `useId` | 生成稳定唯一 id | 表单 `htmlFor` / `aria-*` |

```tsx
const [state, dispatch] = useReducer(reducer, initialState);
// reducer 是纯函数：(state, action) => newState，可单独单测
```

### 3.3 并发与外部存储五个

| Hook | 作用 | 注意 |
| --- | --- | --- |
| `useTransition` | 把更新标记为"不紧急"，界面不卡 | 返回 `[isPending, startTransition]` |
| `useDeferredValue` | 让某个值"慢半拍"更新 | 适合搜索框过滤长列表 |
| `useSyncExternalStore` | 订阅外部 store | 第三方状态库的底层 |
| `useInsertionEffect` | 样式注入（CSS-in-JS 专用） | 业务代码基本不用 |
| `useDebugValue` | 自定义 Hook 在 DevTools 的标签 | 写库时用 |

```tsx
const [isPending, startTransition] = useTransition();
// 输入框即时响应，长列表渲染降级为"可中断"
```

### 3.4 Hooks 的两条铁律

1. <span style="color:#d63384">只能在组件或自定义 Hook 的顶层调用</span>——不能放在 `if` / `for` / 回调里。
2. 顺序必须稳定，因为 React 靠调用顺序匹配状态。

自定义 Hook 就是"把逻辑抽成 `useXxx` 函数"：

```tsx
function useToggle(initial = false) {
  const [on, setOn] = useState(initial);
  const toggle = useCallback(() => setOn((v) => !v), []);
  return { on, toggle };
}
```

## 4. 顶层 API 全表

### 4.1 来自 `react`

| API | 作用 | 使用频率 |
| --- | --- | --- |
| `createElement` | JSX 的底层形式 | 低（JSX 编译后就是它） |
| `cloneElement` | 克隆并覆盖 props | 低 |
| `createContext` | 创建上下文 | 中 |
| `createRef` | 类组件时代的 ref | 低（函数组件用 `useRef`） |
| `forwardRef` | 把 ref 透传进子组件 | 中 |
| `memo` | props 未变时跳过重渲染 | 中 |
| `lazy` | 代码分割 | 中 |
| `startTransition` | 非紧急更新 | 中 |
| `isValidElement` | 判断是不是 React 元素 | 低 |
| `Children` | 处理 children 的工具集 | 低 |
| `Fragment` / `<>` | 不多包一层 DOM | 高 |
| `StrictMode` | 开发期严格检查（双执行） | 高（项目默认开启） |
| `Suspense` | 兜住异步子树的 loading | 中（配 lazy） |
| `Profiler` | 测量渲染耗时 | 低（性能排查） |

### 4.2 来自 `react-dom/client` 与 `react-dom`

| API | 作用 |
| --- | --- |
| `createRoot(el).render(<App />)` | 18 的挂载方式（替代 `ReactDOM.render`） |
| `root.unmount()` | 卸载 |
| `hydrateRoot` | SSR 水合 |
| `createPortal` | 把节点渲染到别的 DOM 位置（弹窗、Toast） |
| `flushSync` | 强制同步刷新（少用，会破坏批处理） |

<span style="color:#d63384">18 已移除 `ReactDOM.render` / `ReactDOM.hydrate` / `unmountComponentAtNode`，`findDOMNode` 标记弃用。</span>

### 4.3 类组件（还会遇到，但不再新写）

`constructor` → `render` → `componentDidMount` → `shouldComponentUpdate` → `componentDidUpdate` → `componentWillUnmount`。
它们分别对应 `useState` / `render` / `useEffect(…, [])` / `memo` / `useEffect(…, [deps])` / `useEffect` 的清理函数。

## 5. 副作用与数据请求（本项目重点）

### 5.1 `useEffect` 的执行时机

```text
渲染（算出 JSX，不动 DOM）
   → 提交（React 更新 DOM）
   → 浏览器绘制
   → useEffect 回调执行（异步，不阻塞绘制）
```

依赖数组的三种含义：

| 写法 | 时机 | 用途 |
| --- | --- | --- |
| 不写 | 每次渲染后 | 几乎不该出现 |
| `[]` | 挂载后一次 | 订阅、初始化 |
| `[a, b]` | `a` 或 `b` 变化后 | 跟随参数变化 |

<span style="color:#d63384">依赖数组是"声明依赖"，不是"控制时机"。漏写会读到过期值，把对象/函数写进去会导致每次渲染都重跑。</span>

### 5.2 清理函数：不清理就是内存泄漏

```tsx
useEffect(() => {
  const id = setInterval(tick, 1000);
  return () => clearInterval(id);   // 卸载或下次执行前调用
}, []);
```

### 5.3 请求的两种写法

```tsx
// ❌ 打开页面就请求：StrictMode 下开发环境会请求两次
useEffect(() => { fetchList(); }, []);

// ✅ 由用户动作触发（本项目采用）
<button onClick={() => run(() => createPatch(payload))}>起草</button>
```

### 5.4 竞态：先发的请求后回来

```tsx
useEffect(() => {
  const controller = new AbortController();
  fetch(`/api/items/${id}`, { signal: controller.signal })
    .then((r) => r.json())
    .then(setItem)
    .catch(() => {});                    // 取消会抛 AbortError
  return () => controller.abort();       // id 变化时取消上一次
}, [id]);
```

<span style="color:#d63384">不取消就会"搜索结果串台"：旧请求后返回，覆盖了新结果。</span>

### 5.5 StrictMode 为什么执行两次

开发环境故意双调用渲染与副作用，用来暴露不纯的代码。
本项目请求都在事件回调里，所以双执行不会重复建单——<span style="color:#d63384">如果写在 `useEffect(..., [])` 里，开发环境就会建两张变更单。</span>

## 6. 性能优化：先测量，再动手

| 手段 | 解决什么 | 什么时候真的有用 |
| --- | --- | --- |
| `React.memo` | 子组件 props 未变时跳过渲染 | 子组件渲染昂贵且 props 稳定 |
| `useMemo` | 缓存计算结果 | 计算确实昂贵，或要保持引用稳定 |
| `useCallback` | 缓存函数引用 | 函数要传给 `memo` 子组件或作为依赖 |
| `key` 正确 | 避免错误复用 DOM | 列表增删排序 |
| 拆组件 | 缩小重渲染范围 | 大组件里只有一小块在变 |
| `startTransition` | 长列表更新不卡输入 | 搜索联想、大数据渲染 |

<span style="color:#d63384">三个最常见错误：给所有组件套 `memo`、给所有函数套 `useCallback`、用下标做 `key`。</span>

## 7. 状态该放哪、用什么管

| 场景 | 方案 | 理由 |
| --- | --- | --- |
| 一个组件自己用 | `useState` | 最简单 |
| 多个字段一起变、逻辑复杂 | `useReducer` | 变更集中、可单测 |
| 跨多层共享、变化不频繁 | `Context` | 免去层层传 props |
| 服务端数据 | 请求库（React Query / SWR） | 缓存、重试、失效都有现成方案 |
| 全局复杂业务状态 | Redux / Zustand | 需要中间件、时间旅行时 |

<span style="color:#d63384">本项目一个页面三个请求，`useState` 足够——加状态库反而是负债。</span>

## 8. React + TypeScript（strict 模式）

```tsx
// props 类型
interface BadgeProps { text: string; tone?: "ok" | "warn" }

// 事件类型：从 React 里取，不要手写 any
function onChange(e: React.ChangeEvent<HTMLInputElement>) { ... }

// 返回类型：ReactNode 覆盖字符串/数组/元素/null
function Layout({ children }: { children: React.ReactNode }) { ... }

// ref：初始值决定了类型
const inputRef = useRef<HTMLInputElement>(null);   // 可读写 DOM
const timer = useRef<number | null>(null);
```

`tsconfig` 里三个关键项（本项目已开）：

| 选项 | 作用 |
| --- | --- |
| `strict` | 开全部严格检查，含 `strictNullChecks` |
| `noUnusedLocals` / `noUnusedParameters` | 未使用的变量/参数直接报错 |
| `noEmit` + `vite build` | 只用 tsc 做类型检查，产物交给 Vite |

## 9. 熟练度自测清单

能在不看文档的情况下做到下面 18 条，就算熟练：

- [ ] 说出 `UI = f(state)` 对写代码的三个具体影响
- [ ] 解释为什么 `setCount(count+1)` 连写两次只 +1
- [ ] 说清 `useEffect` 三种依赖数组的时机差异
- [ ] 写出一个带清理函数的订阅，并说明不清理的后果
- [ ] 判断某个 `useEffect` 该不该存在（能不能放到事件里）
- [ ] 用 `AbortController` 解决请求竞态
- [ ] 解释 `useRef` 改了为什么不触发重渲染
- [ ] 说清 `useMemo` 与 `useCallback` 的区别与联系
- [ ] 说明 `React.memo` 在什么情况下失效（props 每次新引用）
- [ ] 用 `useReducer` 改写一坨 `useState`
- [ ] 用 `Context` 替代三层 props 透传，并说明它的性能问题
- [ ] 判断列表 `key` 用下标会在什么操作下出错
- [ ] 解释受控组件与非受控组件的取舍
- [ ] 说出 `StrictMode` 双执行的意义
- [ ] 用 `lazy` + `Suspense` 做代码分割
- [ ] 用 `useTransition` 让长列表过滤不卡输入
- [ ] 给组件和事件写正确的 TS 类型，不使用 `any`
- [ ] 说清 React 18 的 `createRoot` 与旧 `ReactDOM.render` 的区别

## 10. React 19 差异速览（别在 18 里用）

| 19 的新东西 | 18.3 里没有 | 18 的替代 |
| --- | --- | --- |
| `use()` | ❌ | `useContext` / `useEffect` 取数 |
| `ref` 作为普通 prop | ❌ | `forwardRef` |
| `<Context>` 直接当 Provider | ❌ | `<Ctx.Provider value>` |
| Actions / `useActionState` / `useFormStatus` | ❌ | 手写 `loading` + `error` |
| `useOptimistic` | ❌ | 手动维护临时状态 |
| 自动批处理增强、`ref` 清理函数 | 部分 | — |

## 11. 本项目 `App.tsx` 逐段对照

| 代码 | 用到的 API | 为什么这么写 |
| --- | --- | --- |
| `useState<FormState>(INITIAL_FORM)` | `useState` | 一个对象管六个输入框，避免六个 state |
| `setForm(prev => ({...prev, [field]: v}))` | 函数式更新 | 连续输入不丢字 |
| `useState<BusinessPatch \| null>(null)` | `useState` + 联合类型 | "还没有结果"用 `null` 表达 |
| `useState<{status:number; message:string} \| null>` | 局部结构类型 | 错误只需要两个字段，不必建全局类型 |
| `run(action)` | 普通 async 函数 | 统一 `loading` / `error` / `finally` |
| `disabled={loading \|\| patch.status !== "drafted"}` | 派生状态 | 不额外存 `canSubmit` |
| `JSON.stringify(patch, null, 2)` | — | 让学习者直接看到契约 |
| 没有 `useEffect` | — | 请求都在用户动作里，天然避开 StrictMode 双请求 |

## 12. 踩坑清单与注意事项（按场景分组）

> 每条格式：**现象 → 原因 → 正解**。带 🔴 的是最容易在生产环境出事、且排查时间最长的。

### 12.1 状态与渲染（9 条）

| 坑 | 原因 | 正解 |
| --- | --- | --- |
| 改了 state 界面没变 | 直接改对象/数组，引用没变 | `setList([...list, item])` |
| 连写两次 `setCount(count+1)` 只 +1 | state 是渲染快照 | 函数式更新 `setCount(c => c+1)` |
| 🔴 把 props 复制进 `useState(props.x)` | 初始值只取一次，props 后续变化被忽略 | 渲染时直接用 `props.x`，或提 `key` 重建 |
| 派生数据存成 state | 两份数据要手动同步 | 用 `useMemo` 或渲染时现算 |
| 兄弟组件各存一份同一数据 | 状态没提升 | 提到最近公共父组件 |
| `setState` 后立刻读 state，拿到旧值 | 同一次渲染内不会变 | 先算到局部变量再 set |
| 同一事件里多次 setState 想观察中间态 | 18 自动批处理，只渲染一次 | 别依赖中间态；需要就拆成多次事件 |
| 用 `useRef` 存"要显示的数据" | `.current` 变化不触发渲染 | 展示数据用 `useState` |
| `key` 变化导致组件被重建 | React 认为它是新组件 | 检查 `key` 是否用了会变的值 |

```tsx
// 🔴 典型错误：props 变化后输入框不更新
const [name, setName] = useState(props.user.name);   // 只取一次
// 正解一：直接用 props
// 正解二：让父组件 <UserForm key={user.id} />
```

### 12.2 Hooks 规则（6 条）

| 坑 | 报错/后果 | 正解 |
| --- | --- | --- |
| 🔴 在 `if` / 循环里调 Hook | `Rendered more hooks than during the previous render` | Hook 一律写在组件顶层 |
| 提前 `return` 在 Hook 之前 | 同上，两次渲染 Hook 数量不一致 | 先写全部 Hook，再 `return` |
| 自定义 Hook 不以 `use` 开头 | ESLint 规则失效，错用不会被发现 | 命名 `useXxx` |
| 依赖数组写对象/函数字面量 | 每次新引用 → 无限重跑 | 提到组件外，或用基本类型做依赖 |
| 少写依赖"骗过" lint | 闭包里读到旧值 | 补齐依赖，或用函数式更新替代 |
| 在 `useMemo` 里做副作用 | 可能不执行、可能执行多次 | 副作用只放 `useEffect` / 事件 |

### 12.3 副作用与请求（9 条）

| 坑 | 原因 | 正解 |
| --- | --- | --- |
| 🔴 开发环境请求了两次 | StrictMode 故意双执行 | 请求放事件回调；或接受双执行并保证幂等 |
| 🔴 后发请求先到，结果串台 | 竞态 | `AbortController` 取消上一次 |
| 定时器/监听卸载后还在跑 | 没写清理函数 | `return () => clearInterval(id)` |
| `useEffect(async () => {...})` | 返回 Promise 被当成清理函数 | 内部再包一层 async 函数 |
| effect 里 setState 且依赖它 | 自己触发自己 → 死循环 | 改依赖条件，或用事件驱动 |
| 用 effect 同步 props 到 state | 多一次渲染且易失同步 | 渲染时现算 |
| 请求失败没有 catch | 未捕获的 Promise rejection | 统一在 `run()` 里 try/catch |
| 卸载后 setState | 18 已不再警告，但仍浪费 | 用 abort / 标记位跳过 |
| 依赖里放了每次新建的回调 | effect 每次都跑 | `useCallback` 或提到外部 |

```tsx
// ✅ 正确形态：内部包一层，避免返回 Promise
useEffect(() => {
  let alive = true;
  (async () => {
    const data = await load();
    if (alive) setData(data);
  })();
  return () => { alive = false; };
}, [id]);
```

### 12.4 事件与表单（6 条）

| 坑 | 现象 | 正解 |
| --- | --- | --- |
| 给了 `value` 没给 `onChange` | 输入框只读 + 控制台警告 | 补 `onChange`，或改 `defaultValue` |
| `value` 从有到 `undefined` | "changing an uncontrolled input to be controlled" | 用 `value={x ?? ""}` 兜底 |
| `onClick={doSomething()}` | 渲染时就执行了 | `onClick={doSomething}` 或 `onClick={() => f(a)}` |
| 表单提交页面刷新 | 没阻止默认行为 | `e.preventDefault()` |
| 事件里读 state 拿到旧值 | 闭包 | 函数式更新，或读 `e.target.value` |
| TS 事件类型写错元素 | `HTMLInputElement` ≠ `HTMLTextAreaElement` | 类型跟着元素走 |

### 12.5 列表与条件渲染（5 条）

| 坑 | 现象 | 正解 |
| --- | --- | --- |
| 🔴 `key` 用数组下标 | 增删/排序后输入框内容错位 | 用业务 ID |
| `{count && <Badge/>}` | `count` 为 `0` 时渲染出 "0" | `count > 0 && ...` |
| 组件返回 `undefined` | 18 里会报错（只允许 `null`） | 明确 `return null` |
| `<Fragment>` 需要 key | 短语法 `<>` 不能写 key | `<Fragment key={id}>` |
| 数组元素没 key | 警告 + 复用错乱 | 每个元素唯一 key |

### 12.6 Context 与性能（6 条）

| 坑 | 原因 | 正解 |
| --- | --- | --- |
| 🔴 Context value 传对象字面量 | 父组件每次渲染都是新对象 → 所有消费者重渲染 | `useMemo` 包住 value |
| 给所有组件套 `React.memo` | 比较 props 也有成本，还常因新引用失效 | 只优化实测慢的部分 |
| `useCallback` 却没有 memo 子组件 | 缓存没收益 | 配合 `React.memo` 才有意义 |
| 内联对象/箭头函数传给 memo 子组件 | 引用每次变，memo 永远失效 | 提取或用 `useCallback`/`useMemo` |
| 渲染里排序/过滤大数组 | 每次渲染都重算 | `useMemo` |
| 用 Context 存高频变化的状态 | 一处变化，全员重渲染 | 高频状态用状态库或局部化 |

### 12.7 TypeScript（5 条）

| 坑 | 现象 | 正解 |
| --- | --- | --- |
| `useState(null)` 后再存对象 | 类型被推断成 `null` | `useState<T \| null>(null)` |
| `useState` 不写泛型存联合类型 | 推断过窄 | 显式 `useState<PatchStatus>("drafted")` |
| `useRef<HTMLInputElement>(null)` 想改 `.current` | `current` 类型是只读语义 | 用 `useRef<HTMLInputElement \| null>(null)` |
| 事件参数写 `any` | 丢掉全部类型保护 | `React.ChangeEvent<HTMLInputElement>` |
| 可选 props 直接解构使用 | `possibly undefined` | 给默认值：`{ tone = "ok" }` |

### 12.8 工程与工具（5 条）

| 坑 | 现象 | 正解 |
| --- | --- | --- |
| 组件文件小写开头 | 构建/编辑器校验报错 | 组件文件用大写 `App.tsx` |
| 环境变量直接用 `process.env.X` | Vite 里是 `undefined` | `import.meta.env.VITE_X`，且必须 `VITE_` 前缀 |
| 只测 dev 不测 build | 生产行为不同（无 StrictMode 双执行、压缩、路径） | 提交前 `npm run build` + `npm run preview` |
| 第三方库依赖 `findDOMNode` | 严格模式警告 | 换库或升级版本 |
| `tsc` 与 Vite 各管一段 | 以为 `vite build` 会做类型检查 | 脚本里串起来：`tsc --noEmit && vite build` |

### 12.9 最致命的 5 个

1. <span style="color:#d63384">直接修改 state 对象</span>——界面不更新，且很难定位。
2. <span style="color:#d63384">条件里调 Hook</span>——报错信息晦涩，只在特定分支触发。
3. <span style="color:#d63384">请求竞态不取消</span>——搜索结果串台，测试环境偶发。
4. <span style="color:#d63384">Context value 每次新对象</span>——整棵树重渲染，页面越用越卡。
5. <span style="color:#d63384">key 用下标</span>——列表增删后输入内容错位，看起来像"数据错乱"。

## 13. 学习路径（建议顺序）

```text
第 1 周：1-2 章 + 改 App.tsx（加字段、加校验提示）
第 2 周：3.1 六个高频 Hook + 把 App.tsx 拆成 3 个组件
第 3 周：5-6 章（副作用、竞态、性能）+ 用 useEffect 做一个列表页
第 4 周：7-8 章（状态选型、TS 类型）+ 引入 React Query 改造请求层
```

配套代码：`web/src/App.tsx`、`web/src/api.ts`、`web/src/types.ts`；
工程化视角见 `4.变更单前端工程.md`。
