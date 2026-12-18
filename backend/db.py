"""資料庫：五張資料表（使用者、登入紀錄、名片、頭像、展品圖片）。

使用 SQLite：整個資料庫就是 data/app.db 這一個檔案，不用安裝伺服器。
以後要換 PostgreSQL，主要改 DATABASE_URL，其他程式大多不用動。
"""

import json
import time

from sqlalchemy import JSON, Column, event, inspect
from sqlalchemy.schema import CreateTable
from sqlmodel import Field, Session, SQLModel, create_engine, select

from config import DATA_DIR, DATABASE_URL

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
    """一位使用者最多一張名片，儲存後直接公開。"""
    id: int | None = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", unique=True)
    content: dict = Field(sa_column=Column(JSON, nullable=False))
    version: int = 1  # 每次儲存加 1，用來避免把舊內容的向量寫到新內容上
    updated_at: int = Field(default_factory=now)
    search_index: dict | None = Field(default=None, sa_column=Column(JSON(none_as_null=True)))  # 向量，聊天檢索用


class Avatar(SQLModel, table=True):
    """一位使用者最多一張頭像。和名片分開存，讀取名片時才不用連圖片一起讀。"""
    user_id: int = Field(foreign_key="user.id", primary_key=True)
    image: bytes
    version: str  # 圖片的雜湊，放在網址後面，換頭像時瀏覽器才會重新下載


class ExhibitImage(SQLModel, table=True):
    """展品圖片。id 是隨機產生的，也是網址的一部分（/api/images/{id}），別人猜不到。"""
    id: str = Field(primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    image: bytes


def get_session():
    with Session(engine) as session:
        yield session


def convert_reviewed_cards() -> None:
    """把有審核功能時的 card 資料表轉成新格式，保留每張名片最後一次儲存的內容。"""
    tables = inspect(engine)
    if not tables.has_table("card") or "draft" not in {c["name"] for c in tables.get_columns("card")}:
        return
    connection = engine.raw_connection()
    try:
        cursor = connection.cursor()
        cursor.execute("BEGIN")  # 全部成功才會寫入，中途失敗就維持原樣
        cursor.execute("ALTER TABLE card RENAME TO card_old")
        cursor.execute(str(CreateTable(Card.__table__).compile(engine)))
        cursor.execute("""
            INSERT INTO card (id, user_id, content, version, updated_at, search_index)
            SELECT id, user_id, draft, version, updated_at,
                   CASE WHEN draft_index IS NOT NULL THEN draft_index
                        WHEN version = published_version THEN search_index END
            FROM card_old""")
        cursor.execute("DROP TABLE card_old")
        connection.commit()
    except BaseException:
        connection.rollback()
        raise
    finally:
        connection.close()


def remove_empty_sections() -> None:
    """段落改成展品後，每件展品的說明都必填。拿掉舊名片裡沒填說明的段落，學生編輯時才不會卡住。"""
    with Session(engine) as session:
        for card in session.exec(select(Card)):
            sections = card.content.get("sections", [])
            kept = [{**s, "title": s["title"].strip() or "其他"} for s in sections if s["body"].strip()]
            if kept != sections:
                card.content = {**card.content, "sections": kept}  # 換成新的 dict，資料庫才知道有改
                session.add(card)
        session.commit()


def init_db() -> None:
    """建立還不存在的資料表，並放入林宇辰範例名片。"""
    convert_reviewed_cards()
    SQLModel.metadata.create_all(engine)
    remove_empty_sections()
    with Session(engine) as session:
        if session.exec(select(User).where(User.username == "linyuchen")).first():
            return
        sample = json.loads((DATA_DIR / "sample_card.json").read_text(encoding="utf-8"))
        user = User(username="linyuchen", password_hash="!")  # "!" 不是有效雜湊，所以這個帳號無法登入
        session.add(user)
        session.flush()
        session.add(Card(user_id=user.id, content=sample))
        session.commit()
