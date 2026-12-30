import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
test("desktop and mobile Today views", async ({ page }) => {
  const date = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  await page.clock.setFixedTime(new Date(date + "T11:00:00+05:30"));
  await page.setViewportSize({ width: 1400, height: 960 });
  await page.goto("/");
  await expect(page.getByText("Local workspace")).toBeVisible();
  await expect(page.getByLabel("Type your day in one sentence")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: "output/playwright/today.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "output/playwright/mobile.png" });
  await page.getByRole("button", { name: "Add task" }).first().click();
  await expect(page.getByLabel("Title", { exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
test("create, edit, timer reload, offline completion and reconnect", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await expect(page.getByText("Local workspace")).toBeVisible();
  const duplicate = await context.newPage();
  await duplicate.goto("http://127.0.0.1:5181/");
  await expect(duplicate.getByText(/another tab/)).toBeVisible();
  await duplicate.close();
  await page.getByRole("button", { name: "Add task" }).first().click();
  const modal = page.getByRole("dialog");
  await modal.getByLabel("Title").fill("Synthetic editorial work");
  await modal.getByRole("button", { name: "Add task" }).click();
  await page.getByRole("button", { name: "All tasks" }).click();
  await page.getByLabel("Search tasks").fill("Synthetic editorial work");
  await page
    .getByRole("button", { name: "Edit Synthetic editorial work" })
    .click();
  await modal.getByLabel("Title").fill("Edited work");
  await modal.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("button", { name: "Focus timer" }).click();
  await page.getByLabel("Task to focus").selectOption({ label: "Edited work" });
  await page.getByRole("button", { name: "Start focus" }).click();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await expect(page.getByText("Local workspace")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await page.getByRole("button", { name: "Pause" }).click();
  await expect(page.getByText("Local workspace")).toBeVisible();
  await page.getByRole("button", { name: "All tasks" }).click();
  await context.setOffline(true);
  await page.getByRole("button", { name: "Complete Edited work" }).click();
  await expect(page.getByRole("status")).toContainText("Offline");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Complete Edited work" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Complete Edited work" }).click();
  await expect(
    page.getByRole("button", { name: "Undo", exact: true }),
  ).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText("Local workspace")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "All tasks" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Complete Edited work" }),
  ).toHaveCount(0);
  await page.getByLabel("Filter status").selectOption("completed");
  await page.getByRole("button", { name: "Reopen Edited work" }).click();
  await expect(
    page.getByRole("button", { name: "Complete Edited work" }),
  ).toBeVisible();
  await expect(page.getByText("Local workspace")).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Complete Edited work" }),
  ).toBeVisible();
});
test("mobile navigation, denied push, responsive layout and accessibility", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    Notification.requestPermission = async () => "denied";
  });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Today", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Type your day in one sentence")).toBeVisible();
  const issues = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    issues.violations.map((x) => [x.id, x.nodes.map((n) => n.target)]),
  ).toEqual([]);
  for (const name of [
    "Planner",
    "Calendar",
    "Goals",
    "Habits",
    "Journal",
    "Workout",
    "Notifications",
    "Projects & groups",
    "Settings",
  ]) {
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await page.getByRole("button", { name, exact: true }).click();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: "output/playwright/mobile-" + name + ".png",
    });
    expect(
      await page.evaluate(() => document.body.scrollWidth <= innerWidth),
    ).toBeTruthy();
  }
  await page.getByRole("button", { name: "Enable push" }).click();
  await expect(page.getByRole("status")).toContainText("Permission denied");
});
test("install subpath shell, login gate, offline cache and scope", async ({
  page,
  context,
}) => {
  const base =
    "http://127.0.0.1:5182" +
    new URL(process.env.PUBLIC_SITE_URL || "https://example.invalid/test-path/")
      .pathname;
  await page.goto(base);
  const login = page.getByRole("button", { name: "Continue with Google" });
  await expect(login).toBeVisible();
  const data = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    const cache = await caches.open((await caches.keys())[0]);
    return { scope: reg.scope, urls: (await cache.keys()).map((x) => x.url) };
  });
  expect(data.scope).toBe(base);
  expect(data.urls.length).toBeGreaterThan(5);
  expect(
    data.urls.every((x) => x.startsWith(data.scope) && !x.endsWith("state")),
  ).toBeTruthy();
  const other = await context.newPage();
  await other.bringToFront();
  // Exercise the installed service worker with a synthetic background push.
  // Intercept the OS boundary so tests never display a real notification.
  const shown = await context.serviceWorkers()[0].evaluate(async () => {
    const reg = (
      globalThis as unknown as { registration: ServiceWorkerRegistration }
    ).registration;
    const show = reg.showNotification;
    let displayed: unknown;
    let pending: Promise<unknown> | undefined;
    reg.showNotification = async (title, options) => {
      displayed = [
        title,
        options?.body,
        options?.tag,
        options?.requireInteraction,
      ];
    };
    try {
      self.dispatchEvent(
        Object.assign(new Event("push"), {
          data: { json: () => ({ tag: "sample", title: "Private task" }) },
          waitUntil: (promise: Promise<unknown>) => {
            pending = promise;
          },
        }),
      );
      await pending;
      return displayed;
    } finally {
      reg.showNotification = show;
    }
  });
  expect(shown).toEqual(["Tracker", "You have a reminder", "sample", true]);
  await other.close();
  await context.setOffline(true);
  await page.reload();
  await expect(login).toBeVisible();
});
test("topics are visible, searchable and synced without closing the block", async ({
  page,
  context,
  request,
}) => {
  const title = "Block 01 · Sample workshop";
  const topics = [
    "First exercise",
    "Explore edge cases",
    "Write a summary with a very long title to check line wrapping on small phones",
  ];
  const res = await request.post("http://127.0.0.1:8788/task", {
    headers: { Origin: "http://127.0.0.1:5181" },
    data: {
      id: crypto.randomUUID(),
      rev: 0,
      mutation: crypto.randomUUID(),
      changes: {
        title,
        group: "Study",
        rank: -5000,
        labels: ["Workshop"],
        estimate: 145,
        subtasks: topics.map((title) => ({ title, done: false })),
      },
    },
  });
  expect(res.status()).toBe(200);
  await page.goto("/#All%20tasks");
  const check = (i: number) =>
    page.getByRole("checkbox", { name: topics[i], exact: true });
  await expect(check(0)).toBeVisible();
  await page.getByLabel("Search tasks").fill("edge cases");
  await expect(check(2)).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBeTruthy();
  await page.screenshot({ path: "output/playwright/inline.png" });
  await context.setOffline(true);
  await check(0).click();
  await check(1).click();
  await expect(check(0)).toBeChecked();
  await expect(check(1)).toBeChecked();
  await expect(
    page.getByRole("progressbar", { name: "Topics completed" }),
  ).toHaveAttribute("value", "2");
  const nav = async (name: string) => {
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await page
      .locator("nav")
      .getByRole("button", { name, exact: true })
      .click();
  };
  await nav("Goals");
  const goal = page.getByRole("region", { name: "Workshop preparation" });
  const bar = goal.getByRole("progressbar", {
    name: "Workshop preparation progress",
  });
  await expect(bar).toHaveAttribute("value", "2");
  await expect(bar).toHaveAttribute("max", "3");
  await expect(goal).toContainText("66.7%");
  await goal.getByText(/Review linked tasks/).click();
  await goal.getByText("Study · 1", { exact: true }).click();
  await check(1).click();
  await expect(check(1)).not.toBeChecked();
  await expect(bar).toHaveAttribute("value", "1");
  await expect(goal).toContainText("33.3%");
  await check(1).click();
  await expect(check(1)).toBeChecked();
  await expect(bar).toHaveAttribute("value", "2");
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBeTruthy();
  await page.screenshot({ path: "output/playwright/topic-goal.png" });
  await nav("All tasks");
  await expect(check(1)).toBeChecked();
  await context.setOffline(false);
  await expect(page.getByText("Local workspace")).toBeVisible();
  await page.reload();
  await expect(check(0)).toBeChecked();
  await expect(check(1)).toBeChecked();
  await expect(check(2)).not.toBeChecked();
  await page.getByRole("button", { name: "Complete " + title }).click();
  await page.getByRole("button", { name: "Keep working" }).click();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole("button", { name: "Focus timer" }).click();
  await page.getByLabel("Task to focus").selectOption({ label: title });
  await expect(check(1)).toBeChecked();
  await page.getByRole("button", { name: "Planner", exact: true }).click();
  await page.getByRole("button", { name: "Next day" }).click();
  await expect(check(2).first()).toBeVisible();
  await page.screenshot({ path: "output/playwright/planner-topics.png" });
});
test("CSV to API to browser, revision conflict, finish and archive", async ({
  page,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "tracker-test-"));
  function cli(...args: string[]) {
    return execFileSync("python", ["-m", "companion", ...args], {
      encoding: "utf8",
      env: {
        ...process.env,
        TRACKER_DIR: dir,
        TRACKER_API: "http://127.0.0.1:8788",
        TRACKER_TOKEN: process.env.TRACKER_TEST_KEY,
      },
      stdio: "pipe",
    }).trim();
  }
  try {
    cli("init");
    const id = cli("add", "Synthetic import", "--group", "Study");
    cli("sync");
    await page.goto("/#All%20tasks");
    await page.getByRole("button", { name: "Edit Synthetic import" }).click();
    await page.getByLabel("Title", { exact: true }).fill("Cloud revision");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Local workspace")).toBeVisible();
    cli("update", id, "title=Local revision");
    expect(() => cli("sync")).toThrow(/resolve/);
    cli("resolve", id, "remote", "2");
    expect(readFileSync(join(dir, "tasks.csv"), "utf8")).toContain(
      "Cloud revision",
    );
    cli("finish", id);
    cli("sync");
    cli("sync");
    expect(
      readFileSync(join(dir, "archive.csv"), "utf8").split(id),
    ).toHaveLength(2);
    expect(readFileSync(join(dir, "tasks.csv"), "utf8")).not.toContain(id);
    await page.reload();
    await expect(page.getByText("Local workspace")).toBeVisible();
    await expect(page.getByText("Cloud revision")).toHaveCount(0);
  } finally {
    if (dir.startsWith(join(tmpdir(), "tracker-test-")))
      rmSync(dir, { recursive: true });
  }
});
