# 项目初始化（后端 erp）

> **读前须知**
> 1. 所有命令都在**项目根目录**（本项目：`c:\Users\Administrator\Desktop\menghan\1python-erp-test\erp-test1`）执行。
> 2. 代码块只是 Markdown 围栏，复制时**只复制围栏内部的行**；连围栏一起粘会把围栏行当成命令名，报"不是可识别的 cmdlet"。
> 3. 照本文 1 → 7 步走完 = 项目能启动。第 8 步是报错速查，出错再翻。

---

## 0. 初始化完成后的样子

```text
erp-test1/
├─ .venv/                              虚拟环境（独立解释器 + 依赖）
├─ app/                                16 个 .py，见第 5 步表格
├─ note/                               笔记
├─ requirements.txt                    依赖清单（手写，非自动生成）
├─ tasks.db                            SQLite 数据库（首次启动自动生成）
└─ 目标1.md
```

应用标题/配置名是 `erp`，入口变量是 `app.main:app`。

---

## 1. 环境检查

```powershell
python --version          # 期望：Python 3.12.x（需 3.10+）
python -m pip --version   # 期望：pip 25.x
Get-ExecutionPolicy -List # 关注 CurrentUser，期望 RemoteSigned（见第 3 步）
```

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `python 不是内部或外部命令` | 没装或没进 PATH | 重装 Python 并勾选 "Add python.exe to PATH" |
| `CurrentUser` 是 `Undefined` | 执行策略默认走 Restricted | 第 3 步会一并修好 |

---

## 2. 建目录骨架

已有项目文件夹的跳过本步。

```powershell
cd c:\Users\Administrator\Desktop\menghan\1python-erp-test
mkdir erp-test1        # 已存在会报错，加 -Force 不报
cd erp-test1

mkdir app
mkdir app\core
mkdir app\api
mkdir app\services
mkdir app\repositories
mkdir app\models
mkdir app\schemas
mkdir app\db
mkdir note
```

> `mkdir` 只建**空目录**，不生成任何代码文件——目录建好 ≠ 项目能跑，这正是第 8 步 `Could not import module "app.main"` 的根源。

---

## 3. 虚拟环境：创建 + 激活

```powershell
python -m venv .venv
```

**这一步没有任何输出就是成功。** 它只"生成"一套独立解释器 + pip，**不会**改变当前终端的 `python` 指向，也不会出现 `(.venv)` 前缀。

```powershell
Test-Path .venv\Scripts\python.exe, .venv\pyvenv.cfg           # 期望 True True
.\.venv\Scripts\python.exe -c "import sys; print(sys.prefix)"  # 期望 ...\erp-test1\.venv
```

激活：

```powershell
.\.venv\Scripts\Activate.ps1      # PowerShell（推荐）
.\.venv\Scripts\activate.bat      # CMD
source .venv/bin/activate         # macOS / Linux
```

成功标志：命令行最前面出现 `(.venv)`。

### 3.1 激活报"禁止运行脚本"（本机实测已修复）

```text
.\.venv\Scripts\Activate.ps1 : 无法加载文件 ……，因为在此系统上禁止运行脚本。
```

原因：PowerShell 执行策略五个作用域全是 `Undefined` → 默认按 `Restricted` 走，`.ps1` 一律不许加载。永久修复（只影响当前用户，不需要管理员）：

```powershell
Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned -Force
Get-ExecutionPolicy -List      # 期望 CurrentUser = RemoteSigned，其余仍 Undefined
```

改完**新开终端**再激活，并验证：

```powershell
python -c "import sys; print(sys.prefix)"    # 期望 ...\erp-test1\.venv
where.exe python                             # 第一行应是 .venv\Scripts\python.exe
```

> 只临时放开当前窗口（关终端即还原）：`Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass`
> VS Code：`Ctrl+Shift+P` → `Python: Select Interpreter` → 选 `.venv`，之后新终端自动激活。
> 不论激活与否，**用 `.\.venv\Scripts\python.exe` / `.\.venv\Scripts\uvicorn.exe` 全路径永远最稳**：用哪个解释器一目了然。

---

## 4. 依赖：requirements.txt + 安装

`requirements.txt` 不会自动生成，在项目根目录手工创建（与 `app` 同级）：

```powershell
Set-Content -Path requirements.txt -Encoding ASCII -Value @(
    "fastapi==0.115.6",
    "uvicorn[standard]==0.34.0",
    "pytest==8.3.4",
    "httpx==0.28.1"
)
Get-Content requirements.txt       # 期望 4 行
```

> 用 `-Encoding ASCII` 而不是 `utf8`：PowerShell 5 的 `utf8` 会写 BOM，pip 读第一行可能报 `Invalid requirement`。文件全英文，ASCII 最稳。

安装（把包装进 `.venv`，不是系统 Python）：

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

期望结尾 `Successfully installed ...`。验证：

```powershell
.\.venv\Scripts\python.exe -m pip list --format=freeze | Select-String 'fastapi|uvicorn|pytest|httpx'
# 期望四行：fastapi==0.115.6 / uvicorn==0.34.0 / pytest==8.3.4 / httpx==0.28.1
```

---

## 5. 代码文件：16 个 `.py`

`mkdir` 建不了文件，这 16 个必须自己创建（手写 / 复制已有的 / 编辑器 New File）。全部放在 `app` 下：

| 文件 | 所属层 | 职责 | 能否为空 |
| --- | --- | --- | --- |
| `app\__init__.py` | 包标识 | 让 `app` 成为包，`app.main:app` 才有明确归属 | 可空（建议写 docstring） |
| `app\main.py` | 入口 | 创建 `FastAPI` 实例、挂路由、启动时 `init_db()` | 否 |
| `app\core\__init__.py` | 配置 | 目录占位 | 是 |
| `app\core\config.py` | 配置 | 全局配置：`APP_NAME`、`DB_PATH` | 否 |
| `app\db\__init__.py` | 数据库 | 导出 `get_conn` / `init_db` | 可空 |
| `app\db\database.py` | 数据库 | 连 SQLite + 建表，不写业务 SQL | 否 |
| `app\models\__init__.py` | 模型 | 导出 `Task` | 可空 |
| `app\models\task.py` | 模型 | 数据库一行 ↔ 一个对象（`Task.from_row`） | 否 |
| `app\schemas\__init__.py` | 出入参 | 导出三个 schema | 可空 |
| `app\schemas\task.py` | 出入参 | `TaskCreate` / `TaskUpdate` / `TaskRead`（≈ TS interface） | 否 |
| `app\repositories\__init__.py` | 仓储 | 导出 `task_repository` | 可空 |
| `app\repositories\task_repository.py` | 仓储 | **唯一写 SQL 的一层** | 否 |
| `app\services\__init__.py` | 业务 | 导出 `task_service` | 可空 |
| `app\services\task_service.py` | 业务 | 规则与校验，`TaskNotFound` 异常 | 否 |
| `app\api\__init__.py` | 路由 | 导出 `tasks` | 可空 |
| `app\api\tasks.py` | 路由 | `/tasks` 增删改查，只碰 HTTP | 否 |

**请求链路**：`api/tasks.py`（收 HTTP）→ `services/task_service.py`（判规则）→ `repositories/task_repository.py`（写 SQL）→ `db/database.py`（连库）→ `tasks.db`。
分层意义：SQL 只在 repository、规则只在 service、HTTP 只在 api，换库/改校验/加接口互不牵连。

8 个 `__init__.py` 一条命令批量建：

```powershell
"app","app\core","app\db","app\models","app\schemas","app\repositories","app\services","app\api" |
    ForEach-Object { New-Item -ItemType File -Path "$_\__init__.py" -Force | Out-Null }
```

写完立刻自检（**这两条不过就别启动**）：

```powershell
(Get-ChildItem app -Recurse -Filter *.py).Count            # 期望 16
(Get-ChildItem app -Recurse -Filter __init__.py).Count     # 期望 8
.\.venv\Scripts\python.exe -c "import app.main; print('import ok:', app.main.app.title)"   # 期望 import ok: erp
```

---

## 6. 启动服务

```powershell
.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```

必须出现这三行（最后一行出现才算真的跑起来）：

```text
INFO:     Will watch for changes in these directories: ['...\erp-test1']
INFO:     Started reloader process [xxxx] using WatchFiles
INFO:     Application startup complete.
```

首次启动会在项目根目录自动生成 `tasks.db`。

**访问地址（注意两个细节）**

- 文档页是 **`/docs`**（不是 `/doc`），另有 `/redoc`：<http://127.0.0.1:8000/docs>
- 主机写 **`127.0.0.1`**，不要写 `localhost`：uvicorn 默认只绑 IPv4，本机 IPv6 的 `[::1]:8000` 实测连不上，浏览器访问 `localhost` 可能优先走 IPv6 → 报"无法访问此网站"

停止：`Ctrl + C`（**可能要按两次**）。

### 6.1 端口被占用 / 残留进程清理

反复启动失败容易攒下"没在监听但还活着"的 uvicorn 进程（reloader 父进程 + multiprocessing 子进程）：

```powershell
Get-NetTCPConnection -LocalPort 8000 -State Listen | Select-Object LocalPort,OwningProcess
Get-CimInstance Win32_Process -Filter "name='python.exe' or name='uvicorn.exe'" |
    Where-Object { $_.CommandLine -match 'uvicorn' } |
    Select-Object ProcessId,CommandLine
Stop-Process -Id 12345 -Force      # 换成查到的 PID，父进程和子进程都要杀
```

> 杀之前看 `CommandLine` 属于哪个项目目录，别误杀编辑器/工具链进程。清完 `Get-NetTCPConnection -LocalPort 8000 -State Listen` 应为空。
> 实测一次清掉 9 个残留（含另一个项目 `erp-test` 的 1 个 + 系统 Python 起的 3 组 reload 及子进程）。

---

## 7. 启动后自检（六项）

| # | 检查 | 命令 | 期望 |
| --- | --- | --- | --- |
| 1 | 文件齐 | `(Get-ChildItem app -Recurse -Filter *.py).Count` | `16` |
| 2 | 语法/导入 | `.\.venv\Scripts\python.exe -m compileall -q app`<br>`.\.venv\Scripts\python.exe -c "import app.main; print('import ok:', app.main.app.title)"` | 无输出 / `import ok: erp` |
| 3 | 依赖版本 | `.\.venv\Scripts\python.exe -m pip list --format=freeze` | 四个版本号与 `requirements.txt` 一致 |
| 4 | 能启动 | 第 6 步的启动命令 | `Application startup complete.` |
| 5 | 只读接口 | `(Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8000/health).Content` | `{"status":"ok"}` |
| 6 | CRUD 状态码 | 见下表 | 201 / 200 / 200 / 404 / 422 / 204 |

```powershell
$uri = 'http://127.0.0.1:8000/tasks'
(Invoke-WebRequest -UseBasicParsing -Method Post   -Uri $uri      -ContentType 'application/json' -Body '{"title":"smoke test"}').StatusCode  # 201
(Invoke-WebRequest -UseBasicParsing -Method Patch  -Uri "$uri/1" -ContentType 'application/json' -Body '{"done":true}').StatusCode          # 200
(Invoke-WebRequest -UseBasicParsing                 -Uri $uri).StatusCode                                                                    # 200
(Invoke-WebRequest -UseBasicParsing -Method Delete -Uri "$uri/1").StatusCode                                                                # 204
```

| 动作 | 状态码 | 说明 |
| --- | --- | --- |
| `GET /health` | 200 | 存活探针 |
| `GET /docs`、`/openapi.json` | 200 | 自动生成的接口文档 |
| `GET /tasks` | 200 | 列表，空表返回 `[]` |
| `POST /tasks` | 201 | 新建成功 |
| `PATCH /tasks/{id}` | 200 | 改 `title` 或 `done` |
| `DELETE /tasks/{id}` | 204 | 成功且无响应体 |
| `GET /tasks/9999` | 404 | service 抛 `TaskNotFound` |
| `POST /tasks` 传空 title | 422 | Pydantic 在进业务前拦下 |

> PowerShell 5 的 `-Body` 传中文会乱码（按 Latin-1 发出），验证阶段用英文标题。

**本次实测**：六项全绿 —— 16 个 `.py`、8 个 `__init__.py`、`import ok: erp`、依赖版本一致、启动 `complete`、201/200/200/404/422/204 全部符合，`tasks.db` 自动生成。

---

## 8. 报错速查

| 报错/现象 | 真正原因 | 处理 |
| --- | --- | --- |
| `ERROR: Error loading ASGI app. Could not import module "app.main"` | 当前目录下没有 `app/main.py`（只有空目录或空 `__init__.py`）；reloader 正常启动说明 uvicorn 本身没问题 | 按第 5 步补齐 16 个文件，先跑 `import app.main` 验证；确认在项目根目录启动 |
| `无法加载文件 Activate.ps1，因为在此系统上禁止运行脚本` | 执行策略 Restricted | 第 3.1 节改成 `CurrentUser = RemoteSigned`，或直接用全路径解释器 |
| `ModuleNotFoundError: No module named 'fastapi'` | 用了系统 Python 启动，依赖装在 `.venv` | 改用 `.\.venv\Scripts\uvicorn.exe ...`；依赖统一装进 `.venv` |
| `Invalid requirement: '\ufefffastapi==...'` | `requirements.txt` 带 BOM | 用第 4 步 `Set-Content -Encoding ASCII` 重写 |
| `ERROR: Could not open requirements file ... 'requirements.txt'` | 文件没建或不在当前目录 | `Get-ChildItem requirements.txt` + `Get-Location` 确认目录 |
| 访问 `/doc` 显示 404 | 路径少一个 s | 用 `/docs`（还有 `/redoc`） |
| 浏览器打不开，但终端 `Invoke-WebRequest` 能通 | `localhost` 解析到 IPv6 `::1`，服务只绑了 IPv4 | 地址改用 `127.0.0.1:8000`；也要排除浏览器 HTTPS 优先/代理 |
| `[WinError 10048]` 端口被占用 | 旧服务进程没退干净 | 第 6.1 节查 PID 并清理，或换 `--port 8001` |
| `无法将 … 项识别为 cmdlet`（提示里带着代码围栏那一行） | 复制时把代码围栏也粘进去了 | 只复制围栏内部的行；此错不中断后续行，文件多半已生成 |
| `uvicorn : 无法将"uvicorn"项识别…` | 写在系统里没装，或没激活 `.venv` | 用 `.\.venv\Scripts\uvicorn.exe` 全路径 |

---

## 9. 环境备忘（本机实测）

| 项 | 值 |
| --- | --- |
| Python | 3.12.10，`C:\Users\Administrator\AppData\Local\Programs\Python\Python312\python.exe` |
| 虚拟环境 | `erp-test1\.venv`，pip 25.0.1 |
| PowerShell | 5.x；执行策略 `CurrentUser = RemoteSigned`，其余作用域 `Undefined` |
| 依赖 | fastapi 0.115.6 / uvicorn 0.34.0 / pytest 8.3.4 / httpx 0.28.1 |
| 数据库 | 标准库 `sqlite3`，文件 `erp-test1\tasks.db`（删掉即可重置数据） |
| 启动 | `.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000` |
| 文档 | <http://127.0.0.1:8000/docs> |
