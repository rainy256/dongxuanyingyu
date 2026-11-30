export function check(ok, message) {
  if (!ok) throw Object.assign(new Error(message), { status: 400 });
}
const str = (s, n) =>
  typeof s === "string" && s.trim().length > 0 && s.length <= n;
const validId = (s) =>
  typeof s === "string" &&
  /^[a-zA-Z0-9_-]{1,80}$/.test(s) &&
  !["__proto__", "prototype", "constructor"].includes(s);
export function validate(bank, publishing = false) {
  check(bank && str(bank.name, 150), "题库名称不能为空，最多 150 字");
  check(
    Array.isArray(bank.chapters) && bank.chapters.length <= 500,
    "章节格式错误或超过 500 章",
  );
  if (publishing) check(bank.chapters.length, "请先添加章节");
  const ids = new Set(),
    chapters = new Set(),
    names = new Set();
  let count = 0;
  for (const c of bank.chapters) {
    check(
      c &&
        str(c.name, 150) &&
        validId(c.id) &&
        !chapters.has(c.id) &&
        !names.has(c.name.trim()),
      "章节名称或 ID 无效、重复",
    );
    names.add(c.name.trim());
    chapters.add(c.id);
    check(
      Array.isArray(c.questions) && Array.isArray(c.options),
      c.name + " 缺少题目或词汇池",
    );
    if (publishing) check(c.questions.length, c.name + " 是空章节");
    const opts = new Set(c.options),
      stems = new Set();
    check(
      c.options.length <= 2000 &&
        opts.size === c.options.length &&
        c.options.every((o) => str(o, 1000)),
      c.name + " 选项为空、过长或重复",
    );
    check(!c.questions.length || opts.size >= 2, c.name + " 至少需要两个选项");
    for (const q of c.questions) {
      const label =
        c.name + " / " + (q?.section || "") + " " + (q?.number || "");
      check(
        q && validId(q.id) && !ids.has(q.id),
        label + " 题目 ID 无效或重复",
      );
      ids.add(q.id);
      check(
        q.type === "pool-fill" &&
          str(q.sentence, 6000) &&
          /_{3,}/.test(q.sentence),
        label + " 填空题干需包含 ___",
      );
      check(opts.has(q.answer), label + " 正确答案不在章节词汇池");
      check(
        str(q.number, 80) &&
          [q.section, q.translation, q.explanation].every(
            (s) => typeof s === "string" && s.length <= 6000,
          ),
        label + " 原号、分类、翻译或解析无效",
      );
      const key = q.sentence.trim().replace(/\s+/g, " ").toLowerCase();
      check(!stems.has(key), label + " 章节内题干重复");
      stems.add(key);
      count++;
    }
  }
  check(count <= 10000, "单库最多 10000 题");
  return count;
}
