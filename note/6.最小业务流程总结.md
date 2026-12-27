
## 0. 流程主线（先看这一张）

原来 `app/models/purchase.py` 一个文件塞了 5 件事；拆完后一次请求的完整路径是这样：

```text
            请求 JSON
               │
               ▼
app/api/purchases.py              ← 只认 HTTP：收 JSON、给状态码（1 行逻辑）
               │  PurchaseRequestIn（已校验）
               ▼
app/services/purchase_service.py  ← 只做规则：collect_evidence → decide → 组装决策
               │  需要数据时向下要
               ▼
app/repositories/purchase_repository.py  ← 只认数据源：库存 / 合同 / 预算 / 单号
               │
               ▼
        外部系统（本 Demo 用固定数据模拟）

横向支撑（谁都可以 import 它们，它们不 import 任何人）：
app/schemas/purchase.py   边界契约（入参校验 + 出参结构 + action 取值）
app/models/purchase.py    领域对象（库存、合同、预算、证据）
```

读图记三句话：

- <span style="color:#d63384">纵向一条线：api → service → repository → 外部系统</span>，数据往下要，结果往上返。
- <span style="color:#d63384">横向两个底座：schemas 与 models</span>，纯数据，不依赖任何上层。
- 边界只有两处要校验：进 service 前（Pydantic），出 service 后（`response_model`）。


## 在model 中创建定义业务变量的文件 
### 0. 定义业务变量 purchase.py 
### 第 1 步：`models/purchase.py` —— 只留领域对象
### 第 2 步：`schemas/purchase.py` —— 边界契约
### 第 3 步：`repositories/purchase_repository.py` —— 数据来源
### 第 4 步：`services/purchase_service.py` —— 规则与编排
### 第 5 步：`api/purchases.py` + 挂载路由 —— 只做 HTTP 接口




### langGraph 业务流程



