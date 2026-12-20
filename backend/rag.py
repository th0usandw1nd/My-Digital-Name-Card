"""RAG：把展品說明切段、轉成向量，再找出和問題最相關的片段。

儲存名片時計算向量（見 card_routes.py 的 save_mine），AI 分身就用這些向量檢索。
"""

import hashlib
import math

import httpx

from config import EMBED_MODEL, FAKE_OLLAMA, OLLAMA_URL

INDEX_MODEL = "fake" if FAKE_OLLAMA else EMBED_MODEL  # 和向量一起存；不同模型的向量不能互相比較
# 問題和最相關片段的相似度高於這個值，才算是在問那件展品，前端會把鏡頭移過去
TOPIC_MIN_SCORE = 0.0 if FAKE_OLLAMA else 0.5


class EmbeddingError(Exception):
    """Ollama 沒開、連不上，或還沒下載向量模型。"""


def chunk_card(card: dict, size: int = 350, overlap: int = 60) -> list[str]:
    """把每件展品的說明切成幾塊（太長時），每一塊都保留展品標題。"""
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
    """請 Ollama 的 bge-m3 把每段文字轉成向量。"""
    if FAKE_OLLAMA:
        return [fake_vector(t) for t in inputs]
    try:
        async with httpx.AsyncClient(base_url=OLLAMA_URL, timeout=httpx.Timeout(60, connect=3)) as client:
            res = await client.post("/api/embed", json={"model": EMBED_MODEL, "input": inputs, "keep_alive": "60m"})
        res.raise_for_status()
        vectors = res.json().get("embeddings") or []
    except (httpx.HTTPError, ValueError) as e:
        raise EmbeddingError(f"無法用 {EMBED_MODEL} 計算向量，請確認 Ollama 已啟動，"
                             f"並執行過 ollama pull {EMBED_MODEL}（{e!r}）") from e
    if len(vectors) != len(inputs):
        raise EmbeddingError(f"{EMBED_MODEL} 回傳的向量數量不對")
    return vectors


async def check() -> str:
    """給 /api/health 用：向量用的 Ollama 連不連得到、有沒有下載 bge-m3。"""
    if FAKE_OLLAMA:
        return "fake mode"
    try:
        async with httpx.AsyncClient(base_url=OLLAMA_URL, timeout=3) as client:
            res = await client.get("/api/tags")
        res.raise_for_status()
        names = [m["name"] for m in res.json().get("models", [])]
    except (httpx.HTTPError, ValueError, KeyError) as e:
        return f"unreachable: {OLLAMA_URL} ({e!r})"
    if not any(n.split(":")[0] == EMBED_MODEL.split(":")[0] for n in names):
        return f"{OLLAMA_URL} 沒有 {EMBED_MODEL}，請在那台電腦執行 ollama pull {EMBED_MODEL}"
    return "ok"


def is_current(index: dict | None) -> bool:
    return index is not None and index["model"] == INDEX_MODEL


async def build_index(card: dict, old_index: dict | None = None) -> dict:
    """回傳 {"model", "items": [{"text", "vec"}]}。文字沒變的片段沿用舊向量，不重算。"""
    known = {it["text"]: it["vec"] for it in old_index["items"]} if is_current(old_index) else {}
    chunks = chunk_card(card)
    missing = [t for t in dict.fromkeys(chunks) if t not in known]
    if missing:
        known.update(zip(missing, await get_embeddings(missing)))
    return {"model": INDEX_MODEL, "items": [{"text": t, "vec": known[t]} for t in chunks]}


def cosine_sim(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    na, nb = math.hypot(*a), math.hypot(*b)
    return dot / (na * nb) if na and nb else 0.0


async def search(question: str, index: dict, top: int = 3) -> list[tuple[float, str]]:
    """回傳最相關的幾個片段：[(相似度, 文字), ...]，最相關的在前面。"""
    if not index["items"]:  # 還沒有任何展品
        return []
    q_vec = (await get_embeddings([question]))[0]
    scored = [(cosine_sim(q_vec, it["vec"]), it["text"]) for it in index["items"]]
    return sorted(scored, key=lambda hit: hit[0], reverse=True)[:top]
