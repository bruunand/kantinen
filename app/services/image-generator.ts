import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { getWeekdayDates, getWeekdayIndex } from "./date";
import { persistImageInCloud } from "./image-uploader";
import { shuffleWithSeed } from "./random";
import { Theme } from "./theme";
import { getRequiredEnv } from "./variables";

const CORAX_API_URL = "https://api.corax.app/v1";
const CORAX_CAPABILITY_ID = "371853b5-aada-4934-b161-5c37f5203c9a";

const POLL_INTERVAL_MS = 3_000;
const POLL_TIMEOUT_MS = 3 * 60 * 1000;
const FAILED_STATUSES = ["failed", "failure", "error", "cancelled"];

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
  flemming: "The scene is set in Thy, Denmark, with a windmill in the background",
};
const FOOD_TRUCK_EXPRESSIONS = [
  "warm and friendly, smiling genuinely",
  "cheerful and upbeat, beaming with a big smile",
  "polite, offering a practiced customer-service smile",
  "proud and welcoming, grinning warmly",
  "relaxed and casual, giving a friendly slight grin",
  "tired from a long shift, with a faint weary smile",
  "busy and hurried, with a quick polite smile",
  "slightly distracted by the order tickets, with a mild courteous smile",
  "frazzled from the lunch rush, smiling nervously",
  "awkward, flashing a tight customer-service smile",
  "unenthusiastic and deadpan, with a flat stare",
  "bored and checked out, with heavy eyelids",
];

const WEEKDAYS_PER_WEEK = 5;
const MS_PER_WEEK = 7 * 24 * 60 * 60 * 1000;
// 1970-01-05 is a Monday in UTC, so week numbers align with Monday-Friday weeks
const EPOCH_MONDAY_UTC = Date.UTC(1970, 0, 5);
const MAX_BOUNDARY_ATTEMPTS = 200;

interface ThemePrompt {
  /** Called per generation so a theme can vary between runs and react to the meal. */
  describe: (meal: string) => string;
  /** Send a photo from resources/ to Corax as visual context for the scene. */
  usesContextImage?: boolean;
}

// Deliberately high level: the Corax capability owns the visual details, we
// only steer the setting and keep the props that make each theme recognizable.
export const themePrompts: Record<Theme, ThemePrompt> = {
  neutral: { describe: () => "Nordic minimalist restaurant" },
  prison: { describe: () => "Prison cafeteria" },
  foodtruck: {
    describe: () =>
      `Food truck serving hatch, the person in this photo is the cook handing out the dish, wearing an apron and a cap, looking ${pickRandom(FOOD_TRUCK_EXPRESSIONS)}`,
    usesContextImage: true,
  },
  sweatshop: { describe: () => "Code sweatshop, White Monster cans visible" },
};

interface CoraxExecution {
  id: string;
  status: string;
  result?: { file_id: string };
}

/**
 * Generates an image of the date's meal with Corax and stores it in the cloud
 * under the given key.
 */
export const generateImageForMeal = async (
  key: string,
  meal: string,
  theme: Theme,
  date: Date
) => {
  const themePrompt = themePrompts[theme];
  if (!themePrompt) {
    throw new Error(`Unsupported theme: ${theme}`);
  }

  // The photo is picked first because the person in it can add to the description
  const contextImageName = themePrompt.usesContextImage
    ? await pickContextImageNameForDate(date)
    : null;

  const themeDescription = describeScene(themePrompt, meal, contextImageName);
  const contextImages = contextImageName
    ? [await readContextImageAsDataUrl(contextImageName)]
    : [];

  console.log("Generating image with Corax", {
    key,
    meal,
    theme,
    themeDescription,
  });

  const execution = await startExecution(meal, themeDescription, contextImages);
  const fileId = await waitForResultFile(execution.id);
  const image = await downloadFile(fileId);

  return await persistImageInCloud(key, image);
};

const coraxFetch = async (path: string, init: RequestInit = {}) => {
  const response = await fetch(`${CORAX_API_URL}${path}`, {
    ...init,
    headers: {
      ...init.headers,
      "X-API-Key": getRequiredEnv("CORAX_API_KEY"),
    },
  });
  if (!response.ok) {
    throw new Error(`Corax request to ${path} failed: ${response.status}`);
  }

  return response;
};

/** The theme's scene, followed by any details that belong to the person in the photo. */
const describeScene = (
  themePrompt: ThemePrompt,
  meal: string,
  contextImageName: string | null
): string => {
  const sceneDescription = themePrompt.describe(meal);
  const personDetails = contextImageName
    ? CONTEXT_PERSON_DETAILS[path.parse(contextImageName).name]
    : undefined;

  return personDetails
    ? `${sceneDescription}. ${personDetails}`
    : sceneDescription;
};

/**
 * Picks the file name of the date's photo in resources/. Listed per call so
 * dropping in a photo needs no code change.
 */
const pickContextImageNameForDate = async (date: Date): Promise<string> => {
  const fileNames = await readdir(CONTEXT_IMAGE_DIR);
  const imageNames = fileNames.filter((name) =>
    Boolean(getImageMimeType(name))
  );
  if (imageNames.length === 0) {
    throw new Error(`No context images found in ${CONTEXT_IMAGE_DIR}`);
  }

  return pickContextImageForDate(imageNames, date);
};

/** Reads a photo from resources/ as a data URL, the format Corax accepts for blobs. */
const readContextImageAsDataUrl = async (fileName: string): Promise<string> => {
  const image = await readFile(path.join(CONTEXT_IMAGE_DIR, fileName));

  return `data:${getImageMimeType(fileName)};base64,${image.toString("base64")}`;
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

  return lineup[getWeekdayIndex(date) % lineup.length];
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
    return lineupForOffset(order, offsets[weekInCycle]);
  }

  const previousCycle = buildRawCycle(sortedNames, cycle - 1);
  const previousWeek = lineupForOffset(
    previousCycle.order,
    previousCycle.offsets[count - 1]
  );

  const collisionFreeIndex = offsets
    .slice(0, count - 1)
    .findIndex(
      (offset) => !sharesAnyWeekday(lineupForOffset(order, offset), previousWeek)
    );

  if (collisionFreeIndex !== -1) {
    [offsets[0], offsets[collisionFreeIndex]] = [
      offsets[collisionFreeIndex],
      offsets[0],
    ];
    return lineupForOffset(order, offsets[weekInCycle]);
  }

  // Fallback when every non-final cyclic shift collides with the previous week:
  // reshuffle week 0 to avoid both adjacent weeks.
  if (weekInCycle === 0) {
    const nextWeek = lineupForOffset(order, offsets[1]);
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

  return lineupForOffset(order, offsets[weekInCycle]);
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
  Array.from(
    { length: WEEKDAYS_PER_WEEK },
    (_, day) => order[(day + offset) % order.length]
  );

const sharesAnyWeekday = (first: string[], second: string[]): boolean =>
  first.some((photo, day) => photo === second[day]);

const getWeekNumber = (date: Date): number => {
  const [monday] = getWeekdayDates(date);
  const mondayUtc = Date.UTC(
    monday.getFullYear(),
    monday.getMonth(),
    monday.getDate()
  );
  return Math.round((mondayUtc - EPOCH_MONDAY_UTC) / MS_PER_WEEK);
};

const positiveMod = (value: number, divisor: number): number =>
  ((value % divisor) + divisor) % divisor;

const getImageMimeType = (fileName: string): string | undefined =>
  CONTEXT_IMAGE_TYPES[path.extname(fileName).toLowerCase()];

const startExecution = async (
  dish: string,
  theme: string,
  blobs: string[]
): Promise<CoraxExecution> => {
  const response = await coraxFetch(
    `/capabilities/${CORAX_CAPABILITY_ID}/executions`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        payload: {
          // isBirthday is required by the capability but never wanted here
          variables: { dish, theme, isBirthday: "false" },
          ...(blobs.length > 0 && { blobs }),
        },
      }),
    }
  );

  return (await response.json()) as CoraxExecution;
};

/** Polls the execution until it succeeds and returns the id of the generated file. */
const waitForResultFile = async (executionId: string): Promise<string> => {
  const deadline = Date.now() + POLL_TIMEOUT_MS;

  while (Date.now() < deadline) {
    const response = await coraxFetch(
      `/capabilities/${CORAX_CAPABILITY_ID}/executions/${executionId}`
    );
    const execution = (await response.json()) as CoraxExecution;

    if (execution.status === "success" && execution.result?.file_id) {
      return execution.result.file_id;
    }
    if (FAILED_STATUSES.includes(execution.status)) {
      throw new Error(`Corax execution ${executionId} ${execution.status}`);
    }

    await sleep(POLL_INTERVAL_MS);
  }

  throw new Error(`Corax execution ${executionId} timed out`);
};

const downloadFile = async (fileId: string) => {
  const response = await coraxFetch(`/files/${fileId}/content`);
  return Buffer.from(await response.arrayBuffer());
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const pickRandom = <T>(items: T[]): T =>
  items[Math.floor(Math.random() * items.length)];
