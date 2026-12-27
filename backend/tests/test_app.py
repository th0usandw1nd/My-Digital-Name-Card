"""自動測試：uv run pytest。使用暫時的資料庫，不會動到 data/app.db。"""

import json
import os
import tempfile
from pathlib import Path

os.environ["DATABASE_URL"] = f"sqlite:///{Path(tempfile.mkdtemp(), 'test.db').as_posix()}"
# 固定設定，測試結果才不會受 .env 影響
os.environ.update(FAKE_OLLAMA="1", EMBED_MODEL="bge-m3", COOKIE_SECURE="0", CHAT_API_URL="",
                  ALLOWED_ORIGINS="https://pages.example")

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, SQLModel, select

import auth
from cards import public_version
from db import Card, ExhibitImage, LoginSession, User, engine, init_db
import rag
import voice
from main import app
from rag import chunk_card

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


def content(body="我喜歡寫程式", name="小明", **changes):
    return {"name": name, "school": "建華高中", "goal": "資訊工程學系", "tags": ["Python"],
            "sections": [{"title": "自我介紹", "body": body}], **changes}


def save(client, **kw):
    res = client.put("/api/me/card", json=content(**kw))
    assert res.status_code == 200, res.text
    return res.json()


def test_register_login_logout(browser):
    a = register(browser(), "ming")
    assert a.get("/api/auth/me").json() == {"email": "ming@example.com", "username": "ming", "role": "student", "avatar": None}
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


def test_change_username(browser):
    a, b, visitor = register(browser(), "ming"), register(browser(), "mei"), browser()
    save(a)

    def rename(client, username):
        return client.put("/api/auth/username", json={"username": username})

    assert rename(visitor, "new-name").status_code == 401
    for taken in ("mei", "MEI", "linyuchen"):
        assert rename(a, taken).status_code == 409
    for bad in ("ab", "a/b", "-abc", "中文網址", "a" * 31):
        assert rename(a, bad).status_code == 422
    assert a.get("/api/auth/me").json()["username"] == "ming"  # 失敗時維持原樣

    assert rename(a, "ming").status_code == 200  # 沒有改變也不算錯誤
    assert rename(a, "New-Name").json()["username"] == "new-name"
    assert visitor.get("/api/cards/new-name").json()["name"] == "小明"
    assert visitor.get("/api/cards/ming").status_code == 404
    assert a.get("/api/me/card").json()["content"]["name"] == "小明"  # 不用重新登入，名片還在
    assert rename(b, "ming").status_code == 200  # 舊網址可以給別人使用


def test_email_is_not_public(browser):
    save(register(browser(), "ming"))
    for path in ("/api/cards", "/api/cards/ming"):
        res = browser().get(path)
        assert res.status_code == 200 and "小明" in res.text and "@example.com" not in res.text


def test_sample_account_cannot_login(browser):
    assert browser().post("/api/auth/login", json={"email": "linyuchen", "password": "!"}).status_code == 401


def test_visitor_can_read_but_not_edit(browser):
    visitor = browser()
    assert visitor.get("/api/cards/linyuchen").json()["name"] == "林宇辰"
    assert visitor.put("/api/me/card", json=content()).status_code == 401
    assert visitor.delete("/api/admin/cards/linyuchen").status_code == 401
    assert visitor.put("/api/cards/linyuchen", json=content()).status_code == 405
    assert visitor.post("/api/rag", json={"text": ""}).status_code == 404  # 舊的無保護網址已移除


def test_student_only_changes_own_card(browser):
    a, b = register(browser(), "ming", "小明"), register(browser(), "mei", "小美")
    a.put("/api/me/card", json=content(name="小明改"))
    assert a.get("/api/me/card").json()["content"]["name"] == "小明改"
    assert b.get("/api/me/card").json()["content"]["name"] == "小美"


def test_saved_card_is_public_at_once(browser):
    a, visitor = register(browser(), "ming"), browser()
    assert visitor.get("/api/cards/ming").status_code == 404  # 剛註冊，還沒有內容
    assert "ming" not in [c["username"] for c in visitor.get("/api/cards").json()]
    assert save(a)["is_public"] is True
    assert visitor.get("/api/cards/ming").json()["sections"] == [
        {"title": "自我介紹", "body": "我喜歡寫程式", "image": None, "video": None}]
    save(a, body="改過的內容")
    assert visitor.get("/api/cards/ming").json()["sections"][0]["body"] == "改過的內容"
    assert save(a, sections=[])["is_public"] is True  # 只填基本資料、沒有展品也可以公開
    assert visitor.get("/api/cards/ming").json()["sections"] == []


def test_card_rules(browser):
    a = register(browser(), "ming")
    exhibit = {"title": "專題", "body": "說明"}
    for bad in (content(name=" "), content(school=""), content(goal=None),
                content(sections=[{"title": "專題", "body": " "}]),  # 展品說明必填
                content(sections=[{"title": "", "body": "說明"}]),
                content(sections=[{"title": "字" * 41, "body": "說明"}]),
                content(sections=[exhibit] * 9),  # 最多 8 件
                content(sections=[{**exhibit, "image": "../../etc/passwd"}])):
        assert a.put("/api/me/card", json=bad).status_code == 422, bad
    assert a.put("/api/me/card", json=content(sections=[exhibit] * 8)).status_code == 200


@pytest.mark.parametrize("link", [
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s", "youtube.com/watch?v=dQw4w9WgXcQ",
    "https://youtu.be/dQw4w9WgXcQ?si=abc", "https://m.youtube.com/shorts/dQw4w9WgXcQ",
    "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ", " dQw4w9WgXcQ "])
def test_youtube_links(browser, link):
    a = register(browser(), "ming")
    save(a, sections=[{"title": "影片", "body": "說明", "video": link}])
    assert browser().get("/api/cards/ming").json()["sections"][0]["video"] == "dQw4w9WgXcQ"


def test_only_youtube_links_are_accepted(browser):
    a = register(browser(), "ming")
    for link in ("https://evil.example/watch?v=dQw4w9WgXcQ", "https://youtu.be/short", "javascript:alert(1)",
                 "https://www.youtube.com/watch?v=dQw4w9WgXcQ\"><script>"):
        res = a.put("/api/me/card", json=content(sections=[{"title": "影片", "body": "說明", "video": link}]))
        assert res.status_code == 422, link
    save(a, sections=[{"title": "影片", "body": "說明", "video": ""}])  # 空白代表沒有影片
    assert browser().get("/api/cards/ming").json()["sections"][0]["video"] is None


def test_only_admin_can_list_and_delete(browser):
    a, b = register(browser(), "ming"), register(browser(), "mei")
    save(a)
    for client, code in ((b, 403), (a, 403), (browser(), 401)):
        assert client.get("/api/admin/cards").status_code == code
        assert client.delete("/api/admin/cards/ming").status_code == code
    assert browser().get("/api/cards/ming").status_code == 200


def test_admin_sees_and_deletes_any_card(browser):
    a, admin = register(browser(), "ming"), register_admin(browser())
    save(a)
    listed = {c["username"]: c["is_public"] for c in admin.get("/api/admin/cards").json()}
    assert listed == {"linyuchen": True, "ming": True, "teacher": False}  # 沒有內容的名片也看得到

    assert admin.delete("/api/admin/cards/ming").status_code == 204
    assert admin.delete("/api/admin/cards/ming").status_code == 404
    assert browser().get("/api/cards/ming").status_code == 404
    assert browser().post("/api/cards/ming/chat", json={"message": "你好"}).status_code == 404

    mine = a.get("/api/me/card").json()  # 帳號還在，看到空白名片，可以重新填寫
    assert mine["is_public"] is False and mine["content"]["name"] == ""
    save(a, body="重新填寫")
    assert browser().get("/api/cards/ming").json()["sections"][0]["body"] == "重新填寫"


def test_deleted_sample_does_not_come_back(browser):
    admin = register_admin(browser())
    assert admin.delete("/api/admin/cards/linyuchen").status_code == 204
    init_db()  # 等於重新啟動後端
    assert browser().get("/api/cards/linyuchen").status_code == 404


JPEG = b"\xff\xd8\xff" + b"fake image"


def test_avatar_upload_replace_and_remove(browser):
    a, visitor = register(browser(), "ming"), browser()
    mine = a.put("/api/me/avatar", content=JPEG).json()["avatar"]
    assert a.get("/api/auth/me").json()["avatar"] == mine
    res = a.get(mine)
    assert res.content == JPEG and res.headers["content-type"] == "image/jpeg"
    assert visitor.get("/api/cards/ming/avatar").status_code == 404  # 名片還沒公開，頭像也不公開

    save(a)
    url = visitor.get("/api/cards/MING").json()["avatar"]
    assert url == next(c["avatar"] for c in visitor.get("/api/cards").json() if c["username"] == "ming")
    assert visitor.get(url).content == JPEG
    assert visitor.get("/api/cards/linyuchen").json()["avatar"] is None

    assert a.put("/api/me/avatar", content=JPEG + b"2").json()["avatar"] != mine  # 網址改變，瀏覽器才會更新
    assert visitor.get("/api/cards/ming/avatar").content == JPEG + b"2"
    assert a.delete("/api/me/avatar").json()["avatar"] is None
    assert visitor.get("/api/cards/ming").json()["avatar"] is None
    assert visitor.get("/api/cards/ming/avatar").status_code == 404


def test_avatar_rules(browser):
    a = register(browser(), "ming")
    assert browser().put("/api/me/avatar", content=JPEG).status_code == 401
    assert browser().get("/api/me/avatar").status_code == 401
    assert a.put("/api/me/avatar", content=b"<svg onload=alert(1)>").status_code == 415
    assert a.put("/api/me/avatar", content=JPEG + b"x" * 200_000).status_code == 413
    assert a.put("/api/me/avatar", content=JPEG, headers={"Origin": "https://evil.example"}).status_code == 403
    assert a.get("/api/auth/me").json()["avatar"] is None


def test_deleting_a_card_also_deletes_the_avatar(browser):
    a, admin = register(browser(), "ming"), register_admin(browser())
    save(a)
    a.put("/api/me/avatar", content=JPEG)
    assert admin.delete("/api/admin/cards/ming").status_code == 204
    assert a.get("/api/auth/me").json()["avatar"] is None


def test_sample_questions(browser):
    a, visitor = register(browser(), "ming"), browser()
    assert visitor.get("/api/cards/linyuchen").json()["questions"] == []  # 舊名片沒有這個欄位也能讀取

    def put(questions):
        return a.put("/api/me/card", json={**content(), "questions": questions})

    assert put([{"question": " 你最喜歡哪個專題？ ", "answer": " 溫室。 "}, {"question": "你會什麼？"}]).status_code == 200
    assert visitor.get("/api/cards/ming").json()["questions"] == [
        {"question": "你最喜歡哪個專題？", "answer": "溫室。"}, {"question": "你會什麼？", "answer": ""}]
    for bad in ([{"question": "", "answer": "有答案沒問題"}], [{"question": "字" * 101}],
                [{"question": "問", "answer": "字" * 1001}], [{"question": "問"}] * 5):
        assert put(bad).status_code == 422


def test_gender(browser):
    a, visitor = register(browser(), "ming"), browser()
    assert visitor.get("/api/cards/linyuchen").json()["gender"] == "male"  # 範例名片
    assert public_version(content())["name"] == "小明"  # 舊名片沒有這個欄位也能讀取
    save(a)
    assert visitor.get("/api/cards/ming").json()["gender"] == ""
    save(a, gender="female")
    assert visitor.get("/api/cards/ming").json()["gender"] == "female"
    assert a.put("/api/me/card", json=content(gender="robot")).status_code == 422


def test_chat_uses_the_right_card_and_refreshes(browser):
    a, visitor = register(browser(), "ming"), browser()

    def ask():
        res = visitor.post("/api/cards/ming/chat", json={"message": "你會什麼？"})
        if res.status_code != 200:
            return res.status_code
        return "".join(json.loads(line).get("delta", "") for line in res.text.splitlines())

    assert ask() == 404
    save(a, body="第一版內容")
    assert "第一版內容" in ask()
    save(a, body="第二版內容")
    answer = ask()
    assert "第二版內容" in answer and "第一版內容" not in answer


def card_row(username):
    with Session(engine) as db:
        return db.exec(select(Card).join(User).where(User.username == username)).one()


@pytest.fixture
def embedded(monkeypatch):
    """記錄每一次送去計算向量的文字。"""
    calls = []

    async def fake(inputs):
        calls.append(list(inputs))
        return [rag.fake_vector(t) for t in inputs]

    monkeypatch.setattr(rag, "get_embeddings", fake)
    return calls


def test_saving_creates_vectors_and_chat_reuses_them(browser, embedded):
    assert save(register(browser(), "ming"), body="我做過溫室專題")["indexed"] is True
    assert embedded == [["【自我介紹】\n我做過溫室專題"]]  # 空白段落不計算

    embedded.clear()
    browser().post("/api/cards/ming/chat", json={"message": "你好"})
    assert embedded == [["你好"]]  # 聊天時只需要計算問題的向量


def test_only_changed_sections_are_embedded_again(browser, embedded):
    a = register(browser(), "ming")
    card = content()
    card["sections"] = [{"title": "一", "body": "不變"}, {"title": "二", "body": "舊"}]
    a.put("/api/me/card", json=card)
    card["sections"][1]["body"] = "新"
    embedded.clear()
    a.put("/api/me/card", json=card)
    assert embedded == [["【二】\n新"]]
    assert [i["text"] for i in card_row("ming").search_index["items"]] == ["【一】\n不變", "【二】\n新"]


def test_card_is_saved_even_when_ollama_is_down(browser, monkeypatch):
    a = register(browser(), "ming")
    save(a, body="舊內容")

    async def down(inputs):
        raise rag.EmbeddingError("連不上")

    with monkeypatch.context() as m:
        m.setattr(rag, "get_embeddings", down)
        res = a.put("/api/me/card", json=content("新內容"))
        assert res.status_code == 200 and res.json()["indexed"] is False
        assert a.get("/api/me/card").json()["content"]["sections"][0]["body"] == "新內容"
        assert card_row("ming").search_index is None  # 不能留下舊內容的向量

    browser().post("/api/cards/ming/chat", json={"message": "你好"})  # Ollama 恢復後，聊天時自動補算
    assert "新內容" in card_row("ming").search_index["items"][0]["text"]


def test_ollama_embedding_request(monkeypatch):
    """用假的 Ollama 伺服器確認請求格式與錯誤處理。"""
    import asyncio
    import httpx
    real, seen = httpx.AsyncClient, []

    def use(handler):
        monkeypatch.setattr(rag.httpx, "AsyncClient", lambda **kw: real(**kw, transport=httpx.MockTransport(handler)))

    def ok(request):
        seen.append((request.url.path, json.loads(request.content)))
        return httpx.Response(200, json={"embeddings": [[1.0, 0.0], [0.0, 1.0]]})

    monkeypatch.setattr(rag, "FAKE_OLLAMA", False)
    use(ok)
    assert asyncio.run(rag.get_embeddings(["甲", "乙"])) == [[1.0, 0.0], [0.0, 1.0]]
    assert seen[0][0] == "/api/embed" and seen[0][1]["model"] == "bge-m3" and seen[0][1]["input"] == ["甲", "乙"]
    use(lambda request: httpx.Response(404, json={"error": "model not found"}))
    with pytest.raises(rag.EmbeddingError):
        asyncio.run(rag.get_embeddings(["甲"]))


def test_old_review_database_is_converted(browser):
    """有審核功能時的資料庫：保留最後儲存的內容，向量只在符合該內容時保留。"""
    for name in ("ming", "mei", "hua"):
        register(browser(), name)
    old = json.dumps(content("最後儲存的內容"), ensure_ascii=False)
    with engine.begin() as connection:
        ids = dict(connection.exec_driver_sql("SELECT username, id FROM user").all())
        connection.exec_driver_sql("DROP TABLE card")
        connection.exec_driver_sql("""CREATE TABLE card (
            id INTEGER NOT NULL PRIMARY KEY, user_id INTEGER NOT NULL UNIQUE REFERENCES user (id), draft JSON NOT NULL,
            draft_index JSON, version INTEGER NOT NULL, status VARCHAR NOT NULL, review_note VARCHAR NOT NULL,
            submitted_at INTEGER, updated_at INTEGER NOT NULL, published JSON, published_version INTEGER, search_index JSON)""")
        insert = "INSERT INTO card VALUES (?, ?, ?, ?, 3, 'pending', '', 1, 100, NULL, ?, ?)"
        connection.exec_driver_sql(insert, (11, ids["ming"], old, '{"model": "a"}', 2, '{"model": "old"}'))
        connection.exec_driver_sql(insert, (12, ids["mei"], old, None, 3, '{"model": "b"}'))
        connection.exec_driver_sql(insert, (13, ids["hua"], old, None, 2, '{"model": "old"}'))
    init_db()
    init_db()  # 再執行一次也不會有影響
    assert [card_row(n).search_index for n in ("ming", "mei", "hua")] == [{"model": "a"}, {"model": "b"}, None]
    row = card_row("ming")
    assert (row.id, row.version, row.updated_at) == (11, 3, 100) and row.content["sections"][0]["body"] == "最後儲存的內容"


def test_other_sites_cannot_send_changes(browser):
    a = register(browser(), "ming")
    assert a.put("/api/me/card", json=content(), headers={"Origin": "https://evil.example"}).status_code == 403
    assert a.put("/api/me/card", json=content(), headers={"Origin": "http://testserver"}).status_code == 200


def test_login_with_token_header(browser):
    """前端放在 GitHub Pages 時沒有 cookie，改用 Authorization 標頭送權杖。"""
    token = browser().post("/api/auth/register", json=form("ming")).json()["token"]
    pages = browser()  # 沒有 cookie
    headers = {"Authorization": f"Bearer {token}"}
    assert pages.get("/api/auth/me").json() is None
    assert pages.get("/api/auth/me", headers=headers).json()["username"] == "ming"
    assert pages.get("/api/auth/me", headers={"Authorization": "Bearer wrong"}).json() is None
    assert pages.post("/api/auth/logout", headers=headers).status_code == 204
    assert pages.get("/api/auth/me", headers=headers).json() is None  # 登出後權杖失效


def test_github_pages_site_is_allowed(browser):
    a = register(browser(), "ming")
    pages = {"Origin": "https://pages.example"}
    preflight = a.options("/api/me/card", headers={**pages, "Access-Control-Request-Method": "PUT",
                                                  "Access-Control-Request-Headers": "authorization,content-type"})
    assert preflight.status_code == 200
    assert preflight.headers["access-control-allow-origin"] == "https://pages.example"
    assert a.put("/api/me/card", json=content(), headers=pages).status_code == 200
    evil = a.options("/api/me/card", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "PUT"})
    assert "access-control-allow-origin" not in evil.headers


def test_long_sections_keep_their_title():
    chunks = chunk_card({"sections": [{"title": "專題", "body": "字" * 800}]})
    assert len(chunks) == 3 and all(c.startswith("【專題】") for c in chunks)


def upload(client, image=JPEG):
    return client.post("/api/me/images", content=image)


def test_exhibit_images(browser):
    a, b, visitor = register(browser(), "ming"), register(browser(), "mei"), browser()
    image_id = upload(a).json()["id"]
    res = visitor.get(f"/api/images/{image_id}")
    assert res.content == JPEG and res.headers["content-type"] == "image/jpeg"
    assert res.headers["x-content-type-options"] == "nosniff"

    save(a, sections=[{"title": "作品", "body": "說明", "image": image_id}])
    assert visitor.get("/api/cards/ming").json()["sections"][0]["image"] == image_id
    stolen = content(sections=[{"title": "作品", "body": "說明", "image": image_id}])
    assert b.put("/api/me/card", json=stolen).status_code == 400  # 不能用別人的圖片

    unused = upload(a).json()["id"]
    save(a)  # 展品不再使用的圖片，儲存時刪除
    assert visitor.get(f"/api/images/{image_id}").status_code == 404
    assert visitor.get(f"/api/images/{unused}").status_code == 404


def test_exhibit_image_rules(browser):
    a = register(browser(), "ming")
    assert upload(browser()).status_code == 401
    assert upload(a, b"<svg onload=alert(1)>").status_code == 415
    assert upload(a, JPEG + b"x" * 800_000).status_code == 413
    assert a.post("/api/me/images", content=JPEG, headers={"Origin": "https://evil.example"}).status_code == 403
    assert [upload(a).status_code for _ in range(17)] == [201] * 16 + [409]  # 太多張還沒儲存的圖片
    save(a)
    assert upload(a).status_code == 201  # 儲存後沒用到的圖片被刪掉，又可以上傳


def test_deleting_a_card_also_deletes_its_images(browser):
    a, admin = register(browser(), "ming"), register_admin(browser())
    save(a, sections=[{"title": "作品", "body": "說明", "image": upload(a).json()["id"]}])
    assert admin.delete("/api/admin/cards/ming").status_code == 204
    with Session(engine) as db:
        assert db.exec(select(ExhibitImage)).all() == []


def test_old_empty_sections_are_removed(browser):
    a = register(browser(), "ming")
    save(a)
    row = card_row("ming")
    with Session(engine) as db:
        row.content = {**row.content, "sections": [
            {"title": "基本資料", "body": "有內容"}, {"title": "代表專題一", "body": " "}, {"title": " ", "body": "沒標題"}]}
        db.add(row)
        db.commit()
    init_db()  # 等於重新啟動後端
    assert [(s["title"], s["body"]) for s in card_row("ming").content["sections"]] == [
        ("基本資料", "有內容"), ("其他", "沒標題")]


def test_chat_tells_which_exhibit_the_question_is_about(browser):
    a, visitor = register(browser(), "ming"), browser()
    save(a, sections=[{"title": "智慧溫室", "body": "我用 Arduino 做了溫室自動澆水系統"},
                      {"title": "社團經歷", "body": "我是資訊研究社的教學長"}])

    def lines(message):
        res = visitor.post("/api/cards/ming/chat", json={"message": message})
        return [json.loads(line) for line in res.text.splitlines()]

    assert lines("溫室澆水系統是怎麼做的？")[0] == {"topic": "智慧溫室"}
    assert lines("你在社團做什麼？")[0] == {"topic": "社團經歷"}
    assert "展品：智慧溫室、社團經歷" in "".join(x.get("delta", "") for x in lines("你好"))

    save(a, sections=[])  # 沒有展品時也能聊天
    assert all("topic" not in x for x in lines("你好"))


def test_chat_api_request(monkeypatch):
    """用假的 OpenAI 相容伺服器（例如 vLLM）確認請求格式、串流解析與錯誤處理。"""
    import asyncio
    import httpx
    import llm

    seen = []

    def ok(request):
        seen.append((request.url.path, request.headers.get("authorization"), json.loads(request.content)))
        lines = [
            {"choices": [{"delta": {"role": "assistant"}}]},
            {"choices": [{"delta": {"reasoning_content": "想一下"}}]},  # 思考內容不顯示
            {"choices": [{"delta": {"content": "你"}}]},
            {"choices": [{"delta": {"content": "好"}}]},
        ]
        body = "".join(f"data: {json.dumps(x)}\n\n" for x in lines) + "data: [DONE]\n\n"
        return httpx.Response(200, text=body, headers={"content-type": "text/event-stream"})

    monkeypatch.setattr(llm, "USE_CHAT_API", True)
    monkeypatch.setattr(llm, "CHAT_MODEL", "Qwen4-35B-A3B")

    async def collect(handler):
        client = httpx.AsyncClient(base_url="http://vllm:8000/v1", headers={"Authorization": "Bearer k"},
                                   transport=httpx.MockTransport(handler))
        async with client:
            return "".join([d async for d in llm.stream(client, [{"role": "user", "content": "嗨"}])])

    assert asyncio.run(collect(ok)) == "你好"
    path, key, payload = seen[0]
    assert path == "/v1/chat/completions" and key == "Bearer k"
    assert payload["model"] == "Qwen4-35B-A3B" and payload["stream"] is True
    assert payload["chat_template_kwargs"] == {"enable_thinking": False}

    with pytest.raises(llm.ChatError, match="401"):
        asyncio.run(collect(lambda request: httpx.Response(401, json={"error": "bad key"})))


# ---- 語音模式（Gemini Live）---------------------------------------------------
@pytest.fixture
def gemini(monkeypatch):
    """不真的連 Gemini：記下系統提示，回傳假的臨時金鑰。"""
    prompts = []

    async def fake(system_prompt):
        prompts.append(system_prompt)
        return "auth_tokens/fake"

    monkeypatch.setattr(voice, "GEMINI_API_KEY", "test-key")
    monkeypatch.setattr(voice, "create_token", fake)
    voice.started.clear()
    return prompts


def test_voice_needs_api_key(browser, monkeypatch):
    monkeypatch.setattr(voice, "GEMINI_API_KEY", "")
    save(register(browser(), "amy"))
    assert browser().post("/api/cards/amy/voice").status_code == 503


def test_voice_token_uses_the_whole_card(browser, gemini):
    save(register(browser(), "amy"), body="我做過溫室澆水專題")
    res = browser().post("/api/cards/amy/voice")
    assert res.status_code == 200, res.text
    assert res.json()["token"] == "auth_tokens/fake"
    assert "我做過溫室澆水專題" in gemini[0] and "【嚴格規則】" in gemini[0]
    assert browser().post("/api/cards/nobody/voice").status_code == 404


def test_voice_sessions_are_limited(browser, gemini, monkeypatch):
    monkeypatch.setattr(voice, "VOICE_SESSIONS_PER_HOUR", 2)
    save(register(browser(), "amy"))
    codes = [browser().post("/api/cards/amy/voice").status_code for _ in range(3)]
    assert codes == [200, 200, 429]
