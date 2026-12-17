"""數位名片後端（FastAPI）：組合各個功能，並提供 AI 分身聊天。

啟動（在 backend 資料夾）：
    uv run fastapi dev main.py              # 有 Ollama 時
    $env:FAKE_OLLAMA="1"; uv run fastapi dev main.py   # 沒有 Ollama（PowerShell）
然後打開 http://127.0.0.1:8000/docs 直接在網頁上試每一個 API。
"""

import asyncio
import hashlib
import json
import math
import os
from contextlib import asynccontextmanager
from typing import Annotated, Literal

import httpx
from fastapi import Depends, FastAPI
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, StringConstraints
from sqlmodel import Session, col, update

import auth
import card_routes
from db import Card, engine, init_db

# ---- 設定 ------------------------------------------------------------------
OLLAMA_URL = os.getenv("OLLAMA_URL", "http://127.0.0.1:11434")
CHAT_MODEL = os.getenv("CHAT_MODEL", "qwen3:8b")
EMBED_MODEL = os.getenv("EMBED_MODEL", "bge-m3")
FAKE_OLLAMA = os.getenv("FAKE_OLLAMA") == "1"  # 1 = 不連 Ollama，用假的向量與假的回答
BASE_PROMPT = "請全程使用台灣繁體中文回答，絕對禁止使用簡體字。"


# ---- 聊天的資料格式 --------------------------------------------------------
class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=8000)


class ChatRequest(BaseModel):
    """和 frontend/src/api/chat.js 送出的 { message, history } 一致。"""
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]
    history: list[ChatMessage] = Field(default=[], max_length=20)


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    app.state.ollama = httpx.AsyncClient(base_url=OLLAMA_URL, timeout=120)
    yield  # 伺服器運作期間停在這裡
    await app.state.ollama.aclose()


app = FastAPI(title="數位名片後端", lifespan=lifespan, dependencies=[Depends(auth.check_origin)])
app.include_router(auth.router)
app.include_router(card_routes.public)
app.include_router(card_routes.mine)
app.include_router(card_routes.admin)


# ---- RAG：從名片找出和問題最相關的段落 --------------------------------------
def chunk_card(card: dict, size: int = 350, overlap: int = 60) -> list[str]:
    """太長的段落切成幾塊，每一塊都保留標題。"""
    chunks = []
    for section in card["sections"]:
        body = section["body"]
        for start in range(0, len(body), size - overlap):
            chunks.append(f"【{section['title']}】\n{body[start:start + size]}")
            if start + size >= len(body):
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


def load_published(username: str) -> tuple[int, int, dict, dict | None]:
    with Session(engine) as db:
        card = card_routes.find_published(db, username)
        return card.id, card.published_version, card.published, card.search_index


async def get_index(card_id: int, version: int, card: dict, index: dict | None) -> list[dict]:
    """名片公開後第一次有人聊天時才計算向量，之後重複使用。換了模型就重算。"""
    model = "fake" if FAKE_OLLAMA else EMBED_MODEL
    if index and index["model"] == model:
        return index["items"]
    chunks = chunk_card(card)
    items = [{"text": t, "vec": v} for t, v in zip(chunks, await get_embeddings(chunks))]
    with Session(engine) as db:  # 計算期間若公開了新版本，就不要寫入舊的向量
        db.exec(update(Card).where(col(Card.id) == card_id, col(Card.published_version) == version)
                .values(search_index={"model": model, "items": items}))
        db.commit()
    return items


async def build_system_prompt(question: str, loaded: tuple) -> str:
    card = loaded[2]
    items = await get_index(*loaded)
    q_vec = (await get_embeddings([question]))[0]
    top = sorted(items, key=lambda it: cosine_sim(q_vec, it["vec"]), reverse=True)[:3]
    refs = "\n\n".join(f"【片段 {i + 1}】\n{it['text']}" for i, it in enumerate(top))
    profile = "；".join(filter(None, [card["name"], card["school"], card["goal"], "、".join(card["tags"])]))
    return (
        f"{BASE_PROMPT}\n\n你現在代表這位資料本人，以第一人稱回應來訪者的提問。\n"
        f"本人基本資料：{profile}\n"
        f"以下為從個人語境中檢索出的最相關經歷：\n{refs}\n\n【嚴格規則】\n"
        "1. 一律使用第一人稱（「我」）自然、誠懇且有條理地回答。\n"
        "2. 回答內容必須完全根據上方的基本資料與片段，嚴禁捏造未提及的分數、獎項或經歷。\n"
        "3. 若提問超出上方資料範圍，請禮貌回答：「這部分目前沒有記錄在我的資料中，歡迎之後直接向我本人詢問！」"
    )


def ndjson(obj: dict) -> str:
    """一行一個 JSON（NDJSON），前端逐行讀取就能即時顯示。"""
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


@app.post("/api/cards/{username}/chat", tags=["訪客"])
async def chat(username: str, body: ChatRequest):
    """和某位學生的 AI 分身聊天。回傳 NDJSON，每行 {"delta": "新的幾個字"}。"""
    loaded = load_published(username)  # 找不到時直接回 404

    async def tokens():
        try:
            system = await build_system_prompt(body.message, loaded)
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
