import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { WeeklyProgressChart } from "@/components/history/weekly-progress-chart";
import type { WeeklyProgressData } from "@/features/history/types";

describe("WeeklyProgressChart", () => {
  it("renders seven semantic day bars with complete accessible nutrition details", () => {
    render(<WeeklyProgressChart data={weeklyProgressData()} />);

    const bars = screen.getAllByTestId("weekly-progress-day-button");
    expect(bars).toHaveLength(7);

    const friday = screen.getByRole("button", { name: /^Fri, 2026-07-24\./ });
    expect(friday).toHaveAccessibleName(expect.stringContaining("consumed 1,589 cal"));
    expect(friday).toHaveAccessibleName(expect.stringContaining("target 1,600 cal"));
    expect(friday).toHaveAccessibleName(expect.stringContaining("below target"));
    expect(friday).toHaveAccessibleName(expect.stringContaining("99% complete"));
  });

  it("keeps the desktop tooltip content available for hover and keyboard focus", () => {
    render(<WeeklyProgressChart data={weeklyProgressData()} />);

    const tooltips = screen.getAllByTestId("weekly-progress-tooltip");
    expect(tooltips).toHaveLength(7);

    const fridayTooltip = tooltips[4];
    expect(fridayTooltip).toHaveClass(
      "hidden",
      "sm:block",
      "group-hover:opacity-100",
      "group-focus-visible:opacity-100",
    );
    expect(within(fridayTooltip).getByText("Friday, July 24, 2026")).toBeInTheDocument();
    expect(within(fridayTooltip).getByText("1,589 cal")).toBeInTheDocument();
    expect(within(fridayTooltip).getByText("1,600 cal")).toBeInTheDocument();
    expect(within(fridayTooltip).getByText("Below target")).toBeInTheDocument();
    expect(within(fridayTooltip).getByText("99%")).toBeInTheDocument();
  });

  it("shows, updates, and closes mobile tap details without rendering a dialog", async () => {
    const user = userEvent.setup();
    render(<WeeklyProgressChart data={weeklyProgressData()} />);

    expect(screen.queryByTestId("weekly-progress-mobile-details")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Fri, 2026-07-24\./ }));

    let details = screen.getByTestId("weekly-progress-mobile-details");
    expect(within(details).getByText("Friday, July 24, 2026")).toBeInTheDocument();
    expect(within(details).getByText("1,589 cal")).toBeInTheDocument();
    expect(within(details).getByText("1,600 cal")).toBeInTheDocument();
    expect(within(details).getByText("Below target")).toBeInTheDocument();
    expect(within(details).getByText("99%")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Sat, 2026-07-25\./ }));

    details = screen.getByTestId("weekly-progress-mobile-details");
    expect(within(details).getByText("Saturday, July 25, 2026")).toBeInTheDocument();
    expect(within(details).getByText("2,000 cal")).toBeInTheDocument();
    expect(within(details).getByText("Above target")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Sat, 2026-07-25\./ }));
    expect(screen.queryByTestId("weekly-progress-mobile-details")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Fri, 2026-07-24\./ }));
    await user.click(screen.getByRole("button", { name: "Close chart details" }));
    expect(screen.queryByTestId("weekly-progress-mobile-details")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Fri, 2026-07-24\./ }));
    await user.keyboard("{Escape}");
    expect(screen.queryByTestId("weekly-progress-mobile-details")).not.toBeInTheDocument();
  });

  it("updates open mobile details when the selected nutrition metric changes", async () => {
    const user = userEvent.setup();
    render(<WeeklyProgressChart data={weeklyProgressData()} />);

    await user.click(screen.getByRole("button", { name: /^Fri, 2026-07-24\./ }));
    await user.click(screen.getByRole("tab", { name: "Protein" }));

    const details = screen.getByTestId("weekly-progress-mobile-details");
    expect(within(details).getByText("Friday, July 24, 2026")).toBeInTheDocument();
    expect(within(details).getByText("67 g")).toBeInTheDocument();
    expect(within(details).getByText("110 g")).toBeInTheDocument();
    expect(within(details).getByText("61%")).toBeInTheDocument();
  });

  it("removes consumed labels and status pills beneath bars while keeping weekday circles", () => {
    render(<WeeklyProgressChart data={weeklyProgressData()} />);

    const friday = screen.getByRole("button", { name: /^Fri, 2026-07-24\./ });
    expect(Array.from(friday.children).map((child) => child.getAttribute("data-testid"))).toEqual([
      "weekly-progress-tooltip",
      "weekly-progress-bar-track",
      "weekly-progress-day-circle",
    ]);

    expect(screen.getAllByTestId("weekly-progress-day-circle")).toHaveLength(7);
    expect(screen.getAllByTestId("weekly-progress-day-circle").map((circle) => circle.textContent))
      .toEqual(["MMon", "TTue", "WWed", "TThu", "FFri", "SSat", "SSun"]);
    expect(friday).toHaveAccessibleName(expect.stringContaining("Below target"));
  });
});

function weeklyProgressData(): WeeklyProgressData {
  const zeroValues = buildValues(0, 1600, 0, "below", 0, 110, 0, "below");

  return {
    weekStart: "2026-07-20",
    weekEnd: "2026-07-26",
    previousWeekStart: "2026-07-13",
    nextWeekStart: "2026-07-27",
    weekStartsOn: "monday",
    days: [
      {
        date: "2026-07-20",
        isToday: false,
        label: "Mon",
        shortLabel: "M",
        values: zeroValues,
      },
      {
        date: "2026-07-21",
        isToday: false,
        label: "Tue",
        shortLabel: "T",
        values: zeroValues,
      },
      {
        date: "2026-07-22",
        isToday: false,
        label: "Wed",
        shortLabel: "W",
        values: zeroValues,
      },
      {
        date: "2026-07-23",
        isToday: false,
        label: "Thu",
        shortLabel: "T",
        values: zeroValues,
      },
      {
        date: "2026-07-24",
        isToday: false,
        label: "Fri",
        shortLabel: "F",
        values: buildValues(1589, 1600, 0.993, "below", 67, 110, 0.609, "below"),
      },
      {
        date: "2026-07-25",
        isToday: false,
        label: "Sat",
        shortLabel: "S",
        values: buildValues(2000, 1600, 1.25, "above", 120, 110, 1.091, "above"),
      },
      {
        date: "2026-07-26",
        isToday: true,
        label: "Sun",
        shortLabel: "S",
        values: zeroValues,
      },
    ],
  };
}

function buildValues(
  caloriesConsumed: number,
  caloriesTarget: number,
  caloriesCompletionRatio: number,
  caloriesTargetStatus: "below" | "above" | "reached",
  proteinConsumed: number,
  proteinTarget: number,
  proteinCompletionRatio: number,
  proteinTargetStatus: "below" | "above" | "reached",
): WeeklyProgressData["days"][number]["values"] {
  return {
    calories: {
      consumed: caloriesConsumed,
      target: caloriesTarget,
      completionRatio: caloriesCompletionRatio,
      targetStatus: caloriesTargetStatus,
    },
    protein: {
      consumed: proteinConsumed,
      target: proteinTarget,
      completionRatio: proteinCompletionRatio,
      targetStatus: proteinTargetStatus,
    },
    carbohydrates: {
      consumed: 0,
      target: 275,
      completionRatio: 0,
      targetStatus: "below",
    },
    fat: {
      consumed: 0,
      target: 78,
      completionRatio: 0,
      targetStatus: "below",
    },
  };
}
