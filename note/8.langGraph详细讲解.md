# LangGraph 详细讲解：把 `app/models/langGraph.py` 逐块拆开

> 本文只讲这一个文件里的东西：每个概念是什么、对应哪段代码、为什么这么写。
> 「从脚本到接口」的重构过程见 `7.langGraph教程与重构记录.md`。
>
> 阅读方式：先看第 1 节建立全景，再按 2～8 节逐个概念对照源码，最后用第 9、10 节走读两个图。

## 1. 概念全景：一个文件里的 11 个概念

| 概念 | 一句话定义 | 文件里的位置 | 前端类比 |
| --- | --- | --- | --- |
| `TypedDict` | 描述「状态长什么样」的类型 | `ReviewState`、`PurchaseState` | `interface State {}` |
| `StateGraph` | 图对象，负责装配节点和边 | `StateGraph(ReviewState)` | 状态机配置对象 |
| 节点（node） | `state → 增量 dict` 的普通函数 | `call_model` 等 | reducer / action handler |
| 普通边 | 固定顺序：A 之后一定走 B | `add_edge("a", "b")` | 串行 `await` |
| 条件边 | 由函数返回的字符串决定去哪 | `add_conditional_edges(...)` | `switch (status)` |
| `START` / `END` | 虚拟起终点，不是函数 | `add_edge(START, ...)` | 组件挂载 / 卸载 |
| `compile()` | 校验并生成可执行对象 | `graph.compile(...)` | `build()` 后的实例 |
| `invoke()` | 一次性跑完，返回最终 state | `app.invoke(initial)` | `await api()` |
| `stream()` | 每执行一个节点产出一个事件 | `app.stream(initial)` | 异步迭代 / SSE |
| `interrupt()` | 让图暂停，把载荷交给外部 | `request_approval` | 弹确认框后等待用户 |
| `Command(resume=...)` | 带着外部结果继续执行 | `_demo_purchase` | 用户点「确认」后继续 |
| `checkpointer` | 保存每个 thread 的进度 | `MemorySaver()` | 本地草稿箱 |
| `thread_id` | 存档点的钥匙 | `config` | localStorage key |

## 2. State：`TypedDict` 不是 Pydantic

```python
class ReviewState(TypedDict):
    question: str
    answer: str
    risk_level: Literal["low", "high"]
    review_status: Literal["required", "not_required", "approved"]
```

`TypedDict` 的三个事实：

1. <span style="color:#d63384">运行时就是普通 `dict`</span>：没有校验、没有默认值、没有类型转换。
2. <span style="color:#d63384">字段名写错不会报错</span>：只会多出一个没人读的 key，或者读到一个不存在的 key。
3. <span style="color:#d63384">它不生成 OpenAPI</span>：`Field(description=...)` 放在这里完全无效（原稿踩过）。

所以分工是：

| 用途 | 用什么 | 原因 |
| --- | --- | --- |
| 图内部状态 | `TypedDict` | 轻量、零开销、只要类型提示 |
| 接口入参 / 出参 | Pydantic `BaseModel` | 要校验、要序列化、要 OpenAPI |

### 为什么图里用 `TypedDict`，接口用 Pydantic

两者最核心的区别：<span style="color:#d63384">`TypedDict` 只在类型检查阶段存在，Pydantic 在运行时真的会校验</span>。

```python
class T(TypedDict):
    q: int

class M(BaseModel):
    q: int

t: T = {"q": "不是整数"}   # 不报错，原样保留
M(q="不是整数")            # ValidationError：Input should be a valid integer
M(q="123")                # q=123，自动完成字符串 → 整数转换
print(T(q=1))             # {'q': 1}，就是普通 dict（老版本 Python 会报「不能实例化」）
```

逐项对比：

| 维度 | `TypedDict` | Pydantic `BaseModel` |
| --- | --- | --- |
| 本质 | 给 dict 贴类型标签 | 真正的运行时模型类 |
| 运行时校验 | 无 | 构造时校验，非法抛 `ValidationError` |
| 类型转换 | 无，`"123"` 还是字符串 | 有，`"123"` → `123` |
| 默认值 | 不支持（`Field(...)` 写了也无效） | 支持 `Field(default=...)` |
| 多余字段 | 静默接受 | `extra="forbid"` 直接拦截 |
| OpenAPI / JSON Schema | 不生成 | 自动生成 |
| 序列化 | 不需要，本来就是 dict | `.model_dump()` / `.model_dump(mode="json")` |
| 开销 | 0 | 每次构造都有校验成本 |
| 前端类比 | `interface`（编译期擦除，运行时不存在） | `zod` schema（运行时真的校验） |

图内部不用 Pydantic 的四个现实原因：

1. <span style="color:#d63384">节点只返回部分字段</span>：Pydantic 模型要求所有必填字段齐全，每次增量更新都得「取出全量 → 重建模型 → 再取增量」，既啰嗦又容易丢字段。
2. <span style="color:#d63384">reducer 合并的是普通 dict</span>：`operator.add` 直接拼接列表；换成模型对象，图还得先把它拆回 dict。
3. <span style="color:#d63384">checkpointer 存的是可序列化的 dict</span>：模型对象要先 dump，恢复时再 load，多一层转换就多一处出错点。
4. <span style="color:#d63384">入口已经校验过</span>：`WorkflowRunIn` 在 API 边界把类型挡住了，图内部每步再校验一遍是纯开销。

「丢字段」不是危言耸听，实测就是这样：

```python
class ModelState(BaseModel):
    question: str
    answer: str
    node_path: list[str] = []

raw = {"question": "q", "answer": "a", "node_path": ["start"], "trace_id": "t-1"}
ModelState(**raw).model_dump()
# {'question': 'q', 'answer': 'a', 'node_path': ['start']}   ← trace_id 没了

ModelState(node_path=["policy_check"])
# ValidationError: question、answer 两个必填字段缺失
```

三种丢法：

| 场景 | 结果 | 原因 |
| --- | --- | --- |
| 传入模型未声明的 key | 静默丢弃 | Pydantic 默认为 `extra="ignore"` |
| 节点只返回增量 | 构造失败 | 必填字段不全 |
| 给字段加默认值后全量 `model_dump()` | 用旧快照覆盖并行分支的新值 | 全量返回等于「覆盖写」，不是增量 |

`TypedDict` 是普通 dict，`trace_id` 这类未声明 key 原样保留，节点也只返回自己那一段，不存在上面三种问题。

一句话：<span style="color:#0b7285">边界用 Pydantic 把关，图内部用 TypedDict 跑得快</span>。

另外注意 `review_status` <span style="color:#0b7285">必须出现在 State 里</span>：节点返回它，但 State 没声明，类型检查会报「未知字段」。
原稿就漏了这一个，属于「能跑但类型不对」的典型。

### `Literal` 在这里的作用

```python
risk_level: Literal["low", "high"]
```

- 只有两种取值，写 `"High"` 编辑器直接标红；
- 与前端 `type RiskLevel = "low" | "high"` 天然对齐，不需要枚举映射表；
- 比 `str` 强，比 `Enum` 轻（`Enum` 在 JSON 里还要额外处理值）。

## 3. reducer：为什么 `node_path` 要写 `Annotated`

```python
node_path: Annotated[list[str], operator.add]
```

两种 key 的区别：

| 写法 | 多个节点都写它时 | 结果 |
| --- | --- | --- |
| `node_path: list[str]` | 覆盖写，后写的赢 | 只剩最后一个节点 |
| `Annotated[list[str], operator.add]` | 列表拼接 | 完整执行路径 |
| `Annotated[int, operator.add]` | 数值累加 | 可直接当计数器 |

`operator.add` 就是 Python 的 `+`：`["a"] + ["b"] == ["a", "b"]`。

<span style="color:#d63384">没有 reducer，就没有「执行轨迹」</span>——前端那条节点时间线，本质就是后端把每次追加的列表原样返回。

一个反直觉的细节：`operator.add` 是**对同一 key 的多次写入**生效，不是对同一个节点内的重复赋值生效。
节点每次只能返回一个增量，图负责把它和旧值合并。

### 3.1 `list[str]` 是什么写法？节点到底返回什么？

`list[str]` 是**类型注解**，方括号里填的是「元素类型」，意思是「一个元素都是字符串的列表」。
它<span style="color:#d63384">不是空列表</span>——空列表是字面量 `[]`，是**值**，不是类型。

```python
print(list[str])                          # list[str]        ← 类型
print([])                                 # []               ← 值（空列表）
print(["a"] + ["b"])                      # ['a', 'b']       ← operator.add 的效果
print(Annotated[list[str], operator.add]) # typing.Annotated[list[str], <built-in function add>]
```

| 写法 | 含义 | 前端对照 |
| --- | --- | --- |
| `list[str]` | 元素为 `str` 的列表（类型） | `string[]` |
| `[]` | 空列表（值） | `[]` |
| `["a", "b"]` | 有两个元素的列表（值） | `["a", "b"]` |
| `Annotated[list[str], operator.add]` | 类型 + 合并规则，运行时仍是 `list[str]` | 带元数据的类型标记 |

`list[str]` 等价于旧写法 `typing.List[str]`，Python 3.9+ 可以直接用内置 `list`（不需要 import）。
方括号在这里只是**泛型语法**，和「索引取值」的 `list[0]` 完全不同。

节点返回的不是最终状态，而是「**这一小段增量**」：

```python
def collect_evidence(state: PurchaseState) -> dict:
    return {"node_path": ["collect_evidence"]}   # 只追加自己这一段
```

合并过程（`operator.add` 逐次拼接）：

```text
初始 state        node_path = []
collect_evidence  返回 {"node_path": ["collect_evidence"]}
                  → ["collect_evidence"]
draft_business_patch 返回 {"node_path": ["draft_business_patch"]}
                  → ["collect_evidence", "draft_business_patch"]
policy_check      返回 {"node_path": ["policy_check"]}
                  → ["collect_evidence", "draft_business_patch", "policy_check"]
```

四个层级别混：

| 层级 | 例子 | 谁产生 |
| --- | --- | --- |
| 类型 | `list[str]` | 声明 State 时写 |
| 值 | `["policy_check"]` | 节点里写的列表 |
| 增量 dict | `{"node_path": ["policy_check"]}` | 节点的返回值 |
| 完整 state | `{"node_path": ["collect_evidence", ...]}` | `invoke()` 的返回值 / `get_state()` |

所以接口出参里的 `node_path: string[]` 就是这个合并后的列表，前端 `map` 一遍就是时间线。

## 4. 节点：签名固定，返回增量

```python
def collect_evidence(state: PurchaseState) -> dict:
    return {"evidence_refs": [...], "node_path": ["collect_evidence"]}
```

节点契约只有三条：

1. **参数是完整 state**：需要什么自己从 state 里取，节点之间不直接传参。
2. **返回值是增量 dict**：只写要改的 key，没写的保持原样。
3. **返回值可以很薄**：`finish` 返回 `{}` 也合法，节点允许只做副作用（记日志、发通知）。

设计建议：

| 建议 | 反例 | 正例 |
| --- | --- | --- |
| 一个节点只做一件事 | 一个节点里收集 + 判断 + 写回 | 拆成三个节点 |
| 判断与动作分离 | `policy_check` 里直接审批 | `policy_check` 只给结论 |
| 副作用放在明确的节点 | 在 `policy_check` 里发消息 | 单独 `record_audit` / `write_back_erp` |
| 节点名用动词 | `policy` | `policy_check`、`write_back_erp` |

### 为什么判断和动作必须分开

因为它们的**失败代价不同**：

- 判断错了，改一行 if 就能重跑；
- 动作错了，可能已经建单、已经扣款，要补偿。

分开之后，高风险动作天然落在 `interrupt` 之后，审批人看不到「已经写回」这种既成事实。

## 5. 边：普通边定顺序，条件边定分支

```python
graph.add_edge(START, "collect_evidence")              # 起点
graph.add_edge("collect_evidence", "draft_business_patch")  # 顺序
graph.add_conditional_edges(                             # 分支
    "policy_check",
    router_after_policy,
    {
        "request_approval": "request_approval",
        "write_back_erp": "write_back_erp",
        "finish_denied": "finish_denied",
    },
)
```

条件边是「三个东西」：

| 组成 | 作用 | 写错会怎样 |
| --- | --- | --- |
| 源节点 | 执行完谁之后判断 | 挂在错的节点上，分支永远不触发 |
| 路由函数 | 返回一个字符串 | 返回 set / None，运行时报错 |
| 映射表 | 字符串 → 真实节点名 | 少写一个分支，走到就报错 |

```python
def router_after_policy(state: PurchaseState) -> str:
    status = (state["policy_decision"] or {}).get("status")
    if status == "approval_required":
        return "request_approval"
    if status == "allowed":
        return "write_back_erp"
    return "finish_denied"
```

<span style="color:#d63384">路由函数是纯函数</span>：只读 state、只返回字符串，不写库不发请求。
这样一张图的分支逻辑可以被单独测试：给一个 state，断言返回哪个节点名。

映射表为什么不能省？因为 <span style="color:#d63384">路由返回的是「语义 key」，映射表负责「翻译成节点名」</span>。
两者取同名是最省心的写法，改节点名时只改一处。

## 6. 编译：`compile()` 才是可执行对象

```python
def build_purchase_graph():
    graph = StateGraph(PurchaseState)
    # add_node / add_edge ...
    return graph.compile(checkpointer=MemorySaver())
```

`compile()` 做三件事：

1. **结构检查**：边指向不存在的节点、节点没接进图，都在这一步暴露；
2. **生成执行器**：只有编译结果才有 `invoke` / `stream` / `get_state`；
3. **绑定 checkpointer**：给图装上「存档能力」。

原稿 `graph.compile()` 没接返回值，后面 `graph.invoke(...)` 调的还是 `StateGraph`，必然失败。
<span style="color:#d63384">记住：`StateGraph` 是图纸，`compile()` 的返回值才是机器。</span>

## 7. 运行：`invoke` 与 `stream`

### `invoke`：只关心最终结果

```python
final = review_app.invoke(initial)
# {'question': ..., 'answer': '这是 MOTOR-42 的补货申请',
#  'risk_level': 'high', 'review_status': 'approved'}
```

### `stream`：看每一步发生了什么

```python
for event in review_app.stream(initial):
    print(event)
```

实际输出形状（本地跑过）：

```text
{'call_model': {'answer': '这是 MOTOR-42 的补货申请', 'risk_level': 'high'}}
{'decide_review': {'review_status': 'required'}}
{'human_review': {'review_status': 'approved'}}
{'finish': None}
```

每个事件都是「节点名 → 该节点的增量」。三个用途：

| 用途 | 说明 |
| --- | --- |
| 调试 | 一眼看出走没走错分支、哪个节点返回了什么 |
| 进度条 | 可以把事件转成 SSE 推给前端 |
| 轨迹留痕 | `node_path` 就是把这些事件里的节点名累加 |

<span style="color:#d63384">注意 `stream` 的事件不是「完整 state」</span>，是增量；要完整 state 用 `invoke` 或 `get_state`。

## 8. 人工审批：`interrupt` + `Command` + `checkpointer`

这是整个文件最值钱的一节。

### 8.1 三个角色

| 角色 | 代码 | 职责 |
| --- | --- | --- |
| 暂停 | `interrupt(payload)` | 把图停住，把 `payload` 交给外部 |
| 存档 | `MemorySaver()` | 按 `thread_id` 保存暂停点 |
| 恢复 | `Command(resume=xxx)` | 带着外部结果继续，`interrupt(...)` 返回 `xxx` |

### 8.2 时序（每个字段都标注了含义）

下面这三段是 <span style="color:#0b7285">ASCII 时序图，纯文档、不可执行</span>：用 `↓ │` 表示执行方向，
用 `← →` 表示数据从哪来到哪去，箭头后的文字是注释。

先把名字认全，再看示意图就不会断线：

| 名字 | 长在哪 | 含义 | 本次运行的实际值 |
| --- | --- | --- | --- |
| `run_id` | service 生成，接口返回 | 一次运行实例的 ID，审批时要原样带回来 | `"wf-3f2a9c..."` |
| `thread_id` | `{"configurable": {"thread_id": run_id}}` | checkpointer 的存档钥匙，<span style="color:#d63384">必须等于 `run_id`</span> | 同上 |
| `initial` | `start()` 里组装 | 图的初始 state（4 个入参 + 一堆空字段） | `{task_id, material_id, ...}` |
| `payload` | `request_approval` 内构造 | 暂停时交给外部系统的审批信息 | `{"task_id": "TASK-001", "title": "MOTOR-42 采购审批", "patch": {...}}` |
| `interrupt(payload)` | 节点内调用 | 冻结图；它的**返回值**才是 `resume` 传进来的东西 | 暂停时不返回，恢复时才返回 |
| `__interrupt__` | `invoke()` 返回的 state 里 | 「暂停中」的信号，是一个元组 | `(Interrupt(value=payload),)` |
| `Interrupt.value` | 上面元组的元素属性 | 就是 `payload` 本体 | `{task_id, title, patch}` |
| `Command(resume=...)` | 恢复时的入参 | 把外部决定塞回 `interrupt()` 的返回值 | `{"status": "approved"}` |
| `approval_status` | state 字段 | 图内保存的审批结论 | `pending` → `approved` |
| `snapshot.next` | `get_state()` 的返回 | 下一步执行哪个节点；空元组 = 已结束 | `("request_approval",)` / `()` |

```text
① 第一次运行：POST /workflows/purchase/run
   body = {"task_id": "TASK-001", "material_id": "MOTOR-42",
           "supplier_id": "SUP-001", "quantity": 100}

   service: run_id = "wf-3f2a..."（uuid4 生成）
            config = {"configurable": {"thread_id": run_id}}   ← 和 run_id 是同一个值
            state  = purchase_workflow.invoke(initial, config=config)

   collect_evidence → draft_business_patch → policy_check → request_approval
                                                                 │
              payload = {task_id, title, patch}                  ← 给谁审、标题、变更单
                                                                 │
                                             decision = interrupt(payload)
                                             ↑ 图冻在这里，interrupt 尚未返回

   invoke 返回的 state（响应的 approval_payload 就取自这里）：
   {
     "task_id": "TASK-001",
     "material_id": "MOTOR-42",
     "quantity": 100,
     "node_path": ["collect_evidence", "draft_business_patch", "policy_check"],
     "approval_status": "pending",              ← policy_check 写的
     "business_patch": {"operation": "create_purchase_request", ...},
     "__interrupt__": (Interrupt(value={"task_id": "TASK-001",
                                       "title": "MOTOR-42 采购审批",
                                       "patch": {...}}),)     ← 暂停信号
   }
```

```text
② 存档（审批人可能几小时后才点）

   MemorySaver 按 thread_id 存下：完整 state + 「下一步 = request_approval」
   get_state(config).next == ("request_approval",)   ← 用它区分「暂停中」和「已结束」
```

```text
③ 恢复：POST /workflows/purchase/{run_id}/approve
   body = {"decision": "approved"}       ← 接口入参，只有 approved / rejected

   service 转成 Command(resume={"status": "approved"})
                                   ↑ key 是 status，不是 decision

   invoke(Command(resume={"status": "approved"}), config=同一个 run_id)
                                                                 │
   request_approval 从 interrupt 那一行继续 ←────────────────────┘
        decision = {"status": "approved"}   ← 拿到的就是 resume 里那个 dict
        status   = "approved"               ← 节点翻成 approval_status
        return {"approval_status": "approved", "node_path": ["request_approval"]}
        ▼
   router_after_approval（读 approval_status）→ write_back_erp
        ▼
   write_back_erp → record_audit → END

   返回的 state 里没有 __interrupt__，node_path 末尾是 record_audit
   → 响应 status = "completed"，approval_payload = null
```

前端看到的每个字段，来源一一对应：

| 页面/接口上看到的 | 实际字段 | 谁产生的 |
| --- | --- | --- |
| `status: "pending_approval"` | `__interrupt__` 非空 | service `_to_out()` |
| `approval_payload.task_id / title / patch` | `Interrupt.value` | `request_approval` 的 `payload` |
| 请求体 `{"decision": "approved"}` | `Command` 里的 `{"status": "approved"}` | api → service → `resume` |
| `node_path: string[]` | state 的 `node_path` | 各节点用 `operator.add` 追加 |
| `approval_status: "approved"` | state 的 `approval_status` | `policy_check` / `request_approval` |
| `writeback_result: {...}` | state 的 `writeback_result` | `write_back_erp` |

### 8.3 两个必须记住的坑

**坑 1：`interrupt` 之前的代码会重跑。**

```python
def request_approval(state):
    payload = {...}                    # ← 恢复时会重新执行
    decision = interrupt(payload)      # ← 恢复时这一行"返回"外部结果
    return {"approval_status": ...}
```

所以 `interrupt` 之前<span style="color:#d63384">只能做纯计算</span>。
如果你在这里建单、扣库存、发消息，恢复时就会重复执行一次。

**坑 2：没有 checkpointer 就没有暂停点。**

```python
graph.compile()                          # 能跑，但 interrupt 的进度无处保存
graph.compile(checkpointer=MemorySaver()) # 可暂停、可恢复
```

`MemorySaver` 存在进程内存里：<span style="color:#0b7285">重启服务 → 存档清空 → 旧 `run_id` 审批时 404</span>。

### 8.4 `thread_id` 为什么是「钥匙」

```python
config = {"configurable": {"thread_id": "teach-purchase-001"}}
```

- 同一个 `thread_id`：接着上次的暂停点继续；
- 不同的 `thread_id`：全新的一次运行，互不干扰。

接口层用 `run_id` 当 `thread_id`，所以前端只要把 `run_id` 存下来（这里存在 `workflow` 状态里），就能在任意时刻回来审批。

### 8.5 怎么判断「现在是不是暂停状态」

```python
if "__interrupt__" in state:
    payload = state["__interrupt__"][0].value
```

- `invoke` 返回的 state 里带 `__interrupt__` → 暂停中；
- 没有 → 已结束，最后节点决定终态（`node_path[-1]`）。

另外 `app.get_state(config)` 返回的 `snapshot.next` 更好用：

| 场景 | `snapshot.values` | `snapshot.next` |
| --- | --- | --- |
| 暂停等审批 | 完整 state | `('request_approval',)` |
| 已结束 | 完整 state | `()` |
| `run_id` 不存在 | `{}` | `()` |

service 层就是用这两个条件产出 404 的。

## 9. 最小审核图逐行走读

```python
def build_review_graph():
    graph = StateGraph(ReviewState)
    graph.add_node("call_model", call_model)
    graph.add_node("decide_review", decide_review)
    graph.add_node("human_review", human_review)
    graph.add_node("finish", finish)

    graph.add_edge(START, "call_model")
    graph.add_edge("call_model", "decide_review")
    graph.add_conditional_edges(
        "decide_review",
        router_after_decide,
        {"human_review": "human_review", "finish": "finish"},
    )
    graph.add_edge("human_review", "finish")
    graph.add_edge("finish", END)
    return graph.compile()
```

对应的流程：

```text
START → call_model → decide_review ─┬─ required    → human_review → finish → END
                                    └─ not_required → finish → END
```

三个观察点：

1. `add_node(name, fn)` 的 `name` 是字符串，<span style="color:#d63384">后面所有边都用这个字符串</span>；
2. `START` / `END` 是常量，不是函数，也别写成 `End`；
3. 图的「形状」在 `build_*` 函数里一眼可见，这正是把流程画出来的价值。

## 10. 采购工作流：流程图与路由表

### 10.1 流程图

```text
START
  │
  ▼
collect_evidence          收集库存 / 合同 / 预算
  │
  ▼
draft_business_patch      生成变更单草稿（含 idempotency_key）
  │
  ▼
policy_check              策略判断
  ├─ denied            → finish_denied → END
  ├─ approval_required → request_approval ─┬─ approved → write_back_erp
  │                                        └─ rejected → finish_rejected → END
  └─ allowed           → write_back_erp
                              │
                              ├─ success          → record_audit → END
                              ├─ timeout 且可重试 → 回到 write_back_erp
                              └─ 其余失败         → finish_failed → END
```

### 10.2 三处条件边的路由表

| 源节点 | 路由函数 | 返回 | 去向 |
| --- | --- | --- | --- |
| `policy_check` | `router_after_policy` | `approval_required` | `request_approval` |
| | | `allowed` | `write_back_erp` |
| | | 其他（`denied`） | `finish_denied` |
| `request_approval` | `router_after_approval` | `approved` | `write_back_erp` |
| | | 其他 | `finish_rejected` |
| `write_back_erp` | `router_after_write_back` | `success` | `record_audit` |
| | | `timeout` 且 `retry_count < 2` | `write_back_erp` |
| | | 其他 | `finish_failed` |

### 10.3 三条可演示的规则

教学文件里写死了三条规则，目的是让每个分支都能被手动触发：

| 输入 | 命中规则 | 结果状态 |
| --- | --- | --- |
| `material_id` 以 `BLOCKED` 开头 | 黑名单 | `denied` |
| `quantity >= 50` | 超过审批阈值 | `pending_approval` |
| `supplier_id == "SUP-TIMEOUT"` | 模拟写回超时 | 重试 2 次后 `failed` |

<span style="color:#d63384">这些是「让流程可观察」的教学开关</span>，真实项目里对应配置中心、供应商主数据、ERP 超时策略。

## 11. 调试手册

| 想看什么 | 怎么做 |
| --- | --- |
| 每步执行了什么 | `for event in app.stream(state): print(event)` |
| 完整状态 | `app.invoke(state)` 或 `app.get_state(config).values` |
| 现在停在哪 | `app.get_state(config).next` |
| 图长什么样 | `print(app.get_graph().draw_mermaid())` |
| 是否暂停 | `"__interrupt__" in result` |
| 字段为什么是空 | 检查节点返回的 key 与 State 里声明的 key 是否完全一致 |

常见报错对照：

| 报错 | 大概率原因 |
| --- | --- |
| `ImportError: cannot import name 'End'` | 写成了 `End`，应为 `END` |
| `ModuleNotFoundError: langgraph.checkpointer` | 应为 `langgraph.checkpoint` |
| `AttributeError: add_condition_edge` | 应为 `add_conditional_edges` |
| `KeyError: 'xxx'`（条件边） | 路由返回值不在 `path_map` 里 |
| `KeyError: 'status'` | 写入字段名和读取字段名不一致 |
| 分支永远走不到 | 条件边挂在了错误的源节点上 |
| 无限循环 | 节点没有出口，或重试计数没有自增 |

## 12. 原稿 → 现稿：关键改动对照

| 位置 | 原稿 | 现稿 | 为什么 |
| --- | --- | --- | --- |
| 导入 | `from langgraph.graph import End` | `END` | 新版本已无 `End` |
| 导入 | `langgraph.checkpointer.memory` | `langgraph.checkpoint.memory` | 模块名是 checkpoint |
| 审核路由 | `return {"human_review"}` | `return "human_review"` | 条件边要字符串 |
| 采购状态 | `evidence_ref` / `rentry_count` / `corrent_node` | `evidence_refs` / `retry_count` / 删除 | 字段名必须一致；派生值不落地 |
| 策略节点 | `{"approval_status": "required"}` | `{"status": "approval_required"}` | 与路由读取的 key 对齐 |
| 采购边 | `add_edge("policy_check", "router...")` | `add_conditional_edges(...)` | 路由函数不是节点 |
| 采购边 | `add_edge("request_approval", "request_approval")` | 条件边分流 | 自环会跑满递归上限 |
| 编译 | `graph.compile()` | `return graph.compile(checkpointer=...)` | 必须接返回值；interrupt 需要存档 |
| 执行 | 模块顶层 `invoke` / `print` | `if __name__ == "__main__":` | 被 import 时不产生副作用 |
| 演示 | 直接 `Command(resume=...)` | 先 `invoke` 再 `resume` | 没有暂停点就没有可恢复的东西 |

## 13. 前后端概念对照总表

| 后端（LangGraph） | 前端（React） | 共同点 |
| --- | --- | --- |
| `TypedDict` State | `interface State` | 描述数据结构 |
| 节点函数 | reducer / 事件处理函数 | 输入旧状态，产出新状态 |
| `operator.add` | `setList((prev) => [...prev, x])` | 追加而不是覆盖 |
| 条件边 | `if / switch` 渲染分支 | 由状态决定走哪条路 |
| `invoke` | `await fetch(...)` | 一次性拿到结果 |
| `stream` | 异步迭代 / SSE | 过程可观察 |
| `interrupt` + `Command(resume)` | 弹窗等用户确认 | 中途暂停，等外部输入 |
| `checkpointer` + `thread_id` | `localStorage` + key | 按 key 存取中间态 |
| `WorkflowStatus`（Literal） | 联合类型 | 取值收口，写错就报错 |

一句话收尾：<span style="color:#d63384">LangGraph 没有发明新概念，它只是把「状态 + 分支 + 暂停」用显式的图表达出来</span>；
前端同学完全可以把它当成一个「后端版 reducer + 路由 + 存档」来理解。
