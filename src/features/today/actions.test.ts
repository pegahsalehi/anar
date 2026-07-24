import { revalidatePath } from "next/cache";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  deleteFoodLogAction,
  updateFoodLogGramsAction,
} from "@/features/today/actions";
import { initialFoodLogActionState } from "@/features/today/types";
import { createServerSupabaseClient } from "@/lib/supabase/server";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: vi.fn(),
}));

describe("today food log actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns a safe update error and does not revalidate when Supabase rejects the write", async () => {
    mockSupabaseMutation({
      error: { message: "duplicate key value violates constraint" },
      data: null,
    });

    const result = await updateFoodLogGramsAction(
      "log-1",
      initialFoodLogActionState,
      gramsFormData("125"),
    );

    expect(result).toEqual({
      status: "error",
      message: "The food log could not be updated. Please try again.",
    });
    expect(result.message).not.toContain("duplicate key");
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("revalidates Today and History after a successful food log update", async () => {
    mockSupabaseMutation({
      error: null,
      data: { id: "log-1" },
    });

    const result = await updateFoodLogGramsAction(
      "log-1",
      initialFoodLogActionState,
      gramsFormData("125"),
    );

    expect(result.status).toBe("success");
    expect(revalidatePath).toHaveBeenCalledWith("/today");
    expect(revalidatePath).toHaveBeenCalledWith("/history");
  });

  it("returns a safe delete error and does not revalidate when Supabase rejects the delete", async () => {
    mockSupabaseMutation({
      error: { message: "permission denied for table food_logs" },
      data: null,
    });

    const result = await deleteFoodLogAction("log-1", initialFoodLogActionState);

    expect(result).toEqual({
      status: "error",
      message: "The food log could not be deleted. Please try again.",
    });
    expect(result.message).not.toContain("permission denied");
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("revalidates Today and History after a successful food log delete", async () => {
    mockSupabaseMutation({
      error: null,
      data: { id: "log-1" },
    });

    const result = await deleteFoodLogAction("log-1", initialFoodLogActionState);

    expect(result.status).toBe("success");
    expect(revalidatePath).toHaveBeenCalledWith("/today");
    expect(revalidatePath).toHaveBeenCalledWith("/history");
  });
});

function gramsFormData(grams: string) {
  const formData = new FormData();
  formData.set("grams", grams);
  return formData;
}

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
    delete: vi.fn(() => builder),
    eq: vi.fn(() => builder),
    maybeSingle: vi.fn().mockResolvedValue(result),
    select: vi.fn(() => builder),
    update: vi.fn(() => builder),
  };

  return builder;
}
