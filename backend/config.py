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
# 聊天改用 OpenAI 相容 API（vLLM、Gemini、Groq……）時才設定，例如 http://100.x.x.x:8000/v1
CHAT_API_URL = os.getenv("CHAT_API_URL", "")
CHAT_API_KEY = os.getenv("CHAT_API_KEY", "")
CHAT_DISABLE_THINKING = os.getenv("CHAT_DISABLE_THINKING", "1") == "1"  # 1 = 要求 Qwen 不要先思考
EMBED_MODEL = os.getenv("EMBED_MODEL", "bge-m3")
FAKE_OLLAMA = os.getenv("FAKE_OLLAMA") == "1"  # 1 = 不連 Ollama，用假的向量與假的回答
DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{(DATA_DIR / 'app.db').as_posix()}")
COOKIE_SECURE = os.getenv("COOKIE_SECURE") == "1"  # 正式上線使用 https 時要設成 1
# 允許呼叫後端的其他網站（前端放 GitHub Pages 時），逗號分隔，例如 https://帳號.github.io
ALLOWED_ORIGINS = [o.strip().rstrip("/") for o in os.getenv("ALLOWED_ORIGINS", "").split(",") if o.strip()]

# ---- 語音模式（Gemini Live），見 voice.py -----------------------------------
# 沒有設定 GEMINI_API_KEY 時，語音模式按鈕按下去會顯示「後端沒有設定」
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
GEMINI_LIVE_MODEL = os.getenv("GEMINI_LIVE_MODEL", "gemini-3.8-live")
GEMINI_VOICE = os.getenv("GEMINI_VOICE", "")  # 聲音名稱，例如 Kore、Puck；空白 = Gemini 預設
# 每小時最多開幾次語音對話（所有訪客合計），避免被大量使用而產生費用
VOICE_SESSIONS_PER_HOUR = int(os.getenv("VOICE_SESSIONS_PER_HOUR", "30"))
