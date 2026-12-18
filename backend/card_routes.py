"""名片的網址：訪客看名片、學生改自己的名片、管理員查看和刪除所有名片。

學生的網址都是 /api/me/...，後端只從登入狀態判斷是誰，
沒有地方可以填「要改誰的名片」，所以改不到別人的。
"""

import logging
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from sqlmodel import col, delete, select, update

import rag
from auth import DB, admin_user, current_user
from cards import CardContent, new_content, public_version
from db import Avatar, Card, ExhibitImage, User, now

log = logging.getLogger("uvicorn.error")

public = APIRouter(prefix="/api/cards", tags=["訪客"])
mine = APIRouter(prefix="/api/me", tags=["我的名片"])
admin = APIRouter(prefix="/api/admin", tags=["管理員"], dependencies=[Depends(admin_user)])


# ---- 訪客 ------------------------------------------------------------------
@public.get("")
def list_cards(db: DB):
    rows = db.exec(select(User.username, Card.content, Avatar.version).join(Card)
                   .outerjoin(Avatar, col(Avatar.user_id) == User.id).order_by(User.username))
    cards = [(username, public_version(content), version) for username, content, version in rows]
    return [{"username": username, "avatar": avatar_url(username, version),
             **{k: card[k] for k in ("name", "school", "goal", "tags")}}
            for username, card, version in cards if card]


@public.get("/{username}")
def read_card(username: str, db: DB):
    card = find_public(db, username)
    version = db.exec(select(Avatar.version).where(Avatar.user_id == card.user_id)).first()
    return {**public_version(card.content), "avatar": avatar_url(username.lower(), version)}


def avatar_url(username: str, version: str | None) -> str | None:
    return f"/api/cards/{username}/avatar?v={version}" if version else None


def find_public(db, username: str) -> Card:
    card = db.exec(select(Card).join(User).where(User.username == username.lower())).first()
    if card is None or public_version(card.content) is None:
        raise HTTPException(404, "找不到這張名片，或名片還沒有內容")
    return card


# ---- 學生：只能處理自己的名片 ----------------------------------------------
def my_card(db: DB, user: Annotated[User, Depends(current_user)]) -> Card:
    card = db.exec(select(Card).where(Card.user_id == user.id)).first()
    # 名片被管理員刪除後，學生會看到一張空白名片，儲存時才會重新建立
    return card or Card(user_id=user.id, content=new_content(""))


MyCard = Annotated[Card, Depends(my_card)]


def owner_view(card: Card) -> dict:
    return {
        "content": card.content,
        "is_public": public_version(card.content) is not None,
        "indexed": rag.is_current(card.search_index),  # 向量算好了沒
    }


@mine.get("/card")
def read_mine(card: MyCard):
    return owner_view(card)


def keep_used_images(db: DB, user_id: int, content: CardContent) -> None:
    """確認展品用的圖片都是本人上傳的，並刪掉已經沒有展品使用的圖片。"""
    used = {s.image for s in content.sections if s.image}
    owned = set(db.exec(select(ExhibitImage.id).where(ExhibitImage.user_id == user_id)))
    if used - owned:
        raise HTTPException(400, "找不到展品的圖片，請重新上傳")
    db.exec(delete(ExhibitImage).where(col(ExhibitImage.user_id) == user_id, col(ExhibitImage.id).not_in(used)))


@mine.put("/card")
async def save_mine(body: CardContent, card: MyCard, db: DB):
    """儲存名片並用 bge-m3 把展品說明轉成向量。儲存後訪客馬上看得到新內容。"""
    keep_used_images(db, card.user_id, body)
    old_index = card.search_index
    card.content = body.model_dump()
    card.search_index = None
    card.version += 1
    card.updated_at = now()
    db.add(card)
    db.commit()  # 先存文字，這樣 Ollama 沒開時也不會遺失學生寫的內容

    card_id, version, content = card.id, card.version, public_version(card.content)
    result = owner_view(card)
    db.commit()  # 計算向量可能要幾秒，這段時間不佔用資料庫
    if content is None:  # 沒有內容可以公開，不需要向量
        return result
    try:
        index = await rag.build_index(content, old_index)
    except rag.EmbeddingError as e:
        log.warning("名片已儲存，但向量還沒算好：%s", e)
        return result
    # 計算期間若又存了新版本，就不要寫入舊的向量
    db.exec(update(Card).where(col(Card.id) == card_id, col(Card.version) == version).values(search_index=index))
    db.commit()
    return {**result, "indexed": True}


# ---- 管理員 ----------------------------------------------------------------
@admin.get("/cards")
def list_all_cards(db: DB):
    """所有名片，包含還沒有內容、訪客看不到的。"""
    rows = db.exec(select(User.username, Card.content, Card.updated_at).join(Card)
                   .order_by(col(Card.updated_at).desc()))
    return [{"username": username, "content": content, "updated_at": updated_at,
             "is_public": public_version(content) is not None}
            for username, content, updated_at in rows]


@admin.delete("/cards/{username}", status_code=204)
def delete_card(username: str, db: DB):
    """永久刪除名片、向量、頭像和展品圖片。帳號會保留，學生可以重新填寫。"""
    card = db.exec(select(Card).join(User).where(User.username == username.lower())).first()
    if card is None:
        raise HTTPException(404, "這張名片已經不存在")
    if avatar := db.get(Avatar, card.user_id):
        db.delete(avatar)
    db.exec(delete(ExhibitImage).where(col(ExhibitImage.user_id) == card.user_id))
    db.delete(card)
    db.commit()
