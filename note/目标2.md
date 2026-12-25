# 目标2 学习pydantic
## 功能描述
- 学习pydantic的使用
- 学习pydantic的验证功能
- 学习pydantic的序列化功能

> 基于 Pydantic v2（当前项目版本：2.14.4）。

## pydantic 特点：
- 定义模型时，字段规则直接写在模型类中，无需额外的装饰器。  （定义）
- 支持自定义校验逻辑，如 `@field_validator`。  （校验）
- 支持 JSON 序列化和反序列化，无需手动处理。  （序列化，复用）

本章使用pydantic 的基础接口介绍

BaseModel  定义可以校验的数据对象
Field      设置说明 默认值 字段约束 和 Schema 信息
Literal    定义固定值的字段 限制少量固定字符串取值
Enum       定义枚举值的字段 定义可服用的枚举类型
model_validate() 从字典校验并生成对象
ValidationError()  校验失败时抛出的异常
model_dump()  转换为字典
model_json_schema()  生成 JSON Schema 字符串

## 1. Pydantic 是什么

Pydantic 用于**数据验证、类型转换和序列化**。

- `BaseModel` 可理解为 **TypeScript interface + 运行时校验**。
- Python 类型标注本身不会校验数据，Pydantic 才会真正检查并转换数据。
- FastAPI 使用它校验请求体、生成接口文档、约束响应结构。

## 2. 定义模型

```python
from pydantic import BaseModel, Field, field_validator


class PurchaseCreate(BaseModel):
    material_id: str = Field(min_length=1)
    quantity: int = Field(gt=0)       # 必须大于 0
    note: str | None = None           # 可省略，默认为 None

    @field_validator("material_id")
    @classmethod
    def clean_material_id(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("物料编号不能只包含空格")
        return value


purchase = PurchaseCreate(material_id=" MOTOR-42 ", quantity="10")
print(purchase.material_id)  # MOTOR-42
print(purchase.quantity)     # 10，数字字符串已转换为 int
```

**字段规则：**

- `quantity: int`：必填，缺省会报错。
- `note: str | None = None`：可省略，也允许传 `None`。
- `Field(gt=0)`：声明字段约束；自定义业务规则使用 `field_validator`。

## 3. 数据验证

三种常见入口都会触发验证：

```python
from pydantic import ValidationError

# PurchaseCreate 沿用第 2 节的定义：它继承了 BaseModel，类本身就是校验入口
# 本节没有裸调 pydantic 函数，校验能力全部来自 BaseModel

# 1. 关键字参数
purchase = PurchaseCreate(material_id="MOTOR-42", quantity=10)
  
# 2. 字典，适合验证外部数据
purchase = PurchaseCreate.model_validate(
    {"material_id": "MOTOR-42", "quantity": 10}
)

# 3. JSON 字符串
purchase = PurchaseCreate.model_validate_json(
    '{"material_id": "MOTOR-42", "quantity": 10}'
)

try:
    PurchaseCreate(material_id="MOTOR-42", quantity=0)
except ValidationError as exc:
    print(exc.errors())  # 查看具体字段和失败原因
```

### 3.1 `model_validate` 返回什么

<span style="color:#d63384">返回模型实例</span>——不是 dict、不是 `True/False`；校验失败也不返回 `None`，而是抛 `ValidationError`。它等价于 `PurchaseCreate(**data)`，另外多做两件事：接受 dict、自动做类型转换。

本项目 `PurchaseRequestIn` 实测：

```text
PurchaseRequestIn -> action='hold' material_id='MOTOR-42' supplier_id='SUP-1' quantity=10 requester='user1'
attribute: 11                       ← 可以当对象用：o.quantity + 1
model_validate(o) is o → True       ← 传进去的已经是实例，原样返回，默认不再校验
"10" -> 10                          ← 数字字符串自动转 int
o.quantity = -5 成功                ← 校验只发生在构造时，事后赋值不校验
```

> 前端对照：`model_validate` 就是 `zod` 的 `schema.parse(data)`——校验并返回新对象，失败抛异常；而 `JSON.parse` 只反序列化，不校验。
> 最后一行是坑：要禁止事后改，得加 `ConfigDict(validate_assignment=True)` 或 `frozen=True`。

## 4. 序列化

序列化就是把模型对象转换成字典或 JSON，便于返回接口、存储或传输。

<span style="color:#d63384">三个 dump 的区别只在"转成什么"</span>：

| 方法 | 返回 | 值类型 | 典型用途 |
| --- | --- | --- | --- |
| `model_dump()` | Python `dict` | 保持原类型（`Decimal` 还是 `Decimal`） | 存库、内部传递、拼别的结构 |
| `model_dump(mode="json")` | Python `dict` | 转成 JSON 兼容（`Decimal → "28500"`） | 还要自己 `json.dumps` 时 |
| `model_dump_json()` | JSON 字符串 | 全部 JSON 兼容 | 直接当响应体返回、写文件 |

本项目 `PurchaseDecisionOut` 实测：

```text
dump              = {'action': 'create_purchase_request', ..., 'total_amount': Decimal('28500')}
total_amount 类型 = Decimal
dump json mode    = {..., 'total_amount': '28500'}
model_dump_json() = {"action":"create_purchase_request",...,"total_amount":"28500"}
exclude_none      = {'action': 'hold', 'reason': 'x'}     ← 不建单时去掉两个 None 字段
exclude_unset     = {显式传过的全部字段}                    ← PATCH 局部更新用
```

常用参数：

| 参数 | 效果 |
| --- | --- |
| `exclude_none=True` | 去掉值为 `None` 的字段（hold 场景只留 action + reason） |
| `exclude_unset=True` | 只保留调用时显式传过的字段（局部更新） |
| `include` / `exclude` | 按字段名挑选要哪些 |
| `by_alias=True` | 用别名输出（配合 `Field(alias=...)`） |

**两个方向的对应关系**：

```text
JSON 字符串 ──model_validate_json──▶ 模型实例 ──model_dump_json──▶ JSON 字符串
dict        ──model_validate─────▶ 模型实例 ──model_dump──────▶ dict
```

- `model_dump()` 的结果**不是 JSON 字符串**，直接塞进 `JSONResponse` 会出错。
- 局部更新常用 `model_dump(exclude_unset=True)`：只保留调用时明确传入的字段。

## 5. 在 FastAPI 中使用

```python
from fastapi import FastAPI

app = FastAPI()


@app.post("/purchases")
def create_purchase(data: PurchaseCreate):
    # 执行到这里时，data 已通过验证
    return data.model_dump()
```

请求数据不符合规则时，FastAPI 自动返回 **422**，接口函数不会执行。

当前项目的分工：

- `TaskCreate`：创建任务的入参。
- `TaskUpdate`：更新任务的入参，字段允许缺省。
- `TaskRead`：响应结构；配合 `response_model=TaskRead` 使用。
- `ConfigDict(from_attributes=True)`：允许从对象的属性读取数据，不只限于字典。

> Pydantic Schema 描述的是**接口数据契约**，数据库 Model 描述的是**持久化数据**，两者职责不同。

## 6. 常用方法速查

| 方法 | 作用 |
| --- | --- |
| <span style="color:#d63384"><code>Field</code></span> | 设置长度、范围、默认值等字段规则 |
| <span style="color:#d63384"><code>field_validator</code></span> | 编写自定义字段验证逻辑 |
| <span style="color:#d63384"><code>model_validate()</code></span> | 从字典或对象创建并验证模型 |
| <span style="color:#d63384"><code>model_validate_json()</code></span> | 从 JSON 字符串创建并验证模型 |
| <span style="color:#d63384"><code>model_dump()</code></span> | 转换为字典（值保持 Python 原类型） |
| <span style="color:#d63384"><code>model_dump(mode="json")</code></span> | 转换为 JSON 兼容的字典（`Decimal → 字符串`） |
| <span style="color:#d63384"><code>model_dump_json()</code></span> | 转换为 JSON 字符串 |

**v2 易错点：** 使用 `field_validator`，不使用 v1 的 `validator`；使用 `model_dump()` / `model_dump_json()`，不再使用旧的 `dict()` / `json()`。