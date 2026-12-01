import { newRound } from "./practice.js";
// The previous site stored chapter IDs and Text A/B numbers in one browser key.
export function migrateLegacy(records, bank) {
  if (records.user || bank.id !== "medical" || records.get("nav:migrated"))
    return null;
  let old;
  try {
    old = JSON.parse(localStorage.getItem("shiti-v2"));
  } catch {
    return null;
  }
  if (!old || typeof old !== "object") return null;
  const mode = old.mode === "ordered" ? "ordered" : "random";
  for (const c of bank.chapters) {
    const ids = c.questions.map((q) => q.id),
      allowed = new Set(ids);
    const prev = (Array.isArray(old.orders?.[c.id]) ? old.orders[c.id] : [])
      .map((id) => c.id + "-" + id)
      .filter((id) => allowed.has(id));
    const r = newRound(ids, mode);
    if (prev.length) r.order = [...new Set([...prev, ...ids])];
    r.rev = bank.rev;
    r.pos = Math.max(
      0,
      Math.min(Number(old.positions?.[c.id]) || 0, ids.length - 1),
    );
    for (const id of ids) {
      const k = c.id + "::" + id.slice(c.id.length + 1),
        answer = old.answers?.[k]?.selected;
      if (
        c.options.includes(answer) ||
        (answer &&
          c.questions.find((q) => q.id === id)?.previousAnswer?.value ===
            answer)
      )
        records.set("pick:" + r.id + ":" + id, answer);
      if (old.marks?.[k]) records.set("fav:medical:" + id, true);
      if (old.wrong?.[k]) records.set("wrong:medical:" + id, true);
    }
    records.set("run:medical:" + c.id + ":" + mode, r);
  }
  records.set("nav:migrated", true);
  return { bank: bank.id, chapter: old.active, mode, view: "practice" };
}
