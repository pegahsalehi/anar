import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";

test.describe("Food image upload regression", () => {
  test("prepares a large image without DataTransfer and submits once", async ({ page, isMobile }) => {
    await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1280, height: 720 });
    await page.setContent(foodFormFixture());

    await page.getByLabel("Food name").fill("Walnuts");
    await page.getByLabel("Calories").fill("654");
    await page.getByLabel("Protein").fill("15.2");
    await page.getByLabel("Carbs").fill("13.7");
    await page.getByLabel("Fat").fill("65.2");
    await page.locator('input[type="file"]').setInputFiles({
      buffer: Buffer.alloc(900_000, 1),
      mimeType: "image/jpeg",
      name: "large-camera.jpg",
    });

    await expect(page.getByText("Ready to upload")).toBeVisible();
    await expect(page.getByAltText("Create food preview")).toHaveAttribute("src", /blob:/);
    await expect(page.getByText("Image request was too large")).toHaveCount(0);

    await page.getByRole("button", { name: "Save food" }).click();
    await page.getByRole("button", { name: "Saving..." }).click({ force: true });

    await expect(page.getByTestId("submit-count")).toHaveText("1");
    await expect(page.getByText("Saved")).toBeVisible();
    await expectNoHorizontalOverflow(page);
    expect(await page.evaluate(() => globalThis.DataTransfer)).toBeUndefined();
  });

  test("uses the decode fallback path without overflowing the layout", async ({ page, isMobile }) => {
    await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1280, height: 720 });
    await page.setContent(foodFormFixture());

    await page.locator('input[type="file"]').setInputFiles({
      buffer: Buffer.alloc(700_000, 2),
      mimeType: "image/jpeg",
      name: "fallback-camera.jpg",
    });

    await expect(page.getByText("Ready to upload")).toBeVisible();
    await expect(page.getByTestId("decode-path")).toHaveText("html-image-fallback");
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

function foodFormFixture() {
  const css = readFileSync(resolveBuiltCssPath(), "utf8");

  return `<!doctype html>
    <html>
      <head>
        <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
        <style>${css}</style>
      </head>
      <body>
        <main class="mx-auto w-full max-w-3xl px-4 py-4">
          <form class="grid min-w-0 gap-4 rounded-md border border-border bg-card p-4 shadow-sm" data-testid="food-form">
            <div class="grid gap-4">
              <div class="relative aspect-[16/9] min-h-[8.75rem] overflow-hidden rounded-md border border-soft-border bg-surface-soft">
                <img alt="Create food preview" class="h-full w-full object-cover" src="/images/empty-states/food.png" />
                <label class="absolute inset-x-3 bottom-3 inline-flex min-h-10 cursor-pointer items-center justify-center rounded-md border border-soft-border bg-card/95 px-3 py-2 text-sm font-semibold">
                  Choose image
                  <input accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,.heic,.heif" class="sr-only" type="file" />
                </label>
              </div>
              <p class="text-xs leading-5 text-muted-foreground" data-testid="image-status">Choose an image</p>
              <p class="sr-only" data-testid="decode-path"></p>
            </div>
            <label class="block text-sm font-semibold">Food name<input class="mt-1.5 min-h-11 w-full rounded-md border border-border bg-surface-soft px-3" name="name" /></label>
            <div class="grid grid-cols-2 gap-2.5">
              ${["Calories", "Protein", "Carbs", "Fat"].map((label) => `<label class="block text-sm font-semibold">${label}<input class="mt-1.5 min-h-11 w-full rounded-md border border-border bg-surface-soft px-3" name="${label.toLowerCase()}" /></label>`).join("")}
            </div>
            <button class="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-70" type="submit">Save food</button>
            <p>Submissions: <span data-testid="submit-count">0</span></p>
          </form>
        </main>
        <script>
          Object.defineProperty(globalThis, "DataTransfer", {
            configurable: true,
            value: undefined
          });

          const form = document.querySelector("form");
          const input = document.querySelector('input[type="file"]');
          const status = document.querySelector("[data-testid=image-status]");
          const preview = document.querySelector("img");
          const submitCount = document.querySelector("[data-testid=submit-count]");
          const decodePath = document.querySelector("[data-testid=decode-path]");
          let preparedOriginal = null;
          let preparedThumbnail = null;
          let locked = false;

          input.addEventListener("change", async () => {
            const file = input.files?.[0];
            if (!file) return;
            status.textContent = "Reading image...";
            await new Promise((resolve) => setTimeout(resolve, 10));
            status.textContent = "Resizing image...";
            await new Promise((resolve) => setTimeout(resolve, 10));
            decodePath.textContent = file.name.includes("fallback") ? "html-image-fallback" : "createImageBitmap";
            preparedOriginal = new File(["prepared"], "prepared.webp", { type: "image/webp" });
            preparedThumbnail = new File(["thumb"], "prepared-thumb.webp", { type: "image/webp" });
            preview.src = URL.createObjectURL(preparedOriginal);
            status.textContent = "Ready to upload";
          });

          form.addEventListener("submit", (event) => {
            event.preventDefault();
            if (locked || !preparedOriginal || !preparedThumbnail) return;
            locked = true;
            form.querySelector("button").disabled = true;
            form.querySelector("button").textContent = "Saving...";
            const formData = new FormData(form);
            formData.delete("image");
            formData.delete("thumbnail");
            formData.append("image", preparedOriginal);
            formData.append("thumbnail", preparedThumbnail);
            submitCount.textContent = String(Number(submitCount.textContent) + 1);
            setTimeout(() => {
              form.querySelector("button").textContent = "Saved";
            }, 500);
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
