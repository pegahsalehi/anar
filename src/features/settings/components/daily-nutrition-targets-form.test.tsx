import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DailyNutritionTargetsForm } from "@/features/settings/components/daily-nutrition-targets-form";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: vi.fn(),
  }),
}));

vi.mock("@/features/settings/actions", () => ({
  saveDailyNutritionTargetsAction: vi.fn(),
}));

describe("DailyNutritionTargetsForm", () => {
  it("renders a compact responsive targets layout without hatched nutrient panels", () => {
    const { container } = render(
      <DailyNutritionTargetsForm
        effectiveDate="2026-07-22"
        initialValues={{
          caloriesTarget: 1600,
          proteinTarget: 105,
          carbohydratesTarget: 205,
          fatTarget: 60,
        }}
      />,
    );

    expect(screen.getByRole("button", { name: /Daily nutrition targets/ })).toBeInTheDocument();
    expect(screen.getByText("Effective 2026-07-22")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save targets" })).toBeInTheDocument();

    const grid = container.querySelector(".grid.grid-cols-2.xl\\:grid-cols-4");
    expect(grid).toBeInTheDocument();
    expect(grid).not.toHaveClass("grid-cols-1");
    expect(container.innerHTML).not.toContain("repeating-linear-gradient");

    for (const fieldName of [
      "caloriesTarget",
      "proteinTarget",
      "carbohydratesTarget",
      "fatTarget",
    ]) {
      expect(container.querySelector(`input[name="${fieldName}"]`)).toBeInTheDocument();
    }
  });

});
