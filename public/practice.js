import { uid } from "./common.js";
export function shuffled(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
export function newRound(ids, mode) {
  return {
    id: uid(),
    order: ["random", "exam"].includes(mode) ? shuffled(ids) : [...ids],
    pos: 0,
    submitted: false,
    summary: false,
  };
}
export function stats(order, questions, pick) {
  let done = 0,
    correct = 0;
  for (const id of order) {
    const v = pick(id);
    if (v != null) {
      done++;
      if (v === questions.get(id)?.answer) correct++;
    }
  }
  return {
    done,
    correct,
    pct: order.length ? Math.round((100 * done) / order.length) : 0,
    accuracy: done ? Math.round((100 * correct) / done) : 0,
  };
}

// A persisted per-round seed lets every device reconstruct the same Fisher-Yates permutation.
export function optionOrder(options, seed) {
  if (!seed) return options;
  let state = 2166136261;
  for (const c of seed) state = Math.imul(state ^ c.charCodeAt(0), 16777619);
  const copy = [...options];
  for (let i = copy.length - 1; i > 0; i--) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    const j = Math.floor(((state >>> 0) / 4294967296) * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
