import { $, esc, api, notify } from "../public/common.js";
import { decode } from "./import.js";
import { readSheet as readXlsx } from "read-excel-file/browser";
let banks = [],
  bank,
  chapterId,
  page = 0,
  search = "",
  pending,
  edit,
  importVersion = 0,
  busy = false,
  loading = true,
  generation = 0;
function invalidate() {
  importVersion++;
  pending = null;
  edit = null;
  $("confirmImport").disabled = true;
  document.querySelectorAll("dialog[open]").forEach((d) => d.close());
}
function identity() {
  return { id: bank?.id, rev: bank?.rev, generation };
}
function matches(ctx) {
  return (
    !loading &&
    ctx.generation === generation &&
    ctx.id === bank?.id &&
    ctx.rev === bank?.rev
  );
}
const admin = (path, data) => api("/api/admin/" + path, data),
  ch = () => bank?.chapters.find((c) => c.id === chapterId);
const button = (cmd, label) => `<button data-cmd="${cmd}">${label}</button>`;
async function refresh(id) {
  const seq = ++generation;
  loading = true;
  invalidate();
  bank = null;
  const oldSelector = $("banks");
  $("content").replaceChildren();
  if (oldSelector) $("content").append(oldSelector);
  const msg = document.createElement("p");
  msg.setAttribute("role", "status");
  msg.textContent = "正在读取题库…";
  $("content").append(msg);
  try {
    const list = await admin("banks");
    if (seq !== generation) return;
    const chosen = list.find((b) => b.id === id) || list[0];
    const next = chosen ? await admin("banks/" + chosen.id) : null;
    if (seq !== generation) return;
    banks = list;
    bank = next;
    chapterId =
      bank?.chapters.find((c) => c.id === chapterId)?.id ||
      bank?.chapters[0]?.id;
    loading = false;
    render();
  } catch (e) {
    if (seq !== generation) return;
    msg.textContent = "读取失败。";
    const retry = document.createElement("button");
    retry.textContent = "重新载入";
    retry.onclick = () => refresh(id).catch((e) => notify(e.message));
    msg.append(retry);
    throw e;
  }
}
async function save(draft, id = bank?.id, rev = bank?.rev, operation) {
  const seq = generation;
  let r;
  try {
    r = await admin("save", { id, rev, bank: draft, operation });
  } catch (e) {
    if (e.status === 409 && generation === seq) {
      await refresh(id);
      notify("草稿已更新，请重新编辑或重新预览");
    }
    throw e;
  }
  if (generation !== seq) return;
  try {
    await refresh(r.id);
    notify("草稿已保存");
  } catch {
    notify("已保存，列表未刷新，请点击重新载入");
  }
}
function render() {
  if (!bank) {
    $("content").textContent = "暂无题库，可以创建或导入。";
    return;
  }
  const current = banks.find((b) => b.id === bank.id),
    status = current.archived
      ? "已归档"
      : current.published == null
        ? "草稿"
        : current.published === current.rev
          ? "已发布"
          : "有待发布的修改";
  $("content").innerHTML =
    `<section><div class="toolbar"><select id="banks" aria-label="管理题库">${banks.map((b) => `<option value="${b.id}" ${b.id === bank.id ? "selected" : ""}>${esc(b.name)} · ${esc(b.id)}</option>`).join("")}</select><span class="status">${status} · ${current.count} 题</span></div><div class="toolbar">${button("rename", "重命名")}${button("export", "导出 JSON")}<button class="primary" data-cmd="publish">发布草稿</button>${current.published ? button("unpublish", "撤下发布") : ""}${button("archive", "归档题库")}</div></section><section><div class="toolbar"><h2>章节与题目</h2>${button("newChapter", "新增章节")}</div>${bank.chapters.length ? `<div class="toolbar"><select id="chapters" aria-label="管理章节">${bank.chapters.map((c) => `<option value="${esc(c.id)}" ${c.id === chapterId ? "selected" : ""}>${esc(c.name)}（${c.questions.length}）</option>`).join("")}</select>${button("editChapter", "编辑章节及词汇池")}${button("delChapter", "删除章节")}</div><div class="toolbar"><input id="search" aria-label="搜索题干或答案" placeholder="搜索本章题干或答案" value="${esc(search)}">${button("newQ", "新增题目")}${button("deleteSelected", "删除所选")}</div><div id="table"></div>` : ""}</section>`;
  if (current.archived) {
    const section = $("content").querySelector("section");
    section.querySelector(".toolbar:last-child").innerHTML =
      button("restore", "恢复题库") +
      button("export", "导出 JSON") +
      button("delete", "永久删除");
    section.nextElementSibling.remove();
  } else table();
}
function table() {
  if (!$("table")) return;
  const rows = ch().questions.filter((q) =>
    (q.sentence + " " + q.answer).toLowerCase().includes(search.toLowerCase()),
  );
  page = Math.max(0, Math.min(page, Math.ceil(rows.length / 40) - 1));
  $("table").innerHTML =
    `<table><thead><tr><th><input type="checkbox" id="all" aria-label="选中本页"></th><th>原号</th><th>题干及答案</th><th>操作</th></tr></thead><tbody>${rows
      .slice(page * 40, page * 40 + 40)
      .map(
        (q) =>
          `<tr><td><input type="checkbox" class="rowCheck" value="${esc(q.id)}" aria-label="选择原题 ${esc(q.number)}"></td><td>${esc(q.section)} ${esc(q.number)}</td><td>${esc(q.sentence)}<small>${esc(q.answer)}</small></td><td><button data-edit="${esc(q.id)}">编辑</button></td></tr>`,
      )
      .join(
        "",
      )}</tbody></table><div class="toolbar"><small>共 ${rows.length} 题 · 第 ${page + 1} / ${Math.max(1, Math.ceil(rows.length / 40))} 页</small>${button("prev", "上一页")}${button("next", "下一页")}</div>`;
}
function input(key, label, value = "", area = false) {
  return `<label>${label}${area ? `<textarea name="${key}" rows="3">${esc(value)}</textarea>` : `<input name="${key}" value="${esc(value)}">`}</label>`;
}
function form(title, fields, fn) {
  const ctx = identity();
  edit = (v) => {
    if (!matches(ctx)) throw Error("题库已切换，请重新打开编辑框");
    return fn(v);
  };
  $("fields").innerHTML = fields;
  $("formTitle").textContent = title;
  $("formError").textContent = "";
  $("editor").showModal();
}
function editQuestion(id) {
  const q = ch().questions.find((q) => q.id === id) || {
    id: crypto.randomUUID(),
    type: "pool-fill",
    number: String(ch().questions.length + 1),
  };
  form(
    id ? "编辑题目" : "新增题目",
    input("number", "原题号", q.number) +
      input("section", "分类", q.section) +
      input("sentence", "题干（填空用 ___）", q.sentence, true) +
      `<label>正确答案<select name="answer">${ch()
        .options.map(
          (o) =>
            `<option ${q.answer === o ? "selected" : ""}>${esc(o)}</option>`,
        )
        .join("")}</select></label>` +
      input("translation", "翻译", q.translation, true) +
      input("explanation", "解析", q.explanation, true),
    async (values) => {
      const copy = structuredClone(bank),
        list = copy.chapters.find((c) => c.id === chapterId).questions,
        obj = { ...q, ...values };
      if (id) list[list.findIndex((q) => q.id === id)] = obj;
      else list.push(obj);
      await save(copy);
    },
  );
}
async function preview() {
  const seq = ++importVersion,
    ctx = identity(),
    target = $("target").value;
  const sourceBank = bank;
  pending = null;
  $("confirmImport").disabled = true;
  $("preview").textContent = "";
  const f = $("file").files[0];
  if (!f) return;
  try {
    if (f.size > 6 * 1024 * 1024) throw Error("源文件上限 6 MiB");
    const ext = f.name.split(".").at(-1).toLowerCase();
    let data = decode(
      ext === "htm" ? "html" : ext,
      ext === "xlsx" ? await readXlsx(f) : await f.text(),
    );
    if (data.name === "导入题库") data.name = f.name.replace(/\.[^.]+$/, "");
    const append = target === "append";
    if (append) {
      if (!sourceBank) throw Error("请先选择题库");
      const copy = structuredClone(sourceBank);
      for (const c of data.chapters) {
        const existing = copy.chapters.find((x) => x.name === c.name);
        const qs = c.questions.map((q) => ({ ...q, id: crypto.randomUUID() }));
        if (existing) {
          existing.options = [...new Set([...existing.options, ...c.options])];
          existing.questions.push(...qs);
        } else
          copy.chapters.push({ ...c, id: crypto.randomUUID(), questions: qs });
      }
      data = copy;
    }
    const { count } = await admin("preview", { bank: data });
    if (seq !== importVersion || !matches(ctx)) return;
    $("preview").innerHTML =
      `<h3>${esc(data.name)}</h3><p>保存后共 ${data.chapters.length} 章、${count} 题</p>` +
      data.chapters
        .map(
          (c) =>
            `<details><summary>${esc(c.name)} · ${c.questions.length} 题</summary>${c.questions
              .slice(0, 3)
              .map((q) => `<p>${esc(q.sentence)}<br>${esc(q.answer)}</p>`)
              .join("")}</details>`,
        )
        .join("");
    pending = { data, append, ctx, target, operation: crypto.randomUUID() };
    $("confirmImport").disabled = false;
  } catch (e) {
    if (seq === importVersion)
      $("preview").textContent = "导入检查失败：" + e.message;
  }
}
async function command(cmd) {
  if (cmd === "close") {
    document.querySelector("dialog[open]")?.close();
    return;
  }
  if (cmd === "new" || cmd === "rename") {
    const isNew = cmd === "new",
      operation = crypto.randomUUID();
    form(
      isNew ? "创建题库" : "重命名题库",
      input("name", "题库名称", isNew ? "" : bank.name),
      (v) =>
        isNew
          ? save({ ...v, chapters: [] }, null, 0, operation)
          : save({ ...bank, ...v }),
    );
    return;
  }
  if (cmd === "import") {
    $("file").value = "";
    $("preview").textContent = "";
    $("confirmImport").disabled = true;
    pending = null;
    $("importer").showModal();
    return;
  }
  if (cmd === "confirmImport" && pending) {
    if (!matches(pending.ctx) || pending.target !== $("target").value)
      throw Error("请重新预览");
    if (pending.append)
      await save(pending.data, pending.ctx.id, pending.ctx.rev);
    else await save(pending.data, null, 0, pending.operation);
    $("importer").close();
    return;
  }
  if (!bank) return;
  if (["publish", "unpublish", "archive", "restore", "delete"].includes(cmd)) {
    if (
      !confirm(
        {
          publish: "将当前草稿发布到前台",
          unpublish: "从前台撤下此题库",
          archive: "归档并从前台隐藏，稍后可以恢复",
          restore: "恢复归档前的发布状态",
          delete: "永久删除归档题库和全部版本",
        }[cmd] +
          "？\n" +
          bank.name +
          " · " +
          bank.id +
          "\n草稿 v" +
          bank.rev +
          " · 发布 " +
          (banks.find((x) => x.id === bank.id)?.published ?? "无"),
      )
    )
      return;
    const ctx = identity();
    const confirmation =
      cmd === "delete"
        ? prompt("再次确认，请输入题库 ID：" + ctx.id)
        : undefined;
    if (cmd === "delete" && confirmation !== ctx.id) return;
    await admin(cmd, { id: ctx.id, rev: ctx.rev, confirmation });
    if (matches(ctx)) await refresh(ctx.id);
    notify("操作已完成");
    return;
  }
  if (cmd === "export") {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(bank, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.download = bank.name + ".json";
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return;
  }
  if (cmd === "newChapter" || cmd === "editChapter") {
    const c =
      cmd === "newChapter"
        ? { id: crypto.randomUUID(), name: "", options: [], questions: [] }
        : ch();
    form(
      "章节与词汇池",
      input("name", "章节名称", c.name) +
        input("options", "共享选项（每行一项）", c.options.join("\n"), true),
      async (v) => {
        const edited = {
          ...c,
          name: v.name,
          options: v.options
            .split(/\r?\n/)
            .map((s) => s.trim())
            .filter(Boolean),
        };
        const cs =
          cmd === "newChapter"
            ? [...bank.chapters, edited]
            : bank.chapters.map((x) => (x.id === c.id ? edited : x));
        chapterId = c.id;
        await save({ ...bank, chapters: cs });
      },
    );
    return;
  }
  if (cmd === "delChapter" && confirm("从草稿删除整章及所属题目？"))
    await save({
      ...bank,
      chapters: bank.chapters.filter((c) => c.id !== chapterId),
    });
  if (cmd === "newQ") {
    if (ch().options.length < 2) throw Error("请先编辑章节，添加至少两个选项");
    editQuestion();
    return;
  }
  if (cmd === "deleteSelected") {
    const ids = new Set(
      [...document.querySelectorAll(".rowCheck:checked")].map((b) => b.value),
    );
    if (!ids.size) throw Error("请先选择题目");
    if (confirm("从草稿删除 " + ids.size + " 道题？"))
      await save({
        ...bank,
        chapters: bank.chapters.map((c) =>
          c.id === chapterId
            ? { ...c, questions: c.questions.filter((q) => !ids.has(q.id)) }
            : c,
        ),
      });
  }
  if (cmd === "prev" || cmd === "next") {
    page += cmd === "prev" ? -1 : 1;
    table();
  }
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b || busy || loading) return;
  try {
    busy = true;
    if (b.dataset.cmd) await command(b.dataset.cmd);
    if (b.dataset.edit) editQuestion(b.dataset.edit);
  } catch (e) {
    notify(e.message);
  } finally {
    busy = false;
  }
});
$("editForm").onsubmit = async (e) => {
  e.preventDefault();
  if (busy || loading || !edit) return;
  try {
    busy = true;
    await edit(Object.fromEntries(new FormData(e.target)));
    $("editor").close();
  } catch (e) {
    $("formError").textContent = e.message;
  } finally {
    busy = false;
  }
};
document.addEventListener("change", async (e) => {
  try {
    if (e.target.id === "banks") await refresh(e.target.value);
    if (e.target.id === "chapters") {
      chapterId = e.target.value;
      page = 0;
      search = "";
      render();
    }
    if (e.target.id === "all")
      document
        .querySelectorAll(".rowCheck")
        .forEach((b) => (b.checked = e.target.checked));
  } catch (e) {
    notify(e.message);
  }
});
document.addEventListener("input", (e) => {
  if (e.target.id === "search") {
    search = e.target.value;
    page = 0;
    table();
  }
});
$("file").onchange = preview;
$("target").onchange = preview;
$("logout").onclick = async () => {
  try {
    await api("/api/logout", {});
    location.replace("/");
  } catch (e) {
    notify(e.message);
  }
};
refresh().catch((e) => notify(e.message));
