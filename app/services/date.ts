// Meal dates are calendar dates in Copenhagen, stored as UTC midnight. Keeping
// them in UTC makes the date string, weekday and rendered label agree no matter
// which time zone the server or browser runs in.

const MEAL_TIME_ZONE = "Europe/Copenhagen";

/**
 * The date whose menu should be shown at the given moment: today until lunch
 * is over, then the next day, skipping weekends.
 */
export const getNextMealDate = (now: Date = new Date()) => {
  const copenhagenNow = getCopenhagenTime(now);
  const mealDate = new Date(
    Date.UTC(copenhagenNow.year, copenhagenNow.month - 1, copenhagenNow.day)
  );

  if (isPastLunch(copenhagenNow)) {
    mealDate.setUTCDate(mealDate.getUTCDate() + 1);
  }

  if (isWeekend(mealDate)) {
    const daysUntilMonday = (8 - mealDate.getUTCDay()) % 7;
    mealDate.setUTCDate(mealDate.getUTCDate() + daysUntilMonday);
  }

  return mealDate;
};

// Position of the date in its week, Monday being 0
export const getWeekdayIndex = (date: Date) => (date.getUTCDay() + 6) % 7;

// Monday of the week containing the given date
export const getWeekMonday = (baseDate: Date): Date => {
  const monday = new Date(baseDate);
  monday.setUTCDate(monday.getUTCDate() - getWeekdayIndex(monday));
  return monday;
};

// Monday through Friday of the week containing the given date
export const getWeekdayDates = (baseDate: Date): Date[] => {
  const monday = getWeekMonday(baseDate);

  return Array.from({ length: 5 }, (_, index) => {
    const day = new Date(monday);
    day.setUTCDate(monday.getUTCDate() + index);
    return day;
  });
};

// Monday through Friday of the current week and the following week
export const getCurrentAndNextWeekDates = (
  baseDate: Date = getNextMealDate()
): Date[] => {
  const monday = getWeekMonday(baseDate);
  const nextWeekMonday = new Date(monday);
  nextWeekMonday.setUTCDate(nextWeekMonday.getUTCDate() + 7);

  return [...getWeekdayDates(monday), ...getWeekdayDates(nextWeekMonday)];
};

/** Whether the meal date falls in the run-up to Christmas, 1 to 24 December. */
export const isChristmasSeason = (date: Date) => {
  const isDecember = date.getUTCMonth() === 11;

  return isDecember && date.getUTCDate() <= 24;
};

export const toDateString = (date: Date): string =>
  date.toISOString().slice(0, 10);

// Resolves the meal date from the "date" search param, clamped to the
// current work week. Falls back to the default meal date when the param
// is missing or outside the week.
export const getMealDateFromParams = (request: Request) => {
  const defaultDate = getNextMealDate();
  const weekDates = getWeekdayDates(defaultDate);
  const dateParam = new URL(request.url).searchParams.get("date");
  const selected = dateParam
    ? weekDates.find((day) => toDateString(day) === dateParam)
    : undefined;
  return { date: selected ?? defaultDate, defaultDate, weekDates };
};

interface CopenhagenTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const copenhagenFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: MEAL_TIME_ZONE,
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  // Without h23, midnight can come out as hour 24
  hourCycle: "h23",
});

const getCopenhagenTime = (time: Date): CopenhagenTime => {
  const parts = copenhagenFormatter.formatToParts(time);
  const getPart = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);

  return {
    year: getPart("year"),
    month: getPart("month"),
    day: getPart("day"),
    hour: getPart("hour"),
    minute: getPart("minute"),
  };
};

const isPastLunch = ({ hour, minute }: CopenhagenTime) =>
  hour > 12 || (hour === 12 && minute >= 30);

const isWeekend = (date: Date) => {
  const weekday = date.getUTCDay();
  return weekday === 0 || weekday === 6;
};
