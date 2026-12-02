import { describe, expect, it } from "vitest";
import {
  getNextMealDate,
  getWeekdayDates,
  isChristmasSeason,
  toDateString,
} from "./date";

describe("getNextMealDate", () => {
  it("keeps today's date just after midnight in Copenhagen", () => {
    // Arrange: Wednesday 00:30 in Copenhagen, still Tuesday in UTC
    const now = new Date("2026-12-01T23:30:00Z");

    // Act: resolve the meal date
    const mealDate = getNextMealDate(now);

    // Assert: Wednesday's menu is shown
    expect(toDateString(mealDate)).toBe("2026-12-02");
  });

  it("keeps today's date just after midnight in Copenhagen summer time", () => {
    // Arrange: Wednesday 01:30 CEST, still Tuesday in UTC
    const now = new Date("2026-07-14T23:30:00Z");

    // Act: resolve the meal date
    const mealDate = getNextMealDate(now);

    // Assert: Wednesday's menu is shown
    expect(toDateString(mealDate)).toBe("2026-07-15");
  });

  it("shows today's menu before lunch is over", () => {
    // Arrange: Wednesday 12:29 in Copenhagen
    const now = new Date("2026-12-02T11:29:00Z");

    // Act: resolve the meal date
    const mealDate = getNextMealDate(now);

    // Assert: still Wednesday
    expect(toDateString(mealDate)).toBe("2026-12-02");
  });

  it("moves on to tomorrow once lunch is over", () => {
    // Arrange: Wednesday 12:30 in Copenhagen
    const now = new Date("2026-12-02T11:30:00Z");

    // Act: resolve the meal date
    const mealDate = getNextMealDate(now);

    // Assert: Thursday
    expect(toDateString(mealDate)).toBe("2026-12-03");
  });

  it("does not skip a day late in the evening", () => {
    // Arrange: Wednesday 23:30 in Copenhagen
    const now = new Date("2026-12-02T22:30:00Z");

    // Act: resolve the meal date
    const mealDate = getNextMealDate(now);

    // Assert: Thursday, not Friday
    expect(toDateString(mealDate)).toBe("2026-12-03");
  });

  it("jumps to Monday after Friday's lunch", () => {
    // Arrange: Friday 13:00 in Copenhagen
    const now = new Date("2026-12-04T12:00:00Z");

    // Act: resolve the meal date
    const mealDate = getNextMealDate(now);

    // Assert: the following Monday
    expect(toDateString(mealDate)).toBe("2026-12-07");
  });

  it("jumps to Monday on a Sunday", () => {
    // Arrange: Sunday 00:30 in Copenhagen
    const now = new Date("2026-12-05T23:30:00Z");

    // Act: resolve the meal date
    const mealDate = getNextMealDate(now);

    // Assert: the following Monday
    expect(toDateString(mealDate)).toBe("2026-12-07");
  });
});

describe("getWeekdayDates", () => {
  it("lists Monday through Friday of the meal date's week", () => {
    // Arrange: Friday 00:30 in Copenhagen, the reported failure
    const mealDate = getNextMealDate(new Date("2026-12-03T23:30:00Z"));

    // Act: list the week's dates
    const weekDates = getWeekdayDates(mealDate).map(toDateString);

    // Assert: the Danish Monday through Friday
    expect(weekDates).toEqual([
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
    ]);
  });
});

describe("isChristmasSeason", () => {
  it.each(["2026-12-01", "2026-12-15", "2026-12-24"])(
    "is Christmas on %s",
    (dateString) => {
      // Arrange: a meal date between 1 and 24 December
      const date = new Date(dateString);

      // Act: check the season
      const result = isChristmasSeason(date);

      // Assert: it is Christmas
      expect(result).toBe(true);
    }
  );

  it.each(["2026-11-30", "2026-12-25", "2026-12-31", "2026-01-15"])(
    "is not Christmas on %s",
    (dateString) => {
      // Arrange: a meal date outside 1 to 24 December
      const date = new Date(dateString);

      // Act: check the season
      const result = isChristmasSeason(date);

      // Assert: it is not Christmas
      expect(result).toBe(false);
    }
  );
});
