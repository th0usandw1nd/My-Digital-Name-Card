"""自動測試：uv run pytest。使用暫時的資料庫，不會動到 data/app.db。"""

import json
import os
import tempfile
from pathlib import Path

os.environ["DATABASE_URL"] = f"sqlite:///{Path(tempfile.mkdtemp(), 'test.db').as_posix()}"
os.environ["FAKE_OLLAMA"] = "1"

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, SQLModel, select

import auth
from db import Card, LoginSession, User, engine
from main import app, chunk_card

PASSWORD = "test-password"


@pytest.fixture
def browser():
    """每呼叫一次 browser() 就像打開一個新的瀏覽器。"""
    SQLModel.metadata.drop_all(engine)
    auth.failures.clear()
    with TestClient(app):  # 啟動一次，建立資料表與範例
        yield lambda: TestClient(app)


def form(username, /, **changes):
    return {"email": f"{username}@example.com", "username": username, "password": PASSWORD, "name": "測試學生", **changes}


def register(client, username, name="測試學生"):
    res = client.post("/api/auth/register", json=form(username, name=name))
    assert res.status_code == 201, res.text
    return client


def register_admin(client):
    register(client, "teacher", "老師")
    with Session(engine) as db:
        user = db.exec(select(User).where(User.username == "teacher")).one()
        user.role = "admin"
        db.add(user)
        db.commit()
    return client


def content(body="我喜歡寫程式", name="小明"):
    return {"name": name, "school": "", "goal": "", "tags": ["Python"],
            "sections": [{"title": "自我介紹", "body": body}, {"title": "空白段落", "body": " "}]}


def submit(client, **kw):
    assert client.put("/api/me/card", json=content(**kw)).status_code == 200
    res = client.post("/api/me/card/submit")
    assert res.status_code == 200, res.text


def pending(admin):
    return admin.get("/api/admin/cards").json()


def test_register_login_logout(browser):
    a = register(browser(), "ming")
    assert a.get("/api/auth/me").json() == {"email": "ming@example.com", "username": "ming", "role": "student"}
    token = a.cookies["card_session"]
    a.post("/api/auth/logout")
    assert a.get("/api/auth/me").json() is None
    stolen = browser()
    stolen.cookies.set("card_session", token)
    assert stolen.get("/api/auth/me").json() is None  # 登出後舊的 cookie 也失效
    b = browser()
    assert b.post("/api/auth/login", json={"email": "ming@example.com", "password": "wrong"}).status_code == 401
    res = b.post("/api/auth/login", json={"email": " Ming@Example.com ", "password": PASSWORD})
    assert res.status_code == 200 and "HttpOnly" in res.headers["set-cookie"]


def test_passwords_and_tokens_are_not_stored(browser):
    client = register(browser(), "ming")
    with Session(engine) as db:
        assert PASSWORD not in db.exec(select(User).where(User.username == "ming")).one().password_hash
        assert client.cookies["card_session"] != db.exec(select(LoginSession)).one().token_hash


def test_expired_session(browser):
    client = register(browser(), "ming")
    with Session(engine) as db:
        login = db.exec(select(LoginSession)).one()
        login.expires_at = 0
        db.add(login)
        db.commit()
    assert client.get("/api/me/card").status_code == 401


def test_login_attempts_are_limited(browser):
    client = browser()
    codes = [client.post("/api/auth/login", json={"email": "nobody@example.com", "password": "x"}).status_code
             for _ in range(11)]
    assert codes == [401] * 10 + [429]


def test_registration_rules(browser):
    register(browser(), "ming")
    for changes, code in (
        ({"username": "other", "email": "MING@example.com"}, 409),  # 同一個信箱
        ({"username": "MING", "email": "other@example.com"}, 409),  # 同一個名片網址
        ({"email": "not-an-email"}, 422),
        ({"username": "a/b"}, 422),
        ({"password": "short"}, 422),
    ):
        assert browser().post("/api/auth/register", json=form("new", **changes)).status_code == code, changes


def test_email_is_not_public(browser):
    a, admin, visitor = register(browser(), "ming"), register_admin(browser()), browser()
    submit(a)
    card = pending(admin)[0]
    admin.post(f"/api/admin/cards/{card['id']}/approve", json={"version": card["version"]})
    for path in ("/api/cards", "/api/cards/ming"):
        res = visitor.get(path)
        assert res.status_code == 200 and "小明" in res.text and "@example.com" not in res.text


def test_sample_account_cannot_login(browser):
    assert browser().post("/api/auth/login", json={"email": "linyuchen", "password": "!"}).status_code == 401


def test_visitor_can_read_but_not_edit(browser):
    visitor = browser()
    assert visitor.get("/api/cards/linyuchen").json()["name"] == "林宇辰"
    assert visitor.put("/api/me/card", json=content()).status_code == 401
    assert visitor.post("/api/me/card/submit").status_code == 401
    assert visitor.put("/api/cards/linyuchen", json=content()).status_code == 405
    assert visitor.post("/api/rag", json={"text": ""}).status_code == 404  # 舊的無保護網址已移除


def test_student_only_changes_own_card(browser):
    a, b = register(browser(), "ming", "小明"), register(browser(), "mei", "小美")
    a.put("/api/me/card", json=content(name="小明改"))
    assert a.get("/api/me/card").json()["content"]["name"] == "小明改"
    assert b.get("/api/me/card").json()["content"]["name"] == "小美"


def test_only_admin_can_review(browser):
    a = register(browser(), "ming")
    submit(a)
    with Session(engine) as db:
        card_id = db.exec(select(Card.id).join(User).where(User.username == "ming")).one()
    for client, code in ((a, 403), (browser(), 401)):
        assert client.get("/api/admin/cards").status_code == code
        for action in ("approve", "reject", "unpublish"):
            body = {"version": 2, "note": "x"}
            assert client.post(f"/api/admin/cards/{card_id}/{action}", json=body).status_code == code


def test_review_flow(browser):
    a, admin, visitor = register(browser(), "ming"), register_admin(browser()), browser()
    assert a.post("/api/me/card/submit").status_code == 422  # 還沒填內容
    submit(a)
    assert visitor.get("/api/cards/ming").status_code == 404  # 審核前訪客看不到
    card = pending(admin)[0]
    url = f"/api/admin/cards/{card['id']}"
    assert admin.post(f"{url}/reject", json={"version": card["version"], "note": "請補充"}).status_code == 204
    assert a.get("/api/me/card").json()["review_note"] == "請補充"

    assert a.post("/api/me/card/submit").status_code == 200
    assert admin.post(f"{url}/approve", json={"version": card["version"]}).status_code == 204
    shown = visitor.get("/api/cards/ming").json()
    assert [s["title"] for s in shown["sections"]] == ["自我介紹"]  # 空白段落不公開

    a.put("/api/me/card", json=content("新的草稿"))  # 修改後，訪客仍看到通過的版本
    assert visitor.get("/api/cards/ming").json() == shown
    assert admin.post(f"{url}/unpublish", json={"note": "下架"}).status_code == 204
    assert visitor.get("/api/cards/ming").status_code == 404


def test_admin_cannot_approve_unseen_version(browser):
    a, admin = register(browser(), "ming"), register_admin(browser())
    submit(a)
    seen = pending(admin)[0]
    submit(a, body="偷偷換掉的內容")
    url = f"/api/admin/cards/{seen['id']}/approve"
    assert admin.post(url, json={"version": seen["version"]}).status_code == 409
    assert browser().get("/api/cards/ming").status_code == 404


def test_chat_uses_the_right_card_and_refreshes(browser):
    a, admin, visitor = register(browser(), "ming"), register_admin(browser()), browser()

    def ask():
        res = visitor.post("/api/cards/ming/chat", json={"message": "你會什麼？"})
        if res.status_code != 200:
            return res.status_code
        return "".join(json.loads(line)["delta"] for line in res.text.splitlines())

    def publish(body):
        submit(a, body=body)
        card = pending(admin)[0]
        admin.post(f"/api/admin/cards/{card['id']}/approve", json={"version": card["version"]})

    assert ask() == 404
    publish("第一版內容")
    assert "第一版內容" in ask()
    publish("第二版內容")
    answer = ask()
    assert "第二版內容" in answer and "第一版內容" not in answer


def test_other_sites_cannot_send_changes(browser):
    a = register(browser(), "ming")
    assert a.put("/api/me/card", json=content(), headers={"Origin": "https://evil.example"}).status_code == 403
    assert a.put("/api/me/card", json=content(), headers={"Origin": "http://testserver"}).status_code == 200


def test_long_sections_keep_their_title():
    chunks = chunk_card({"sections": [{"title": "專題", "body": "字" * 800}]})
    assert len(chunks) == 3 and all(c.startswith("【專題】") for c in chunks)
