// Run with Node and Playwright installed for testing; no browser dependency is shipped.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

const root = path.join(__dirname, "..");
const base = "http://library-preview.test/infographics/";
const preference = "infographic-library.language";
const ignite = "Ignite-2026-Book-of-News-Guide.html";
const sql = "azure-databases/sql-2016-eol-customer-guide.html";
const fabric = "fabric/fabric-governance-infographic.html";

async function onlyLocal(context) {
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (!url.href.startsWith(base)) return route.abort();
    const relative = decodeURIComponent(url.pathname.slice("/infographics/".length));
    const file = path.resolve(root, relative.endsWith("/") || !relative ? relative + "index.html" : relative);
    if (!file.startsWith(root + path.sep)) return route.abort();
    try {
      await route.fulfill({ path: file, body: await fs.readFile(file) });
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      await route.fulfill({ status: 404, body: "Not available" });
    }
  });
}

async function visit(page, file = "") {
  const response = await page.goto(base + file, { waitUntil: "commit", timeout: 12_000 });
  assert.equal(response.status(), 200, file);
  await page.locator("#library-language-choice").waitFor({ timeout: 8_000 });
}

async function language(page, lang) {
  await page.waitForFunction(expected => document.documentElement.lang === expected, lang, { timeout: 8_000 });
}

test("customer journeys under the GitHub Pages project path", { timeout: 150_000 }, async t => {
  const browser = await chromium.launch({ args: ["--no-proxy-server"] });
  try {
    await t.test("search, read, and return on a narrow phone", async () => {
      const context = await browser.newContext({ viewport: { width: 320, height: 720 } });
      try {
        await onlyLocal(context);
        const page = await context.newPage();
        await visit(page);
        await language(page, "en");
        const search = page.locator("#catalog-search");
        await search.fill("azure sql");
        assert.ok(await page.locator("#categories-grid a").count() > 0);
        await search.fill("this-topic-does-not-exist");
        assert.match(await page.locator("#catalog-count").innerText(), /No results/);
        await page.locator("#library-language-choice").selectOption("es");
        await language(page, "es-419");
        assert.match(await page.locator("h1").innerText(), /Biblioteca de infografías/);
        assert.match(await page.locator("#catalog-count").innerText(), /No hay resultados/);
        await search.fill("infraestructura");
        assert.ok(await page.locator("#categories-grid a").count() > 0);
        await search.fill("sql server 2016");
        await page.locator(`#categories-grid a[href$="${sql.split("/").pop()}"]`).click();
        await language(page, "es-419");
        assert.match(await page.title(), /SQL Server 2016/);
        await page.getByRole("link", { name: "Volver a la biblioteca de infografías" }).click();
        await language(page, "es-419");
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      } finally {
        await context.close();
      }
    });

    await t.test("persist after closing the browser and across direct links", async () => {
      const profile = await fs.mkdtemp(path.join(os.tmpdir(), "infographic-browser-"));
      const open = async () => {
        const context = await chromium.launchPersistentContext(profile, {
          args: ["--no-proxy-server"],
          timeout: 15_000
        });
        await onlyLocal(context);
        return context;
      };
      try {
        let context = await open();
        try {
          const page = context.pages()[0];
          await visit(page, fabric);
          await page.locator("#library-language-choice").selectOption("es");
          await language(page, "es-419");
          assert.equal(await page.locator("[data-infographics-back-button]").count(), 1);
          assert.equal(await page.evaluate(key => localStorage.getItem(key), preference), "es");
        } finally {
          await context.close();
        }
        context = await open();
        try {
          const page = context.pages()[0];
          await visit(page, `${ignite}#azure-17`);
          await language(page, "es-419");
          assert.equal(new URL(page.url()).hash, "#azure-17");
          await page.locator("#library-language-choice").selectOption("en");
          await language(page, "en");
        } finally {
          await context.close();
        }
        context = await open();
        try {
          const page = context.pages()[0];
          await page.goto(base + "azure-sql/sql-2016-eol-customer-guide.html", { waitUntil: "commit", timeout: 12_000 });
          await page.waitForURL(base + sql, { waitUntil: "commit", timeout: 8_000 });
          await page.locator("#library-language-choice").waitFor();
          await language(page, "en");
          assert.equal(await page.evaluate(key => localStorage.getItem(key), preference), "en");
        } finally {
          await context.close();
        }
      } finally {
        await fs.rm(profile, { recursive: true, force: true });
      }
    });

    await t.test("the keyboard wizard continues working and switching retains its state", async () => {
      const context = await browser.newContext();
      try {
        await onlyLocal(context);
        const page = await context.newPage();
        await visit(page, sql);
        const summary = page.locator(".acc-hdr").first();
        await summary.focus();
        await page.keyboard.press("Space");
        assert.equal(await page.locator("details[open]").count(), 1);
        await page.locator("#library-language-choice").selectOption("es");
        await language(page, "es-419");
        assert.equal(await page.locator("details[open]").count(), 1);
        const firstChoice = page.locator(".dt-choice").first();
        assert.match(await firstChoice.innerText(), /Azure/);
        assert.doesNotMatch(await firstChoice.innerText(), /^Yes/);
        await firstChoice.focus();
        await page.keyboard.press("Enter");
        assert.equal(await firstChoice.isDisabled(), true);
        assert.match(await page.locator(":focus").innerText(), /PaaS/);
        await page.locator(".dt-node.question .dt-choice").first().click();
        assert.match(await page.locator(".dt-result h4").innerText(), /Azure SQL Managed Instance/);
        assert.doesNotMatch(await page.locator(".dt-result h4").innerText(), /^Assess/);
        await page.locator("#library-language-choice").selectOption("en");
        assert.match(await page.locator(".dt-result h4").innerText(), /^Assess/);
        await page.locator(".dt-restart").click();
        assert.equal(await page.locator(".dt-result").count(), 0);
      } finally {
        await context.close();
      }
    });

    await t.test("blocked storage and missing translations leave a usable English page", async () => {
      const context = await browser.newContext();
      try {
        await onlyLocal(context);
        await context.addInitScript(() => {
          Object.defineProperty(window, "localStorage", { get() { throw new DOMException("Blocked", "SecurityError"); } });
        });
        await context.route("**/assets/es/**", route => route.fulfill({ status: 404, body: "Not available" }));
        const page = await context.newPage();
        await visit(page, fabric);
        await page.locator("#library-language-choice").selectOption("es");
        await page.getByText("La traducción no está disponible", { exact: false }).waitFor();
        assert.match(await page.locator("#library-language [role=status]").innerText(), /no guardará/);
        await language(page, "en");
        assert.equal(await page.getByRole("link", { name: "Back to Infographic Library" }).count(), 1);
      } finally {
        await context.close();
      }
    });
  } finally {
    await browser.close();
  }
});
