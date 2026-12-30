import { test, expect, type Page } from "@playwright/test";
import { defaults } from "../worker/defaults";
const enter = async (page: Page) => {
  await page.goto("/#Today");
  const f = page;
  await expect(page.getByRole("button", { name: "Synced" })).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(0);
  return f;
};
test("integrated tools, private sync, offline recovery and conflict", async ({
  page,
  browser,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const f = await enter(page);
  const say = f.getByLabel("Type your day in one sentence");
  await say.fill(
    "Read notes tomorrow at 7 pm and stretch every Monday at 9 am",
  );
  await say.press("Enter");
  await f.getByRole("button", { name: /Add a glass of water/ }).click();
  await page.screenshot({ path: "output/playwright/ambitious.png" });
  const nav = async (name: string) =>
    f.locator("nav").getByRole("button", { name, exact: true }).click();
  await nav("All tasks");
  await expect(
    page.getByRole("button", { name: /Edit Read notes/i }),
  ).toBeVisible();
  await page.getByLabel("Search tasks").fill("stretch");
  await expect(
    page.locator(".taskName").filter({ hasText: /stretch/i }),
  ).toHaveCount(1);
  await page.getByLabel("Search tasks").clear();
  await nav("Calendar");
  await page.screenshot({ path: "output/playwright/calendar.png" });
  for (const name of ["Hours", "Month", "List"])
    await f.getByRole("button", { name, exact: true }).click();
  await f.getByRole("button", { name: "Add event", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New event" });
  await dialog.getByLabel("What it is").fill("Studio rehearsal");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await nav("Today");
  const rehearsal = page
    .locator(".taskName")
    .filter({ hasText: "Studio rehearsal" });
  await expect(rehearsal).toHaveCount(1);
  await page
    .getByRole("button", { name: "Complete Studio rehearsal", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Reopen Studio rehearsal", exact: true })
    .click();
  await expect(rehearsal).toHaveCount(1);
  await nav("Goals");
  const goal = f.getByLabel("Add a goal", { exact: true });
  await goal.fill("Finish the course");
  await goal.press("Enter");
  await nav("Habits");
  const habit = f.getByLabel("New habit", { exact: true });
  await habit.fill("Morning walk");
  await habit.press("Enter");
  await nav("Workout");
  const log = f.getByLabel("Log a set");
  await log.fill("bench 50 kg x 5");
  await log.press("Enter");
  await page.screenshot({ path: "output/playwright/ambitious-workout.png" });
  await nav("Focus timer");
  await f.getByRole("button", { name: "Countdown", exact: true }).click();
  await f
    .getByRole("button", { name: /^Start/ })
    .first()
    .click();
  await f.getByRole("button", { name: "Pause", exact: true }).click();
  await f.getByRole("button", { name: "Resume", exact: true }).click();
  await f.getByRole("button", { name: "Finish and save", exact: true }).click();
  await nav("Journal");
  await f.getByPlaceholder("Write a few lines").fill("Synthetic entry");
  await nav("Settings");
  await expect(page.getByRole("button", { name: "Synced" })).toBeVisible();
  const state = async () =>
    page.evaluate(
      async () =>
        (await (await fetch("http://127.0.0.1:8788/planner")).json()).data,
    );
  await expect
    .poll(async () => JSON.stringify((await state())?.journal))
    .toContain("Synthetic entry");
  const saved = await state();
  expect(saved.items.length).toBe(2);
  expect(saved.items.some((t: { repeat: unknown }) => !!t.repeat)).toBeTruthy();
  expect(saved.goals.length).toBe(1);
  expect(saved.habits.length).toBe(1);
  expect(saved.workout.sessions[0].sets.length).toBeGreaterThan(0);
  expect(Object.keys(saved.water)).toHaveLength(1);
  expect(JSON.stringify(saved.journal)).toContain("Synthetic entry");
  expect(JSON.stringify(saved.items)).not.toContain("tracker:");
  const download = page.waitForEvent("download");
  await f.getByRole("button", { name: "Download a backup" }).click();
  const backup = await download;
  expect(backup.suggestedFilename()).toMatch(/json$/);
  for (let i = 0; i < 2; i++) {
    const file = page.waitForEvent("filechooser");
    await f
      .getByRole("button", { name: "Add events from a calendar file" })
      .click();
    await (
      await file
    ).setFiles({
      name: "events.ics",
      mimeType: "text/calendar",
      buffer: Buffer.from(
        [
          "BEGIN:VCALENDAR",
          "VERSION:2.0",
          "BEGIN:VEVENT",
          "UID:meet-2027",
          "SUMMARY:Sample seminar",
          "DTSTART:20270709T030000Z",
          "DTEND:20270709T040000Z",
          "END:VEVENT",
          "END:VCALENDAR",
        ].join("\r\n"),
      ),
    });
    await expect(
      f.getByText(i ? /already in your plan/ : /Added 1 event/).first(),
    ).toBeVisible();
  }
  await expect(page.getByRole("button", { name: "Synced" })).toBeVisible();
  expect(
    (await state()).items.filter((x: { uid: string }) => x.uid === "meet-2027"),
  ).toMatchObject([{ time: 510, dur: 60 }]);
  const calendar = page.waitForEvent("download");
  await f
    .getByRole("button", { name: "Save the plan as a calendar file" })
    .click();
  expect((await calendar).suggestedFilename()).toMatch(/ics$/);
  const restore = page.waitForEvent("filechooser");
  await f.getByRole("button", { name: "Load a backup", exact: true }).click();
  await (await restore).setFiles(await backup.path());
  await f.getByRole("button", { name: "Replace with backup" }).click();
  await expect(page.getByRole("button", { name: "Synced" })).toBeVisible();
  await expect.poll(async () => (await state()).items).toEqual(saved.items);
  const other = await browser.newPage({
    viewport: { width: 390, height: 844 },
  });
  try {
    const mobile = await enter(other);
    await expect(
      mobile.getByLabel("Type your day in one sentence"),
    ).toBeVisible();
    await other.screenshot({ path: "output/playwright/ambitious-mobile.png" });
    await other.context().setOffline(true);
    const input = mobile.getByLabel("Type your day in one sentence");
    await input.fill("Sketch every Friday");
    await input.press("Enter");
    await expect(other.getByText(/Offline · Saved here/)).toBeVisible();
    await nav("Today");
    await say.fill("Print handouts every Sunday");
    await say.press("Enter");
    await expect
      .poll(async () => JSON.stringify(await state()))
      .toContain("Print handouts");
    await expect(page.getByRole("button", { name: "Synced" })).toBeVisible();
    await other.context().setOffline(false);
    await other.getByText("Two versions").click();
    other.once("dialog", (d) => d.accept());
    await other.getByText("Keep cloud version").click();
    await expect(other.getByRole("button", { name: "Synced" })).toBeVisible();
    expect(JSON.stringify(await state())).toContain("Print handouts");
  } finally {
    await other.close();
  }
  await nav("Calendar");
  const search = f.getByLabel(
    "Search plan, goals, habits, workouts and journal",
  );
  await f.getByRole("button", { name: "List", exact: true }).click();
  await f
    .getByRole("checkbox", { name: /Mark done: Refine onboarding/ })
    .click();
  const linkedStatus = () =>
    page.evaluate(async () => {
      const { tasks } = await (
        await fetch("http://127.0.0.1:8788/state")
      ).json();
      return tasks.find(
        (t: { title: string }) => t.title === "Refine onboarding screens",
      ).status;
    });
  await expect.poll(linkedStatus).toBe("completed");
  await f
    .getByRole("checkbox", { name: /Mark not done: Refine onboarding/ })
    .click();
  await expect.poll(linkedStatus).toBe("pending");
  await search.fill("Read notes");
  await f
    .locator("button.result")
    .filter({ hasText: /Read notes/i })
    .click();
  await expect(
    page.getByRole("dialog").getByLabel("Title", { exact: true }),
  ).toHaveValue(/Read notes/i);
  await page.keyboard.press("Escape");
  await search.fill("Print handouts");
  await f
    .locator("button.result")
    .filter({ hasText: /Print handouts/i })
    .click();
  await expect(f.getByText("Copy to Tracker")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(errors).toEqual([]);
});

test("built workspace opens under the installed subpath offline with CSP", async ({
  page,
  context,
}) => {
  const base =
    "http://127.0.0.1:5182" +
    new URL(process.env.PUBLIC_SITE_URL || "https://example.invalid/test-path/")
      .pathname;
  const violations: string[] = [];
  page.on("pageerror", (e) => violations.push(e.message));
  page.on("console", (msg) => {
    if (
      msg.type() === "error" &&
      msg.text().includes("Content Security Policy")
    )
      violations.push(msg.text().slice(0, 110));
  });
  await page.goto(base + "#Today");
  await expect(page.getByText("Continue with Google")).toBeVisible();
  await page.evaluate(async (settings) => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise((resolve) =>
        navigator.serviceWorker.addEventListener("controllerchange", resolve, {
          once: true,
        }),
      );
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open("tracker:" + location.pathname);
      open.onupgradeneeded = () => open.result.createObjectStore("device");
      open.onsuccess = () => {
        const tx = open.result.transaction("device", "readwrite");
        tx.objectStore("device").put(
          {
            state: { tasks: [], notices: [], synced: 0, vapid: "", settings },
            queue: [],
          },
          "work",
        );
        tx.oncomplete = () => {
          open.result.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
    });
  }, defaults());
  await context.setOffline(true);
  await page.reload();
  const f = page;
  await f
    .getByLabel("Type your day in one sentence")
    .fill("Read tomorrow at noon");
  await f.getByLabel("Type your day in one sentence").press("Enter");
  await f.locator("nav").getByText("Workout").click();
  await expect(f.getByLabel("Log a set")).toBeVisible();
  await page.reload();
  await expect(f.getByLabel("Log a set")).toBeVisible();
  await f.locator("nav").getByText("Today").click();
  await expect(f.getByLabel("Type your day in one sentence")).toBeVisible();
  expect(violations).toEqual([]);
});
