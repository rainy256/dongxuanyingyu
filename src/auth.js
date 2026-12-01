import { check } from "./model.js";
export const fail = (status, message) =>
  Object.assign(new Error(message), { status });
const enc = new TextEncoder(),
  hex = (bytes) =>
    Array.from(new Uint8Array(bytes), (x) =>
      x.toString(16).padStart(2, "0"),
    ).join("");
const digest = async (s) =>
  hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
export const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const equal = (a, b) => {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};
async function hash(password, salt) {
  const k = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  return hex(
    await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        salt: enc.encode(salt),
        iterations: 100000,
      },
      k,
      256,
    ),
  );
}
function token(request) {
  return /(?:^|;\s*)__Host-shiti=([a-f0-9]{64})(?:;|$)/.exec(
    request.headers.get("Cookie") || "",
  )?.[1];
}
export async function current(request, db) {
  const t = token(request);
  if (!t) return null;
  return db
    .prepare(
      "SELECT u.id,u.username,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>unixepoch()",
    )
    .bind(await digest(t))
    .first();
}
async function throttle(db, key, max) {
  const window = Math.floor(Date.now() / 900000);
  const row = await db
    .prepare(
      "INSERT INTO attempts(key,count,expires) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count",
    )
    .bind(await digest(window + key), (window + 1) * 900)
    .first();
  if (row.count > max) throw fail(429, "尝试过于频繁，请于 15 分钟后重试");
}
const cookie = (val, age) =>
  "__Host-shiti=" +
  val +
  "; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=" +
  age;
export async function authenticate(action, req, env, data) {
  const db = env.DB;
  if (action === "logout") {
    const t = token(req);
    if (t && data.userId && (await current(req, db))?.id !== data.userId)
      return Response.json({ ok: true });
    if (t)
      await db
        .prepare("DELETE FROM sessions WHERE token=?")
        .bind(await digest(t))
        .run();
    return Response.json(
      { ok: true },
      { headers: { "Set-Cookie": cookie("", 0) } },
    );
  }
  const username =
      typeof data.username === "string" ? data.username.trim() : "",
    password = data.password;
  check(
    typeof username === "string" && /^[\p{L}\p{N}_.-]{2,48}$/u.test(username),
    "账号使用 2 至 48 个字母、数字、中文或 . _ -",
  );
  check(
    typeof password === "string" &&
      password.length >= 1 &&
      password.length <= 128,
    "密码最长 128 位",
  );
  const ip = req.headers.get("CF-Connecting-IP") || "local";
  await throttle(db, "overall:" + ip, 600);
  if (action !== "login") {
    await throttle(db, action + ":ip:" + ip, action === "register" ? 35 : 10);
    await throttle(db, action + ":" + username.toLowerCase(), 10);
  } else {
    const window = Math.floor(Date.now() / 900000);
    const keys = await Promise.all(
      ["failure-ip:" + ip, "failure-user:" + username.toLowerCase()].map((k) =>
        digest(window + k),
      ),
    );
    const blocked = await db
      .prepare(
        "SELECT 1 FROM attempts WHERE (key=? AND count>=60) OR (key=? AND count>=10) LIMIT 1",
      )
      .bind(...keys)
      .first();
    if (blocked) throw fail(429, "失败尝试过多，请于 15 分钟后重试");
  }
  if (action === "bootstrap") {
    const secret = req.headers.get("X-Setup-Key") || "";
    if (
      !env.ADMIN_SETUP_KEY ||
      !equal(await digest(secret), await digest(env.ADMIN_SETUP_KEY))
    )
      throw fail(403, "初始化凭证无效");
  }
  let u;
  if (action === "login") {
    u = await db
      .prepare("SELECT * FROM users WHERE username=?")
      .bind(username)
      .first();
    const [salt, expected] = (u?.password || "0$0").split("$");
    const actual = await hash(password, salt);
    if (!u || !equal(actual, expected)) {
      await throttle(db, "failure-ip:" + ip, 60);
      await throttle(db, "failure-user:" + username.toLowerCase(), 10);
      throw fail(401, "账号或密码错误");
    }
  } else {
    check(password.length >= 12, "新密码至少 12 位");
    const salt = random();
    u = {
      id: crypto.randomUUID(),
      username,
      role: action === "bootstrap" ? "admin" : "student",
    };
    try {
      await db
        .prepare("INSERT INTO users(id,username,password,role) VALUES(?,?,?,?)")
        .bind(u.id, username, salt + "$" + (await hash(password, salt)), u.role)
        .run();
    } catch (e) {
      if (/UNIQUE/.test(e.message))
        throw fail(409, "账号已存在或管理员已初始化");
      throw e;
    }
  }
  const t = random(),
    age = 7 * 86400;
  await db.batch([
    db.prepare("DELETE FROM attempts WHERE expires<=unixepoch()"),
    db.prepare("DELETE FROM sessions WHERE expires<=unixepoch()"),
    db
      .prepare(
        "INSERT INTO sessions(token,user_id,expires) VALUES(?,?,unixepoch()+?)",
      )
      .bind(await digest(t), u.id, age),
  ]);
  return Response.json(
    { id: u.id, username: u.username, role: u.role },
    { headers: { "Set-Cookie": cookie(t, age) } },
  );
}
