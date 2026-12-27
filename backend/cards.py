"""名片的內容格式（網址在 card_routes.py）。

名片 = 基本資料（姓名、學校、目標必填）+ 最多 8 件展品。
每件展品就是一個段落：標題和說明必填，可以再附一張圖片或一段 YouTube 影片。
說明文字會在儲存時用 bge-m3 轉成向量，讓 AI 分身回答時找得到。
"""

import re
from typing import Annotated, Literal
from urllib.parse import parse_qs, urlsplit

from pydantic import BaseModel, Field, StringConstraints, field_validator

MAX_EXHIBITS = 8


def text(max_length: int, required: bool = True):
    """去掉前後空白的文字。required 時不能是空的。"""
    return Annotated[str, StringConstraints(strip_whitespace=True, min_length=int(required), max_length=max_length)]


YOUTUBE_ID = re.compile(r"[A-Za-z0-9_-]{11}")
YOUTUBE_HOSTS = {"youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com"}


def youtube_id(link: str) -> str:
    """從 YouTube 網址取出 11 碼的影片編號，例如 https://youtu.be/abcdefghijk → abcdefghijk。"""
    link = link.strip()
    if YOUTUBE_ID.fullmatch(link):
        return link
    url = urlsplit(link if "://" in link else f"https://{link}")
    host = (url.hostname or "").removeprefix("www.")
    parts = url.path.strip("/").split("/")
    candidate = ""
    if host == "youtu.be":
        candidate = parts[0]
    elif host in YOUTUBE_HOSTS:
        if url.path == "/watch":
            candidate = parse_qs(url.query).get("v", [""])[0]
        elif len(parts) >= 2 and parts[0] in ("shorts", "embed", "live", "v"):
            candidate = parts[1]
    if not YOUTUBE_ID.fullmatch(candidate):
        raise ValueError("請貼上 YouTube 影片的網址")
    return candidate


class Section(BaseModel):
    """一件展品。image 是上傳後拿到的圖片編號（見 images.py），video 是 YouTube 影片編號。"""
    title: text(40)
    body: text(3000)
    image: str | None = Field(default=None, pattern=r"^[A-Za-z0-9_-]{16,32}$")
    video: str | None = None

    @field_validator("image", "video", mode="before")
    @classmethod
    def empty_is_none(cls, value):
        return value or None

    @field_validator("video")
    @classmethod
    def parse_video(cls, value: str | None) -> str | None:
        return value and youtube_id(value)


class SampleQuestion(BaseModel):
    """範例問題。answer 是沒有連上模型時顯示的模擬回答，可以不填；連上模型時由 AI 分身回答。"""
    question: text(100)
    answer: text(1000, required=False) = ""


class CardContent(BaseModel):
    name: text(40)
    school: text(80)
    goal: text(80)
    gender: Literal["", "female", "male"] = ""  # 決定語音模式顯示的人物；沒填就不顯示
    tags: list[text(30)] = Field(default=[], max_length=12)
    sections: list[Section] = Field(default=[], max_length=MAX_EXHIBITS)  # 展品
    questions: list[SampleQuestion] = Field(default=[], max_length=4)  # 沒填時前端用展品標題產生


def new_content(name: str) -> dict:
    """剛註冊時的空白名片。還沒儲存過，所以不會公開。"""
    return {"name": name, "school": "", "goal": "", "gender": "", "tags": [], "sections": [], "questions": []}


def public_version(content: dict) -> dict | None:
    """訪客看到的內容。基本資料還沒填完時回傳 None，代表不公開。"""
    basics = {key: content.get(key, "").strip() for key in ("name", "school", "goal")}
    if not all(basics.values()):
        return None
    sections = [
        {"title": s["title"].strip() or "其他", "body": s["body"].strip(),
         "image": s.get("image"), "video": s.get("video")}
        for s in content["sections"] if s["body"].strip()
    ]
    questions = content.get("questions", [])  # 較早儲存的名片沒有這個欄位
    return {**content, **basics, "sections": sections, "questions": questions}
