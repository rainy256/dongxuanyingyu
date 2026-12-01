"""在已获 D1 编辑权的运维终端轮换现有管理员密码。"""
import argparse
import getpass
import hashlib
import json
import os
from pathlib import Path
import secrets
import subprocess
import tempfile
import uuid

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("database_id", type=uuid.UUID, help="生产 D1 UUID")
parser.add_argument("--local-state", type=Path, help="在独立本地 D1 的持久化目录演练")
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
    config = Path(folder) / "wrangler.json"
    config.write_text(json.dumps({
        "name": "shiti-admin-recovery", "compatibility_date": "2026-11-27",
        "d1_databases": [{"binding": "RECOVERY", "database_name": "shiti-db",
                          "database_id": str(args.database_id)}]
    }), encoding="utf8")
    wrangler = root / "node_modules" / ".bin" / ("wrangler.cmd" if os.name == "nt" else "wrangler")
    mode = ["--local", "--persist-to", str(args.local_state.resolve())] if args.local_state else ["--remote"]
    cmd = [str(wrangler), "d1", "execute", "RECOVERY", "--config", str(config), *mode]
    probe = subprocess.run([*cmd, "--command", "SELECT count(*) AS n FROM users WHERE " + where,
                            "--json"], cwd=root, check=True, stdout=subprocess.PIPE, text=True)
    if json.loads(probe.stdout)[0]["results"][0]["n"] != 1:
        raise SystemExit("未匹配到现有管理员，操作已停止。")
    subprocess.run([*cmd, "--file", str(path)], cwd=root, check=True)
print("匹配的管理员已轮换密码，原会话已撤销。请到目标站点登录验证。")
