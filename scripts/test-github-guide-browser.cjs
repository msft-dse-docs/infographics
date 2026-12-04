// Optional authoring checks; no browser dependency is shipped with the site.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { test } = require("node:test");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

const root = path.resolve(__dirname, "..");
const base = "http://library-preview.test/infographics/";
const guide = "github-copilot/GitHub_AI_Developer_Platform_Guide.html";
const locale = "assets/es/github-copilot/GitHub_AI_Developer_Platform_Guide.json";
const preference = "infographic-library.language";
const normalize = value => value.replace(/\s+/gu, " ").trim();

async function localFiles(context) {
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (!url.href.startsWith(base)) return route.abort();
    const file = path.resolve(root, decodeURIComponent(url.pathname.slice("/infographics/".length)));
    if (!file.startsWith(root + path.sep)) return route.abort();
    try {
      await route.fulfill({ path: file, body: await fs.readFile(file) });
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      await route.fulfill({ status: 404, body: "Not available" });
    }
  });
}

async function visit(page, fragment = "") {
  assert.equal((await page.goto(base + guide + fragment)).status(), 200);
  await page.locator("#library-language-choice").waitFor();
}

async function choose(page, language) {
  await page.locator("#library-language-choice").selectOption(language);
  await page.waitForFunction(expected => document.documentElement.lang === expected,
    language === "es" ? "es-419" : "en-US");
}

async function snapshot(page) {
  return page.evaluate(() => {
    const skip = "script,style,noscript,template,pre,code,kbd,samp,[translate=no],#library-language";
    const result = [document.title];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node; (node = walker.nextNode());) {
      if (!node.parentElement.closest(skip) && node.data.trim()) result.push(node.data);
    }
    document.querySelectorAll("*").forEach(element => {
      if (element.closest(skip)) return;
      ["aria-label", "aria-description", "title", "alt", "placeholder"].forEach(attribute => {
        if (element.hasAttribute(attribute)) result.push(element.getAttribute(attribute));
      });
    });
    return result;
  });
}

test("GitHub guide adversarial browser journeys", { timeout: 240_000 }, async t => {
  const browser = await chromium.launch({
    ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}),
    args: ["--no-proxy-server"]
  });
  async function scenario(action, options = {}) {
    const context = await browser.newContext({ reducedMotion: "reduce", ...options });
    try {
      await localFiles(context);
      await action(context, await context.newPage());
    } finally { await context.close(); }
  }
  try {
    await t.test("the main menu links to the guide in the GitHub category in both languages", () => scenario(async (_, page) => {
      const dictionary = JSON.parse(await fs.readFile(path.join(root, locale), "utf8"));
      const title = "GitHub for the AI-Powered Software Development Lifecycle";
      for (const language of ["en", "es"]) {
        assert.equal((await page.goto(base + "index.html")).status(), 200);
        await page.locator("#library-language-choice").waitFor();
        if (language === "es") await choose(page, language);
        const link = page.locator(`[data-category="github-copilot"] a[href="./${guide}"]`);
        await link.waitFor({ state: "visible" });
        assert.equal(await link.count(), 1);
        assert.equal(await link.innerText(), language === "es" ? dictionary[title] : title);
        await link.click();
        await page.waitForURL(base + guide);
        await page.waitForFunction(expected => document.documentElement.lang === expected, language === "es" ? "es-419" : "en-US");
        assert.equal(await page.title(), language === "es" ? dictionary[title] : title);
      }
    }));

    await t.test("all anchors, labels, and substantive blocks remain coherent", () => scenario(async (_, page) => {
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await visit(page);
      const structure = await page.evaluate(() => {
        const ids = [...document.querySelectorAll("[id]")].map(element => element.id);
        const paragraphs = [...document.querySelectorAll("main p,main .qa")].map(element => element.textContent.replace(/\s+/gu, " ").trim());
        return {
          duplicateIds: ids.filter((id, index) => ids.indexOf(id) !== index),
          broken: [...document.querySelectorAll('a[href^="#"],use[href^="#"]')].map(element => element.getAttribute("href")).filter(href => !document.getElementById(href.slice(1))),
          brokenLabels: [...document.querySelectorAll("[aria-labelledby],[aria-describedby]")].flatMap(element => `${element.getAttribute("aria-labelledby") || ""} ${element.getAttribute("aria-describedby") || ""}`.trim().split(/\s+/u)).filter(id => id && !document.getElementById(id)),
          duplicateProse: paragraphs.filter((text, index) => text.length > 100 && paragraphs.indexOf(text) !== index)
        };
      });
      assert.deepEqual(structure, { duplicateIds: [], broken: [], brokenLabels: [], duplicateProse: [] });
      assert.equal(await page.locator("h1").count(), 1);
      assert.equal(await page.locator("main section").count(), 20);
      await page.locator('.topnav a[href="#s08"]').click();
      await page.waitForFunction(() => document.querySelector('.topnav a[href="#s08"]').getAttribute("aria-current") === "true");
      assert.deepEqual(errors, []);
    }));

    await t.test("single-letter shortcuts are opt-in and ignore editing controls", () => scenario(async (_, page) => {
      await visit(page);
      await page.evaluate(() => {
        window.guideScrolls = [];
        const original = Element.prototype.scrollIntoView;
        Element.prototype.scrollIntoView = function (options) {
          window.guideScrolls.push(this.id);
          return original.call(this, options);
        };
        document.activeElement.blur();
      });
      await page.keyboard.press("n");
      assert.deepEqual(await page.evaluate(() => window.guideScrolls), []);
      await page.evaluate(() => { document.getElementById("presentation-shortcuts").checked = true; });
      await page.keyboard.press("n");
      assert.equal(await page.evaluate(() => window.guideScrolls.at(-1)), "s00");
      await page.keyboard.press("n");
      assert.equal(await page.evaluate(() => window.guideScrolls.at(-1)), "s01");
      await page.keyboard.press("p");
      assert.equal(await page.evaluate(() => window.guideScrolls.at(-1)), "s00");
      await page.keyboard.press("p");
      assert.equal(await page.evaluate(() => window.guideScrolls.at(-1)), "top");
      await page.locator("#library-language-choice").focus();
      const count = await page.evaluate(() => window.guideScrolls.length);
      await page.keyboard.press("n");
      assert.equal(await page.evaluate(() => window.guideScrolls.length), count);
      await page.evaluate(() => {
        const editor = document.createElement("div");
        editor.contentEditable = "true";
        document.body.append(editor);
        editor.focus();
      });
      await page.keyboard.press("n");
      await page.keyboard.press("Control+n");
      assert.equal(await page.evaluate(() => window.guideScrolls.length), count);
      await page.evaluate(() => {
        document.activeElement.remove();
        document.getElementById("s19").scrollIntoView({ block: "start" });
      });
      const lastCount = await page.evaluate(() => window.guideScrolls.length);
      await page.keyboard.press("n");
      assert.equal(await page.evaluate(() => window.guideScrolls.length), lastCount);
    }));

    await t.test("Spanish covers the actual DOM and English restores exactly", () => scenario(async (_, page) => {
      await visit(page);
      const original = await snapshot(page);
      const dictionary = JSON.parse(await fs.readFile(path.join(root, locale), "utf8"));
      const missing = [...new Set(original.map(normalize))].filter(text => /\p{L}/u.test(text)
        && !Object.hasOwn(dictionary, text)
        && !/^(?:Valid as of|Content last validated on) \d{4}-\d{2}-\d{2}$/u.test(text));
      assert.deepEqual(missing, [], "Every meaningful node and accessible label needs a translation");
      await choose(page, "es");
      assert.match(await page.title(), /GitHub/);
      assert.notEqual(await page.title(), original[0]);
      assert.notEqual(await page.locator(".totop").getAttribute("aria-label"), "Back to top");
      assert.match(await page.locator(".presenter").innerText(), /atajos/i);
      assert.equal(await page.evaluate(key => localStorage.getItem(key), preference), "es");
      await page.reload();
      await page.waitForFunction(() => document.documentElement.lang === "es-419");
      await page.goto(base + guide + "#s12");
      await page.waitForFunction(() => document.documentElement.lang === "es-419");
      assert.equal(new URL(page.url()).hash, "#s12");
      const heading = await page.locator("#h12").boundingBox();
      const navigation = await page.locator(".topnav").boundingBox();
      assert.ok(heading.y >= navigation.y + navigation.height && heading.y < 720, "Direct translated links must not hide the heading behind navigation");
      await choose(page, "en");
      assert.deepEqual(await snapshot(page), original);
    }));

    await t.test("both languages reflow at phone, tablet, desktop, and zoom widths", () => scenario(async (_, page) => {
      await visit(page);
      for (const language of ["en", "es"]) {
        await choose(page, language);
        for (const width of [320, 375, 640, 768, 1024, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          const layout = await page.evaluate(() => ({
            document: [document.documentElement.scrollWidth, innerWidth],
            clipped: [...document.querySelectorAll("h1,h2,h3,h4,p,li,td,caption,.pill,.fit,dt,dd,.av-t,.dt-b")].filter(element => {
              const box = element.getBoundingClientRect();
              return box.width && !element.closest('[aria-hidden="true"],.topnav') && getComputedStyle(element).position !== "absolute" && (box.left < -1 || box.right > innerWidth + 1);
            }).map(element => element.textContent.trim().slice(0, 100))
          }));
          assert.ok(layout.document[0] <= width + 1, `${language}/${width}: document overflow`);
          assert.deepEqual(layout.clipped, [], `${language}/${width}: clipped content`);
        }
      }
      await page.setViewportSize({ width: 320, height: 720 });
      assert.equal(await page.locator('td[data-label="Status"]').first().evaluate(element => getComputedStyle(element, "::before").content), '"Estado"');
      assert.match(await page.locator('td[data-label="How it is paid for"]').first().evaluate(element => getComputedStyle(element, "::before").content), /se paga/);
      const dictionary = JSON.parse(await fs.readFile(path.join(root, locale), "utf8"));
      const englishLabels = await page.locator("td[data-label]").evaluateAll((cells, translations) => cells.filter(cell => {
        const label = cell.getAttribute("data-label");
        return translations[label] && translations[label] !== label && getComputedStyle(cell, "::before").content === JSON.stringify(label);
      }).map(cell => cell.getAttribute("data-label")), dictionary);
      assert.deepEqual([...new Set(englishLabels)], [], "Mobile pseudoheaders must not remain in English");
      if (process.env.GUIDE_TEST_ARTIFACTS) {
        await fs.mkdir(process.env.GUIDE_TEST_ARTIFACTS, { recursive: true });
        await page.screenshot({ path: path.join(process.env.GUIDE_TEST_ARTIFACTS, "github-guide-phone-es.png") });
      }
    }));

    await t.test("a delayed dictionary cannot override a newer English choice", () => scenario(async (context, page) => {
      let release;
      const gate = new Promise(resolve => { release = resolve; });
      let requested;
      const started = new Promise(resolve => { requested = resolve; });
      await context.route("**/" + locale, async route => {
        requested();
        await gate;
        await route.fulfill({ contentType: "application/json", body: await fs.readFile(path.join(root, locale), "utf8") });
      });
      await visit(page);
      const original = await snapshot(page);
      await page.locator("#library-language-choice").selectOption("es");
      await started;
      await choose(page, "en");
      release();
      await page.waitForFunction(() => !document.querySelector("#library-language [role=status]").textContent.includes("Cargando"));
      assert.deepEqual(await snapshot(page), original);
      await choose(page, "es");
      await choose(page, "en");
      assert.deepEqual(await snapshot(page), original);
    }));

    for (const failure of ["404", "malformed"]) {
      await t.test(`${failure} dictionary and blocked storage fail visibly, then retry succeeds`, () => scenario(async (context, page) => {
        await context.addInitScript(() => {
          Object.defineProperty(window, "localStorage", { get() { throw new DOMException("Blocked", "SecurityError"); } });
        });
        let attempts = 0;
        await context.route("**/" + locale, async route => {
          attempts++;
          if (attempts === 1) return route.fulfill({
            status: failure === "404" ? 404 : 200,
            contentType: "application/json",
            body: failure === "404" ? "{}" : '{"bad":12}'
          });
          await route.fulfill({ contentType: "application/json", body: await fs.readFile(path.join(root, locale), "utf8") });
        });
        await visit(page);
        const original = await snapshot(page);
        await page.locator("#library-language-choice").selectOption("es");
        await page.getByText("La traducción no está disponible", { exact: false }).waitFor();
        assert.match(await page.locator("#library-language [role=status]").innerText(), /no guardará/);
        assert.deepEqual(await snapshot(page), original);
        await choose(page, "en");
        await choose(page, "es");
        assert.equal(attempts, 2);
        await choose(page, "en");
        assert.deepEqual(await snapshot(page), original);
      }));
    }

    await t.test("print and reduced-motion keep content readable without fixed controls", () => scenario(async (_, page) => {
      await visit(page);
      assert.equal(await page.locator(".totop").evaluate(element => getComputedStyle(element).transitionDuration), "0s");
      await page.emulateMedia({ media: "print" });
      assert.equal(await page.locator(".totop").isVisible(), false);
      assert.equal(await page.locator(".presenter").isVisible(), false);
      assert.equal(await page.locator(".pr-head").evaluate(element => getComputedStyle(element).backgroundColor), "rgb(255, 255, 255)");
      assert.equal(await page.locator(".pr-title").evaluate(element => getComputedStyle(element).color), "rgb(15, 29, 51)");
      assert.equal(await page.locator(".gain .grad").evaluate(element => getComputedStyle(element).webkitTextFillColor), "rgb(11, 31, 58)");
    }));
  } finally { await browser.close(); }
});
