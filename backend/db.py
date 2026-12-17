"""資料庫：三張資料表（使用者、登入紀錄、名片）。

使用 SQLite：整個資料庫就是 data/app.db 這一個檔案，不用安裝伺服器。
以後要換 PostgreSQL，主要改 DATABASE_URL，其他程式大多不用動。
"""

import json
import os
import time
from pathlib import Path

from sqlalchemy import JSON, Column, event, inspect, text
from sqlmodel import Field, Session, SQLModel, create_engine, select

DATA_DIR = Path(__file__).parent / "data"
DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{(DATA_DIR / 'app.db').as_posix()}")
IS_SQLITE = DATABASE_URL.startswith("sqlite")

engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False} if IS_SQLITE else {})

if IS_SQLITE:
    @event.listens_for(engine, "connect")
    def _enable_foreign_keys(connection, _record):
        connection.execute("PRAGMA foreign_keys=ON")


def now() -> int:
    """現在時間（從 1970 年起算的秒數）。"""
    return int(time.time())


class User(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    email: str | None = Field(default=None, unique=True, index=True)  # 登入用，不公開；範例名片沒有
    username: str = Field(unique=True, index=True)  # 公開的名片網址：/u/<username>
    password_hash: str  # 只存雜湊，永遠不存密碼原文
    role: str = "student"  # student 或 admin
    created_at: int = Field(default_factory=now)


class LoginSession(SQLModel, table=True):
    """每次登入一筆。瀏覽器的 cookie 存隨機權杖，這裡只存權杖的雜湊。"""
    token_hash: str = Field(primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    expires_at: int


class Card(SQLModel, table=True):
    """一位使用者一張名片。draft 是學生正在編輯的版本，published 是審核通過、訪客看到的版本。"""
    id: int | None = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", unique=True)
    draft: dict = Field(sa_column=Column(JSON, nullable=False))
    draft_index: dict | None = Field(default=None, sa_column=Column(JSON(none_as_null=True)))  # 草稿的向量
    version: int = 1  # 每次儲存加 1，避免管理員核准到自己沒看過的內容
    status: str = "draft"  # draft 草稿、pending 待審核、approved 已通過、rejected 已退回
    review_note: str = ""
    submitted_at: int | None = None
    updated_at: int = Field(default_factory=now)
    published: dict | None = Field(default=None, sa_column=Column(JSON(none_as_null=True)))
    published_version: int | None = None
    search_index: dict | None = Field(default=None, sa_column=Column(JSON(none_as_null=True)))  # 公開版本的向量，聊天檢索用


def get_session():
    with Session(engine) as session:
        yield session


def init_db() -> None:
    """建立還不存在的資料表，並放入林宇辰範例名片。"""
    SQLModel.metadata.create_all(engine)
    # 舊的 app.db 沒有 draft_index 欄位，補上即可，原本的資料不受影響
    if "draft_index" not in {c["name"] for c in inspect(engine).get_columns("card")}:
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE card ADD COLUMN draft_index JSON"))
    with Session(engine) as session:
        if session.exec(select(User).where(User.username == "linyuchen")).first():
            return
        sample = json.loads((DATA_DIR / "sample_card.json").read_text(encoding="utf-8"))
        user = User(username="linyuchen", password_hash="!")  # "!" 不是有效雜湊，所以這個帳號無法登入
        session.add(user)
        session.flush()
        session.add(Card(user_id=user.id, draft=sample, status="approved", published=sample, published_version=1))
        session.commit()
