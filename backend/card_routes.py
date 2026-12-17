"""名片的網址：訪客看名片、學生改自己的名片、管理員審核。

學生的網址都是 /api/me/...，後端只從登入狀態判斷是誰，
沒有地方可以填「要改誰的名片」，所以改不到別人的。
"""

import logging
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlmodel import col, select, update

import rag
from auth import DB, admin_user, current_user
from cards import CardContent, for_publishing
from db import Card, User, now

log = logging.getLogger("uvicorn.error")

public = APIRouter(prefix="/api/cards", tags=["訪客"])
mine = APIRouter(prefix="/api/me", tags=["我的名片"])
admin = APIRouter(prefix="/api/admin", tags=["管理員"], dependencies=[Depends(admin_user)])


# ---- 訪客：只看得到審核通過的版本 ------------------------------------------
@public.get("")
def list_cards(db: DB):
    rows = db.exec(select(User.username, Card.published).join(Card)
                   .where(col(Card.published).is_not(None)).order_by(User.username))
    return [{"username": username, **{k: card[k] for k in ("name", "school", "goal", "tags")}}
            for username, card in rows]


@public.get("/{username}")
def read_card(username: str, db: DB):
    return find_published(db, username).published


def find_published(db, username: str) -> Card:
    card = db.exec(select(Card).join(User).where(User.username == username.lower())).first()
    if card is None or card.published is None:
        raise HTTPException(404, "找不到這張名片，或名片還沒有公開")
    return card


# ---- 學生：只能處理自己的名片 ----------------------------------------------
def my_card(db: DB, user: Annotated[User, Depends(current_user)]) -> Card:
    return db.exec(select(Card).where(Card.user_id == user.id)).one()


MyCard = Annotated[Card, Depends(my_card)]


def owner_view(card: Card) -> dict:
    return {
        "content": card.draft, "status": card.status, "review_note": card.review_note,
        "version": card.version, "is_public": card.published is not None,
        "indexed": rag.is_current(card.draft_index),  # 這個版本的向量算好了沒
    }


@mine.get("/card")
def read_mine(card: MyCard):
    return owner_view(card)


@mine.put("/card")
async def save_mine(body: CardContent, card: MyCard, db: DB):
    """儲存草稿，並用 bge-m3 轉成向量。審核中再修改，會收回成草稿，需要重新送審。"""
    old_indexes = (card.search_index, card.draft_index)
    card.draft = body.model_dump()
    card.draft_index = None
    card.version += 1
    card.status = "draft"
    card.updated_at = now()
    db.add(card)
    db.commit()  # 先存文字，這樣 Ollama 沒開時也不會遺失學生寫的內容

    card_id, version = card.id, card.version
    content = for_publishing(card.draft)
    db.commit()  # 計算向量可能要幾秒，這段時間不佔用資料庫
    try:
        index = await rag.build_index(content, *old_indexes)
    except rag.EmbeddingError as e:
        log.warning("名片已儲存，但向量還沒算好：%s", e)
    else:  # 計算期間若又存了新版本，就不要寫入舊的向量
        db.exec(update(Card).where(col(Card.id) == card_id, col(Card.version) == version).values(draft_index=index))
        db.commit()
    return owner_view(card)


@mine.post("/card/submit")
def submit_mine(card: MyCard, db: DB):
    ready = for_publishing(card.draft)
    if not ready["name"] or not ready["sections"]:
        raise HTTPException(422, "請至少填寫姓名和一個段落的內容，再送出審核")
    if card.status not in ("draft", "rejected"):
        raise HTTPException(409, "這個版本已經送審或通過了")
    card.status, card.review_note, card.submitted_at = "pending", "", now()
    db.add(card)
    db.commit()
    return owner_view(card)


# ---- 管理員 ----------------------------------------------------------------
class ApproveRequest(BaseModel):
    version: int  # 管理員畫面上看到的版本


class RejectRequest(ApproveRequest):
    note: str = Field(min_length=1, max_length=500)


class UnpublishRequest(BaseModel):
    note: str = Field(min_length=1, max_length=500)


@admin.get("/cards")
def list_for_review(db: DB, view: Literal["pending", "public"] = "pending"):
    wanted = col(Card.status) == "pending" if view == "pending" else col(Card.published).is_not(None)
    rows = db.exec(select(User.username, Card).join(Card).where(wanted)
                   .order_by(col(Card.submitted_at), col(Card.id)))
    return [{
        "id": card.id, "username": username, "version": card.version, "submitted_at": card.submitted_at,
        "content": for_publishing(card.draft) if view == "pending" else card.published,
        "is_public": card.published is not None,
    } for username, card in rows]


def finish_review(db, card_id: int, version: int, **changes) -> None:
    """只有「仍在待審核，而且版本和管理員看到的一樣」才會更新。"""
    result = db.exec(update(Card).where(
        col(Card.id) == card_id, col(Card.version) == version, col(Card.status) == "pending",
    ).values(**changes))
    db.commit()
    if result.rowcount != 1:
        raise HTTPException(409, "學生剛剛修改了名片，或已經有人審核過，請重新整理")


@admin.post("/cards/{card_id}/approve", status_code=204)
def approve(card_id: int, body: ApproveRequest, db: DB):
    card = db.get(Card, card_id)
    if card is None or card.version != body.version:
        raise HTTPException(409, "名片內容已經改變，請重新整理")
    finish_review(db, card_id, body.version, status="approved", review_note="", search_index=card.draft_index,
                  published=for_publishing(card.draft), published_version=body.version)


@admin.post("/cards/{card_id}/reject", status_code=204)
def reject(card_id: int, body: RejectRequest, db: DB):
    finish_review(db, card_id, body.version, status="rejected", review_note=body.note)


@admin.post("/cards/{card_id}/unpublish", status_code=204)
def unpublish(card_id: int, body: UnpublishRequest, db: DB):
    """把已公開的名片下架，學生修改後可以重新送審。"""
    card = db.get(Card, card_id)
    if card is None or card.published is None:
        raise HTTPException(404, "這張名片目前沒有公開")
    card.published = card.published_version = card.search_index = None
    if card.status == "approved":
        card.status = "rejected"
    card.review_note = body.note
    db.add(card)
    db.commit()
