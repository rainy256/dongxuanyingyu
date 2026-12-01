import { freezePaper, openPaper, submitPaper } from "./exam.js";
import { migrateLegacy } from "./legacy.js";
import { $, esc, api, notify, uid } from "./common.js";
import { icon } from "./icons.js";
import { Records, mergeGuest } from "./storage.js";
import { newRound, stats, optionOrder } from "./practice.js";
let user,
  records,
  banks = [],
  bank,
  chapters = new Map(),
  questions = new Map(),
  owners = new Map(),
  nav,
  round,
  register = false,
  switchSeq = 0;
const modes = { ordered: "顺序练习", random: "随机练习", exam: "模拟测试" };
const flag = (kind, id) => kind + ":" + bank.id + ":" + id;
const scope = () =>
  [
    bank.id,
    nav.view === "practice" ? nav.chapter : "all",
    nav.view === "practice" ? nav.mode : nav.view,
  ].join(":");
const runKey = () => "run:" + scope();
let paper, examQuestions, result, resultIndex;
const isExam = () => nav.view === "practice" && nav.mode === "exam";
const activeQuestions = () => (paper ? examQuestions : questions);
const owner = (id) => paper || owners.get(id);
const rawPick = (id) => records.get("pick:" + round.id + ":" + id);
function pick(id) {
  if (result) return paper?.options[result.choices[resultIndex.get(id)]];
  const raw = rawPick(id),
    q = activeQuestions().get(id);
  return !isExam() &&
    q?.previousAnswer?.value === raw &&
    raw != null &&
    (records.get("origin:" + round.id + ":" + id) ?? 1) <=
      q.previousAnswer.throughRevision
    ? q.answer
    : raw;
}
function useResult(saved) {
  result = saved;
  if (!saved) return;
  round.submitted = true;
  round.order = saved.order;
  if (saved.optionSeed !== undefined) round.optionSeed = saved.optionSeed;
  resultIndex = new Map(saved.order.map((id, i) => [id, i]));
}
function setRound() {
  const old = records.get(runKey());
  if (old && old.id !== round.id)
    records.set("history:" + old.id, { scope: runKey(), round: old });
  records.set(runKey(), round);
  if (!records.get("history:" + round.id) || round.submitted)
    records.set("history:" + round.id, { scope: runKey(), round });
}
const saveNav = () => {
  if (JSON.stringify(nav) !== JSON.stringify(records.get("nav:current")))
    records.set("nav:current", nav);
};
const hiddenGrade = () =>
  nav.view === "practice" && nav.mode === "exam" && !round.submitted;
function initRound(reset = false) {
  const pool =
    nav.view === "practice"
      ? chapters.get(nav.chapter)?.questions.map((q) => q.id) || []
      : [...questions.keys()].filter((id) => records.get(flag(nav.view, id)));
  const old = reset ? null : records.get(runKey());
  paper = null;
  result = null;
  if (isExam()) {
    round = old
      ? { ...old }
      : {
          ...newRound(pool, "exam"),
          rev: bank.rev,
          optionSeed: uid(),
        };
    if (
      !round.paper &&
      !round.submitted &&
      round.rev === bank.rev &&
      chapters.has(nav.chapter)
    ) {
      round.paper = freezePaper(records, bank, chapters.get(nav.chapter));
      setRound();
    }
    if (round.paper) {
      paper = openPaper(records, round.paper);
      if (paper) examQuestions = new Map(paper.questions.map((q) => [q.id, q]));
      useResult(records.get("result:" + round.id));
    }
    return;
  }
  if (old) {
    round = { ...old, order: old.order.filter((id) => questions.has(id)) };
    if (nav.view === "practice" && old.rev !== bank.rev) {
      const ids = new Set(pool);
      round.order = round.order.filter((id) => ids.has(id));
      const used = new Set(round.order);
      round.order.push(...pool.filter((id) => !used.has(id)));
      round.rev = bank.rev;
      setRound();
    }
  } else {
    round = {
      ...newRound(pool, nav.view === "practice" ? nav.mode : nav.view),
      optionSeed: uid(),
      rev: bank.rev,
    };
    setRound();
  }
  round.pos = Math.max(0, Math.min(round.pos, round.order.length - 1));
}
const bankCache = new Map();
async function loadBank(id) {
  const seq = ++switchSeq;
  let b = bankCache.get(id);
  if (!b || b.rev !== banks.find((entry) => entry.id === id)?.rev)
    b = await api("/api/banks/" + id);
  if (seq !== switchSeq) return;
  bankCache.delete(id);
  bankCache.set(id, b);
  if (bankCache.size > 2) bankCache.delete(bankCache.keys().next().value);
  bank = b;
  nav = migrateLegacy(records, bank) || nav;
  chapters = new Map(bank.chapters.map((c) => [c.id, c]));
  questions = new Map();
  owners = new Map();
  for (const c of chapters.values())
    for (const q of c.questions) {
      questions.set(q.id, q);
      owners.set(q.id, c);
    }
  nav = {
    ...nav,
    bank: id,
    chapter:
      chapters.has(nav.chapter) ||
      (nav.mode === "exam" &&
        records.get("run:" + [id, nav.chapter, "exam"].join(":")))
        ? nav.chapter
        : bank.chapters[0]?.id,
  };
  saveNav();
  initRound();
  render();
}
function mapMarkup() {
  const start = Math.floor(round.pos / 100) * 100;
  return (
    '<div class="answer-map">' +
    round.order
      .slice(start, start + 100)
      .map((id, j) => {
        const i = j + start,
          v = pick(id),
          mark = records.get(flag("fav", id)),
          state =
            v == null
              ? "未答"
              : hiddenGrade()
                ? "已选"
                : (
                      result
                        ? result.verdicts[resultIndex.get(id)] === 2
                        : v === activeQuestions().get(id).answer
                    )
                  ? "答对"
                  : "答错";
        return `<button class="${v == null ? "" : state === "答错" ? "incorrect" : "done"} ${i === round.pos ? "current" : ""} ${mark ? "marked" : ""}" data-pos="${i}" ${i === round.pos ? 'aria-current="step"' : ""} aria-label="第 ${i + 1} 题，${state}${mark ? "，已收藏" : ""}">${i + 1}</button>`;
      })
      .join("") +
    "</div>" +
    (round.order.length > 100
      ? `<div class="pager"><button data-pos="${Math.max(0, start - 100)}">上一组</button><button data-pos="${Math.min(round.order.length - 1, start + 100)}">下一组</button></div>`
      : "")
  );
}
function render(updateChoice = false) {
  $("bankName").textContent = bank.name;
  $("bankName").hidden = banks.length > 1;
  $("bankSelect").hidden = banks.length < 2;
  $("bankSelect").innerHTML = banks
    .map(
      (b) =>
        `<option value="${esc(b.id)}" ${b.id === bank.id ? "selected" : ""}>${esc(b.name)}</option>`,
    )
    .join("");
  $("units").innerHTML = bank.chapters
    .map(
      (c) =>
        `<button class="unit ${c.id === nav.chapter && nav.view === "practice" ? "active" : ""}" data-chapter="${esc(c.id)}"><span>${esc(c.name)}</span><span class="count">(${c.questions.length})</span></button>`,
    )
    .join("");
  document
    .querySelectorAll("nav button")
    .forEach((b) => b.classList.toggle("active", b.dataset.view === nav.view));
  if (isExam() && (!paper || (round.submitted && !result))) {
    $("rightbar").hidden = true;
    const legacy = round.submitted && !round.paper;
    const knownScore =
      legacy && Number.isFinite(round.score)
        ? " · 原记录得分 " + round.score
        : "";
    $("main").innerHTML =
      '<div class="empty"><h1>' +
      (legacy
        ? "旧版成绩无法完整复原" + knownScore
        : "试卷快照尚未完整，请先同步记录") +
      '</h1><button data-act="restart">开始新一轮</button><button data-act="ordered">顺序练习</button></div>';
    return;
  }
  const { done, correct, pct, accuracy } = result
      ? {
          ...result,
          pct: Math.round((100 * result.done) / result.total),
          accuracy: result.done
            ? Math.round((100 * result.correct) / result.done)
            : 0,
        }
      : stats(round.order, activeQuestions(), pick),
    n = round.order.length,
    q = activeQuestions().get(round.order[round.pos]),
    hide = hiddenGrade();
  $("rightbar").hidden = !n;
  if (!q) {
    $("main").innerHTML =
      `<div class="empty"><h1>${nav.view === "fav" ? "暂无收藏" : nav.view === "wrong" ? "暂无错题" : "暂无题目"}</h1><p>${esc(bank.name)}</p><button data-view="practice">返回题库</button></div>`;
    return;
  }
  const c = owner(q.id),
    options = optionOrder(c.options, round.optionSeed),
    selected = pick(q.id),
    graded = !hide && (selected != null || round.submitted),
    marked = records.get(flag("fav", q.id));
  const map = mapMarkup(),
    summ = `<div class="stats"><div class="stat"><strong>${done} / ${n}</strong><small>已作答</small></div><div class="stat"><strong>${hide ? "—" : correct}</strong><small>答对</small></div><div class="stat"><strong>${hide ? "—" : accuracy + "%"}</strong><small>正确率</small></div></div>`;
  $("rightbar").innerHTML =
    "<h2>答题进度</h2>" +
    summ +
    '<h2 class="answer-head">答题卡</h2>' +
    map +
    `<div class="legend"><span><i class="swatch"></i>未答</span><span><i class="swatch done"></i>${hide ? "已选" : "答对"}</span>${hide ? "" : '<span><i class="swatch bad"></i>答错</span>'}<span><i class="mark-dot"></i>收藏</span></div><button class="subtle" data-act="restart">重新开始</button>`;
  $("mobileMap").innerHTML =
    summ + map + '<button data-act="restart">重新开始</button>';
  const crumb = `<div class="crumb"><span>${esc(bank.name)}　/　<b>${esc(c.name)}</b></span>${
    nav.view === "practice"
      ? `<select class="mode" id="mode" aria-label="练习模式">${Object.entries(
          modes,
        )
          .map(
            ([k, v]) =>
              `<option value="${k}" ${nav.mode === k ? "selected" : ""}>${v}</option>`,
          )
          .join("")}</select>`
      : nav.view === "fav"
        ? "收藏练习"
        : "错题重练"
  }</div>`;
  if (round.summary) {
    $("main").innerHTML =
      crumb +
      `<section class="summary"><h1>${round.submitted ? "测试已交卷" : done === n ? "本轮练习完成" : "本轮练习进度"}</h1><p>已答 ${done} / ${n} 题 · 答对 ${correct} 题 · ${round.submitted ? "得分 " + result.score : "正确率 " + accuracy + "%"}</p><button class="primary" data-act="review">${done < n && !round.submitted ? "继续未答题" : "查看作答"}</button><button data-act="restart">重新开始</button></section>`;
    return;
  }
  const stem = esc(q.sentence).replace(/_{3,}/g, () =>
    graded
      ? '<span class="blank solved">' + esc(q.answer) + "</span>"
      : '<span class="blank" aria-label="填空">&nbsp;</span>',
  );
  const markup =
    crumb +
    `<div class="progress-head"><div class="number"><strong>${String(round.pos + 1).padStart(2, "0")}</strong> / ${n}</div><div class="progress-wrap"><progress value="${done}" max="${n}" aria-label="练习进度"></progress>${pct}%</div></div><div class="question-block"><div class="stem"><small>${esc(q.section)} · 原题 ${esc(q.number)}</small><h1 class="question" tabindex="-1">${stem}</h1></div><button class="plain bookmark ${marked ? "on" : ""}" data-act="mark" aria-pressed="${!!marked}">${icon("bookmark")}${marked ? "已收藏" : "收藏"}</button></div><h2 class="options-title">选项 <span>从下列 ${c.options.length} 项中选择 1 项</span></h2><div class="options ${c.options.some((s) => s.length > 30) ? "long" : ""}">${options.map((o, i) => `<button class="option ${graded && o === q.answer ? "right" : selected === o ? (graded ? "wrong" : "chosen") : ""}" data-opt="${i}" aria-pressed="${selected === o}" aria-disabled="${graded}">${esc(o)}${graded && o === q.answer ? " ✓" : graded && o === selected ? " ×" : ""}</button>`).join("")}</div>${graded ? `<div class="feedback ${q.answer === selected ? "" : "bad"}" role="status"><strong>${selected == null ? "未作答" : q.answer === selected ? "回答正确" : "回答错误"} · 正确答案：${esc(q.answer)}</strong><p>${esc(q.translation)}</p><p>${esc(q.explanation)}</p></div>` : ""}<div class="bottom"><button data-act="prev" ${!round.pos ? "disabled" : ""}>${icon("left")} 上一题</button><button class="plain small-only" id="showMap" data-act="map">答题卡</button><button class="primary" data-act="next">${round.pos < n - 1 ? "下一题" : hide ? "交卷" : "查看结果"} ${icon("right")}</button></div>`;
  if (!updateChoice) {
    $("main").innerHTML = markup;
    return;
  }
  const next = document.createElement("template");
  next.innerHTML = markup;
  for (const name of [".progress-head", ".stem"])
    document.querySelector(name).replaceWith(next.content.querySelector(name));
  const feedback = next.content.querySelector(".feedback");
  if (feedback) {
    const prior = $("main").querySelector(".feedback");
    if (prior) prior.replaceWith(feedback);
    else $("main").querySelector(".bottom").before(feedback);
  }
  const buttons = $("main").querySelectorAll("[data-opt]");
  next.content.querySelectorAll("[data-opt]").forEach((fresh, i) => {
    buttons[i].className = fresh.className;
    for (const attr of ["aria-pressed", "aria-disabled"])
      buttons[i].setAttribute(attr, fresh.getAttribute(attr));
    if (buttons[i].textContent !== fresh.textContent)
      buttons[i].textContent = fresh.textContent;
  });
}
function go(pos) {
  round.pos = pos;
  round.summary = false;
  setRound();
  render();
  document.querySelector(".question")?.focus({ preventScroll: true });
  if (innerWidth <= 600) window.scrollTo(0, 0);
}
function visit(view) {
  const prev = nav.view;
  nav.view = view;
  saveNav();
  initRound(view !== "practice" && prev !== view);
  render();
  document.querySelector(".question")?.focus({ preventScroll: true });
}
function act(name) {
  const id = round.order[round.pos];
  if (name === "ordered") {
    nav.mode = "ordered";
    return visit("practice");
  }
  if (name === "map") return $("mapDialog").showModal();
  if (name === "mark")
    records.set(flag("fav", id), !records.get(flag("fav", id)));
  if (name === "prev") return go(Math.max(0, round.pos - 1));
  if (name === "restart") {
    if (!confirm("重新开始本轮练习？错题和收藏会保留。")) return;
    $("mapDialog").close();
    initRound(true);
  }
  if (name === "review") {
    let pos = round.submitted
      ? -1
      : round.order.findIndex((id) => pick(id) == null);
    return go(Math.max(0, pos));
  }
  if (name === "next") {
    if (round.pos + 1 < round.order.length) return go(round.pos + 1);
    if (hiddenGrade()) {
      if (!confirm("确认交卷？未答题将计为零分。")) return;
      const key = "result:" + round.id;
      const saved = records.get(key) || submitPaper(round, paper, rawPick);
      if (!records.get(key)) records.set(key, saved);
      useResult(saved);
      for (const id of round.order)
        if (result.verdicts[resultIndex.get(id)] !== 2)
          records.set(flag("wrong", id), true);
    }
    round.summary = true;
    setRound();
    window.scrollTo(0, 0);
  }
  render();
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b || b.disabled || b.getAttribute("aria-disabled") === "true" || !bank)
    return;
  if (b.dataset.view) return visit(b.dataset.view);
  if (b.dataset.chapter) {
    nav.chapter = b.dataset.chapter;
    return visit("practice");
  }
  if (b.dataset.pos !== undefined) {
    $("mapDialog").close();
    return go(Number(b.dataset.pos));
  }
  if (b.dataset.act) return act(b.dataset.act);
  if (b.dataset.opt !== undefined) {
    const id = round.order[round.pos],
      q = activeQuestions().get(id),
      choice = optionOrder(owner(id).options, round.optionSeed)[
        Number(b.dataset.opt)
      ];
    if (activeQuestions().get(id)?.previousAnswer)
      records.set("origin:" + round.id + ":" + id, bank.rev);
    records.set("pick:" + round.id + ":" + id, choice);
    if (!hiddenGrade() && choice !== q.answer)
      records.set(flag("wrong", id), true);
    if (nav.view === "wrong" && choice === q.answer)
      records.set(flag("wrong", id), false);
    render(true);
  }
});
document.addEventListener("change", (e) => {
  if (e.target.id === "mode") {
    nav.mode = e.target.value;
    saveNav();
    initRound();
    render();
    document.querySelector(".question")?.focus({ preventScroll: true });
  }
  if (e.target.id === "bankSelect")
    loadBank(e.target.value).catch((e) => notify(e.message));
});
function account() {
  register = false;
  $("authError").textContent = "";
  $("accountTitle").textContent = user ? user.username : "登录拾题";
  $("authForm").hidden = !!user;
  $("signedIn").hidden = !user;
  $("manage").hidden = user?.role !== "admin";
  $("syncStatus").textContent = records?.status || "";
  $("authSubmit").textContent = "登录";
  $("switchAuth").textContent = "注册学习账号";
  $("account").showModal();
}
$("login").onclick = account;
$("userIcon").innerHTML = icon("user");
$("switchAuth").onclick = () => {
  register = !register;
  $("authSubmit").textContent = register ? "注册" : "登录";
  $("accountTitle").textContent = register ? "注册学习账号" : "登录拾题";
  $("switchAuth").textContent = register ? "已有账号，登录" : "注册学习账号";
  $("authForm").password.autocomplete = register
    ? "new-password"
    : "current-password";
  $("authError").textContent = register ? "密码至少 12 位。" : "";
};
$("authForm").onsubmit = async (e) => {
  e.preventDefault();
  try {
    $("authSubmit").disabled = true;
    const signed = await api(
      "/api/" + (register ? "register" : "login"),
      Object.fromEntries(new FormData(e.target)),
    );
    localStorage.removeItem("shiti.logout");
    if ($("mergeGuest").checked && !user) {
      const accountRecords = new Records(signed);
      await accountRecords.sync();
      mergeGuest(accountRecords, records);
      await accountRecords.sync().catch(() => {});
      accountRecords.stop();
    }
    location.replace("/");
  } catch (e) {
    $("authError").textContent = e.message;
  } finally {
    $("authSubmit").disabled = false;
  }
};
$("syncNow").onclick = async () => {
  try {
    await records.sync();
    location.reload();
  } catch (e) {
    $("authError").textContent = e.message;
  }
};
async function revokePending() {
  const id = localStorage.getItem("shiti.logout");
  if (!id) return;
  await api("/api/logout", { userId: id });
  if (localStorage.getItem("shiti.logout") === id)
    localStorage.removeItem("shiti.logout");
}
$("logout").onclick = async () => {
  if (!user) return;
  localStorage.setItem("shiti.logout", user.id);
  records.stop();
  user = null;
  records = new Records(null);
  $("loginText").textContent = "登录";
  $("account").close();
  nav = records.get("nav:current") || {
    view: "practice",
    mode: "ordered",
    chapter: "",
  };
  if (banks.length)
    await loadBank(
      banks.find((b) => b.id === nav.bank)?.id || bank?.id || banks[0].id,
    );
  try {
    await revokePending();
    notify("已安全退出");
  } catch {
    notify("此设备已退出，服务端撤销未确认。共用设备请联网后确认。");
  }
};
function syncMessage() {
  $("syncStatus").textContent = records?.status || "";
  $("storageWarning").hidden = !records?.unsaved.size;
}
document.addEventListener("shiti-sync", syncMessage);
$("exportRecords").onclick = () => {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify([...records.rows.values()])], {
      type: "application/json",
    }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "拾题-本机学习记录.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
function remoteProgress() {
  const next = records.get("nav:current"),
    remote = bank && records.get(runKey());
  const changed =
    next &&
    (JSON.stringify(next) !== JSON.stringify(nav) ||
      (remote && (remote.pos !== round?.pos || remote.id !== round?.id)));
  $("resumeRemote").hidden = !changed;
  if (!changed && bank) {
    initRound();
    render();
  }
}
$("resumeRemote").onclick = () => location.reload();
function readArchivedExam(score) {
  const snapshot = openPaper(records, score.paper);
  const list = $("historyList");
  const byId = new Map(snapshot?.questions.map((q) => [q.id, q]) || []);
  function show(pos) {
    const q = byId.get(score.order[pos]);
    list.replaceChildren();
    const summary = document.createElement("p");
    summary.textContent =
      "得分 " +
      score.score +
      " · 答对 " +
      score.correct +
      " / " +
      score.total +
      " · 未答 " +
      score.unanswered +
      " · " +
      new Date(score.submittedAt).toLocaleString();
    list.append(summary);
    if (!q) return;
    const selected = snapshot.options[score.choices[pos]];
    const details = [
      pos + 1 + " / " + score.total + " · " + q.section + " " + q.number,
      q.sentence,
      "当时选择：" + (selected ?? "未作答"),
      "正确答案：" + q.answer,
      q.translation,
      q.explanation,
    ];
    for (const value of details.filter(Boolean)) {
      const p = document.createElement("p");
      p.textContent = value;
      list.append(p);
    }
    for (const [label, index] of [
      ["上一题", pos - 1],
      ["下一题", pos + 1],
    ]) {
      const button = document.createElement("button");
      button.textContent = label;
      button.disabled = index < 0 || index >= score.total;
      button.onclick = () => show(index);
      list.append(button);
    }
  }
  show(0);
}
$("history").onclick = () => {
  const rounds = new Map();
  for (const row of records.rows.values()) {
    if (row.key.startsWith("history:")) rounds.set(row.value.round.id, row);
  }
  for (const row of records.rows.values()) {
    if (row.key.startsWith("run:"))
      rounds.set(row.value.id, {
        stamp: row.stamp,
        value: { scope: row.key, round: row.value },
      });
    if (
      row.key.startsWith("result:") &&
      !rounds.has(row.value.id) &&
      typeof row.value.paper === "string"
    ) {
      const [, id, , chapter] = row.value.paper.split(":");
      rounds.set(row.value.id, {
        stamp: row.stamp,
        value: {
          scope: ["run", id, chapter, "exam"].join(":"),
          round: { ...row.value, submitted: true, summary: true, pos: 0 },
        },
      });
    }
  }
  const entries = [...rounds.values()].sort((a, b) =>
    b.stamp.localeCompare(a.stamp),
  );
  $("historyList").replaceChildren();
  for (const row of entries) {
    const { scope, round: entry } = row.value;
    const [, bankId, chapter, mode] = scope.split(":");
    const b = banks.find((b) => b.id === bankId),
      score = records.get("result:" + entry.id);
    const btn = document.createElement("button");
    btn.textContent = [
      b?.name || bankId,
      bankId === bank?.id ? chapters.get(chapter)?.name || chapter : chapter,
      modes[mode] || { fav: "收藏", wrong: "错题" }[mode],
      new Date(Number(row.stamp.slice(0, 13))).toLocaleString(),
      score ? score.score + " 分" : entry.order.length + " 题",
    ].join(" · ");
    btn.disabled = !b && !score;
    btn.onclick = async () => {
      if (!b && score) return readArchivedExam(score);
      const active = records.get(scope);
      if (active && active.id !== entry.id)
        records.set("history:" + active.id, { scope, round: active });
      if (active?.id !== entry.id) records.set(scope, entry);
      nav = {
        bank: bankId,
        chapter,
        mode: modes[mode] ? mode : "ordered",
        view: modes[mode] ? "practice" : mode,
      };
      $("historyDialog").close();
      await loadBank(bankId);
    };
    $("historyList").append(btn);
  }
  if (!entries.length) $("historyList").textContent = "暂无学习记录";
  $("historyDialog").showModal();
};
async function init() {
  [banks, { user }] = await Promise.all([
    api("/api/banks"),
    api("/api/session"),
  ]);
  if (localStorage.getItem("shiti.logout") === user?.id) {
    user = null;
    revokePending().catch(() => notify("此设备已退出，服务端撤销未确认"));
  }
  records = new Records(user);
  const cached = records.rows.size > 0;
  if (user) {
    $("loginText").textContent = "账户";
    try {
      if (!cached) await records.sync();
    } catch {
      notify(records.status);
    }
  }
  nav = records.get("nav:current") || {
    chapter: "",
    view: "practice",
    mode: "ordered",
  };
  if (banks.length)
    await loadBank(banks.find((b) => b.id === nav.bank)?.id || banks[0].id);
  else $("main").textContent = "暂无已发布题库。";
  if (user && cached)
    records
      .sync()
      .then(remoteProgress)
      .catch(() => notify(records.status));
  $("history").disabled = false;
  syncMessage();
  if (new URLSearchParams(location.search).has("login")) account();
}
init().catch((e) => {
  $("main").textContent = "题库加载失败：" + e.message;
});
window.addEventListener("online", () => {
  revokePending().catch(() => {});
  records
    ?.sync()
    .then(remoteProgress)
    .catch((e) => notify(e.message));
});
document.addEventListener("visibilitychange", async () => {
  if (!records || document.hidden) return;
  try {
    if (user) await records.sync();
    const fresh = await api("/api/banks");
    const prev = bank?.rev;
    banks = fresh;
    if (!banks.length) {
      if (bank) location.reload();
      return;
    }
    const b = banks.find((b) => b.id === bank?.id) || banks[0];
    if (b.id !== bank?.id || b.rev !== prev) await loadBank(b.id);
    else if (user) remoteProgress();
  } catch (e) {
    notify(e.message);
  }
});
