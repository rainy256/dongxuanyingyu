import { parseExpressionAt } from "acorn";
import { parse } from "csv-parse/browser/esm/sync";
import { check, validate } from "./model.js";
function literal(n, depth = 0) {
  check(depth < 14, "数据嵌套过深");
  if (n.type === "Literal" && ["number", "string"].includes(typeof n.value))
    return n.value;
  if (n.type === "ArrayExpression")
    return n.elements.map((e) => literal(e, depth + 1));
  check(n.type === "ObjectExpression", "RAW_DATA 只接受数据字面量");
  const obj = Object.create(null);
  for (const p of n.properties) {
    check(
      p.type === "Property" &&
        p.kind === "init" &&
        !p.computed &&
        !p.method &&
        !p.shorthand,
      "无效的数据属性",
    );
    const key = p.key.name ?? p.key.value;
    check(
      !Object.hasOwn(obj, key) &&
        !["constructor", "prototype", "__proto__"].includes(key),
      "重复或无效的键",
    );
    obj[key] = literal(p.value, depth + 1);
  }
  return obj;
}
export function original(html) {
  const match = /\bconst\s+RAW_DATA\s*=\s*/.exec(html);
  check(match, "找不到 RAW_DATA");
  const node = parseExpressionAt(html, match.index + match[0].length, {
    ecmaVersion: 2022,
  });
  check(/^\s*;/.test(html.slice(node.end)), "RAW_DATA 必须是单独的字面量");
  return {
    name: "医学英语题库",
    chapters: Object.entries(literal(node)).map(([unit, c]) => {
      check(
        c &&
          Object.keys(c).every((k) =>
            ["label", "textA", "textB"].includes(k),
          ) &&
          Array.isArray(c.textA) &&
          (!("textB" in c) || Array.isArray(c.textB)),
        "Text A/B 格式错误",
      );
      check(
        [...c.textA, ...(c.textB || [])].every((q) =>
          Number.isSafeInteger(q?.id),
        ),
        "原始题号缺失或无效",
      );
      const questions = ["A", "B"].flatMap((section) =>
        (c["text" + section] || []).map((q) => ({
          id: "u" + unit + "-" + section + q.id,
          type: "pool-fill",
          number: String(q.id),
          section: "Text " + section,
          sentence: q.sentence,
          answer: q.correct,
          translation: q.translation,
          explanation: "",
        })),
      );
      return {
        id: "u" + unit,
        name: c.label,
        options: [...new Set(questions.map((q) => q.answer))],
        questions,
      };
    }),
  };
}
export function fromRows(rows) {
  check(rows.length >= 2, "表格缺少数据");
  const [headers, ...lines] = rows;
  for (const k of ["chapter", "number", "sentence", "answer", "options"])
    check(headers.includes(k), "缺少列 " + k);
  check(new Set(headers).size === headers.length, "表头重复");
  const chapters = new Map();
  for (const [i, line] of lines.entries()) {
    if (line.every((x) => x == null || x === "")) continue;
    const q = Object.fromEntries(
      headers.map((h, j) => [h, String(line[j] ?? "")]),
    );
    check(q.chapter.trim(), "第 " + (i + 2) + " 行缺少章节");
    let c = chapters.get(q.chapter);
    if (!c) {
      c = {
        id: crypto.randomUUID(),
        name: q.chapter,
        options: [],
        questions: [],
      };
      chapters.set(q.chapter, c);
    }
    if (q.options) {
      let opts = JSON.parse(q.options);
      check(
        Array.isArray(opts) &&
          (!c.options.length ||
            JSON.stringify(opts) === JSON.stringify(c.options)),
        q.chapter + " 的共享选项池不一致",
      );
      c.options = opts;
    }
    c.questions.push({
      id: crypto.randomUUID(),
      type: "pool-fill",
      number: q.number,
      section: q.section || "",
      sentence: q.sentence,
      answer: q.answer,
      translation: q.translation || "",
      explanation: q.explanation || "",
    });
  }
  return { name: "导入题库", chapters: [...chapters.values()] };
}
export function decode(format, input) {
  let b;
  if (format === "html") b = original(input);
  else if (format === "csv")
    b = fromRows(parse(input, { bom: true, skip_empty_lines: true }));
  else if (format === "xlsx") b = fromRows(input);
  else if (format === "json") {
    b = JSON.parse(input);
    if (Array.isArray(b)) b = { name: "导入题库", chapters: b };
    else if (b && Array.isArray(b.questions))
      b = { name: b.name, chapters: [b] };
    check(b && Array.isArray(b.chapters), "需要 chapters 数组");
    b.chapters = b.chapters.map((c, i) => ({
      ...c,
      id: c.id ?? crypto.randomUUID(),
      questions: c.questions.map((q, j) => ({
        ...q,
        type: q.type ?? "pool-fill",
        id:
          q.type || typeof q.id === "string"
            ? (q.id ?? crypto.randomUUID())
            : "import-" + i + "-" + (q.id ?? j),
        number: q.number ?? String(q.id ?? j + 1),
        section: q.section ?? "",
        translation: q.translation ?? "",
        explanation: q.explanation ?? "",
      })),
    }));
  } else check(false, "不支持的文件类型");
  validate(b);
  return b;
}
