import assert from "node:assert/strict";

// Simulate a new public edition without mutating the seeded catalogue.
export async function frozenPaper(browser, base, book) {
  const ctx = await browser.newContext({ baseURL: base });
  const page = await ctx.newPage();
  let revised = false,
    archived = false;
  const c = structuredClone(book.chapters[0]);
  c.questions = c.questions.slice(0, 2);
  await page.route("**/api/banks", (route) =>
    route.fulfill({
      json: archived
        ? []
        : [
            {
              id: book.id,
              name: book.name,
              rev: revised ? 2 : 1,
              count: revised ? 3 : 2,
            },
          ],
    }),
  );
  await page.route("**/api/banks/" + book.id, (route) => {
    const next = structuredClone(c);
    if (revised) {
      next.questions[0].answer = c.questions[1].answer;
      next.questions[0].translation = "新版译文";
      next.questions.splice(1, 1, ...book.chapters[0].questions.slice(3, 5));
    }
    return route.fulfill({
      json: {
        id: book.id,
        name: book.name,
        rev: revised ? 2 : 1,
        chapters: [next],
      },
    });
  });
  await page.goto("/");
  await page.locator("#mode").selectOption("exam");
  const id = await page.locator(".stem small").innerText();
  const q = c.questions.find((q) => id.endsWith(" " + q.number));
  await page.getByRole("button", { name: q.answer, exact: true }).click();
  await page.locator('#rightbar [data-pos="1"]').click();
  page.once("dialog", (d) => d.accept());
  await page.locator("[data-act=next]").click();
  const summary = page.locator(".summary p");
  assert.match(
    await summary.innerText(),
    /已答 1 \/ 2 题 · 答对 1 题 · 得分 50/,
  );
  revised = true;
  await page.reload();
  assert.match(
    await summary.innerText(),
    /已答 1 \/ 2 题 · 答对 1 题 · 得分 50/,
  );
  await page.getByText("查看作答", { exact: true }).click();
  assert.match(
    await page.locator(".feedback").innerText(),
    new RegExp(q.translation.slice(0, 5)),
  );
  archived = true;
  await page.reload();
  await page.getByText("暂无已发布题库。").waitFor();
  await page.locator("#history").click();
  await page
    .locator("#historyList")
    .getByRole("button", { name: /模拟测试/ })
    .click();
  assert.match(await page.locator("#historyList").innerText(), /得分 50/);
  assert(
    (await page.locator("#historyList").innerText()).includes(q.translation),
  );
  await ctx.close();
}
export async function switchGuard(page, target) {
  let release, entered;
  const gate = new Promise((r) => (release = r)),
    started = new Promise((r) => (entered = r));
  const writes = [];
  const intercept = async (route) => {
    if (route.request().method() === "POST") {
      writes.push(route.request().url());
      return route.fulfill({ status: 409, json: { error: "wrong target" } });
    }
    if (
      route
        .request()
        .url()
        .endsWith("/" + target)
    ) {
      entered();
      await gate;
    }
    return route.continue();
  };
  const original = await page.locator("#banks").inputValue();
  await page.locator("[data-cmd=import]").click();
  await page.locator("#target").selectOption("append");
  await page.locator("#file").setInputFiles({
    name: "extra.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      'chapter,number,sentence,answer,options\nExtra,1,Test ___.,yes,"[""yes"",""no""]"',
    ),
  });
  await page.locator("#confirmImport:enabled").waitFor();
  await page.route("**/api/admin/**", intercept);
  await page.locator("#banks").evaluate((el, value) => {
    el.value = value;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }, target);
  assert.equal(await page.locator("#importer").isVisible(), false);
  assert.equal(await page.locator("#confirmImport").isDisabled(), true);
  await started;
  await page.evaluate(() => {
    document.querySelector("[data-cmd=rename]")?.click();
    document.querySelector("[data-cmd=publish]")?.click();
  });
  const editor = await page.locator("#editor").isVisible();
  await page.locator("#banks").selectOption(original);
  await page.locator("[data-cmd=rename]").waitFor();
  const loaded = page.waitForResponse((r) =>
    r.url().endsWith("/api/admin/banks/" + target),
  );
  release();
  await loaded;
  await page.unroute("**/api/admin/**", intercept);
  assert.equal(editor, false, "loading bank must invalidate the editor");
  assert.deepEqual(writes, []);
  assert.equal(await page.locator("#banks").inputValue(), original);
  await page.locator("#banks").selectOption(target);
}
