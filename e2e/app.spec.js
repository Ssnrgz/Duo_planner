// End-to-end tests in a real browser, against the demo store (no network services needed).
import AxeBuilder from "@axe-core/playwright";
import { expect, test as base } from "@playwright/test";

/** @typedef {import("@playwright/test").Page} Page */

/**
 * `page` is wrapped so that every test fails on an uncaught exception, a console error or a
 * CSP violation: the regressions unit tests cannot see.
 */
const test = base.extend({
  page: async ({ page }, use) => {
    /** @type {string[]} */
    const problems = [];
    page.on("pageerror", (err) => problems.push(`pageerror: ${err.message}`));
    page.on("console", (msg) => {
      if (msg.type() === "error") problems.push(`console.error: ${msg.text()}`);
    });
    await page.exposeFunction("reportCspViolation", (/** @type {string} */ v) => problems.push(`CSP: ${v}`));
    await page.addInitScript(() => {
      document.addEventListener("securitypolicyviolation", (e) =>
        /** @type {Window & { reportCspViolation(v: string): void }} */ (/** @type {unknown} */ (window))
          .reportCspViolation(`${e.violatedDirective} ${e.blockedURI}`),
      );
    });
    await use(page);
    expect(problems, "no runtime errors or CSP violations").toEqual([]);
  },
});

/** @param {Page} page */
async function openDemo(page) {
  await page.goto("/");
  await expect(page.getByText("Bu kurulumda Firebase yapılandırılmamış")).toBeVisible();
  await page.getByRole("button", { name: "Demo'yu dene" }).click();
  await expect(page.getByText("Demo modu: veriler yalnızca bu tarayıcıda.")).toBeVisible();
}

/** The add/edit dialog; form fields are looked up inside it. @param {Page} page */
const form = (page) => page.locator("#entry-dialog");
/** @param {Page} page */
const cards = (page) => page.locator("#entry-list > li.card");
/** @param {Page} page @param {string} title */
const card = (page, title) => cards(page).filter({ has: page.getByRole("heading", { name: title, exact: true }) });

test("demo opens with seeded memories and plans", async ({ page }) => {
  await openDemo(page);
  await expect(page.locator("#stat-memories")).toHaveText("2");
  await expect(page.locator("#stat-plans")).toHaveText("2");
  await expect(page.locator("#next-plan")).toContainText("Caz konseri");
  await expect(page.locator("#next-plan")).toContainText("9 gün kaldı");
  await expect(cards(page)).toHaveCount(2);

  await page.getByRole("tab", { name: /Planlar/ }).click();
  await expect(page.getByRole("tab", { name: /Planlar/ })).toHaveAttribute("aria-selected", "true");
  await expect(card(page, "Kürk Mantolu Madonna")).toContainText("Sabahattin Ali");
});

test("user input is rendered as text, never as HTML", async ({ page }) => {
  let dialogOpened = false;
  page.on("dialog", async (d) => {
    dialogOpened = true;
    await d.dismiss();
  });
  const payload = `<img src=x onerror="alert('xss')">`;

  await openDemo(page);
  await page.getByRole("button", { name: "Yeni kayıt ekle" }).click();
  await form(page).getByLabel("Başlık").fill(payload);
  await form(page).getByLabel("Notlar").fill("<script>alert(1)</script>");
  await page.getByRole("button", { name: "Kaydet" }).click();

  await expect(page.getByRole("heading", { name: payload, exact: true })).toBeVisible();
  await expect(page.locator("#entry-list img")).toHaveCount(0);
  await expect(page.locator("#entry-list script")).toHaveCount(0);
  expect(dialogOpened).toBe(false);
});

test("the form validates before saving", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("button", { name: "Yeni kayıt ekle" }).click();
  await form(page).getByLabel("Başlık").fill("   ");
  await form(page).getByLabel(/Gerçekleşme tarihi/).fill("2999-01-01");
  await page.getByRole("button", { name: "Kaydet" }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[data-error-for="baslik"]')).toHaveText("Başlık boş olamaz.");
  await expect(dialog.locator('[data-error-for="tarih"]')).toHaveText("Anı tarihi gelecekte olamaz.");
  await expect(page.locator("#stat-memories")).toHaveText("2");
});

test("add a book with category fields and a rating, then edit it", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("button", { name: "Yeni kayıt ekle" }).click();
  await form(page).getByLabel("Kategori").selectOption("Kitap");
  await form(page).getByLabel("Başlık").fill("Tutunamayanlar");
  await form(page).getByLabel("Yazar").fill("Oğuz Atay");
  await form(page).getByLabel("Sayfa").fill("724");
  await page.getByRole("button", { name: "4 puan" }).click();
  await page.getByRole("button", { name: "Kaydet" }).click();

  const book = card(page, "Tutunamayanlar");
  await expect(book).toContainText("Oğuz Atay");
  await expect(book).toContainText("724");
  await expect(book.getByRole("img", { name: "4 / 5 puan" })).toBeVisible();
  await expect(page.locator("#stat-memories")).toHaveText("3");

  await book.getByRole("button", { name: "Düzenle" }).click();
  await expect(page.getByRole("heading", { name: "Kaydı düzenle" })).toBeVisible();
  await expect(form(page).getByLabel("Yazar")).toHaveValue("Oğuz Atay");
  await form(page).getByLabel("Notlar").fill("Yeniden okunacak.");
  await page.getByRole("button", { name: "Güncelle" }).click();
  await expect(card(page, "Tutunamayanlar")).toContainText("Yeniden okunacak.");
  await expect(page.locator("#stat-memories")).toHaveText("3");
});

test("a plan becomes a memory", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("tab", { name: /Planlar/ }).click();
  await card(page, "Caz konseri").getByRole("button", { name: "✓ Gerçekleşti" }).click();
  await page.getByRole("button", { name: "Anılara taşı" }).click();

  await expect(page.locator("#stat-plans")).toHaveText("1");
  await expect(page.locator("#stat-memories")).toHaveText("3");
  await page.getByRole("tab", { name: /Anılar/ }).click();
  await expect(card(page, "Caz konseri")).toContainText("Harbiye Açıkhava");
});

test("delete asks for confirmation and can be cancelled", async ({ page }) => {
  await openDemo(page);
  const target = card(page, "Interstellar");

  await target.getByRole("button", { name: "Sil" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Vazgeç" }).click();
  await expect(target).toBeVisible();

  await target.getByRole("button", { name: "Sil" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sil" }).click();
  await expect(target).toHaveCount(0);
  await expect(page.locator("#stat-memories")).toHaveText("1");
});

test("search is case-insensitive in Turkish and covers category fields", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("tab", { name: /Planlar/ }).click();
  await page.getByRole("searchbox", { name: "Ara" }).fill("SABAHATTİN");
  await expect(cards(page)).toHaveCount(1);
  await page.getByRole("searchbox", { name: "Ara" }).fill("yok böyle bir şey");
  await expect(page.getByText("Aramaya uyan kayıt yok.")).toBeVisible();
});

test("demo data persists across reloads and can be reset", async ({ page }) => {
  await openDemo(page);
  await card(page, "Interstellar").getByRole("button", { name: "Sil" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sil" }).click();
  await expect(page.locator("#stat-memories")).toHaveText("1");

  await page.reload();
  await page.getByRole("button", { name: "Demo'yu dene" }).click();
  await expect(page.locator("#stat-memories")).toHaveText("1");

  await page.getByRole("button", { name: "Örnekleri geri yükle" }).click();
  await expect(page.locator("#stat-memories")).toHaveText("2");
});

test("no serious accessibility violations", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Demo'yu dene" })).toBeVisible();
  const scan = () =>
    new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()
      .then((r) => r.violations.filter((v) => v.impact === "serious" || v.impact === "critical")
        .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`));

  expect(await scan(), "login").toEqual([]);
  await page.getByRole("button", { name: "Demo'yu dene" }).click();
  await expect(cards(page)).toHaveCount(2);
  expect(await scan(), "app").toEqual([]);
  await page.getByRole("button", { name: "Yeni kayıt ekle" }).click();
  expect(await scan(), "entry dialog").toEqual([]);
});

test("dark mode is applied and readable", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openDemo(page);
  const results = await new AxeBuilder({ page }).withRules(["color-contrast"]).analyze();
  expect(results.violations.map((v) => v.nodes.map((n) => n.target.join(" ")))).toEqual([]);
});

test("the app shell works offline after the first visit", async ({ page, context, browserName }) => {
  test.skip(browserName !== "chromium", "service worker offline emulation is reliable in Chromium");
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload(); // now controlled by the service worker
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await page.getByRole("button", { name: "Demo'yu dene" }).click();
  await expect(cards(page)).toHaveCount(2);
  await context.setOffline(false);
});
