import {
  getContextPersonDetails,
  pickContextImageNameForDate,
  readContextImageAsDataUrl,
} from "./context-photo";
import { isChristmasSeason } from "./date";
import { recordGeneratedImage } from "./image";
import { persistImageInCloud } from "./image-uploader";
import type { Theme } from "./theme";
import { getRequiredEnv } from "./variables";

const CORAX_API_URL = "https://api.corax.app/v1";
const CORAX_CAPABILITY_ID = "371853b5-aada-4934-b161-5c37f5203c9a";

const POLL_INTERVAL_MS = 3_000;
const POLL_TIMEOUT_MS = 3 * 60 * 1000;
const API_REQUEST_TIMEOUT_MS = 15_000;
const DOWNLOAD_TIMEOUT_MS = 30_000;
const FAILED_STATUSES = ["failed", "failure", "error", "cancelled"];

// Appended to every theme rather than written into each, so a new theme cannot
// forget it
const CHRISTMAS_DETAILS =
  "It is Christmas season, so the scene has Christmas decorations such as a Christmas tree, string lights and red-and-white elf hats";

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
      "Food truck serving hatch, the person in this photo is the cook handing out the dish, wearing an apron",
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
 * Generates an image of the date's meal with Corax, uploads it to Cloudinary,
 * and records the URL in Postgres and the in-memory cache.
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

  const themeDescription = describeScene(
    themePrompt,
    meal,
    contextImageName,
    date
  );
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

  const url = await persistImageInCloud(key, image);
  await recordGeneratedImage(date, theme, url);

  return url;
};

const coraxFetch = async (
  endpoint: string,
  init: RequestInit = {},
  timeoutMs = API_REQUEST_TIMEOUT_MS
) => {
  const response = await fetch(`${CORAX_API_URL}${endpoint}`, {
    ...init,
    headers: {
      ...init.headers,
      "X-API-Key": getRequiredEnv("CORAX_API_KEY"),
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    throw new Error(`Corax request to ${endpoint} failed: ${response.status}`);
  }

  return response;
};

/**
 * The theme's scene, followed by any details that belong to the person in the
 * photo and, in December up to Christmas Eve, a festive touch.
 */
const describeScene = (
  themePrompt: ThemePrompt,
  meal: string,
  contextImageName: string | null,
  date: Date
): string => {
  const sceneDescription = themePrompt.describe(meal);
  const personDetails = contextImageName
    ? getContextPersonDetails(contextImageName)
    : undefined;
  const seasonalDetails = isChristmasSeason(date)
    ? CHRISTMAS_DETAILS
    : undefined;

  return [sceneDescription, personDetails, seasonalDetails]
    .filter(Boolean)
    .join(". ");
};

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

    if (execution.status === "success") {
      if (!execution.result?.file_id) {
        throw new Error(
          `Corax execution ${executionId} succeeded without a result file_id`
        );
      }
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
  const response = await coraxFetch(
    `/files/${fileId}/content`,
    {},
    DOWNLOAD_TIMEOUT_MS
  );
  return Buffer.from(await response.arrayBuffer());
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
