# 20. OPA 完整学习教程：策略即代码、审批闸门与幂等写回

> 本文是 [19.OPA分层重构与教学实战实现.md](./19.OPA分层重构与教学实战实现.md) 的知识篇：先讲清 OPA / Rego 的概念与边界，再用 20 道面试题检验理解。
>
> 阅读建议：第一至七节按顺序读；第八节对照本仓库代码；第九节是误区速查；第十节面试题至少能口述 15 道。

---

## 一、OPA 是什么，不是什么

OPA（Open Policy Agent）是一个通用策略决策引擎：输入一份 JSON（谁、想做什么、对象是什么），输出一份 JSON（允许 / 需审批 / 拒绝，以及原因）。

<span style="color:#d63384">它只做判断，不做执行。</span>不写数据库、不调 ERP、不发消息、不记审批流。真正的写回、审批、幂等，仍然在业务系统里。

| 层 | 负责 | 本项目落点 |
| --- | --- | --- |
| 策略决策 | 能不能做、要不要审批、为什么拒绝 | `evaluate_attempt()` / Rego |
| 业务编排 | 评估后走哪条路、建不建审批单 | `opa_service.execute()` |
| 数据变更 | 真的写 ERP、失败重试、幂等去重 | `opa_record_repository`（模拟） |
| 身份认证 | 你是谁 | 请求头（真实项目是网关 / JWT） |

<span style="color:#0b7285">常见误解：</span>「上了 OPA 就等于有了权限系统」。OPA 只回答策略问题；身份从哪来、token 怎么校验、越权怎么审计，仍是网关与业务系统的责任。

---

## 二、Rego 最小语法（够读本项目策略）

```rego
package agentos.purchase          # 包名：决定查询路径 /v1/data/agentos/purchase

import future.keywords.if          # 新语法关键字
import future.keywords.in
import future.keywords.contains

default allow := false             # 默认值：没有规则命中时用这个

contract := data.tool_contracts[input.tool.name]   # data 是策略数据，input 是本次请求

allow if {                         # 规则体：花括号内全部为真，规则才为真
    count(deny_reason) == 0
    not contract.requires_approval
}

deny_reason contains "missing_evidence" if {
    contract.requires_evidence
    count(input.patch.evidence_refs) == 0
}

any_role_allowed if {
    some role in input.user.roles          # 存在量词：任意一个角色满足即可
    role in contract.required_roles
}
```

四个必须记住的点：

1. <span style="color:#d63384">`default` 只在该规则完全无定义时生效</span>，不是「规则算出来是 false 就用默认值」；
2. 规则体多行默认是「与」，`,` 或换行都表示 and；
3. `contains` 生成集合，同一个 reason 可以叠加多条；
4. `not` 只能用于「否定一个完整表达式」，不能写 `not a == b` 这种半截否定（要写成 `not any_role_allowed`）。

---

## 三、input 与 data：一个请求，一份策略数据

| 名称 | 来源 | 例子 | 谁维护 |
| --- | --- | --- | --- |
| `input` | 每次决策的请求体 | 用户角色、工具名、证据、幂等键 | 调用方（业务系统） |
| `data` | 策略旁加载的数据文档 | 工具契约、租户白名单、黑名单 | 平台 / 策略负责人 |
| 决策结果 | 规则的求值结果 | `allow`、`approval_required`、`deny_reason` | 策略本身 |

<span style="color:#d63384">安全底线：风险等级、工具权限这类「被审对象自己说了算」的字段，必须放 `data`，不能放 `input`。</span>本项目的 `ToolContract` 就是 `data.tool_contracts`，`input` 里刻意没有 `risk_level`。

真实 OPA 的查询：

```bash
curl -X POST http://localhost:8181/v1/data/agentos/purchase \
  -H 'Content-Type: application/json' \
  -d '{"input": {"user": {"roles": ["buyer"]}, "tool": {"name": "erp.purchase.create_request"},
       "patch": {"evidence_refs": ["ev_1"], "idempotency_key": "purchase:..."}}}'
```

返回：

```json
{ "result": { "allow": false, "approval_required": true, "deny_reason": [] } }
```

---

## 四、默认拒绝：不是口号，是工程约束

「默认拒绝」意味着：<span style="color:#d63384">没有规则明确允许的行为，一律拒绝</span>。

为什么必须这样：

1. 漏写规则时，默认允许等于给未知调用开了一扇门，而且没有告警；
2. 新增工具时，如果忘记登记，默认允许会直接放行；默认拒绝只是「多一次配置」，不会「多一次事故」；
3. 审计时，「为什么允许」必须能指到具体规则；指不到就说明规则没覆盖，应该拒绝。

本项目的实现是「显式覆盖每个分支」：

```text
blocked           → deny(tool_blocked)
角色不匹配        → deny(role_not_allowed)
缺证据            → deny(missing_evidence)
缺幂等键          → deny(missing_idempotency_key)
需审批的高风险写  → approval_required
其余已登记工具    → allow
```

<span style="color:#0b7285">原始示例的坑：</span>`allow` 只写了 `read`，低 / 中风险写工具没有任何规则，于是静默落到 `default allow = false`，`deny_reason` 还是空——<b>拒绝了，但没人知道为什么</b>。这就是「默认拒绝」必须有「拒绝原因」配套的原因。

---

## 五、决策、路由、审批：三件不同的事

| 概念 | 回答的问题 | 本项目的值 |
| --- | --- | --- |
| `decision` | 能不能做？ | allow / approval_required / deny |
| `next_step` | 下一步动作是什么？ | run_tool / request_approval / finish_denied |
| `route` | 工作流去哪个节点？ | write_back_erp / request_approval / finish_denied |
| `approval` | 谁批准、批的是哪次申请？ | pending → approved / rejected |
| `grant` | 批准后凭什么执行？ | 一次性授权记录 + token 引用 |

<span style="color:#d63384">三者混成一个字段，前端就只能靠字符串猜。</span>分成三张表后：策略只产出 `decision`，编排层映射 `next_step`，工作流层消费 `route`，各自可以独立演进。

审批闸门的三条硬约束：

1. **状态机**：只有 `pending` 能流转；重复审批返回 409，不是 200；
2. **角色**：`purchase_manager` / `admin` 才能批；调用工具的角色（buyer）不等于审批角色；
3. **租户**：跨租户的审批单按「不存在」处理（404），不要告诉对方「单子存在但你没权限」。

---

## 六、幂等写回：重复提交比失败更难收拾

写回 ERP 的三类重复来源：用户连点、超时重试、消息重投。

### 6.1 幂等键怎么设计

```text
purchase:{task_id}:{material_id}:{supplier_id}
```

- <span style="color:#d63384">由业务字段生成</span>：同样的业务意图 → 同样的键；
- 不用 `Date.now()` / 随机数 / 自增 ID：每次重试都是新键，等于没有幂等；
- 一个业务动作一个键：同一任务换供应商，应该是另一笔采购，键就该不同。

### 6.2 三态与失败语义

| 状态 | 含义 | 是否缓存 | 前端展示 |
| --- | --- | --- | --- |
| `written` | 第一次写成功 | 是 | 外部单号 + 成功 |
| `idempotent_hit` | 命中缓存，本次没写 | —（返回旧记录副本） | 同一外部单号 + 「未重复写回」 |
| `failed` | 超时 / 5xx，结果未知 | 否，允许同键重试 | 错误类型 + 重试入口 |

<span style="color:#0b7285">为什么失败不缓存：</span>超时的真实状态可能是「其实写成功了」。直接缓存失败会让重试永远拿不到正确结果；正确做法是用同一个幂等键重试，让下游按唯一索引返回已有记录。

### 6.3 幂等必须落在数据库

```text
应用层：find_by_key → 不存在 → 调用外部 → insert
并发下：两个请求同时 find，都得到「不存在」，于是写两次
```

真正的防线是 `write_back(idempotency_key) UNIQUE`：插入冲突 → 查出已有记录 → 返回 `idempotent_hit`。

### 6.4 审批层也要幂等

同一租户、同一幂等键、状态还是 `pending` 的审批单，重复执行应返回同一张，而不是再建一张。本仓库的 `find_pending_approval()` 做的就是这件事。

---

## 七、审计与可复现

三个字段决定「事后能不能查清」：

| 字段 | 作用 | 本项目的做法 |
| --- | --- | --- |
| `policy_version` | 当时用的是哪版策略 | `purchase_policy.v2`，从仓储读 |
| `input_hash` | 当时到底审了什么 | 身份 + 申请规范化后 sha256 |
| `decision_id` | 这次决策的唯一标识 | 由 `input_hash` 派生，重放不变 |

<span style="color:#d63384">写死 `input_hash="sha256:policy-input-demo"` 等于没有审计</span>：出了问题无法复现「当时输入是什么」，也无法判断「是不是有人改了策略」。

规范化哈希的两个细节：

1. `sort_keys=True`：字段顺序不影响结果；
2. 固定分隔符与 `ensure_ascii=False`：中文内容不会因编码差异产生不同哈希。

---

## 八、本项目的实现地图

| 关注点 | 文件 | 关键函数 / 类 |
| --- | --- | --- |
| 契约 | `app/schemas/opa.py` | `PolicyAttemptIn`、`PolicyDecisionOut`、`OpaTeachingDemoOut` |
| 领域 | `app/models/opa.py` | `PolicyScope`、`ToolAttempt`、`ToolContract`、`evaluate_attempt()`、`canonical_input_hash()` |
| 策略 | `app/repositories/opa_policy_repository.py` | `REGO_SOURCE`、`TOOL_CONTRACTS`、`get_contract()` |
| 记录 | `app/repositories/opa_record_repository.py` | `save_approval()`、`create_grant()`、`find_write_back()`、`simulate_write()` |
| 编排 | `app/services/opa_service.py` | `evaluate()`、`execute()`、`decide()` |
| 教学 | `app/services/opa_teaching_service.py` | `CASES`、`CONCEPTS`、`RULES`、`demo()` |
| 路由 | `app/api/opa.py` | `/teaching-demo`、`/policies`、`/evaluate`、`/execute`、`/approvals/{id}/decide` |
| 入口 | `app/opa_app.py` | `mcp_app + /rag + /opa` |
| 前端 | `web/src/opa-*.ts(x)`、`OpaTeachingPanel.tsx`、`OpaConsolePanel.tsx` | 类型、请求层、教学面板、实战面板 |

---

## 九、误区速查

| 误区 | 为什么错 | 正确做法 |
| --- | --- | --- |
| 把 `risk_level` 放请求体 | 调用方自报风险，写工具标成 read 就绕过审批 | 风险来自服务端工具契约 |
| deny 返回 4xx | 正常业务结论被算成故障，前端进 catch | deny 是 200，看 `decision` |
| 审批通过就写回，不查幂等 | 重放会重复写 ERP | 先查幂等键，再写 |
| 失败也缓存 | 超时后重试永远拿不到成功结果 | 只缓存 written |
| 用时间戳当幂等键 | 每次重试都是新键 | 用业务字段组合 |
| 审批单不存申请快照 | 批准后写回「此刻重新拼的申请」 | 建单时保存 `ToolAttempt` |
| 把 token 真值放响应 | 日志 / 浏览器缓存都拿到钥匙 | 只返回 `token_ref` 指针 |
| 策略和业务代码各写一套规则 | 两边迟早不一致 | 一份策略 + 一份评估器，互相校验 |

---

## 十、20 道面试题与答案

### 1. OPA 是什么？解决什么问题？

通用策略决策引擎：输入 JSON、输出决策 JSON。它把「谁能做什么」从业务代码里抽出来，变成可评审、可测试、可版本化的策略。<span style="color:#d63384">关键价值是可审计与可复用</span>，不是「性能更好」。

### 2. OPA 和网关注入的 RBAC 有什么区别？

RBAC 回答「这个角色有没有这个接口权限」，粒度是接口；OPA 能结合业务上下文（金额、证据、幂等键、目标系统）做细粒度决策。<span style="color:#0b7285">两者是互补：网关先认证身份，OPA 再判业务策略。</span>

### 3. 为什么策略要「默认拒绝」？

漏写规则时默认允许等于给未知调用开门；默认拒绝最多多一次配置，不会多一次事故。配合「拒绝必须带原因」，才能既安全又可排查。

### 4. Rego 里 `default allow = false` 和规则算出 false 有什么区别？

`default` 只在该规则**完全没有定义**时生效；规则有定义但求值为 false，仍然是 false。<span style="color:#0b7285">所以不能用「规则返回 false 就回默认值」来理解 default。</span>

### 5. `input` 和 `data` 的区别？

`input` 是每次决策的请求（谁、想做什么）；`data` 是旁加载的策略数据（工具契约、白名单）。风险等级、工具权限必须放 `data`，不能放 `input`。

### 6. 如果 `allow` 和 `deny` 同时命中，OPA 怎么处理？

OPA 不会自动「deny 覆盖 allow」——它只是把每条规则求值结果返回。冲突合并策略要自己写：常见做法是先算 `deny_reason` 集合，<span style="color:#d63384">allow 规则里加 `count(deny_reason) == 0`</span>，本项目的 Rego 就是这么写的。

### 7. 为什么不能信任调用方传的 `risk_level`？

被审对象自己定罪名。写工具自报 `read` 就能跳过审批，这是策略网关最典型的越权路径。风险必须来自服务端注册的 `ToolContract`。

### 8. 决策（decision）和路由（route）为什么要分开？

决策回答「能不能做」，路由回答「下一步去哪个节点」。混成一个字段，前端只能猜字符串；策略调整路由时，界面文案也会跟着错。分成两张表后各自可独立演进。

### 9. 审批单和授权（grant）是什么关系？

审批单是「有人在等审批」的业务对象（pending / approved / rejected）；grant 是批准后签发的一次性授权记录，证明「谁、依据哪张单、批准了哪次操作」。<span style="color:#0b7285">一张审批单最多对应一张 grant（数据库唯一索引）。</span>

### 10. `token_ref` 为什么不是真 token？

响应体会进日志、前端缓存、浏览器历史。真 token 应放 KMS / Vault，响应里只给「去哪取」的引用，由执行侧按需换取。

### 11. 幂等键怎么设计？为什么不用时间戳？

用业务字段组合，例如 `purchase:{task_id}:{material_id}:{supplier_id}`，保证「同一业务意图 → 同一键」。时间戳 / 随机数每次重试都是新键，等于没有幂等，ERP 里会出现重复采购单。

### 12. 幂等应该做在应用层还是数据库层？

两层都要，但**最终防线在数据库**：`idempotency_key` 唯一索引 + 插入冲突返回已有记录。应用层 `find → 不存在 → 写` 在多进程并发下挡不住。

### 13. 写回失败为什么不缓存？

超时是「结果未知」，可能实际已写成功。缓存失败会让重试永远拿不到正确结果；正确做法是用同一幂等键重试，由下游按唯一索引返回已有记录。

### 14. 重复提交在审批层怎么处理？

同租户 + 同幂等键 + 状态 `pending` 的审批单直接复用，不再新建；审批通过后再执行，先查写回缓存，命中就返回 `idempotent_hit`，连审批单都不再生成。

### 15. `input_hash` 有什么用？怎么保证稳定？

回答「当时到底审了什么」，也是 `decision_id` 的来源，支持重放对账。稳定靠：规范化字段集合、`sort_keys=True`、固定分隔符、`ensure_ascii=False`。

### 16. 策略版本怎么管理？

策略包版本进决策记录（`policy_version`），bundle 带版本发布；升级时先灰度一组租户，对比决策分布，再全量。<span style="color:#d63384">没有版本号的策略等于无法回滚。</span>

### 17. OPA 有哪些部署方式？

三种：Sidecar（每服务一个 OPA 进程，低延迟）、Daemon/集中服务（统一策略，多一次网络跳转）、Library（嵌进进程，最少运维但升级耦合）。<span style="color:#0b7285">本仓库是「同语义的本地实现」，换成 HTTP 调用 OPA 只改领域层一处。</span>

### 18. Rego 策略怎么测试？

用 `opa test` 写单元测试：给 `input` 与 `data`，断言 `allow` / `deny_reason`；再补「表驱动」用例覆盖每条 reason。策略也要像代码一样进 CI。

### 19. OPA 能替代业务校验吗（库存、金额、状态机）？

不能。OPA 适合「规则型判断」，不适合需要事务、外部数据实时一致性的校验。库存够不够要查实时库存，状态机流转要落库，这些属于业务系统；OPA 可以在决策时引用它们的结果。

### 20. 一次高风险写回的完整链路？如何排查「本该审批却直接写了」？

链路：身份 → 工具契约 → 规则评估 → 决策与路由 → 审批单 → grant → 幂等写回。排查顺序：先看决策日志的 `policy_version` 与 `input_hash` 复现输入；再看 `rule_hits` 哪条规则该拦没拦；最后确认工具契约的 `requires_approval` 与 `risk_level` 是否被改过。<span style="color:#d63384">如果风险来自 input，那一定是契约设计错了。</span>

---

## 十一、自测清单

- [ ] 能不看代码写出 `default deny + 四条规则 + 三种决策` 的伪代码；
- [ ] 能解释 `input` / `data` 各自放什么，为什么风险不能放 input；
- [ ] 能画出「decision → next_step → route」的映射表；
- [ ] 能说清审批单与 grant 的区别，以及为什么 token_ref 不是 token；
- [ ] 能设计一个不会重复写回的幂等键，并说明数据库唯一索引的作用；
- [ ] 能解释为什么失败写回不缓存、为什么审批层也要幂等；
- [ ] 能说出 403 / 404 / 409 / 422 各自的语义与前端文案；
- [ ] 能口述第 20 题的完整链路与排查顺序。
