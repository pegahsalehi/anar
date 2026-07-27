import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";

const mobileWidths = [320, 360, 375, 390, 412];
const desktopWidths = [1024, 1280, 1440, 1920];

test.describe("desktop History chart regression", () => {
  test.skip(({ isMobile }) => isMobile);

  for (const width of desktopWidths) {
    test(`keeps chart tooltip interactions in bounds at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 1024 ? 768 : 900 });
      await page.setContent(historyFixture());

      await expectNoHorizontalOverflow(page);

      const friday = page.getByRole("button", { name: /^Fri, 2026-07-24\./ });
      const fridayTooltip = friday.getByTestId("weekly-progress-tooltip");

      await expect(fridayTooltip).toContainText("Friday, July 24, 2026");
      await expect(fridayTooltip).toContainText("Consumed:");
      await expect(fridayTooltip).toContainText("1,589 cal");
      await expect(fridayTooltip).toContainText("Target:");
      await expect(fridayTooltip).toContainText("1,600 cal");
      await expect(fridayTooltip).toContainText("Status:");
      await expect(fridayTooltip).toContainText("Below target");
      await expect(fridayTooltip).toContainText("Complete:");
      await expect(fridayTooltip).toContainText("99%");

      await friday.hover();
      await expect(fridayTooltip).toHaveCSS("opacity", "1");
      await expectTooltipWithinViewport(page, fridayTooltip);

      await friday.focus();
      await expect(fridayTooltip).toHaveCSS("opacity", "1");

      for (const label of ["Mon", "Sun"]) {
        const edgeButton = page.getByRole("button", {
          name: new RegExp(`^${label}, 2026-07-`),
        });
        const edgeTooltip = edgeButton.getByTestId("weekly-progress-tooltip");

        await edgeButton.hover();
        await expect(edgeTooltip).toHaveCSS("opacity", "1");
        await expectTooltipWithinViewport(page, edgeTooltip);
      }

      let requestCount = 0;
      page.on("request", () => {
        requestCount += 1;
      });

      await friday.click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      expect(requestCount).toBe(0);

      await page.getByRole("button", { name: "July 21, 2026, 2 logged foods. View details." }).click();
      await expect(page.getByRole("dialog", { name: "July 21, 2026" })).toBeVisible();
      await expectNoHorizontalOverflow(page);
    });
  }
});

test.describe("mobile History overflow regression", () => {
  test.skip(({ isMobile }) => !isMobile);

  for (const width of mobileWidths) {
    test(`does not expose horizontal document overflow at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.setContent(historyFixture());

      await expect(page.getByRole("heading", { name: "History" })).toBeVisible();
      await expect(page.getByText("July 2026")).toBeVisible();
      await expect(page.getByRole("tabpanel", { name: "Calories weekly progress chart" }))
        .toBeVisible();

      await expectNoHorizontalOverflow(page);

      await page.evaluate(() => {
        window.scrollTo({ left: 200, top: window.scrollY });
      });
      expect(await page.evaluate(() => window.scrollX)).toBe(0);

      const verticalScroll = await page.evaluate(() => {
        const scrollingElement = document.scrollingElement ?? document.documentElement;
        const canScrollVertically = scrollingElement.scrollHeight > scrollingElement.clientHeight;
        scrollingElement.scrollTop = 200;

        return {
          canScrollVertically,
          scrollTop: scrollingElement.scrollTop,
          scrollX: window.scrollX,
        };
      });

      expect(verticalScroll.canScrollVertically).toBe(true);
      expect(verticalScroll.scrollX).toBe(0);

      await page.getByRole("tab", { name: "Protein" }).click();
      await expect(page.getByRole("tabpanel", { name: "Protein weekly progress chart" }))
        .toBeVisible();

      await expect(page.getByRole("link", { name: "Previous week" })).toHaveAttribute(
        "href",
        "/history?week=2026-07-13",
      );
      await expect(page.getByRole("link", { name: "Next week" })).toHaveAttribute(
        "href",
        "/history?week=2026-07-27",
      );

      await page.getByRole("button", { name: "July 21, 2026, 2 logged foods. View details." }).click();
      const dialog = page.getByRole("dialog", { name: "July 21, 2026" });
      await expect(dialog).toBeVisible();

      const dialogBox = await dialog.boundingBox();
      expect(dialogBox?.x ?? 0).toBeGreaterThanOrEqual(0);
      expect((dialogBox?.x ?? 0) + (dialogBox?.width ?? 0)).toBeLessThanOrEqual(width + 1);

      await expectNoHorizontalOverflow(page);
    });
  }

  test("shows chart nutrition details without opening Logged Foods on mobile", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.setContent(historyFixture());

    await page.getByRole("button", { name: /^Fri, 2026-07-24\./ }).click();

    const details = page.getByTestId("weekly-progress-mobile-details");
    await expect(details).toBeVisible();
    await expect(details).toContainText("Friday, July 24, 2026");
    await expect(details).toContainText(/Consumed:\s*1,589 cal/);
    await expect(details).toContainText(/Target:\s*1,600 cal/);
    await expect(details).toContainText(/Status:\s*Below target/);
    await expect(details).toContainText(/Complete:\s*99%/);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.getByRole("button", { name: /^Sat, 2026-07-25\./ }).click();
    await expect(details).toContainText("Saturday, July 25, 2026");
    await expect(details).toContainText(/Consumed:\s*2,000 cal/);

    await page.getByRole("tab", { name: "Protein" }).click();
    await expect(details).toContainText(/Consumed:\s*120 g/);
    await expect(details).toContainText(/Target:\s*110 g/);

    await page.getByRole("button", { name: "Close chart details" }).click();
    await expect(details).toHaveCount(0);

    await page.getByRole("button", { name: "July 21, 2026, 2 logged foods. View details." }).click();
    await expect(page.getByRole("dialog", { name: "July 21, 2026" })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });
});

async function expectNoHorizontalOverflow(page: import("@playwright/test").Page) {
  const dimensions = await page.evaluate(() => ({
    viewportWidth: document.documentElement.clientWidth,
    documentScrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
    scrollX: window.scrollX,
  }));

  expect(dimensions.documentScrollWidth).toBeLessThanOrEqual(
    dimensions.viewportWidth + 1,
  );
  expect(dimensions.bodyScrollWidth).toBeLessThanOrEqual(dimensions.viewportWidth + 1);
  expect(dimensions.scrollX).toBe(0);
}

async function expectTooltipWithinViewport(
  page: import("@playwright/test").Page,
  tooltip: import("@playwright/test").Locator,
) {
  const [box, viewportWidth] = await Promise.all([
    tooltip.boundingBox(),
    page.evaluate(() => document.documentElement.clientWidth),
  ]);

  expect(box?.x ?? 0).toBeGreaterThanOrEqual(0);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(viewportWidth + 1);
}

function historyFixture() {
  const css = readFileSync(resolveBuiltCssPath(), "utf8");
  const chartButtons = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    .map((label, index) => chartButton(label, index))
    .join("");

  return `<!doctype html>
    <html>
      <head>
        <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
        <style>${css}</style>
      </head>
      <body>
        <main class="mx-auto w-full max-w-6xl px-4 pb-10 pt-4 sm:px-6 sm:pt-6 lg:px-8">
          <div class="min-w-0 overflow-x-clip space-y-7">
            <header>
              <h1 class="text-[1.75rem] font-semibold leading-tight text-foreground sm:text-3xl">History</h1>
              <p class="mt-2 text-sm text-muted-foreground">Review days that have at least one logged food.</p>
            </header>
            <article aria-label="Logging streak: 1 day" class="relative w-full min-w-0 overflow-hidden rounded-[16px] border border-white/10 bg-[#07111F] p-3 text-white">
              <h2 class="text-base font-semibold leading-tight">Logging streak</h2>
              <ol class="relative mt-3 grid grid-cols-7 gap-0.5">
                ${["M", "T", "W", "T", "F", "S", "S"].map((day) => `<li class="relative z-10 flex flex-col items-center gap-1"><span class="flex h-[1.125rem] w-[1.125rem] items-center justify-center rounded-full border border-white/30"></span><span class="text-[0.68rem]">${day}</span></li>`).join("")}
              </ol>
            </article>
            <div class="grid min-w-0 gap-6 xl:grid-cols-[22rem_minmax(0,1fr)]">
              <section class="min-w-0 rounded-md border border-border bg-card p-5 shadow-sm">
                <h2 class="font-semibold text-card-foreground">July 2026</h2>
                <div class="mt-5 grid grid-cols-7 gap-2 text-center text-xs font-medium text-muted-foreground">
                  ${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => `<div>${day}</div>`).join("")}
                </div>
                <div class="mt-3 grid grid-cols-7 gap-2">
                  ${Array.from({ length: 28 }, (_, index) => calendarCell(index + 1)).join("")}
                </div>
              </section>
              <section class="min-w-0 rounded-md border border-border bg-card p-5 shadow-sm">
                <div class="flex min-w-0 flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div class="min-w-0">
                    <p class="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Weekly progress</p>
                    <h2 class="mt-1 text-xl font-semibold text-card-foreground">Jul 20-26, 2026</h2>
                  </div>
                  <div class="flex min-w-0 items-center gap-2">
                    <a aria-label="Previous week" class="inline-flex min-h-10 items-center justify-center gap-2 rounded-sm border border-border px-3 py-2 text-sm font-semibold" href="/history?week=2026-07-13">Prev</a>
                    <a aria-label="Next week" class="inline-flex min-h-10 items-center justify-center gap-2 rounded-sm border border-border px-3 py-2 text-sm font-semibold" href="/history?week=2026-07-27">Next</a>
                  </div>
                </div>
                <div aria-label="Select nutrition metric" class="mt-5 grid min-w-0 grid-cols-2 gap-2 rounded-md border border-soft-border bg-surface-soft p-1 sm:grid-cols-4" role="tablist">
                  ${["Calories", "Protein", "Carbs", "Fat"].map((metric) => `<button aria-controls="${metric.toLowerCase()}-panel" aria-selected="${metric === "Calories"}" class="min-h-10 rounded-sm px-3 text-sm font-semibold" data-metric-tab="${metric.toLowerCase()}" role="tab" type="button">${metric}</button>`).join("")}
                </div>
                <div aria-label="Calories weekly progress chart" class="mt-6 min-w-0" role="tabpanel">
                  <div id="mobile-chart-details-slot"></div>
                  <div class="grid min-w-0 grid-cols-7 gap-1.5 sm:gap-3">${chartButtons}</div>
                </div>
              </section>
            </div>
            <div style="height: 3000px"></div>
          </div>
        </main>
        <script>
          let selectedChartButton = null;
          let selectedMetric = "calories";

          const metricLabels = {
            calories: "Calories",
            protein: "Protein",
            carbs: "Carbs",
            fat: "Fat"
          };

          const metricFields = {
            calories: ["data-calories-consumed", "data-calories-target", "data-calories-status", "data-calories-complete"],
            protein: ["data-protein-consumed", "data-protein-target", "data-protein-status", "data-protein-complete"],
            carbs: ["data-carbs-consumed", "data-carbs-target", "data-carbs-status", "data-carbs-complete"],
            fat: ["data-fat-consumed", "data-fat-target", "data-fat-status", "data-fat-complete"]
          };

          function renderChartDetails(button) {
            const slot = document.querySelector("#mobile-chart-details-slot");
            if (!slot) return;
            if (!button) {
              slot.innerHTML = "";
              return;
            }
            const [consumedKey, targetKey, statusKey, completeKey] = metricFields[selectedMetric];
            slot.innerHTML = '<div aria-label="Selected chart day details" aria-live="polite" class="mb-4 min-w-0 rounded-md border border-border bg-surface-soft p-3 text-sm text-foreground sm:hidden" data-testid="weekly-progress-mobile-details" role="region"><div class="flex min-w-0 items-start justify-between gap-3"><dl class="min-w-0 space-y-1"><div><dt class="sr-only">Date</dt><dd class="font-semibold">' + button.dataset.formattedDate + '</dd></div><div class="flex min-w-0 flex-wrap gap-x-1"><dt class="font-medium text-muted-foreground">Consumed:</dt><dd>' + button.getAttribute(consumedKey) + '</dd></div><div class="flex min-w-0 flex-wrap gap-x-1"><dt class="font-medium text-muted-foreground">Target:</dt><dd>' + button.getAttribute(targetKey) + '</dd></div><div class="flex min-w-0 flex-wrap gap-x-1"><dt class="font-medium text-muted-foreground">Status:</dt><dd>' + button.getAttribute(statusKey) + '</dd></div><div class="flex min-w-0 flex-wrap gap-x-1"><dt class="font-medium text-muted-foreground">Complete:</dt><dd>' + button.getAttribute(completeKey) + '</dd></div></dl><button aria-label="Close chart details" class="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm text-muted-foreground" type="button">Close</button></div></div>';
          }

          document.addEventListener("click", (event) => {
            const tab = event.target.closest("[data-metric-tab]");
            if (tab) {
              selectedMetric = tab.getAttribute("data-metric-tab");
              document.querySelector("[role=tabpanel]").setAttribute("aria-label", metricLabels[selectedMetric] + " weekly progress chart");
              renderChartDetails(selectedChartButton);
              return;
            }

            if (event.target.closest("[aria-label='Close chart details']")) {
              selectedChartButton?.setAttribute("aria-expanded", "false");
              selectedChartButton = null;
              renderChartDetails(null);
              return;
            }

            const chartButton = event.target.closest("[data-chart-button]");
            if (chartButton) {
              if (selectedChartButton === chartButton) {
                chartButton.setAttribute("aria-expanded", "false");
                selectedChartButton = null;
                renderChartDetails(null);
                return;
              }

              selectedChartButton?.setAttribute("aria-expanded", "false");
              selectedChartButton = chartButton;
              selectedChartButton.setAttribute("aria-expanded", "true");
              renderChartDetails(chartButton);
              return;
            }

            const target = event.target.closest("[data-open-dialog]");
            if (!target) return;
            document.body.insertAdjacentHTML("beforeend", '<div aria-labelledby="history-day-details-title" aria-modal="true" class="fixed inset-0 z-50 flex items-center justify-center bg-foreground/25 px-[max(0.75rem,env(safe-area-inset-left))] py-[max(0.75rem,env(safe-area-inset-top))]" role="dialog"><div class="max-h-[min(28rem,calc(100svh-1.5rem))] w-full max-w-[20rem] overflow-hidden rounded-md border border-border bg-card shadow-soft"><h2 class="px-4 py-3 text-lg font-semibold" id="history-day-details-title">July 21, 2026</h2><div class="px-4 py-2 text-sm">Feta cheese Coop <span>23 g</span></div></div></div>');
          });
        </script>
      </body>
    </html>`;
}

function resolveBuiltCssPath() {
  const cssDir = resolve(process.cwd(), ".next/static/css");
  const cssFile = readdirSync(cssDir).find((file) => file.endsWith(".css"));

  if (!cssFile) {
    throw new Error("No built Next.js CSS file found under .next/static/css.");
  }

  return join(cssDir, cssFile);
}

function calendarCell(day: number) {
  if (day === 21) {
    return `<button aria-label="July 21, 2026, 2 logged foods. View details." class="relative flex aspect-square items-center justify-center rounded-md border border-transparent bg-primary/15 text-sm font-semibold ring-1 ring-primary/30" data-open-dialog title="2 logged foods - View details" type="button">${day}</button>`;
  }

  return `<div aria-label="July ${day}, 2026" class="relative flex aspect-square items-center justify-center rounded-md border border-transparent bg-surface-muted text-sm font-semibold">${day}</div>`;
}

function chartButton(label: string, index: number) {
  const edgeClass = index === 0 ? "left-0" : index === 6 ? "right-0" : "left-1/2 -translate-x-1/2";
  const date = `2026-07-${20 + index}`;
  const formattedDate = [
    "Monday, July 20, 2026",
    "Tuesday, July 21, 2026",
    "Wednesday, July 22, 2026",
    "Thursday, July 23, 2026",
    "Friday, July 24, 2026",
    "Saturday, July 25, 2026",
    "Sunday, July 26, 2026",
  ][index];
  const caloriesConsumed = index === 4 ? "1,589 cal" : index === 5 ? "2,000 cal" : "100 cal";
  const caloriesTarget = index === 4 || index === 5 ? "1,600 cal" : "200 cal";
  const caloriesStatus = index === 5 ? "Above target" : "Below target";
  const caloriesComplete = index === 4 ? "99%" : index === 5 ? "125%" : "50%";
  const proteinConsumed = index === 5 ? "120 g" : "67 g";
  const proteinTarget = "110 g";
  const proteinStatus = index === 5 ? "Above target" : "Below target";
  const proteinComplete = index === 5 ? "109%" : "61%";

  return `<button aria-expanded="false" aria-label="${label}, ${date}. ${date}: consumed ${caloriesConsumed}, target ${caloriesTarget}, ${caloriesStatus.toLowerCase()}, ${caloriesComplete} complete. ${caloriesStatus}" class="group relative flex min-w-0 flex-col items-center gap-2 rounded-sm p-1.5 outline-none transition" data-calories-complete="${caloriesComplete}" data-calories-consumed="${caloriesConsumed}" data-calories-status="${caloriesStatus}" data-calories-target="${caloriesTarget}" data-carbs-complete="0%" data-carbs-consumed="0 g" data-carbs-status="Below target" data-carbs-target="275 g" data-chart-button data-fat-complete="0%" data-fat-consumed="0 g" data-fat-status="Below target" data-fat-target="78 g" data-formatted-date="${formattedDate}" data-protein-complete="${proteinComplete}" data-protein-consumed="${proteinConsumed}" data-protein-status="${proteinStatus}" data-protein-target="${proteinTarget}" type="button">
    <span class="pointer-events-none absolute bottom-full z-20 mb-3 hidden w-48 rounded-sm border bg-card px-3 py-2 text-left text-xs leading-5 text-foreground opacity-0 shadow-soft transition sm:block group-hover:opacity-100 group-focus-visible:opacity-100 ${edgeClass}" data-testid="weekly-progress-tooltip">
      <dl class="min-w-0 space-y-1">
        <div><dt class="sr-only">Date</dt><dd class="font-semibold">${formattedDate}</dd></div>
        <div class="flex min-w-0 flex-wrap gap-x-1"><dt class="font-medium text-muted-foreground">Consumed:</dt><dd>${caloriesConsumed}</dd></div>
        <div class="flex min-w-0 flex-wrap gap-x-1"><dt class="font-medium text-muted-foreground">Target:</dt><dd>${caloriesTarget}</dd></div>
        <div class="flex min-w-0 flex-wrap gap-x-1"><dt class="font-medium text-muted-foreground">Status:</dt><dd>${caloriesStatus}</dd></div>
        <div class="flex min-w-0 flex-wrap gap-x-1"><dt class="font-medium text-muted-foreground">Complete:</dt><dd>${caloriesComplete}</dd></div>
      </dl>
    </span>
    <span class="relative flex h-44 w-full items-end rounded-sm border border-border bg-background p-1.5 sm:h-56"><span class="relative z-0 w-full rounded-t-sm transition-all" style="height:50%;background:#55DCA4"></span></span>
    <span class="flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold sm:h-9 sm:w-9 bg-surface-muted text-muted-foreground">${label.slice(0, 1)}</span>
  </button>`;
}
