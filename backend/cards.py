"""名片的內容格式（網址在 card_routes.py）。"""

from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

SECTION_TITLES = [
    "基本資料與個人特質", "學習表現與專業能力", "代表專題一", "代表專題二",
    "社團活動與競賽經歷", "挫折經驗與反思成長", "未來目標與規劃",
]

Tag = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=30)]


class Section(BaseModel):
    title: str = Field(max_length=60)
    body: str = Field(max_length=3000)


class CardContent(BaseModel):
    """和林宇辰範例相同的格式。"""
    name: str = Field(max_length=40)
    school: str = Field(default="", max_length=80)
    goal: str = Field(default="", max_length=80)
    tags: list[Tag] = Field(default=[], max_length=12)
    sections: list[Section] = Field(max_length=12)


def new_content(name: str) -> dict:
    sections = [Section(title=t, body="") for t in SECTION_TITLES]
    return CardContent(name=name, sections=sections).model_dump()


def public_version(content: dict) -> dict | None:
    """訪客看到的內容：拿掉沒填的段落。還沒填姓名或任何段落時回傳 None，代表不公開。"""
    name = content["name"].strip()
    sections = [
        {"title": s["title"].strip() or "其他", "body": s["body"].strip()}
        for s in content["sections"] if s["body"].strip()
    ]
    return {**content, "name": name, "sections": sections} if name and sections else None
