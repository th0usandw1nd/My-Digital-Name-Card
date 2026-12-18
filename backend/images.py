"""展品圖片：本人上傳，名片儲存後訪客就看得到。

前端會先把圖片縮小成長邊最多 1600 像素的 JPEG（frontend/src/api/images.js），
所以照片裡的拍攝地點等資訊不會被送出來，這裡也只需要接受一種格式。

上傳後會拿到圖片編號，寫進展品的 image 欄位。
儲存名片時，沒有用到的圖片會被刪掉（見 card_routes.py 的 save_mine）。
"""

import secrets
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlmodel import func, select

from auth import DB, current_user
from cards import MAX_EXHIBITS
from db import ExhibitImage, User

MAX_BYTES = 800_000
MAX_STORED = MAX_EXHIBITS * 2  # 一個人最多存幾張，包含上傳了但名片還沒儲存的

router = APIRouter(tags=["展品圖片"])


async def read_jpeg(request: Request, max_bytes: int) -> bytes:
    """讀取上傳的圖片。太大或不是 JPEG 時直接拒絕。"""
    image = bytearray()
    async for part in request.stream():
        image += part
        if len(image) > max_bytes:
            raise HTTPException(413, "圖片太大了")
    if not image.startswith(b"\xff\xd8\xff"):  # JPEG 檔案固定的開頭
        raise HTTPException(415, "圖片必須是 JPEG 格式")
    return bytes(image)


@router.post("/api/me/images", status_code=201)
async def upload_image(request: Request, user: Annotated[User, Depends(current_user)], db: DB):
    stored = db.exec(select(func.count()).select_from(ExhibitImage).where(ExhibitImage.user_id == user.id)).one()
    if stored >= MAX_STORED:
        raise HTTPException(409, "上傳的圖片太多了。請先儲存名片，沒有用到的圖片會自動刪除")
    image = ExhibitImage(id=secrets.token_urlsafe(12), user_id=user.id, image=await read_jpeg(request, MAX_BYTES))
    db.add(image)
    db.commit()
    return {"id": image.id}


@router.get("/api/images/{image_id}")
def read_image(image_id: str, db: DB):
    image = db.get(ExhibitImage, image_id)
    if image is None:
        raise HTTPException(404, "找不到這張圖片")
    # 同一個編號的圖片內容不會變，讓瀏覽器暫存一天；學生移除圖片後，最多一天就不會再出現
    return Response(image.image, media_type="image/jpeg", headers={
        "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff"})
