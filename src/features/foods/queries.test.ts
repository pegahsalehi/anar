import { describe, expect, it } from "vitest";
import {
  decodeFoodPaginationCursor,
  encodeFoodPaginationCursor,
} from "@/features/foods/queries";

describe("food pagination cursors", () => {
  it("round-trips favorite-first ordering state", () => {
    const cursor = encodeFoodPaginationCursor({
      created_at: "2026-07-22T08:00:00.000Z",
      id: "00000000-0000-4000-8000-000000000001",
      is_favorite: true,
    });

    expect(decodeFoodPaginationCursor(cursor)).toEqual({
      createdAt: "2026-07-22T08:00:00.000Z",
      id: "00000000-0000-4000-8000-000000000001",
      isFavorite: true,
    });
  });

  it("rejects malformed cursors instead of trusting client input", () => {
    expect(decodeFoodPaginationCursor("not-base64-json")).toBeNull();
    expect(
      decodeFoodPaginationCursor(
        Buffer.from(JSON.stringify({ id: "food-1" }), "utf8").toString("base64url"),
      ),
    ).toBeNull();
  });
});
