import { revalidatePath } from "next/cache";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  softDeleteFoodAction,
  toggleFavoriteFoodAction,
} from "@/features/foods/actions";
import { initialFoodActionState } from "@/features/foods/types";
import { createServerSupabaseClient } from "@/lib/supabase/server";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: vi.fn(),
}));

describe("food library actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns a safe favorite error and does not revalidate when Supabase rejects the write", async () => {
    mockSupabaseMutation({
      error: { message: "violates row-level security policy" },
      data: null,
    });

    const result = await toggleFavoriteFoodAction("food-1", true, initialFoodActionState);

    expect(result).toEqual({
      status: "error",
      message: "The favorite status could not be updated. Please try again.",
    });
    expect(result.message).not.toContain("row-level security");
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("revalidates Foods and Today after a successful favorite update", async () => {
    mockSupabaseMutation({
      error: null,
      data: { id: "food-1" },
    });

    const result = await toggleFavoriteFoodAction("food-1", true, initialFoodActionState);

    expect(result.status).toBe("success");
    expect(revalidatePath).toHaveBeenCalledWith("/foods");
    expect(revalidatePath).toHaveBeenCalledWith("/today");
  });

  it("returns a safe delete error and does not revalidate when Supabase rejects the delete", async () => {
    mockSupabaseMutation({
      error: { message: "permission denied for table foods" },
      data: null,
    });

    const result = await softDeleteFoodAction("food-1", initialFoodActionState);

    expect(result).toEqual({
      status: "error",
      message: "The food could not be deleted. Please try again.",
    });
    expect(result.message).not.toContain("permission denied");
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("revalidates Foods and Today after a successful food delete", async () => {
    mockSupabaseMutation({
      error: null,
      data: { id: "food-1" },
    });

    const result = await softDeleteFoodAction("food-1", initialFoodActionState);

    expect(result.status).toBe("success");
    expect(revalidatePath).toHaveBeenCalledWith("/foods");
    expect(revalidatePath).toHaveBeenCalledWith("/today");
  });
});

function mockSupabaseMutation(result: { data: unknown; error: unknown }) {
  const builder = createMutationBuilder(result);

  vi.mocked(createServerSupabaseClient).mockResolvedValue({
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: { user: { id: "user-1" } },
        error: null,
      }),
    },
    from: vi.fn(() => builder),
  } as never);
}

function createMutationBuilder(result: { data: unknown; error: unknown }) {
  const builder = {
    eq: vi.fn(() => builder),
    is: vi.fn(() => builder),
    maybeSingle: vi.fn().mockResolvedValue(result),
    select: vi.fn(() => builder),
    update: vi.fn(() => builder),
  };

  return builder;
}
