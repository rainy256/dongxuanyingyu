import fs from "node:fs";
import { original } from "../src/import.js";
import { validate } from "../src/model.js";
import { saveQueries } from "../src/banks.js";
const bank = original(
  fs.readFileSync(process.argv[2] || "source/original.html", "utf8"),
);
validate(bank, true);
const lit = (v) =>
  typeof v === "number" ? String(v) : "'" + v.replaceAll("'", "''") + "'";
const sql = saveQueries("medical", 0, bank).map(([sql, ...args]) => {
  let i = 0;
  return (
    sql.replace(/\?(\d+)?/g, (_, n) => lit(args[n ? Number(n) - 1 : i++])) + ";"
  );
});
sql.push("UPDATE question_banks SET published=1 WHERE id='medical';");
fs.writeFileSync("migrations/0002_original.sql", sql.join("\n") + "\n");
console.log(
  bank.chapters.map((c) => [c.name, c.questions.length, c.options.length]),
);
