import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { getWeekMonday, getWeekdayIndex } from "./date";
import { shuffleWithSeed } from "./random";

const CONTEXT_IMAGE_DIR = path.join(process.cwd(), "resources");
const CONTEXT_IMAGE_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

// Tied to the person rather than a theme, so they follow them into every theme
// that uses their photo. Keyed by file name without extension so a photo can
// switch between jpg and png without losing them.
const CONTEXT_PERSON_DETAILS: Record<string, string> = {
  volden: "The person in this photo is wearing a Christian cross necklace",
  flemming: "An Omani dhow is placed on a shelf in the food truck",
  mygind: "A painting of a mountain bike hangs on one of the food truck walls",
  jarlund: "A crushed Monster Mango Loco energy drink can lies in the food truck",
  balslev: "A yellow rubber duck sits somewhere in the food truck",
  ivik: "A large map of Greenland hangs on the food truck wall behind the person",
};

const WEEKDAYS_PER_WEEK = 5;
const MS_PER_WEEK = 7 * 24 * 60 * 60 * 1000;
// 1970-01-05 is a Monday in UTC, so week numbers align with Monday-Friday weeks
const EPOCH_MONDAY_UTC = Date.UTC(1970, 0, 5);
const MAX_BOUNDARY_ATTEMPTS = 200;

export interface ContextPhoto {
  dataUrl: string;
  personDetails?: string;
}

/**
 * Selects the date's photo from `resources/`, reads it as a data URL for Corax,
 * and returns any person-specific prompt details associated with it.
 */
export const getContextPhotoForDate = async (
  date: Date
): Promise<ContextPhoto> => {
  const fileNames = await readdir(CONTEXT_IMAGE_DIR);
  const imageNames = fileNames.filter((name) =>
    Boolean(getImageMimeType(name))
  );
  if (imageNames.length === 0) {
    throw new Error(`No context images found in ${CONTEXT_IMAGE_DIR}`);
  }

  const fileName = pickContextImageForDate(imageNames, date);
  const mimeType = getImageMimeType(fileName);
  if (!mimeType) {
    throw new Error(`Unsupported context image type: ${fileName}`);
  }

  const image = await readFile(path.join(CONTEXT_IMAGE_DIR, fileName));
  const dataUrl = `data:${mimeType};base64,${image.toString("base64")}`;
  const personDetails = CONTEXT_PERSON_DETAILS[path.parse(fileName).name];

  return { dataUrl, personDetails };
};

/**
 * Picks the photo for the given date using N-week rotation cycles (where N is
 * the number of photos). Within each cycle every weekday gets every photo once
 * and nobody repeats within a week; across consecutive weeks (including cycle
 * boundaries) nobody lands on the same weekday two weeks in a row.
 */
const pickContextImageForDate = (imageNames: string[], date: Date): string => {
  // Sorted so the schedule does not depend on the order readdir lists files in
  const sortedNames = [...imageNames].sort();
  const lineup = getWeekPhotoLineup(sortedNames, getWeekNumber(date));

  return at(lineup, getWeekdayIndex(date) % lineup.length);
};

const getWeekPhotoLineup = (
  sortedNames: string[],
  weekNumber: number
): string[] => {
  const count = sortedNames.length;
  if (count <= 3) {
    return lineupForOffset(sortedNames, positiveMod(weekNumber, count));
  }

  const cycle = Math.floor(weekNumber / count);
  const weekInCycle = positiveMod(weekNumber, count);
  const { order, offsets } = buildRawCycle(sortedNames, cycle);

  // The last week of a cycle stays fixed so the next cycle only ever needs to
  // inspect one cycle back rather than recursing through history.
  if (weekInCycle === count - 1) {
    return lineupForOffset(order, at(offsets, weekInCycle));
  }

  const previousCycle = buildRawCycle(sortedNames, cycle - 1);
  const previousWeek = lineupForOffset(
    previousCycle.order,
    at(previousCycle.offsets, count - 1)
  );

  const collisionFreeIndex = offsets
    .slice(0, count - 1)
    .findIndex(
      (offset) =>
        !sharesAnyWeekday(lineupForOffset(order, offset), previousWeek)
    );

  if (collisionFreeIndex !== -1) {
    const first = at(offsets, 0);
    const chosen = at(offsets, collisionFreeIndex);
    offsets[0] = chosen;
    offsets[collisionFreeIndex] = first;
    return lineupForOffset(order, at(offsets, weekInCycle));
  }

  // Fallback when every non-final cyclic shift collides with the previous week:
  // reshuffle week 0 to avoid both adjacent weeks.
  if (weekInCycle === 0) {
    const nextWeek = lineupForOffset(order, at(offsets, 1));
    for (let attempt = 0; attempt < MAX_BOUNDARY_ATTEMPTS; attempt++) {
      const candidate = lineupForOffset(
        shuffleWithSeed(
          sortedNames,
          `photo-cycle-${cycle}-boundary-${attempt}`
        ),
        0
      );
      if (
        !sharesAnyWeekday(candidate, previousWeek) &&
        !sharesAnyWeekday(candidate, nextWeek)
      ) {
        return candidate;
      }
    }
  }

  return lineupForOffset(order, at(offsets, weekInCycle));
};

const buildRawCycle = (sortedNames: string[], cycle: number) => {
  const count = sortedNames.length;
  const order = shuffleWithSeed(sortedNames, `photo-cycle-${cycle}-order`);
  const offsets = shuffleWithSeed(
    Array.from({ length: count }, (_, index) => index),
    `photo-cycle-${cycle}-offsets`
  );
  return { order, offsets };
};

const lineupForOffset = (order: string[], offset: number): string[] =>
  Array.from({ length: WEEKDAYS_PER_WEEK }, (_, day) =>
    at(order, (day + offset) % order.length)
  );

const sharesAnyWeekday = (first: string[], second: string[]): boolean =>
  first.some((photo, day) => photo === second[day]);

const getWeekNumber = (date: Date): number =>
  Math.round((getWeekMonday(date).getTime() - EPOCH_MONDAY_UTC) / MS_PER_WEEK);

const positiveMod = (value: number, divisor: number): number =>
  ((value % divisor) + divisor) % divisor;

const getImageMimeType = (fileName: string): string | undefined =>
  CONTEXT_IMAGE_TYPES[path.extname(fileName).toLowerCase()];

const at = <T>(items: readonly T[], index: number): T => {
  const value = items[index];
  if (value === undefined) {
    throw new Error(`Index ${index} out of bounds for length ${items.length}`);
  }
  return value;
};
