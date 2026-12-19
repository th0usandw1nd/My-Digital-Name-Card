"""AI 分身用的聊天模型。看 .env 決定接哪一種：

- 沒有設定 CHAT_API_URL：用 Ollama（OLLAMA_URL），和以前一樣。
- 設定了 CHAT_API_URL：用 OpenAI 相容 API，例如 vLLM、Gemini、Groq。金鑰放在 CHAT_API_KEY。

兩種都把模型回答的「新的幾個字」一段一段交出來，main.py 不需要知道是哪一種。
向量（bge-m3）不受影響，仍然由 OLLAMA_URL 的 Ollama 計算，見 rag.py。
"""

import json
from collections.abc import AsyncIterator

import httpx

from config import CHAT_API_KEY, CHAT_API_URL, CHAT_DISABLE_THINKING, CHAT_MODEL, OLLAMA_URL

USE_CHAT_API = bool(CHAT_API_URL)
NAME = "聊天 API" if USE_CHAT_API else "Ollama"  # 錯誤訊息裡顯示的名稱


class ChatError(Exception):
    """模型回報錯誤（例如金鑰錯誤、模型名稱打錯）。"""


def make_client() -> httpx.AsyncClient:
    """後端啟動時建立一次，之後所有聊天共用。"""
    if USE_CHAT_API:
        headers = {"Authorization": f"Bearer {CHAT_API_KEY}"} if CHAT_API_KEY else {}
        return httpx.AsyncClient(base_url=CHAT_API_URL.rstrip("/"), headers=headers,
                                 timeout=httpx.Timeout(120, connect=5))
    return httpx.AsyncClient(base_url=OLLAMA_URL, timeout=120)


async def check(client: httpx.AsyncClient) -> list[str]:
    """連得到就回傳可用的模型名稱，連不到會丟出 httpx.HTTPError。"""
    if USE_CHAT_API:
        res = await client.get("/models", timeout=5)
        res.raise_for_status()
        return [m["id"] for m in res.json().get("data", [])]
    res = await client.get("/api/tags", timeout=3)
    res.raise_for_status()
    return [m["name"] for m in res.json().get("models", [])]


async def stream(client: httpx.AsyncClient, messages: list[dict]) -> AsyncIterator[str]:
    """把 messages 送給模型，一段一段交出回答。"""
    if USE_CHAT_API:
        async for delta in _stream_chat_api(client, messages):
            yield delta
    else:
        async for delta in _stream_ollama(client, messages):
            yield delta


async def _raise_for_status(res: httpx.Response) -> None:
    if res.status_code >= 400:
        await res.aread()
        raise ChatError(f"{NAME} 回傳錯誤 {res.status_code}：{res.text[:300]}")


async def _stream_ollama(client: httpx.AsyncClient, messages: list[dict]) -> AsyncIterator[str]:
    payload = {
        "model": CHAT_MODEL,
        "messages": messages,
        "stream": True,
        "think": False,  # 關掉 qwen3 的思考過程，回答更快
        "keep_alive": "60m",
        "options": {"num_ctx": 4096, "num_predict": 1024, "temperature": 0.3},
    }
    async with client.stream("POST", "/api/chat", json=payload) as res:
        await _raise_for_status(res)
        async for line in res.aiter_lines():  # Ollama 一行一個 JSON
            if not line.strip():
                continue
            data = json.loads(line)
            if data.get("error"):
                raise ChatError(data["error"])
            delta = data.get("message", {}).get("content", "")
            if delta:
                yield delta


async def _stream_chat_api(client: httpx.AsyncClient, messages: list[dict]) -> AsyncIterator[str]:
    payload = {
        "model": CHAT_MODEL,
        "messages": messages,
        "stream": True,
        "max_tokens": 1024,
        "temperature": 0.3,
    }
    if CHAT_DISABLE_THINKING:  # vLLM 上的 Qwen 用這個關掉思考過程；不認得這個欄位的服務要在 .env 關掉
        payload["chat_template_kwargs"] = {"enable_thinking": False}
    async with client.stream("POST", "/chat/completions", json=payload) as res:
        await _raise_for_status(res)
        # 回傳格式是 Server-Sent Events：每行 "data: {...}"，最後一行 "data: [DONE]"
        async for line in res.aiter_lines():
            if not line.startswith("data:"):
                continue
            data = line[5:].strip()
            if data == "[DONE]":
                return
            chunk = json.loads(data)
            if chunk.get("error"):
                raise ChatError(str(chunk["error"]))
            for choice in chunk.get("choices") or []:
                delta = (choice.get("delta") or {}).get("content")  # 思考內容在 reasoning_content，不顯示
                if delta:
                    yield delta
