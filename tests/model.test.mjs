import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { original, decode } from "../src/import.js";
import { validate } from "../src/model.js";
import { saveQueries } from "../src/banks.js";
import { stats, newRound } from "../public/practice.js";
const html = fs.readFileSync("source/original.html", "utf8"),
  book = original(html),
  template = fs.readFileSync("public/templates/bank.json", "utf8");
test("教材逐字段保留，章节统计和每题的答案池完整", () => {
  assert.deepEqual(
    book.chapters.map((c) => c.questions.length),
    [25, 25, 25, 25, 22],
  );
  assert.equal(validate(book, true), 122);
  const source = [
    ...html.matchAll(
      /\{ id: (\d+), sentence: '((?:\\.|[^'\\])*)',\s*correct: '((?:\\.|[^'\\])*)', translation: '((?:\\.|[^'\\])*)' \}/g,
    ),
  ];
  assert.equal(source.length, 122);
  for (const [i, q] of book.chapters.flatMap((c) => c.questions).entries())
    assert.deepEqual(
      [q.number, q.sentence, q.answer, q.translation],
      source[i].slice(1).map((s) => s.replace(/\\'/g, "'")),
    );
  assert.deepEqual(
    book.chapters.map(
      (c) => c.questions.filter((q) => q.section === "Text B").length,
    ),
    [10, 10, 10, 10, 0],
  );
});
test("HTML 读取忽略其他脚本，拒绝可执行表达式", () => {
  assert.equal(
    validate(decode("html", html + "<script>throw 1</script>")),
    122,
  );
  assert.throws(() =>
    original(html.replace("label: 'Unit 1'", "label: String(1)")),
  );
});
test("JSON、CSV 模板与原始 HTML 通过同一校验", () => {
  for (const [type, file] of [
    ["json", "bank.json"],
    ["csv", "bank.csv"],
  ])
    assert.equal(
      validate(
        decode(type, fs.readFileSync("public/templates/" + file, "utf8")),
        true,
      ),
      1,
    );
});
test("拒绝重复、非法题干、缺失选项和空发布", () => {
  for (const mutate of [
    (c) => c.questions.push({ ...c.questions[0], id: "copy" }),
    (c) => (c.questions[0].answer = "missing"),
    (c) => (c.questions[0].sentence = "no blank"),
    (c) => c.options.push(c.options[0]),
    (c) => (c.questions = []),
  ]) {
    const b = JSON.parse(template);
    mutate(b.chapters[0]);
    assert.throws(() => validate(b, true));
  }
});
test("进度按已答数，正确率按已答数作分母", () => {
  const order = ["a", "b", "c", "d"],
    questions = new Map(order.map((id) => [id, { answer: "yes" }]));
  assert.deepEqual(
    stats(order, questions, (id) => ({ b: "no", d: "yes" })[id]),
    { done: 2, correct: 1, pct: 50, accuracy: 50 },
  );
  const r = newRound(order, "random");
  assert.deepEqual([...r.order].sort(), order);
  assert.deepEqual(JSON.parse(JSON.stringify(r)).order, r.order);
});
test("迁移、5000题、外键、并发版本及事务回滚", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  for (const name of fs.readdirSync("migrations").sort())
    db.exec(fs.readFileSync("migrations/" + name, "utf8"));
  assert.equal(db.prepare("SELECT count(*) n FROM questions").get().n, 122);
  const b = JSON.parse(template),
    q = b.chapters[0].questions[0];
  b.chapters[0].questions = Array.from({ length: 5000 }, (_, i) => ({
    ...q,
    id: "q" + i,
    sentence: i + " " + q.sentence,
  }));
  const ops = saveQueries("scale", 0, b);
  function apply(queries) {
    db.exec("BEGIN");
    try {
      for (const [s, ...args] of queries) db.prepare(s).run(...args);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  apply(ops);
  const update = saveQueries("scale", 1, b);
  assert.throws(() =>
    apply([...update, ["INSERT INTO nonexistent VALUES(1)"]]),
  );
  assert.equal(
    db.prepare("SELECT draft FROM question_banks WHERE id='scale'").get().draft,
    1,
  );
  apply(update);
  assert.throws(() => apply(update), /conflict/);
  assert.equal(
    db.prepare("SELECT count(*) n FROM questions WHERE bank='scale'").get().n,
    5000,
  );
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  db.close();
});
