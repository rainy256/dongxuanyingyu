"""在已获 D1 编辑权的运维终端轮换现有管理员密码。"""
import argparse
import getpass
import hashlib
import os
from pathlib import Path
import secrets
import subprocess
import tempfile
import uuid

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("database_id", type=uuid.UUID, help="生产 D1 UUID")
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
name = input("现有管理员账号 > ").strip()
password = getpass.getpass("临时新密码（12 至 128 位）> ")
if not name or not 12 <= len(password) <= 128 or password != getpass.getpass("再次输入 > "):
    raise SystemExit("账号或密码确认无效")
salt = secrets.token_hex(32)
derived = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 100_000).hex()
del password
username = "'" + name.replace("'", "''") + "'"
where = "username=" + username + " AND role='admin'"
sql = ("UPDATE users SET password='" + salt + "$" + derived + "' WHERE " + where + ";\n"
       "DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE " + where + ");\n"
       "SELECT count(*) AS matched_admins FROM users WHERE " + where + ";\n")
with tempfile.TemporaryDirectory() as folder:
    path = Path(folder) / "rotation.sql"
    with open(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as file:
        file.write(sql)
    cf = root / "node_modules" / ".bin" / ("cf.cmd" if os.name == "nt" else "cf")
    subprocess.run([str(cf), "d1", "execute", str(args.database_id), "--remote", "--file", str(path)],
                   cwd=root, check=True, env={**os.environ, "SHITI_D1_ID": str(args.database_id)})
print("请核对 matched_admins 为 1，并在正式域名登录验证。")
