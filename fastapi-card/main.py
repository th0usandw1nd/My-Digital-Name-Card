"""數位名片聊天後端（FastAPI 版）——把 htdocs/chat.php 的三個 API 改寫成 Python。

啟動（在 fastapi-card 資料夾）：
    uv run fastapi dev main.py              # 有 Ollama 時
    $env:FAKE_OLLAMA="1"; uv run fastapi dev main.py   # 沒有 Ollama（PowerShell）
然後打開 http://127.0.0.1:8000/docs 直接在網頁上試每一個 API。
"""

import asyncio
import hashlib
import json
import math
import os
import re
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

import httpx
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

# ---- 設定（對應 chat.php 最上面那幾個變數）-------------------------------
OLLAMA_URL = os.getenv("OLLAMA_URL", "http://127.0.0.1:11434")
CHAT_MODEL = os.getenv("CHAT_MODEL", "qwen3:8b")
EMBED_MODEL = os.getenv("EMBED_MODEL", "bge-m3")
RAG_FILE = Path(os.getenv("RAG_FILE", Path(__file__).parent.parent / "htdocs" / "rag_index.json"))
FAKE_OLLAMA = os.getenv("FAKE_OLLAMA") == "1"  # 1 = 不連 Ollama，用假的向量與假的回答
BASE_PROMPT = "請全程使用台灣繁體中文回答，絕對禁止使用簡體字。"


# ---- 資料格式（Pydantic 模型）：FastAPI 會自動檢查前端送來的 JSON -------------
class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    """和 react-card/src/api/chat.js 送出的 { message, history } 一致。"""
    message: str = Field(min_length=1, examples=["你做過什麼專題？"])
    history: list[ChatMessage] = []


class RagSaveRequest(BaseModel):
    text: str = Field(examples=["【自我介紹】\n我是林宇辰……\n\n【專題】\n我做了……"])


class RagStatus(BaseModel):
    count: int
    raw: str


# ---- 共用一個 HTTP 連線池（像 PHP 的 curl，但可以重複使用、而且是非同步的）-----
@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.ollama = httpx.AsyncClient(base_url=OLLAMA_URL, timeout=120)
    yield  # 伺服器運作期間停在這裡
    await app.state.ollama.aclose()


app = FastAPI(title="數位名片聊天後端", lifespan=lifespan)

# CORS：允許 React 開發伺服器（Vite, port 5173）從瀏覽器呼叫這個後端
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---- RAG 工具函式（逐行對照 chat.php 的 chunkText / getEmbeddings / cosineSim）---
def chunk_text(text: str, size: int = 350, overlap: int = 60) -> list[str]:
    chunks = []
    for block in re.split(r"(?:\r?\n){2,}", text.strip()):
        block = block.strip()
        if not block:
            continue
        if len(block) <= size:  # Python 的 len() 本來就是算「字」，不用像 PHP 特別處理 UTF-8
            chunks.append(block)
            continue
        step = max(1, size - overlap)
        for i in range(0, len(block), step):
            chunks.append(block[i:i + size])
            if i + size >= len(block):
                break
    return chunks


def fake_vector(text: str, dim: int = 1024) -> list[float]:
    """沒有 Ollama 時的假向量：把相鄰兩個字丟進 1024 個桶子。意思相近的句子會共用字，所以檢索仍大致合理。"""
    vec = [0.0] * dim
    for i in range(len(text) - 1):
        bucket = int(hashlib.md5(text[i:i + 2].encode()).hexdigest(), 16) % dim
        vec[bucket] += 1.0
    return vec


async def get_embeddings(inputs: list[str]) -> list[list[float]]:
    if FAKE_OLLAMA:
        return [fake_vector(t) for t in inputs]
    res = await app.state.ollama.post(
        "/api/embed", json={"model": EMBED_MODEL, "input": inputs, "keep_alive": "60m"}
    )
    res.raise_for_status()
    vectors = res.json().get("embeddings") or []
    if len(vectors) != len(inputs):
        raise RuntimeError(f"向量生成失敗，請確認已執行 ollama pull {EMBED_MODEL}")
    return vectors


def cosine_sim(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    na, nb = math.hypot(*a), math.hypot(*b)
    return dot / (na * nb) if na and nb else 0.0


def load_rag() -> dict:
    if RAG_FILE.exists():
        return json.loads(RAG_FILE.read_text(encoding="utf-8-sig"))
    return {"raw": "", "items": []}


async def build_system_prompt(question: str) -> str:
    items = load_rag().get("items") or []
    if not items:
        return BASE_PROMPT
    q_vec = (await get_embeddings([question]))[0]
    top = sorted(items, key=lambda it: cosine_sim(q_vec, it["vec"]), reverse=True)[:3]
    refs = "\n\n".join(f"【片段 {i + 1}】\n{it['text']}" for i, it in enumerate(top))
    return (
        f"{BASE_PROMPT}\n\n你現在代表這位資料本人，以第一人稱回應來訪者的提問。\n"
        f"以下為從個人語境中檢索出的最相關經歷：\n{refs}\n\n【嚴格規則】\n"
        "1. 一律使用第一人稱（「我」）自然、誠懇且有條理地回答。\n"
        "2. 回答內容必須完全根據上方檢索出的片段，嚴禁捏造未提及的分數、獎項或經歷。\n"
        "3. 若提問超出上方片段範圍，請禮貌回答：「這部分目前沒有記錄在我的資料中，歡迎之後直接向我本人詢問！」"
    )


def ndjson(obj: dict) -> str:
    """一行一個 JSON（NDJSON），和 chat.php、react-card 用的串流格式相同。"""
    return json.dumps(obj, ensure_ascii=False) + "\n"


# ---- 路由（route）：網址 + HTTP 方法 → Python 函式 -------------------------
@app.get("/api/health")
async def health():
    """確認後端活著，並看 Ollama 連不連得到。"""
    if FAKE_OLLAMA:
        return {"backend": "ok", "ollama": "fake mode"}
    try:
        tags = (await app.state.ollama.get("/api/tags", timeout=3)).json()
        return {"backend": "ok", "ollama": "ok", "models": [m["name"] for m in tags.get("models", [])]}
    except httpx.HTTPError as e:
        return {"backend": "ok", "ollama": f"unreachable: {e!r}"}


@app.get("/api/rag", response_model=RagStatus)
async def rag_load():
    """= chat.php?rag=load"""
    data = load_rag()
    return RagStatus(count=len(data.get("items") or []), raw=data.get("raw", ""))


@app.post("/api/rag")
async def rag_save(body: RagSaveRequest):
    """= chat.php?rag=save：切段 → 算向量 → 寫 rag_index.json，邊做邊回報進度。"""

    async def progress():
        try:
            raw = body.text.strip()
            if not raw:
                RAG_FILE.unlink(missing_ok=True)
                yield ndjson({"status": "done", "ok": True, "count": 0, "percent": 0, "msg": "已清空語境資料"})
                return
            yield ndjson({"status": "run", "percent": 5, "msg": "正在切分語意段落..."})
            chunks = chunk_text(raw)
            total, items = len(chunks), []
            batch_size = max(1, math.ceil(total / 25))
            for start in range(0, total, batch_size):
                batch = chunks[start:start + batch_size]
                vecs = await get_embeddings(batch)
                items += [{"text": t, "vec": v} for t, v in zip(batch, vecs)]
                pct = min(96, round(len(items) / total * 90) + 5)
                yield ndjson({"status": "run", "percent": pct, "msg": f"正在計算語意向量（{len(items)} / {total} 段）..."})
            RAG_FILE.write_text(json.dumps({"raw": raw, "items": items}, ensure_ascii=False), encoding="utf-8")
            yield ndjson({"status": "done", "ok": True, "count": total, "percent": 100, "msg": f"語意索引完成（共 {total} 個段落）"})
        except Exception as e:  # 串流已經開始，不能再改 HTTP 狀態碼，只能在內容裡回報錯誤
            yield ndjson({"status": "error", "ok": False, "error": str(e)})

    return StreamingResponse(progress(), media_type="application/x-ndjson")


@app.post("/api/chat")
async def chat(body: ChatRequest):
    """= chat.php?api=1：語意檢索 Top 3 → 組 system prompt → 串流 qwen3 的回答。
    回傳 NDJSON，每行 {"delta": "新的幾個字"}，react-card 的 chat.js 直接看得懂。"""

    async def tokens():
        try:
            system = await build_system_prompt(body.message)
            messages = [{"role": "system", "content": system}]
            messages += [m.model_dump() for m in body.history[-8:]]
            messages.append({"role": "user", "content": body.message})

            if FAKE_OLLAMA:
                reply = "（假模式，未連 Ollama）系統提示裡檢索到的資料如下：\n" + system.split("【嚴格規則】")[0][-300:]
                for ch in reply:
                    yield ndjson({"delta": ch})
                    await asyncio.sleep(0.01)
                return

            payload = {
                "model": CHAT_MODEL,
                "messages": messages,
                "stream": True,
                "think": False,  # 關掉 qwen3 的思考過程，回答更快
                "keep_alive": "60m",
                "options": {"num_ctx": 4096, "num_predict": 1024, "temperature": 0.3},
            }
            async with app.state.ollama.stream("POST", "/api/chat", json=payload) as res:
                res.raise_for_status()
                async for line in res.aiter_lines():  # Ollama 也是一行一個 JSON
                    if not line.strip():
                        continue
                    data = json.loads(line)
                    if data.get("error"):
                        yield ndjson({"error": data["error"]})
                        return
                    delta = data.get("message", {}).get("content", "")
                    if delta:
                        yield ndjson({"delta": delta})
        except httpx.HTTPError as e:
            yield ndjson({"error": f"無法連線 Ollama：{e!r}"})
        except Exception as e:
            yield ndjson({"error": str(e)})

    return StreamingResponse(tokens(), media_type="application/x-ndjson")
