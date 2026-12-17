"""管理指令（在 backend 資料夾執行）。

    uv run python manage.py make-admin 電子郵件       # 把已註冊的帳號設為管理員
    uv run python manage.py reset-password 電子郵件   # 有人忘記密碼時重設
"""

import getpass
import sys

from sqlmodel import Session, col, delete, select

from auth import passwords
from db import LoginSession, User, engine, init_db


def main() -> None:
    if len(sys.argv) != 3 or sys.argv[1] not in ("make-admin", "reset-password"):
        sys.exit(__doc__)
    command, email = sys.argv[1], sys.argv[2].lower()
    init_db()
    with Session(engine) as db:
        user = db.exec(select(User).where(User.email == email)).first()
        if user is None:
            sys.exit(f"找不到 {email}，請先在網頁上註冊。")
        if command == "make-admin":
            user.role = "admin"
            message = f"{email} 現在是管理員了。"
        else:
            password = getpass.getpass("新密碼（輸入時畫面不會顯示）：")
            if not 8 <= len(password) <= 128:
                sys.exit("密碼長度需要 8 到 128 個字。")
            user.password_hash = passwords.hash(password)
            db.exec(delete(LoginSession).where(col(LoginSession.user_id) == user.id))  # 登出所有裝置
            message = f"{email} 的密碼已更新。"
        db.add(user)
        db.commit()
    print(message)


if __name__ == "__main__":
    main()
