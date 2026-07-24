import { describe, expect, it } from "vitest";
import {
  buildLogDayStatsFromAggregate,
  calculateLogDayStats,
} from "@/features/today/streaks";

describe("calculateLogDayStats", () => {
  it("deduplicates dates and calculates current and longest streaks", () => {
    const stats = calculateLogDayStats(
      [
        "2026-07-18",
        "2026-07-18",
        "2026-07-17",
        "2026-07-15",
        "2026-07-14",
        "2026-07-13",
      ],
      "2026-07-18",
    );

    expect(stats).toMatchObject({
      currentStreak: 2,
      longestStreak: 3,
      activeDays: 5,
    });
    expect(stats.weekDays.map((day) => day.isComplete)).toEqual([
      true,
      true,
      true,
      false,
      true,
      true,
      false,
    ]);
    expect(stats.weekDays[5]).toMatchObject({
      date: "2026-07-18",
      isToday: true,
      label: "S",
    });
  });

  it("returns a zero current streak when today has no log", () => {
    expect(calculateLogDayStats(["2026-07-17"], "2026-07-18")).toMatchObject({
      currentStreak: 0,
      activeDays: 1,
    });
  });

  it("builds empty stats from a compact aggregate with no logged days", () => {
    expect(buildLogDayStatsFromAggregate(null, "2026-07-18")).toMatchObject({
      currentStreak: 0,
      longestStreak: 0,
      activeDays: 0,
    });
  });

  it("builds one active day from a compact aggregate", () => {
    const stats = buildLogDayStatsFromAggregate(
      {
        currentStreak: 1,
        longestStreak: 1,
        activeDays: 1,
        recentActiveDates: ["2026-07-18"],
      },
      "2026-07-18",
    );

    expect(stats).toMatchObject({
      currentStreak: 1,
      longestStreak: 1,
      activeDays: 1,
    });
    expect(stats.weekDays[5]).toMatchObject({
      date: "2026-07-18",
      isComplete: true,
      isToday: true,
    });
  });

  it("preserves current, broken, and longest streak aggregates while building week activity", () => {
    const stats = buildLogDayStatsFromAggregate(
      {
        currentStreak: 2,
        longestStreak: 5,
        activeDays: 8,
        recentActiveDates: ["2026-07-13", "2026-07-14", "2026-07-17", "2026-07-18"],
      },
      "2026-07-18",
    );

    expect(stats).toMatchObject({
      currentStreak: 2,
      longestStreak: 5,
      activeDays: 8,
    });
    expect(stats.weekDays.map((day) => day.isComplete)).toEqual([
      true,
      true,
      false,
      false,
      true,
      true,
      false,
    ]);
  });
});
