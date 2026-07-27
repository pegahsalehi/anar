import { describe, expect, it } from "vitest";
import nextConfig, { foodImageServerActionBodySizeLimit } from "./next.config";
import {
  maxFoodImageSizeBytes,
  maxFoodThumbnailSizeBytes,
} from "@/lib/storage/food-images";

const multipartOverheadBudgetBytes = 192 * 1024;

describe("Next.js upload limits", () => {
  it("sets a bounded Server Action body limit for prepared food images", () => {
    expect(nextConfig.experimental?.serverActions?.bodySizeLimit).toBe(
      foodImageServerActionBodySizeLimit,
    );

    const bodyLimitBytes = parseMegabyteLimit(foodImageServerActionBodySizeLimit);
    const maximumValidFoodImageRequestBytes =
      maxFoodImageSizeBytes + maxFoodThumbnailSizeBytes + multipartOverheadBudgetBytes;

    expect(maximumValidFoodImageRequestBytes).toBeLessThan(bodyLimitBytes);
    expect(bodyLimitBytes).toBe(2 * 1024 * 1024);
  });

  it("keeps application-level food image limits below the framework parser limit", () => {
    const bodyLimitBytes = parseMegabyteLimit(foodImageServerActionBodySizeLimit);

    expect(maxFoodImageSizeBytes).toBe(1024 * 1024);
    expect(maxFoodThumbnailSizeBytes).toBe(256 * 1024);
    expect(maxFoodImageSizeBytes + maxFoodThumbnailSizeBytes).toBeLessThan(bodyLimitBytes);
  });
});

function parseMegabyteLimit(value: string) {
  const match = /^(\d+)mb$/i.exec(value);

  if (!match) {
    throw new Error(`Unsupported test limit format: ${value}`);
  }

  return Number(match[1]) * 1024 * 1024;
}
