import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { optionOrder } from "../public/practice.js";
import { original, decode } from "../src/import.js";
import { validate } from "../src/model.js";
import { revisedMedical } from "../scripts/medical-revision.mjs";
import { freezePaper, openPaper, submitPaper } from "../public/exam.js";
import { Records, mergeGuest } from "../public/storage.js";
const memory = () => {
  const rows = new Map();
  return {
    rows,
    get: (k) => rows.get(k)?.value,
    set: (key, value) => rows.set(key, { key, value: structuredClone(value) }),
  };
};
test("修订保留 122 个原 ID、单一空格和共享答案，旧错拼限指定题", () => {
  const a = original(fs.readFileSync("source/original.html", "utf8")),
    b = revisedMedical();
  assert.deepEqual(
    b.chapters.map((c) => c.questions.map((q) => q.id)),
    a.chapters.map((c) => c.questions.map((q) => q.id)),
  );
  for (const c of b.chapters)
    for (const q of c.questions) {
      assert.equal(q.sentence.match(/_{3,}/g).length, 1);
      assert(c.options.includes(q.answer));
      if (q.previousAnswer)
        assert.deepEqual(
          [q.id, q.previousAnswer.value, q.answer],
          ["u2-A3", "contagous", "contagious"],
        );
    }
});
test("草稿可带空章节往返，发布时拒绝", () => {
  const data = {
    name: "草稿",
    chapters: [{ id: "empty", name: "空章", options: [], questions: [] }],
  };
  assert.deepEqual(decode("json", JSON.stringify(data)), data);
  assert.throws(() => validate(data, true), /空章/);
});
test("部分提交、离线快照及跨设备恢复不依赖新版", () => {
  const local = memory(),
    c = revisedMedical().chapters[0],
    bank = { id: "test", rev: 1 };
  const key = freezePaper(local, bank, c),
    paper = openPaper(local, key);
  const ids = c.questions.slice(0, 2).map((q) => q.id);
  const r = submitPaper(
    { paper: key, id: "attempt", rev: 1, order: ids },
    paper,
    (id) => (id === ids[0] ? c.questions[0].answer : null),
  );
  local.set("result:attempt", r);
  c.questions = [];
  c.options = [];
  const second = memory();
  for (const { key, value } of local.rows.values()) second.set(key, value);
  assert.equal(openPaper(second, key).questions.length, 25);
  assert.deepEqual(second.get("result:attempt"), r);
  assert.deepEqual([r.done, r.correct, r.unanswered, r.score], [1, 1, 1, 50]);
  assert.deepEqual(r.verdicts, [2, 0]);
});
test("同轮选项排列稳定并按选项值识别；不同轮次打散原序", () => {
  const a = Array.from({ length: 25 }, (_, i) => String(i));
  const seen = new Set();
  for (let i = 0; i < 12; i++) {
    const layout = optionOrder(a, "round" + i);
    assert.deepEqual(layout, optionOrder(a, "round" + i));
    assert.deepEqual([...layout].sort(), [...a].sort());
    seen.add(layout.indexOf("0"));
  }
  assert(seen.size > 3);
});
test("游客重复合并保留两个轮次，补入非冲突作答", () => {
  const guest = memory(),
    account = memory(),
    scope = "run:b:c:ordered",
    order = ["q1", "q2", "q3"];
  guest.set(scope, { id: "g", order });
  account.set(scope, { id: "a", order });
  guest.set("pick:g:q1", "no");
  guest.set("pick:g:q2", "yes");
  account.set("pick:a:q1", "yes");
  for (let i = 0; i < 2; i++) mergeGuest(account, guest);
  assert.equal(account.get("pick:a:q1"), "yes");
  assert.equal(account.get("pick:a:q2"), "yes");
  assert.equal(account.get("pick:g:q1"), "no");
  assert.equal(account.get("history:g").round.id, "g");
});
test("10002 条记录的增量分页与同秒并发更新", () => {
  const db = new DatabaseSync(":memory:");
  for (const file of fs.readdirSync("migrations").sort())
    db.exec(fs.readFileSync("migrations/" + file, "utf8"));
  db.exec(
    "INSERT INTO users(id,username,password,role) VALUES('test','learner','fixture','student')",
  );
  const put = db.prepare(
    "INSERT INTO learning(user_id,key,value,stamp) VALUES('test',?,'true','x')",
  );
  for (let i = 0; i < 10002; i++) put.run("fav:" + i);
  const page = db.prepare(
    "SELECT seq,key FROM learning WHERE user_id='test' AND seq>? ORDER BY seq LIMIT 100",
  );
  let cursor = 0,
    count = 0;
  const seen = new Set();
  for (;;) {
    const rows = page.all(cursor);
    if (!rows.length) break;
    count++;
    for (const r of rows) seen.add(r.key);
    cursor = rows.at(-1).seq;
  }
  assert.equal(count, 101);
  assert.equal(seen.size, 10002);
  assert.deepEqual(page.all(cursor), []);
  db.exec("UPDATE learning SET value='false' WHERE key IN ('fav:1','fav:2')");
  assert.deepEqual(
    new Set(page.all(cursor).map((r) => r.key)),
    new Set(["fav:1", "fav:2"]),
  );
  assert.match(
    db
      .prepare(
        "EXPLAIN QUERY PLAN SELECT seq FROM learning WHERE user_id='test' AND seq>9 ORDER BY seq LIMIT 100",
      )
      .get().detail,
    /learning_changes/,
  );
  db.close();
});
test("推拉交叉排队，落败的本地写入采用服务器最终值", async (t) => {
  const originalDoc = globalThis.document,
    originalStorage = globalThis.localStorage,
    origFetch = globalThis.fetch;
  const map = new Map();
  globalThis.document = new EventTarget();
  globalThis.localStorage = {
    length: 0,
    setItem: (k, v) => map.set(k, v),
    getItem: (k) => map.get(k),
  };
  const rec = new Records({ id: "s" });
  t.after(() => {
    rec.stop();
    globalThis.fetch = origFetch;
    globalThis.document = originalDoc;
    globalThis.localStorage = originalStorage;
  });
  let release, entered;
  const gate = new Promise((r) => (release = r)),
    start = new Promise((r) => (entered = r)),
    calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push(options.method || "GET");
    if (calls.length === 1) {
      entered();
      await gate;
    }
    return Response.json(
      options.method === "POST"
        ? {
            final: JSON.parse(options.body).rows.map((r) => ({
              ...r,
              value: false,
            })),
          }
        : { rows: [], cursor: 0, more: false },
    );
  };
  const pending = rec.sync();
  await start;
  rec.set("fav:b:q", true);
  const again = rec.sync(false);
  release();
  await Promise.all([pending, again]);
  assert.deepEqual(calls, ["GET", "POST"]);
  assert.equal(rec.get("fav:b:q"), false);
  assert.equal(rec.pending.size, 0);
});
