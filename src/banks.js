import { validate, check } from "./model.js";
export const conflict = () =>
  Object.assign(new Error("题库已在其他窗口更新，请重新载入后再编辑。"), {
    status: 409,
  });
export function saveQueries(id, base, bank) {
  validate(bank);
  const rev = base + 1,
    batch = [];
  if (!base) batch.push(["INSERT INTO question_banks(id) VALUES(?)", id]);
  batch.push([
    "INSERT INTO editions(bank,rev,name) VALUES(?,?,?)",
    id,
    rev,
    bank.name,
  ]);
  const chapters = bank.chapters.map(({ id, name, options }, pos) => ({
    id,
    name,
    options,
    pos,
  }));
  const questions = bank.chapters.flatMap((c) =>
    c.questions.map((q, pos) => ({ id: q.id, chapter: c.id, pos, data: q })),
  );
  function insert(rows, sql) {
    let group = [],
      size = 0;
    function flush() {
      if (group.length) batch.push([sql, id, rev, JSON.stringify(group)]);
      group = [];
      size = 0;
    }
    for (const row of rows) {
      const len = JSON.stringify(row).length;
      if (size + len > 70000) flush();
      group.push(row);
      size += len;
    }
    flush();
  }
  insert(
    chapters,
    "INSERT INTO chapters SELECT ?1,?2,value->>'id',value->>'name',value->>'pos',value->'options' FROM json_each(?3)",
  );
  insert(
    questions,
    "INSERT INTO questions SELECT ?1,?2,value->>'chapter',value->>'id',value->>'pos',value->'data' FROM json_each(?3)",
  );
  batch.push(
    [
      "UPDATE question_banks SET draft=?,updated_at=unixepoch() WHERE id=?",
      rev,
      id,
    ],
    [
      "DELETE FROM editions WHERE bank=? AND released=0 AND rev<>? AND rev<>coalesce((SELECT published FROM question_banks WHERE id=?),0)",
      id,
      rev,
      id,
    ],
  );
  return batch;
}
export async function save(db, id, base, bank, op = false) {
  check(Number.isSafeInteger(base) && base >= 0, "版本无效");
  const queries = saveQueries(id, base, bank);
  const fingerprint = op
    ? JSON.stringify(
        Array.from(
          new Uint8Array(
            await crypto.subtle.digest(
              "SHA-256",
              new TextEncoder().encode(JSON.stringify(bank)),
            ),
          ),
        ),
      )
    : null;
  if (op)
    queries.push([
      "UPDATE question_banks SET create_digest=? WHERE id=?",
      fingerprint,
      id,
    ]);
  try {
    await db.batch(
      queries.map(([sql, ...args]) => db.prepare(sql).bind(...args)),
    );
  } catch (e) {
    if (
      op &&
      (
        await db
          .prepare("SELECT create_digest FROM question_banks WHERE id=?")
          .bind(id)
          .first()
      )?.create_digest === fingerprint
    )
      return { id, rev: 1 };
    if (/revision conflict|UNIQUE constraint/.test(e.message)) throw conflict();
    throw e;
  }
  return { id, rev: base + 1 };
}
export async function listBanks(db, admin) {
  const field = admin ? "draft" : "published";
  return (
    await db
      .prepare(
        `SELECT b.id,e.name,b.${field} AS rev,${admin ? "b.published,b.archived," : ""}e.question_count AS count FROM question_banks b JOIN editions e ON e.bank=b.id AND e.rev=b.${field} ${admin ? "" : "WHERE b.archived=0"} ORDER BY b.created_at,b.id`,
      )
      .all()
  ).results;
}
export async function readBank(db, id, admin) {
  const version =
    "(SELECT " +
    (admin ? "draft" : "published") +
    " FROM question_banks WHERE id=?1" +
    (admin ? "" : " AND archived=0") +
    ")";
  const [meta, chapters, questions] = await db.batch(
    [
      "SELECT name,rev FROM editions",
      "SELECT id,name,options FROM chapters",
      "SELECT chapter,data FROM questions",
    ].map((s, i) =>
      db
        .prepare(
          s +
            " WHERE bank=?1 AND rev=" +
            version +
            ["", " ORDER BY pos", " ORDER BY chapter,pos"][i],
        )
        .bind(id),
    ),
  );
  if (!meta.results.length)
    throw Object.assign(new Error("找不到题库"), { status: 404 });
  const groups = new Map(
    chapters.results.map((c) => [
      c.id,
      { ...c, options: JSON.parse(c.options), questions: [] },
    ]),
  );
  for (const row of questions.results)
    groups.get(row.chapter).questions.push(JSON.parse(row.data));
  return { id, ...meta.results[0], chapters: [...groups.values()] };
}
export async function changeStatus(db, id, rev, action, actor, confirmation) {
  if (action === "publish") {
    const b = await readBank(db, id, true);
    if (b.rev !== rev) throw conflict();
    validate(b, true);
  }
  const log = (status) =>
    db
      .prepare(
        "INSERT INTO admin_events(actor,target,action,result) VALUES(?,?,?,?)",
      )
      .bind(actor, id, action, status);
  if (action === "delete" && confirmation !== id) {
    await log("unconfirmed").run();
    throw conflict();
  }
  const edits = {
    publish: "UPDATE question_banks SET published=draft,updated_at=unixepoch()",
    unpublish:
      "UPDATE question_banks SET published=NULL,updated_at=unixepoch()",
    archive: "UPDATE question_banks SET archived=1,updated_at=unixepoch()",
    restore: "UPDATE question_banks SET archived=0,updated_at=unixepoch()",
    delete: "DELETE FROM question_banks",
  };
  const archived = Number(action === "restore" || action === "delete");
  const statements = [
    db
      .prepare(edits[action] + " WHERE id=? AND draft=? AND archived=?")
      .bind(id, rev, archived),
    db
      .prepare(
        "INSERT INTO admin_events(actor,target,action,result) VALUES(?,?,?,CASE changes() WHEN 0 THEN 'conflict' ELSE 'ok' END)",
      )
      .bind(actor, id, action),
  ];
  const [changed] = await db.batch(statements);
  if (!changed.meta.changes) throw conflict();
  return { ok: true };
}
