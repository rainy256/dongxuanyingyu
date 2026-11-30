"""一次性初始化管理员。只在操作人员电脑运行，Worker 无需 Python。"""
import getpass
import json
import sys
import urllib.error
import urllib.parse
import urllib.request

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None

origin = (sys.argv[1] if len(sys.argv) > 1 else input("站点根地址 > ")).rstrip("/")
url = urllib.parse.urlsplit(origin)
if url.scheme != "https" and not (url.scheme == "http" and url.hostname in {"localhost", "127.0.0.1"}):
    sys.exit("请使用 HTTPS 站点或本机开发地址。")
if url.path or url.query or url.fragment or url.username or url.password:
    sys.exit("请输入站点根地址。")
username = input("新管理员账号 > ").strip()
key = getpass.getpass("ADMIN_SETUP_KEY > ")
password = getpass.getpass("新管理员密码（至少 12 位）> ")
if password != getpass.getpass("再次输入密码 > "):
    sys.exit("两次输入的密码不一致。")
request = urllib.request.Request(origin + "/api/bootstrap",
    data=json.dumps({"username": username, "password": password}).encode(),
    headers={"Content-Type": "application/json", "Origin": origin, "X-Setup-Key": key})
try:
    with urllib.request.build_opener(NoRedirect).open(request, timeout=30) as response:
        assert response.status == 200
except urllib.error.HTTPError as error:
    sys.exit(f"初始化失败 ({error.code}) " + error.read().decode())
print("管理员已创建。请在站点登录，完成后移除一次性初始化密钥。")
