import { current, authenticate, fail } from "./auth.js";
import { listBanks, readBank, save, changeStatus } from "./banks.js";
import { check, validate } from "./model.js";
import adminHTML from "./admin.html.txt";
import adminJS from "./generated/admin.txt";
async function body(req) {
  if (!req.headers.get("Content-Type")?.startsWith("application/json"))
    throw fail(415, "需要 JSON 请求");
  const limit = 8 * 1024 * 1024;
  if (Number(req.headers.get("Content-Length")) > limit)
    throw fail(413, "文件超过 8 MiB");
  const reader = req.body?.getReader();
  check(reader, "缺少请求体");
  let size = 0;
  const chunks = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw fail(413, "文件过大");
    }
    chunks.push(value);
  }
  try {
    const data = await new Blob(chunks).text();
    const v = JSON.parse(data);
    check(v && typeof v === "object", "格式错误");
    return v;
  } catch {
    throw fail(400, "请求格式错误");
  }
}
async function route(req, env) {
  const url = new URL(req.url),
    p = url.pathname,
    m = req.method,
    db = env.DB;
  if (m !== "GET" && m !== "HEAD" && req.headers.get("Origin") !== url.origin)
    throw fail(403, "来源校验失败");
  if (
    m === "GET" &&
    p.startsWith("/admin") &&
    (p === "/admin" || p.startsWith("/admin/"))
  ) {
    const user = await current(req, db);
    if (user?.role !== "admin")
      return new Response(
        '<html lang="zh-CN"><meta charset="utf-8"><link rel="stylesheet" href="/style.css"><main class="gate"><h1>需要管理员权限</h1><a href="/?login=1">返回拾题登录</a></main></html>',
        { status: 403, headers: { "Content-Type": "text/html;charset=utf-8" } },
      );
    if (["/admin", "/admin/", "/admin/app.js"].includes(p))
      return new Response(p.endsWith(".js") ? adminJS : adminHTML, {
        headers: {
          "Content-Type": p.endsWith(".js")
            ? "text/javascript;charset=utf-8"
            : "text/html;charset=utf-8",
        },
      });
    throw fail(404, "未找到");
  }
  if (!p.startsWith("/api/")) return env.ASSETS.fetch(req);
  if (m === "GET" && p === "/api/session")
    return Response.json({ user: await current(req, db) });
  if (m === "POST" && /^\/api\/(login|register|logout|bootstrap)$/.test(p))
    return authenticate(p.split("/").pop(), req, env, await body(req));
  const admin = p.startsWith("/api/admin/");
  const operator = admin ? await current(req, db) : null;
  if (admin && operator?.role !== "admin") throw fail(403, "需要管理员权限");
  const path = admin ? p.slice(10) : p.slice(4);
  if (m === "GET" && path === "/banks")
    return Response.json(await listBanks(db, admin));
  const match = /^\/banks\/([\w-]{1,80})$/.exec(path);
  if (m === "GET" && match) {
    const b = await readBank(db, match[1], admin);
    return Response.json(b);
  }
  if (admin && m === "POST") {
    const d = await body(req);
    if (path === "/save") {
      if (d.operation)
        check(!d.id && /^[0-9a-f-]{36}$/i.test(d.operation), "创建操作号无效");
      check(!d.id || /^[\w-]{1,80}$/.test(d.id), "题库 ID 错误");
      if (d.id && d.bank?.id && d.id !== d.bank.id)
        throw fail(409, "题库目标不一致，请重新载入并预览");
      return Response.json(
        await save(
          db,
          d.id || d.operation || crypto.randomUUID(),
          d.id ? d.rev : 0,
          d.bank,
          !!d.operation,
        ),
      );
    }
    if (path === "/preview") {
      return Response.json({ count: validate(d.bank) });
    }
    if (
      ["/publish", "/unpublish", "/archive", "/restore", "/delete"].includes(
        path,
      )
    )
      return Response.json(
        await changeStatus(
          db,
          d.id,
          d.rev,
          path.slice(1),
          operator.id,
          d.confirmation,
        ),
      );
  }
  if (p === "/api/learning") {
    const u = await current(req, db);
    if (!u) throw fail(401, "请登录后同步");
    if (m === "GET") {
      if (url.searchParams.get("user") !== u.id) throw fail(409, "账户已切换");
      if (url.searchParams.has("cursor")) {
        const cursor = Number(url.searchParams.get("cursor"));
        check(Number.isSafeInteger(cursor) && cursor >= 0, "游标无效");
        const { results } = await db
          .prepare(
            "SELECT key,value,stamp,seq FROM learning WHERE user_id=? AND seq>? ORDER BY seq LIMIT 100",
          )
          .bind(u.id, cursor)
          .all();
        return Response.json({
          rows: results.map((r) => ({ ...r, value: JSON.parse(r.value) })),
          cursor: results.at(-1)?.seq ?? cursor,
          more: results.length === 100,
        });
      }
      const rows = await db
        .prepare(
          "SELECT key,value,stamp FROM learning WHERE user_id=? AND key>? ORDER BY key LIMIT 100",
        )
        .bind(u.id, url.searchParams.get("after") || "")
        .all();
      return Response.json(
        rows.results.map((r) => ({ ...r, value: JSON.parse(r.value) })),
      );
    }
    if (m === "POST") {
      const d = await body(req);
      if (u.id !== d.userId) throw fail(409, "账户已切换");
      check(Array.isArray(d.rows) && d.rows.length <= 80, "同步批次过大");
      for (const r of d.rows)
        check(
          typeof r.key === "string" &&
            /^(nav|run|pick|fav|wrong|paper|result|history|origin):[\w:.-]{1,230}$/.test(
              r.key,
            ) &&
            /^\d{13}-[\w-]{1,40}$/.test(r.stamp) &&
            r.value !== undefined &&
            new TextEncoder().encode(JSON.stringify(r.value)).length <= 1000000,
          "学习记录无效",
        );
      check(
        new TextEncoder().encode(JSON.stringify(d.rows)).length <= 1500000,
        "同步批次过大",
      );
      if (d.rows.length)
        await db
          .prepare(
            "INSERT INTO learning(user_id,key,value,stamp) SELECT ?1,value->>'key',value->'value',value->>'stamp' FROM json_each(?2) WHERE true ON CONFLICT(user_id,key) DO UPDATE SET value=excluded.value,stamp=excluded.stamp,updated_at=unixepoch() WHERE excluded.stamp>learning.stamp AND learning.key NOT LIKE 'result:%' AND learning.key NOT LIKE 'paper:%'",
          )
          .bind(u.id, JSON.stringify(d.rows))
          .run();
      const keys = d.rows.map((r) => r.key);
      const final = keys.length
        ? (
            await db
              .prepare(
                "SELECT key,value,stamp FROM learning WHERE user_id=? AND key IN (SELECT value FROM json_each(?))",
              )
              .bind(u.id, JSON.stringify(keys))
              .all()
          ).results
        : [];
      return Response.json({
        ok: true,
        final: final.map((r) => ({ ...r, value: JSON.parse(r.value) })),
      });
    }
  }
  throw fail(404, "未找到");
}
export default {
  async fetch(req, env) {
    let r;
    try {
      r = await route(req, env);
    } catch (e) {
      if (!e.status) console.error("request_failed", e.message);
      r = Response.json(
        { error: e.status ? e.message : "服务暂时不可用" },
        { status: e.status || 500 },
      );
    }
    const out = new Response(r.body, r);
    out.headers.set("Cache-Control", "no-store");
    out.headers.set("X-Content-Type-Options", "nosniff");
    out.headers.set(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'",
    );
    return out;
  },
};
