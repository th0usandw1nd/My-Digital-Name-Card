"""頭像：本人上傳、更換、移除，訪客在公開的名片上看得到。

前端會先把圖片裁成 256×256 的 JPEG 再上傳（frontend/src/api/avatar.js），
所以照片裡的拍攝地點等資訊不會被送出來，這裡也只需要接受一種格式。
"""

import hashlib
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from auth import DB, account_view, current_user
from card_routes import find_public
from db import Avatar, User

MAX_BYTES = 200_000

router = APIRouter(tags=["頭像"])
Me = Annotated[User, Depends(current_user)]


def image_response(avatar: Avatar | None) -> Response:
    if avatar is None:
        raise HTTPException(404, "還沒有上傳頭像")
    # 換頭像時網址的 ?v= 會跟著變，所以可以放心讓瀏覽器暫存一天
    return Response(avatar.image, media_type="image/jpeg", headers={
        "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff"})


@router.get("/api/cards/{username}/avatar")
def read_avatar(username: str, db: DB):
    return image_response(db.get(Avatar, find_public(db, username).user_id))


@router.get("/api/me/avatar")
def read_my_avatar(user: Me, db: DB):
    return image_response(db.get(Avatar, user.id))


@router.put("/api/me/avatar")
async def save_my_avatar(request: Request, user: Me, db: DB):
    image = bytearray()
    async for part in request.stream():
        image += part
        if len(image) > MAX_BYTES:
            raise HTTPException(413, "圖片太大了")
    if not image.startswith(b"\xff\xd8\xff"):  # JPEG 檔案固定的開頭
        raise HTTPException(415, "頭像必須是 JPEG 圖片")
    avatar = db.get(Avatar, user.id) or Avatar(user_id=user.id, image=b"", version="")
    avatar.image = bytes(image)
    avatar.version = hashlib.sha256(image).hexdigest()[:12]
    db.add(avatar)
    db.commit()
    return account_view(db, user)


@router.delete("/api/me/avatar")
def delete_my_avatar(user: Me, db: DB):
    if avatar := db.get(Avatar, user.id):
        db.delete(avatar)
        db.commit()
    return account_view(db, user)
