import { test, expect } from "./fixtures";

test("search finds a profile and opens it", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("combobox", { name: /search people/i }).fill("vitor pamplona");
  await page.getByTestId("button-home-search").click();
  await expect(page.getByTestId("people-strip")).toBeVisible();

  await page.getByTestId("knowledge-panel-profile").click();
  await expect(page).toHaveURL(/\/p\//);
  await expect(page.getByTestId("share-hero")).toBeVisible();
  await expect(page.getByTestId("share-name")).not.toBeEmpty();
  await expect(page.getByTestId("share-stats")).toBeVisible();
});

test("hashtag page lists posts", async ({ page }) => {
  await page.goto("/t/nostr");
  await expect(page.getByTestId("hashtag-page")).toBeVisible();
  await expect(page.getByTestId("hashtag-count")).toBeVisible();
});

test("tag index loads", async ({ page }) => {
  await page.goto("/tags");
  await expect(page.getByRole("heading").first()).toBeVisible();
  await expect(page.getByTestId("notfound-home")).toHaveCount(0);
});

for (const path of ["/about", "/pricing", "/faq", "/developers", "/what-is-wot", "/how-search-works"]) {
  test(`static page ${path}`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("heading").first()).toBeVisible();
    await expect(page.getByTestId("notfound-home")).toHaveCount(0);
  });
}

test("Back returns to the tab before, and closes a dialog without leaving", async ({ page }) => {
  await page.goto("/about");
  await page.goto("/?q=nostr");
  await page.getByTestId("search-tab-people").click();
  await expect(page).toHaveURL(/t=people/);
  await page.goBack();
  await expect(page).not.toHaveURL(/t=people/);
  await expect(page.getByTestId("search-tab-top")).toHaveAttribute("aria-selected", "true");

  await page.getByTestId("search-syntax-toggle").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.waitForTimeout(300); // the dialog's step is added a moment after it opens
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/q=nostr/);
});
