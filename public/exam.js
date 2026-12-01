// Paper parts are shared across attempts at the same published chapter revision.
function prefix(bank, rev, chapter) {
  return ["paper", bank, rev, chapter].join(":");
}
export function freezePaper(records, bank, chapter) {
  const key = prefix(bank.id, bank.rev, chapter.id);
  if (!records.get(key)) {
    const parts = (label, rows, size) => {
      let n = 0;
      for (let i = 0; i < rows.length; i += size)
        records.set(key + ":" + label + n++, rows.slice(i, i + size));
      return n;
    };
    const qs = parts("q", chapter.questions, 10),
      opts = parts("o", chapter.options, 100);
    records.set(key, { name: chapter.name, qs, opts });
  }
  return key;
}
export function openPaper(records, key) {
  const meta = records.get(key);
  if (!meta) return null;
  function read(label, n) {
    const rows = [];
    for (let i = 0; i < n; i++) {
      const part = records.get(key + ":" + label + i);
      if (!Array.isArray(part)) return null;
      rows.push(...part);
    }
    return rows;
  }
  const questions = read("q", meta.qs),
    options = read("o", meta.opts);
  return questions && options ? { name: meta.name, questions, options } : null;
}
export function submitPaper(round, chapter, pick) {
  const byId = new Map(chapter.questions.map((q) => [q.id, q]));
  const index = new Map(chapter.options.map((v, i) => [v, i]));
  let done = 0,
    correct = 0;
  const choices = [],
    verdicts = [];
  for (const id of round.order) {
    const v = pick(id);
    const chosen = index.get(v) ?? -1;
    choices.push(chosen);
    if (chosen >= 0) done++;
    const verdict = chosen < 0 ? 0 : v === byId.get(id).answer ? 2 : 1;
    verdicts.push(verdict);
    if (verdict === 2) correct++;
  }
  const total = round.order.length;
  return {
    id: round.id,
    paper: round.paper,
    optionSeed: round.optionSeed ?? null,
    rev: round.rev,
    order: [...round.order],
    choices,
    verdicts,
    done,
    correct,
    total,
    unanswered: total - done,
    score: total ? Math.round((100 * correct) / total) : 0,
    submittedAt: new Date().toISOString(),
  };
}
