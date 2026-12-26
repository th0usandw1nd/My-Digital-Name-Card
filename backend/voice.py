"""語音模式（Gemini Live）。

瀏覽器直接和 Gemini Live 用 WebSocket 傳聲音，延遲最低；但 Gemini 的金鑰（GEMINI_API_KEY）
絕對不能放進網頁，否則任何人都能拿去用。所以流程是：

1. 訪客按下「開始語音對話」，前端呼叫 POST /api/cards/<username>/voice。
2. 後端用自己的金鑰向 Gemini 申請一把「臨時金鑰」（ephemeral token）：
   只能開一次對話、1 分鐘內要開始、最長 30 分鐘，而且模型和系統提示都鎖在後端設定的內容，
   瀏覽器改不了（不能把 AI 分身改成別的角色）。
3. 前端拿臨時金鑰連上 Gemini Live，開始說話。

申請臨時金鑰目前只有 v1alpha 版的 API 支援（Google 官方 SDK 的說明）。
"""

import time
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException
from google import genai
from google.genai import types
from sqlmodel import Session

import card_routes
from cards import public_version
from config import GEMINI_API_KEY, GEMINI_LIVE_MODEL, GEMINI_VOICE, VOICE_SESSIONS_PER_HOUR
from db import engine
from prompts import BASE_PROMPT, RULES, profile

router = APIRouter(tags=["訪客"])
started: list[float] = []  # 最近一小時開始的語音對話時間（所有訪客合計）


def voice_prompt(card: dict) -> str:
    """語音對話一次要回答很多題，所以直接給全部展品，不像文字聊天那樣每題先檢索。"""
    exhibits = "\n\n".join(f"【{s['title']}】\n{s['body']}" for s in card["sections"]) or "（目前沒有展品）"
    return (
        f"{BASE_PROMPT}\n\n你現在代表這位資料本人，用語音和來訪者對話。\n"
        f"本人基本資料：{profile(card)}\n"
        f"以下是我的全部經歷：\n{exhibits}\n\n【語音對話規則】\n"
        "- 這是語音對話，請用台灣口音的華語，像聊天一樣口語地回答。\n"
        "- 每次回答控制在三到五句話，不要條列，也不要念出標點符號或標題的括號。\n"
        "- 對方還想知道更多時，再接著說下去。\n\n"
        f"【嚴格規則】\n{RULES}"
    )


def take_slot() -> None:
    now = time.monotonic()
    started[:] = [t for t in started if t > now - 3600]
    if len(started) >= VOICE_SESSIONS_PER_HOUR:
        raise HTTPException(429, "語音對話的使用人數太多，請稍後再試")
    started.append(now)


async def create_token(system_prompt: str) -> str:
    """向 Gemini 申請一次性的臨時金鑰，回傳給瀏覽器使用的名稱（auth_tokens/...）。"""
    client = genai.Client(api_key=GEMINI_API_KEY, http_options=types.HttpOptions(api_version="v1alpha"))
    now = datetime.now(timezone.utc)
    speech = (types.SpeechConfig(voice_config=types.VoiceConfig(
        prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=GEMINI_VOICE))) if GEMINI_VOICE else None)
    token = await client.aio.auth_tokens.create(config=types.CreateAuthTokenConfig(
        uses=1,                                          # 只能開一次對話
        expire_time=now + timedelta(minutes=30),         # 對話最長 30 分鐘
        new_session_expire_time=now + timedelta(minutes=1),  # 1 分鐘內要連上
        # 有設定 live_connect_constraints、又沒有 lock_additional_fields 時，下面全部鎖定，瀏覽器改不了
        live_connect_constraints=types.LiveConnectConstraints(
            model=GEMINI_LIVE_MODEL,
            config=types.LiveConnectConfig(
                response_modalities=[types.Modality.AUDIO],
                system_instruction=system_prompt,
                input_audio_transcription=types.AudioTranscriptionConfig(),   # 訪客說的話轉成文字
                output_audio_transcription=types.AudioTranscriptionConfig(),  # AI 分身說的話轉成文字
                speech_config=speech,
            ),
        ),
    ))
    return token.name


@router.post("/api/cards/{username}/voice")
async def start_voice(username: str):
    """開始語音對話：回傳 { token, model }，前端用它直接連 Gemini Live。"""
    if not GEMINI_API_KEY:
        raise HTTPException(503, "後端還沒有設定 GEMINI_API_KEY，暫時無法使用語音模式")
    with Session(engine) as db:
        card = public_version(card_routes.find_public(db, username).content)  # 找不到時回 404
    take_slot()
    try:
        token = await create_token(voice_prompt(card))
    except Exception as e:
        started.pop()  # 沒開成，不算次數
        raise HTTPException(502, f"向 Gemini 申請語音連線失敗：{e}")
    return {"token": token, "model": GEMINI_LIVE_MODEL}
