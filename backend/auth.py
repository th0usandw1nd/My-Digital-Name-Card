"""註冊、登入、登出、修改名片網址，以及「你是誰」「你是不是管理員」的檢查。

登入後會拿到一組權杖（token），有兩種送回來的方式，後端都接受：
- cookie：前端和後端在同一個網站時（開發時用 Vite 的 proxy），瀏覽器會自動帶上。
- Authorization: Bearer 權杖：前端放在 GitHub Pages 時，和後端是不同網站，
  瀏覽器常會擋掉 cookie，所以前端把權杖存在 localStorage，每次自己放進標頭。
"""

import hashlib
import secrets
import time
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import APIRouter, Cookie, Depends, Header, HTTPException, Request, Response
from pwdlib import PasswordHash
from pwdlib.exceptions import UnknownHashError
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, col, delete, select

from cards import new_content
from config import ALLOWED_ORIGINS, COOKIE_SECURE
from db import Avatar, Card, LoginSession, User, get_session, now

COOKIE_NAME = "card_session"
SESSION_SECONDS = 7 * 24 * 3600
MAX_FAILURES, FAILURE_WINDOW = 10, 300  # 同一帳號 5 分鐘內最多錯 10 次

passwords = PasswordHash.recommended()  # Argon2
DUMMY_HASH = passwords.hash(secrets.token_hex())
failures: dict[str, list[float]] = {}

router = APIRouter(prefix="/api/auth", tags=["登入"])
DB = Annotated[Session, Depends(get_session)]


class LoginRequest(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=128)

    @field_validator("email")
    @classmethod
    def normalize(cls, value: str) -> str:
        return value.strip().lower()  # 大小寫視為同一個信箱


class UsernameRequest(BaseModel):
    username: str = Field(min_length=3, max_length=30, pattern=r"^[A-Za-z0-9][A-Za-z0-9-]*$")


class RegisterRequest(LoginRequest, UsernameRequest):
    email: EmailStr = Field(max_length=254)
    password: str = Field(min_length=8, max_length=128)
    name: str = Field(min_length=1, max_length=40)


def check_origin(request: Request) -> None:
    """會修改資料的請求，必須來自我們自己的網頁（或 .env 的 ALLOWED_ORIGINS），避免別的網站借用使用者的登入狀態。"""
    origin = request.headers.get("origin")
    if request.method in ("GET", "HEAD", "OPTIONS") or not origin or origin.rstrip("/") in ALLOWED_ORIGINS:
        return
    if urlsplit(origin).netloc != request.headers.get("host"):
        raise HTTPException(403, "不允許從其他網站送出請求")


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        return passwords.verify(password, stored_hash)
    except UnknownHashError:
        return False


def request_token(card_session: Annotated[str | None, Cookie()] = None,
                  authorization: Annotated[str | None, Header()] = None) -> str | None:
    """從標頭（Bearer）或 cookie 取出登入權杖，標頭優先。"""
    if authorization and authorization.startswith("Bearer "):
        return authorization.removeprefix("Bearer ").strip() or None
    return card_session


Token = Annotated[str | None, Depends(request_token)]


def optional_user(db: DB, token: Token) -> User | None:
    if not token:
        return None
    login = db.get(LoginSession, hash_token(token))
    return db.get(User, login.user_id) if login and login.expires_at > now() else None


def current_user(user: Annotated[User | None, Depends(optional_user)]) -> User:
    if user is None:
        raise HTTPException(401, "請先登入")
    return user


def admin_user(user: Annotated[User, Depends(current_user)]) -> User:
    if user.role != "admin":
        raise HTTPException(403, "只有管理員可以使用這個功能")
    return user


def account_view(db: Session, user: User) -> dict:
    """只回傳給本人。"""
    version = db.exec(select(Avatar.version).where(Avatar.user_id == user.id)).first()
    return {"email": user.email, "username": user.username, "role": user.role,
            "avatar": f"/api/me/avatar?v={version}" if version else None}


def start_session(db: Session, response: Response, user: User) -> dict:
    token = secrets.token_urlsafe(32)
    db.exec(delete(LoginSession).where(col(LoginSession.expires_at) <= now()))  # 順便清掉過期的
    db.add(LoginSession(token_hash=hash_token(token), user_id=user.id, expires_at=now() + SESSION_SECONDS))
    db.commit()
    response.set_cookie(
        COOKIE_NAME, token, max_age=SESSION_SECONDS,
        httponly=True,  # 網頁上的 JavaScript 讀不到
        samesite="lax", secure=COOKIE_SECURE,
    )
    return {**account_view(db, user), "token": token}  # 前端在不同網站時，用這個權杖登入


@router.post("/register", status_code=201)
def register(body: RegisterRequest, response: Response, db: DB):
    name = body.name.strip()
    if not name:
        raise HTTPException(422, "請填寫姓名")
    username = body.username.lower()
    if db.exec(select(User).where(User.email == body.email)).first():
        raise HTTPException(409, "這個電子郵件已經註冊過，請直接登入")
    if db.exec(select(User).where(User.username == username)).first():
        raise HTTPException(409, "這個名片網址已經有人使用，請換一個")
    user = User(email=body.email, username=username, password_hash=passwords.hash(body.password))
    db.add(user)
    try:
        db.flush()
    except IntegrityError:  # 兩個人剛好同時註冊
        db.rollback()
        raise HTTPException(409, "電子郵件或名片網址剛剛被使用了，請再試一次")
    db.add(Card(user_id=user.id, content=new_content(name)))
    return start_session(db, response, user)


@router.post("/login")
def login(body: LoginRequest, response: Response, db: DB):
    cutoff = time.monotonic() - FAILURE_WINDOW
    for name, times in list(failures.items()):
        if times[-1] < cutoff:
            failures.pop(name, None)
    recent = [t for t in failures.get(body.email, []) if t >= cutoff]
    if len(recent) >= MAX_FAILURES:
        raise HTTPException(429, "錯誤次數太多，請 5 分鐘後再試")

    user = db.exec(select(User).where(User.email == body.email)).first()
    # 帳號不存在時也做一次比對，讓花的時間差不多，外人較難藉此猜出有哪些帳號
    if not verify_password(body.password, user.password_hash if user else DUMMY_HASH) or user is None:
        failures[body.email] = [*recent, time.monotonic()]
        raise HTTPException(401, "電子郵件或密碼錯誤")
    failures.pop(body.email, None)
    return start_session(db, response, user)


@router.post("/logout", status_code=204)
def logout(response: Response, db: DB, token: Token):
    if token:
        db.exec(delete(LoginSession).where(col(LoginSession.token_hash) == hash_token(token)))
        db.commit()
    response.delete_cookie(COOKIE_NAME)


@router.put("/username")
def change_username(body: UsernameRequest, user: Annotated[User, Depends(current_user)], db: DB):
    """修改自己的名片網址。舊網址會立刻失效，之後別人也可以使用。"""
    user.username = body.username.lower()
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "這個名片網址已經有人使用，請換一個")
    return account_view(db, user)


@router.get("/me")
def me(db: DB, user: Annotated[User | None, Depends(optional_user)]):
    """目前登入的人；沒登入時回傳 null。"""
    return account_view(db, user) if user else None
