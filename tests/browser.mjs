import { frozenPaper, switchGuard } from "./revisions.mjs";
import { chromium, webkit, devices } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { spawn, execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
const root = process.cwd(),
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "shiti-e2e-")),
  base = "http://localhost:" + (process.env.TEST_PORT || 45193),
  secret = crypto.randomUUID(),
  pass = crypto.randomUUID(),
  adminName = "owner",
  student = "learner";

const cf = path.join(root, "node_modules/.bin/cf");
let server, chrome, safari;
const errors = [],
  pics = path.join(root, "docs/screenshots");
try {
  for (const n of [
    "src",
    "public",
    "migrations",
    "package.json",
    "cloudflare.config.ts",
    "wrangler.config.ts",
  ])
    await fs.cp(n, path.join(dir, n), { recursive: true });
  await fs.symlink(
    path.join(root, "node_modules"),
    path.join(dir, "node_modules"),
    "dir",
  );
  await fs.writeFile(path.join(dir, ".dev.vars"), "ADMIN_SETUP_KEY=" + secret);
  const env = {
    ...process.env,
    SHITI_D1_ID: "",
    XDG_CONFIG_HOME: dir + "/config",
    WRANGLER_SEND_METRICS: "false",
  };
  execFileSync(
    cf,
    [
      "d1",
      "migrations",
      "apply",
      "00000000-0000-4000-8000-000000000001",
      "--local",
    ],
    { cwd: dir, env, stdio: "pipe" },
  );
  async function startServer() {
    server = spawn(
      cf,
      ["dev", "--ip", "127.0.0.1", "--port", new URL(base).port],
      {
        cwd: dir,
        env,
        detached: process.platform !== "win32",
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let log = "";
    server.stdout.on("data", (b) => (log = (log + b).slice(-5000)));
    server.stderr.on("data", (b) => (log = (log + b).slice(-5000)));
    for (let i = 0; i < 120; i++) {
      try {
        if ((await fetch(base + "/api/banks")).ok) break;
      } catch {}
      if (i === 119) throw Error("测试服务未启动 " + log);
      await delay(250);
    }
  }
  await startServer();
  chrome = await chromium.launch(
    process.env.CHROMIUM_PATH
      ? { executablePath: process.env.CHROMIUM_PATH }
      : {},
  );
  await fs.mkdir(pics, { recursive: true });
  const context = await chrome.newContext({
    baseURL: base,
    viewport: { width: 1440, height: 1000 },
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => {
    console.error("页面错误", e.message);
    errors.push(e.message);
  });
  const api = (ctx, p, d, extra = {}) =>
    ctx.request.fetch(base + p, {
      method: d ? "POST" : "GET",
      data: d,
      headers: { Origin: base, ...extra },
    });
  const banks = await (await api(context, "/api/banks")).json();
  assert.equal(banks[0].count, 122);
  for (const path of ["/admin", "/admin/app.js", "/api/admin/banks"])
    assert.equal((await api(context, path)).status(), 403);
  await page.goto("/");
  await page.locator(".option").first().waitFor();
  assert.equal(await page.locator(".option").count(), 25);
  await page.screenshot({ path: pics + "/desktop.png" });
  await page.locator("#mode").selectOption("random");
  await page.locator('[data-act="mark"]').click();
  const stem = await page.locator(".question").innerText();
  const localOrder = () =>
    page.evaluate(() =>
      Object.keys(localStorage)
        .filter((k) => k.endsWith(":random"))
        .map((k) => JSON.parse(localStorage[k]).value.order),
    );
  const order = await localOrder();
  const options = await page.locator(".option").allTextContents();
  await page.reload();
  await page.locator(".option").first().waitFor();
  assert.equal(stem, await page.locator(".question").innerText());
  assert.deepEqual(await localOrder(), order);
  assert.deepEqual(await page.locator(".option").allTextContents(), options);
  const book = await (await api(context, "/api/banks/medical")).json();
  const answer = book.chapters[0].questions.find(
    (q) => q.id === order[0][0],
  ).answer;
  const wrong = book.chapters[0].options.find((o) => o !== answer);
  const keyOption = page.getByRole("button", { name: wrong, exact: true });
  await keyOption.focus();
  await page.keyboard.press("Space");
  assert.equal(
    await page.evaluate(() =>
      document.activeElement.getAttribute("aria-pressed"),
    ),
    "true",
  );
  assert.match(await page.locator(".feedback").innerText(), /回答错误/);
  assert.equal(await page.locator("progress").getAttribute("value"), "1");
  await page.locator("nav [data-view=wrong]").click();
  await page.getByRole("button", { name: answer, exact: true }).click();
  assert.match(await page.locator(".feedback").innerText(), /回答正确/);
  await page.locator("nav [data-view=fav]").click();
  assert.equal(await page.locator(".number").innerText(), "01 / 1");
  await page.locator("nav [data-view=practice]").click();
  await page.locator("#mode").selectOption("exam");
  await page.locator(".option").first().click();
  assert.equal(
    await page.locator(".feedback,.option.right,.solved").count(),
    0,
  );
  await page.locator('#rightbar [data-pos="24"]').click();
  page.once("dialog", (d) => d.accept());
  await page.locator("[data-act=next]").click();
  await page.getByText("测试已交卷", { exact: true }).waitFor();
  console.log("PASS 游客、稳定随机、错题收藏、刷新续练、模拟交卷、统计");
  await frozenPaper(chrome, base, book);
  const bootstrap = await api(
    context,
    "/api/bootstrap",
    { username: adminName, password: pass },
    { "X-Setup-Key": secret },
  );
  assert.equal(bootstrap.status(), 200);
  const ar = await page.goto("/admin");
  assert.equal(ar.status(), 200);
  await page
    .locator("#banks")
    .waitFor({ timeout: 7000 })
    .catch(async (e) => {
      throw Error(
        e.message + " " + (await page.locator("body").innerText()).slice(-350),
      );
    });
  await page.screenshot({ path: pics + "/admin.png" });
  for (const [file, expected] of [
    ["bank.csv", 1],
    ["bank.xlsx", 1],
    ["original.html", 122],
    ["bank.json", 1],
  ]) {
    await page.locator("[data-cmd=import]").click();
    await page
      .locator("#file")
      .setInputFiles(
        file === "original.html"
          ? "source/original.html"
          : "public/templates/" + file,
      );
    await page.waitForFunction(
      () =>
        !document.getElementById("confirmImport").disabled ||
        document.querySelector("#preview").textContent.includes("失败"),
      null,
      { timeout: 7000 },
    );
    assert.equal(
      await page.locator("#confirmImport").isDisabled(),
      false,
      file + " " + (await page.locator("#preview").innerText()),
    );
    assert.match(
      await page.locator("#preview").innerText(),
      new RegExp(expected + " 题"),
    );
    if (file === "bank.json") await page.locator("#confirmImport").click();
    else await page.locator("#importer [data-cmd=close]").click();
  }
  await page.getByText("草稿 · 1 题", { exact: true }).waitFor();
  assert.equal((await (await api(context, "/api/banks")).json()).length, 1);
  page.once("dialog", (d) => d.accept());
  await page.locator("[data-cmd=publish]").click();
  await page.getByText("已发布 · 1 题", { exact: true }).waitFor();
  assert.equal((await (await api(context, "/api/banks")).json()).length, 2);
  const newId = await page.locator("#banks").inputValue();
  await switchGuard(page, "medical");
  await page.getByText("已发布 · 122 题", { exact: true }).waitFor();
  await page.locator("#banks").selectOption(newId);
  await page.getByText("已发布 · 1 题", { exact: true }).waitFor();
  await page.locator("[data-edit]").click();
  await page.locator("[name=translation]").fill("修改后的译文");
  await page.locator("#editForm .primary").click();
  await page.getByText("有待发布的修改 · 1 题", { exact: true }).waitFor();
  assert.notEqual(
    (await (await api(context, "/api/banks/" + newId)).json()).chapters[0]
      .questions[0].translation,
    "修改后的译文",
  );
  const empty = {
    name: "空稿",
    chapters: [{ id: "empty", name: "空章", options: [], questions: [] }],
  };
  const op = crypto.randomUUID();
  const firstCreate = await (
    await api(context, "/api/admin/save", { operation: op, bank: empty })
  ).json();
  const retryCreate = await (
    await api(context, "/api/admin/save", { operation: op, bank: empty })
  ).json();
  assert.deepEqual(firstCreate, retryCreate);
  assert.equal(firstCreate.id, op);
  assert.equal(
    (await api(context, "/api/admin/preview", { bank: empty })).status(),
    200,
  );
  assert.equal(
    (await api(context, "/api/admin/publish", firstCreate)).status(),
    400,
  );
  await api(context, "/api/admin/archive", firstCreate);
  await api(context, "/api/admin/delete", { ...firstCreate, confirmation: op });
  const bad = structuredClone(book);
  bad.chapters.at(-1).questions.at(-1).answer = "missing";
  const r = await api(context, "/api/admin/save", { bank: bad });
  assert.equal(r.status(), 400);
  assert.equal(
    (await (await api(context, "/api/admin/banks")).json()).length,
    2,
  );
  assert.equal(
    (await api(context, "/api/admin/publish", { id: newId, rev: 1 })).status(),
    409,
  );
  await page.locator("[data-cmd=newChapter]").click();
  await page.locator("#editForm [name=name]").fill("扩展章");
  await page.locator("#editForm [name=options]").fill("left\nright");
  await page.locator("#editForm .primary").click();
  await page.locator("#editor").waitFor({ state: "hidden" });
  await page.locator("[data-cmd=newQ]").click();
  await page.locator("[name=sentence]").fill("Choose ___.");
  await page.locator("#editForm .primary").click();
  await page.locator("#editor").waitFor({ state: "hidden" });
  await page.locator("#search").fill("left");
  assert.equal(await page.locator("tbody tr").count(), 1);
  await page.locator("#all").check();
  page.once("dialog", (d) => d.accept());
  await page.locator("[data-cmd=deleteSelected]").click();
  await page.waitForFunction(
    () => document.querySelectorAll("tbody tr").length === 0,
  );
  const dl = page.waitForEvent("download");
  await page.locator("[data-cmd=export]").click();
  assert.match((await dl).suggestedFilename(), /json$/);
  await page.locator("[data-cmd=rename]").click();
  await page.locator("#editForm [name=name]").fill("物质与状态");
  await page.locator("#editForm .primary").click();
  await page.locator("#editor").waitFor({ state: "hidden" });
  const scale = JSON.parse(
    await fs.readFile("public/templates/bank.json", "utf8"),
  );
  scale.name = "规模测试";
  const first = scale.chapters[0].questions[0];
  scale.chapters[0].questions = Array.from({ length: 5000 }, (_, i) => ({
    ...first,
    id: "q" + i,
    number: String(i + 1),
    sentence: String(i + 1) + " " + first.sentence,
  }));
  const created = await api(context, "/api/admin/save", { bank: scale });
  assert.equal(created.status(), 200, (await created.text()).slice(0, 200));
  const large = await created.json();
  assert.equal((await api(context, "/api/admin/publish", large)).status(), 200);
  const scalePage = await context.newPage();
  await scalePage.goto("/");
  await scalePage.locator("#bankSelect").selectOption(large.id);
  await scalePage.waitForFunction(() =>
    document.querySelector(".number")?.textContent.includes("5000"),
  );
  assert.equal(await scalePage.locator("#rightbar [data-pos]").count(), 102);
  await scalePage.locator("#rightbar .pager button").last().click();
  assert.match(await scalePage.locator(".number").innerText(), /101/);
  await scalePage.close();
  assert.equal((await api(context, "/api/admin/delete", large)).status(), 409);
  assert.equal((await api(context, "/api/admin/archive", large)).status(), 200);
  assert.equal((await api(context, "/api/banks/" + large.id)).status(), 404);
  assert.equal((await api(context, "/api/admin/restore", large)).status(), 200);
  assert.equal((await api(context, "/api/banks/" + large.id)).status(), 200);
  assert.equal((await api(context, "/api/admin/archive", large)).status(), 200);
  assert.equal(
    (
      await api(context, "/api/admin/delete", {
        ...large,
        confirmation: large.id,
      })
    ).status(),
    200,
  );
  assert.equal((await api(context, "/api/banks/" + large.id)).status(), 404);
  console.log(
    "PASS 章节、新增题目、搜索、批删、备份、重命名、5000题真实本地 D1 保存发布和前台分页",
  );
  console.log("PASS 四格式导入预览、草稿隔离、发布、编辑、非法批次与旧版本");
  const learner = await chrome.newContext({ baseURL: base });
  const signup = await learner.newPage();
  await signup.goto("/?login=1");
  await signup.locator("#switchAuth").click();
  await signup.locator("[name=username]").fill(student);
  await signup.locator("[name=password]").fill(pass);
  await signup.locator("#authSubmit").click();
  await signup.getByText("账户", { exact: true }).waitFor();
  await signup.close();
  assert.equal((await api(learner, "/api/admin/banks")).status(), 403);
  assert.equal(
    (
      await api(
        learner,
        "/api/learning",
        { rows: [] },
        { Origin: "https://example.org" },
      )
    ).status(),
    403,
  );
  const p = await learner.newPage();
  await p.goto("/");
  await p.locator("[data-act=mark]").click();
  await p.locator(".option").first().click();
  await p.locator("#login").click();
  await p.locator("#syncNow").click();
  await p.waitForLoadState("load");
  const second = await chrome.newContext({ baseURL: base });
  assert.equal(
    (
      await api(second, "/api/login", { username: student, password: pass })
    ).status(),
    200,
  );
  const p2 = await second.newPage();
  await p2.goto("/");
  await p2.locator(".feedback").waitFor();
  assert.equal(
    await p2.locator("[data-act=mark]").getAttribute("aria-pressed"),
    "true",
  );
  await p2.locator("#login").click();
  await p2.route("**/api/learning**", (r) => r.abort());
  await p2.route("**/api/logout", (r) => r.abort());
  await p2.locator("#logout").click();
  await p2.getByText(/此设备已退出，服务端撤销未确认/).waitFor();
  assert.equal(await p2.locator("#loginText").innerText(), "登录");
  assert(await p2.evaluate(() => !!localStorage.getItem("shiti.logout")));
  await p2.unroute("**/api/logout");
  await p2.evaluate(() => window.dispatchEvent(new Event("online")));
  await p2.waitForFunction(() => !localStorage.getItem("shiti.logout"));
  await api(second, "/api/logout", {});
  assert.equal((await api(second, "/api/learning")).status(), 401);
  console.log("PASS 普通账户隔离、来源校验、两浏览器同步、会话退出");
  async function mobile(browser, device, name) {
    const c = await browser.newContext({ ...devices[device], baseURL: base });
    const p = await c.newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto("/");
    await p.locator(".option").first().waitFor();
    await p.locator("[data-chapter=u5]").click();
    await p.screenshot({ path: pics + "/" + name + ".png" });
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    for (const width of [320, 375, 430]) {
      await p.setViewportSize({ width, height: 800 });
      const dims = await p.evaluate(() => ({
        page: document.documentElement.scrollWidth,
        win: innerWidth,
        tooWide: [...document.querySelectorAll(".option")].some(
          (b) => b.scrollWidth > b.clientWidth + 1,
        ),
      }));
      assert(
        dims.page <= width && dims.win <= width && !dims.tooWide,
        JSON.stringify(dims),
      );
    }
    await p.locator("#showMap").click();
    await p.locator('#mobileMap [data-pos="21"]').click();
    await p.locator(".option").last().click();
    await p.locator(".feedback").waitFor();
    const rect = await p.locator("[data-act=next]").boundingBox();
    assert(rect.y + rect.height <= (await p.evaluate(() => innerHeight + 1)));
    await c.close();
    console.log(
      "PASS " + device + " 的词根长选项、弹层跳题、底部操作与页面宽度",
    );
  }
  await mobile(chrome, "Pixel 7", "android");
  if (!process.env.SKIP_WEBKIT) {
    safari = await webkit.launch();
    await mobile(safari, "iPhone 13", "iphone");
  }
  const stopped = new Promise((resolve) => server.once("exit", resolve));
  if (process.platform === "win32") server.kill();
  else process.kill(-server.pid, "SIGTERM");
  await stopped;
  await delay(500);
  await startServer();
  assert.equal((await (await api(context, "/api/banks")).json()).length, 2);
  assert.equal((await api(context, "/api/admin/banks")).status(), 200);
  const resumed = await learner.newPage();
  await resumed.goto("/");
  await resumed.locator(".feedback").waitFor();
  assert.equal(
    await resumed.locator("[data-act=mark]").getAttribute("aria-pressed"),
    "true",
  );
  console.log("PASS 重启 Worker 后题库、云记录与已登录会话持久化");
  for (let i = 0; i < 36; i++)
    assert.equal(
      (
        await api(second, "/api/login", { username: student, password: pass })
      ).status(),
      200,
    );
  const wrongUser = { username: "ratelimit", password: pass };
  for (let i = 0; i < 10; i++)
    assert.equal((await api(second, "/api/login", wrongUser)).status(), 401);
  assert.equal((await api(second, "/api/login", wrongUser)).status(), 429);
  console.log("PASS 服务端限制连续登录尝试");
  assert.deepEqual(errors, []);
  console.log("PASS 浏览器未捕获异常 0");
} finally {
  await safari?.close();
  await chrome?.close();
  if (server?.pid) {
    try {
      if (process.platform === "win32") server.kill();
      else process.kill(-server.pid, "SIGTERM");
    } catch {}
    await delay(500);
  }
  await fs.rm(dir, {
    recursive: true,
    force: true,
    maxRetries: 4,
    retryDelay: 100,
  });
}
