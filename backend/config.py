"""所有設定集中在這裡。要改設定時編輯 backend/.env，不用改程式。

優先順序：終端機或 Windows 的環境變數 > .env > 下面寫的預設值。
"""

import os
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).parent
DATA_DIR = BACKEND_DIR / "data"
load_dotenv(BACKEND_DIR / ".env", encoding="utf-8-sig")  # 檔案不存在也沒關係，會使用預設值

OLLAMA_URL = os.getenv("OLLAMA_URL", "http://127.0.0.1:11434")
CHAT_MODEL = os.getenv("CHAT_MODEL", "qwen3:8b")
EMBED_MODEL = os.getenv("EMBED_MODEL", "bge-m3")
FAKE_OLLAMA = os.getenv("FAKE_OLLAMA") == "1"  # 1 = 不連 Ollama，用假的向量與假的回答
DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{(DATA_DIR / 'app.db').as_posix()}")
COOKIE_SECURE = os.getenv("COOKIE_SECURE") == "1"  # 正式上線使用 https 時要設成 1
