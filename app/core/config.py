"""全局配置：路径、端口这类容易变的东西集中放这里。"""

from pathlib import Path

# 项目根目录：config.py 在 app/core/ 下，向上两级就是项目根
BASE_DIR = Path(__file__).resolve().parents[2]


class Settings:
    APP_NAME = "erp"
    # 数据库文件跟着项目走，不依赖"你从哪个目录启动"
    DB_PATH = BASE_DIR / "tasks.db"


settings = Settings()
