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

  it("preserves a Friday-Sunday streak throughout Monday before food is logged", () => {
    const stats = calculateLogDayStats(
      ["2026-07-24", "2026-07-25", "2026-07-26"],
      "2026-07-27",
    );

    expect(stats).toMatchObject({
      currentStreak: 3,
      longestStreak: 3,
      activeDays: 3,
    });
    expect(stats.weekDays[0]).toMatchObject({
      date: "2026-07-27",
      isComplete: false,
      isToday: true,
    });
    expect(stats.weekDays.map((day) => day.isComplete)).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  it("extends the current streak when today becomes active", () => {
    expect(
      calculateLogDayStats(
        ["2026-07-24", "2026-07-25", "2026-07-26", "2026-07-27"],
        "2026-07-27",
      ),
    ).toMatchObject({
      currentStreak: 4,
      longestStreak: 4,
      activeDays: 4,
    });
  });

  it("returns zero after a full missing local day has ended", () => {
    expect(
      calculateLogDayStats(
        ["2026-07-24", "2026-07-25", "2026-07-26"],
        "2026-07-28",
      ),
    ).toMatchObject({
      currentStreak: 0,
      longestStreak: 3,
      activeDays: 3,
    });
  });

  it("preserves yesterday-ending current streaks across month boundaries", () => {
    expect(
      calculateLogDayStats(
        ["2026-07-30", "2026-07-31", "2026-08-01"],
        "2026-08-02",
      ),
    ).toMatchObject({
      currentStreak: 3,
      longestStreak: 3,
      activeDays: 3,
    });
  });

  it("preserves yesterday-ending current streaks across year boundaries", () => {
    expect(
      calculateLogDayStats(
        ["2026-12-30", "2026-12-31", "2027-01-01"],
        "2027-01-02",
      ),
    ).toMatchObject({
      currentStreak: 3,
      longestStreak: 3,
      activeDays: 3,
    });
  });

  it("counts duplicate logs on one date as one active streak day", () => {
    expect(
      calculateLogDayStats(
        ["2026-07-24", "2026-07-24", "2026-07-25", "2026-07-26", "2026-07-26"],
        "2026-07-27",
      ),
    ).toMatchObject({
      currentStreak: 3,
      longestStreak: 3,
      activeDays: 3,
    });
  });

  it("returns zero when neither today nor yesterday is active", () => {
    expect(calculateLogDayStats(["2026-07-17"], "2026-07-19")).toMatchObject({
      currentStreak: 0,
      longestStreak: 1,
      activeDays: 1,
    });
  });

  it("handles local ISO dates even when a profile timezone differs from UTC", () => {
    const localDateInPositiveOffset = "2026-07-27";

    expect(
      calculateLogDayStats(
        ["2026-07-24", "2026-07-25", "2026-07-26"],
        localDateInPositiveOffset,
      ),
    ).toMatchObject({
      currentStreak: 3,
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

  it("renders an RPC aggregate streak separately from current-week activity", () => {
    const stats = buildLogDayStatsFromAggregate(
      {
        currentStreak: 3,
        longestStreak: 3,
        activeDays: 3,
        recentActiveDates: [],
      },
      "2026-07-27",
    );

    expect(stats).toMatchObject({
      currentStreak: 3,
      longestStreak: 3,
      activeDays: 3,
    });
    expect(stats.weekDays[0]).toMatchObject({
      date: "2026-07-27",
      isComplete: false,
      isToday: true,
    });
    expect(stats.weekDays.map((day) => day.isComplete)).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
  });
});
