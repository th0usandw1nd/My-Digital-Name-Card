"""數位名片後端（FastAPI）：組合各個功能，並提供 AI 分身聊天。

啟動（在 backend 資料夾）：
    uv run fastapi dev main.py              # 有 Ollama 時
    $env:FAKE_OLLAMA="1"; uv run fastapi dev main.py   # 沒有 Ollama（PowerShell）
然後打開 http://127.0.0.1:8000/docs 直接在網頁上試每一個 API。
"""

import asyncio
import json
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
import rag
from db import Card, engine, init_db

# ---- 設定（Ollama 網址與向量模型在 rag.py）----------------------------------
CHAT_MODEL = os.getenv("CHAT_MODEL", "qwen3:8b")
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
    app.state.ollama = httpx.AsyncClient(base_url=rag.OLLAMA_URL, timeout=120)
    yield  # 伺服器運作期間停在這裡
    await app.state.ollama.aclose()


app = FastAPI(title="數位名片後端", lifespan=lifespan, dependencies=[Depends(auth.check_origin)])
app.include_router(auth.router)
app.include_router(card_routes.public)
app.include_router(card_routes.mine)
app.include_router(card_routes.admin)


# ---- 組合 AI 分身的提示詞 ----------------------------------------------------
def load_published(username: str) -> tuple[int, int, dict, dict | None]:
    with Session(engine) as db:
        card = card_routes.find_published(db, username)
        return card.id, card.published_version, card.published, card.search_index


async def get_index(card_id: int, version: int, card: dict, index: dict | None) -> dict:
    """通常直接使用儲存名片時算好的向量。當時 Ollama 沒開，或之後換了模型，才在這裡補算。"""
    if rag.is_current(index):
        return index
    index = await rag.build_index(card)
    with Session(engine) as db:  # 計算期間若公開了新版本，就不要寫入舊的向量
        db.exec(update(Card).where(col(Card.id) == card_id, col(Card.published_version) == version)
                .values(search_index=index))
        db.commit()
    return index


async def build_system_prompt(question: str, loaded: tuple) -> str:
    card = loaded[2]
    top = await rag.search(question, await get_index(*loaded))
    refs = "\n\n".join(f"【片段 {i + 1}】\n{text}" for i, text in enumerate(top))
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
    if rag.FAKE_OLLAMA:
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

            if rag.FAKE_OLLAMA:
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
