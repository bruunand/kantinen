import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getWeekdayDates } from "./date";
import { generateImageForMeal, themePrompts } from "./image-generator";
import { persistImageInCloud } from "./image-uploader";
import { Themes } from "./theme";

vi.mock("./image-uploader", () => ({
  persistImageInCloud: vi.fn(),
}));

vi.mock("node:fs/promises", () => ({
  readFile: vi.fn(),
  readdir: vi.fn(),
}));

const EXECUTION_ID = "execution-1";
const FILE_ID = "file-1";
const IMAGE_BYTES = new Uint8Array([1, 2, 3]);
// A Wednesday at noon UTC stays in the same week in every timezone the tests run in
const MEAL_DATE = new Date("2026-11-25T12:00:00Z");

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

const startedResponse = () =>
  jsonResponse({ id: EXECUTION_ID, status: "running" });

const runningResponse = () =>
  jsonResponse({ id: EXECUTION_ID, status: "running" });

const successResponse = () =>
  jsonResponse({
    id: EXECUTION_ID,
    status: "success",
    result: { file_id: FILE_ID },
  });

const imageResponse = () => new Response(IMAGE_BYTES);

describe("generateImageForMeal", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubEnv("CORAX_API_KEY", "test-key");
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.mocked(persistImageInCloud).mockResolvedValue("https://cdn/image.png");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fetchMock.mockReset();
  });

  describe("when the execution succeeds immediately", () => {
    beforeEach(() => {
      fetchMock
        .mockResolvedValueOnce(startedResponse())
        .mockResolvedValueOnce(successResponse())
        .mockResolvedValueOnce(imageResponse());
    });

    it("starts the capability with the dish, theme and isBirthday=false", async () => {
      // Arrange
      // (mocks are set up in beforeEach)

      // Act
      await generateImageForMeal("key", "Lasagne", "sweatshop", MEAL_DATE);

      // Assert
      const [url, init] = fetchMock.mock.calls[0]!;
      expect(url).toBe(
        "https://api.corax.app/v1/capabilities/371853b5-aada-4934-b161-5c37f5203c9a/executions"
      );
      expect(init?.method).toBe("POST");
      expect(JSON.parse(init?.body as string)).toEqual({
        payload: {
          variables: {
            dish: "Lasagne",
            theme: themePrompts.sweatshop.describe("Lasagne"),
            isBirthday: "false",
          },
        },
      });
    });

    it("authenticates every request with the API key", async () => {
      // Arrange
      // (mocks are set up in beforeEach)

      // Act
      await generateImageForMeal("key", "Lasagne", "neutral", MEAL_DATE);

      // Assert
      expect(fetchMock).toHaveBeenCalledTimes(3);
      for (const [, init] of fetchMock.mock.calls) {
        expect(new Headers(init?.headers).get("X-API-Key")).toBe("test-key");
      }
    });

    it("downloads the result file and persists it under the given key", async () => {
      // Arrange
      // (mocks are set up in beforeEach)

      // Act
      const url = await generateImageForMeal(
        "my-key",
        "Lasagne",
        "prison",
        MEAL_DATE
      );

      // Assert
      expect(fetchMock.mock.calls[2]![0]).toBe(
        `https://api.corax.app/v1/files/${FILE_ID}/content`
      );
      const [key, image] = vi.mocked(persistImageInCloud).mock.calls[0]!;
      expect(key).toBe("my-key");
      expect(Array.from(image)).toEqual(Array.from(IMAGE_BYTES));
      expect(url).toBe("https://cdn/image.png");
    });
  });

  describe("context images", () => {
    const PHOTO_BYTES = Buffer.from("photo");
    const photoBase64 = PHOTO_BYTES.toString("base64");
    // Mirrors resources/, mixing jpg and png like the real set does
    const PHOTOS = [
      "balslev.jpg",
      "flemming.png",
      "ivik.jpg",
      "jarlund.jpg",
      "mygind.jpg",
      "volden.jpg",
    ];

    const requestPayload = () =>
      JSON.parse(fetchMock.mock.calls[0]![1]?.body as string).payload;

    /** File names of the photos read from resources/, in the order they were read. */
    const readPhotoNames = () =>
      vi
        .mocked(readFile)
        .mock.calls.map(([filePath]) => path.basename(String(filePath)));

    const generateFoodTruckImages = async (dates: Date[]) => {
      for (const date of dates) {
        await generateImageForMeal("key", "Lasagne", "foodtruck", date);
      }
    };

    /** The weekday dates of the given number of weeks, starting with MEAL_DATE's week. */
    const getConsecutiveWeeks = (count: number) =>
      Array.from({ length: count }, (_, index) => {
        const day = new Date(MEAL_DATE);
        day.setUTCDate(day.getUTCDate() + index * 7);

        return getWeekdayDates(day);
      });

    beforeEach(() => {
      // Answer by request rather than by order so several generations can run in a row
      fetchMock.mockImplementation(async (input, init) => {
        if (init?.method === "POST") {
          return startedResponse();
        }

        return String(input).endsWith("/content")
          ? imageResponse()
          : successResponse();
      });

      vi.mocked(readFile).mockReset();
      vi.mocked(readdir).mockReset();
      vi.mocked(readFile).mockResolvedValue(PHOTO_BYTES as never);
    });

    it("sends the photo as a data URL blob with its own mime type", async () => {
      // Arrange: a single png on disk
      vi.mocked(readdir).mockResolvedValue(["other.png"] as never);

      // Act: generate a food truck image
      await generateImageForMeal("key", "Lasagne", "foodtruck", MEAL_DATE);

      // Assert: the photo is read from resources and attached as a png
      expect(String(vi.mocked(readFile).mock.calls[0]![0])).toMatch(
        /resources[\\/]other\.png$/
      );
      expect(requestPayload().blobs).toEqual([
        `data:image/png;base64,${photoBase64}`,
      ]);
    });

    it("never sends the same photo twice in a week", async () => {
      // Arrange: more photos than weekdays
      vi.mocked(readdir).mockResolvedValue(PHOTOS as never);

      // Act: generate a food truck image for every weekday
      await generateFoodTruckImages(getWeekdayDates(MEAL_DATE));

      // Assert: five days, five different people
      expect(new Set(readPhotoNames()).size).toBe(5);
    });

    it("sends the same photo when a day is regenerated", async () => {
      // Arrange: more photos than weekdays
      vi.mocked(readdir).mockResolvedValue(PHOTOS as never);

      // Act: generate the same day twice
      await generateFoodTruckImages([MEAL_DATE, MEAL_DATE]);

      // Assert: a forced regeneration cannot collide with another day
      const [first, second] = readPhotoNames();
      expect(second).toBe(first);
    });

    it("never puts the same person on the same weekday in consecutive weeks", async () => {
      // Arrange: enough consecutive weeks to span several full rotation cycles
      vi.mocked(readdir).mockResolvedValue(PHOTOS as never);
      const weeks = getConsecutiveWeeks(PHOTOS.length * 3);

      // Act: generate every weekday across all weeks
      for (const weekDates of weeks) {
        await generateFoodTruckImages(weekDates);
      }

      // Assert: every week has 5 distinct people and zero same-weekday repeats
      // between consecutive weeks
      const photoNames = readPhotoNames();
      for (let weekIndex = 0; weekIndex < weeks.length; weekIndex++) {
        const week = photoNames.slice(weekIndex * 5, (weekIndex + 1) * 5);
        expect(new Set(week).size).toBe(5);

        if (weekIndex > 0) {
          const previousWeek = photoNames.slice(
            (weekIndex - 1) * 5,
            weekIndex * 5
          );
          for (let day = 0; day < 5; day++) {
            expect(week[day]).not.toBe(previousWeek[day]);
          }
        }
      }
    });

    it("rotates through every photo across consecutive weeks", async () => {
      // Arrange: one week per photo, the length of a full rotation cycle
      vi.mocked(readdir).mockResolvedValue(PHOTOS as never);
      const weeks = getConsecutiveWeeks(PHOTOS.length);

      // Act: generate every weekday for a full cycle
      for (const weekDates of weeks) {
        await generateFoodTruckImages(weekDates);
      }

      // Assert: nobody is left out of the cycle, png and jpg alike
      const photoNames = readPhotoNames();
      expect(new Set(photoNames)).toEqual(new Set(PHOTOS));
    });

    it("does not depend on the order resources is listed in", async () => {
      // Arrange: the same photos listed in two different orders
      vi.mocked(readdir)
        .mockResolvedValueOnce(PHOTOS as never)
        .mockResolvedValueOnce([...PHOTOS].reverse() as never);

      // Act: generate the same day once per listing
      await generateFoodTruckImages([MEAL_DATE, MEAL_DATE]);

      // Assert: both listings pick the same person
      const [first, second] = readPhotoNames();
      expect(second).toBe(first);
    });

    it("still sends a photo every day when there are fewer photos than weekdays", async () => {
      // Arrange: only two photos for five days
      vi.mocked(readdir).mockResolvedValue(["a.jpg", "b.jpg"] as never);

      // Act: generate a food truck image for every weekday
      await generateFoodTruckImages(getWeekdayDates(MEAL_DATE));

      // Assert: every day got one of the photos, repeats being unavoidable
      const photoNames = readPhotoNames();
      expect(photoNames).toHaveLength(5);
      expect(new Set(photoNames)).toEqual(new Set(["a.jpg", "b.jpg"]));
    });

    it("ignores files in resources that are not images", async () => {
      // Arrange: a stray text file next to a single photo
      vi.mocked(readdir).mockResolvedValue(["notes.txt", "bjarne.jpg"] as never);

      // Act: generate a food truck image
      await generateImageForMeal("key", "Lasagne", "foodtruck", MEAL_DATE);

      // Assert: only the photo is ever picked
      expect(String(vi.mocked(readFile).mock.calls[0]![0])).toMatch(
        /resources[\\/]bjarne\.jpg$/
      );
      expect(requestPayload().blobs).toEqual([
        `data:image/jpeg;base64,${photoBase64}`,
      ]);
    });

    it("fails before calling Corax when resources has no images", async () => {
      // Arrange: nothing usable on disk
      vi.mocked(readdir).mockResolvedValue(["README.md"] as never);

      // Act: generate a food truck image
      const promise = generateImageForMeal(
        "key",
        "Lasagne",
        "foodtruck",
        MEAL_DATE
      );

      // Assert: the generation fails and Corax is never called
      await expect(promise).rejects.toThrow("No context images");
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it.each(["volden.jpg", "volden.png"])(
      "gives Volden a cross necklace when the photo is %s",
      async (photo) => {
        // Arrange: Volden is the only photo on disk
        vi.mocked(readdir).mockResolvedValue([photo] as never);

        // Act: generate a food truck image
        await generateImageForMeal("key", "Lasagne", "foodtruck", MEAL_DATE);

        // Assert: the scene asks for the necklace
        expect(requestPayload().variables.theme).toContain(
          "Christian cross necklace"
        );
      }
    );

    it.each([
      ["Flemming", "flemming.png", "Omani dhow is placed on a shelf"],
      ["Mygind", "mygind.jpg", "painting of a mountain bike"],
      ["Jarlund", "jarlund.jpg", "crushed Monster Mango Loco energy drink can"],
      ["Balslev", "balslev.jpg", "rubber duck"],
      ["Ivik", "ivik.jpg", "map of Greenland"],
    ])(
      "adds %s's prop to the scene when %s is the photo",
      async (_person, photo, prop) => {
        // Arrange: the person is the only photo on disk
        vi.mocked(readdir).mockResolvedValue([photo] as never);

        // Act: generate a food truck image
        await generateImageForMeal("key", "Lasagne", "foodtruck", MEAL_DATE);

        // Assert: the scene asks for the person's prop
        expect(requestPayload().variables.theme).toContain(prop);
      }
    );

    it("adds no person details for anyone else", async () => {
      // Arrange: someone without person details is the only photo on disk
      vi.mocked(readdir).mockResolvedValue(["bjarne.jpg"] as never);

      // Act: generate a food truck image
      await generateImageForMeal("key", "Lasagne", "foodtruck", MEAL_DATE);

      // Assert: nobody else's details leak in
      const description = requestPayload().variables.theme;
      expect(description).toBe(themePrompts.foodtruck.describe("Lasagne"));
    });

    it("sends no blobs for themes without a context image", async () => {
      // Arrange: prison does not use a context image
      // (mocks are set up in beforeEach)

      // Act: generate a prison image
      await generateImageForMeal("key", "Lasagne", "prison", MEAL_DATE);

      // Assert: resources is never read and the payload has no blobs
      expect(readdir).not.toHaveBeenCalled();
      expect(readFile).not.toHaveBeenCalled();
      expect(requestPayload()).not.toHaveProperty("blobs");
    });
  });

  describe("Christmas", () => {
    // A Tuesday in December before Christmas Eve, and the Friday after it
    const CHRISTMAS_DATE = new Date("2026-12-15T00:00:00Z");
    const AFTER_CHRISTMAS_DATE = new Date("2026-12-25T00:00:00Z");
    const themeIds = Themes.map((theme) => theme.id);

    const sentDescription = () =>
      JSON.parse(fetchMock.mock.calls[0]![1]?.body as string).payload.variables
        .theme as string;

    beforeEach(() => {
      fetchMock.mockImplementation(async (input, init) => {
        if (init?.method === "POST") {
          return startedResponse();
        }

        return String(input).endsWith("/content")
          ? imageResponse()
          : successResponse();
      });

      // The food truck theme needs a photo on disk
      vi.mocked(readdir).mockResolvedValue(["bjarne.jpg"] as never);
      vi.mocked(readFile).mockResolvedValue(Buffer.from("photo") as never);
    });

    it.each(themeIds)(
      "adds Christmas to the %s theme in December",
      async (theme) => {
        // Arrange: a date between 1 and 24 December
        const date = CHRISTMAS_DATE;

        // Act: generate an image for the theme
        await generateImageForMeal("key", "Lasagne", theme, date);

        // Assert: the scene asks for Christmas decorations
        expect(sentDescription()).toContain("Christmas");
      }
    );

    it.each(themeIds)(
      "leaves Christmas out of the %s theme after Christmas Eve",
      async (theme) => {
        // Arrange: Christmas Day, after the season has ended
        const date = AFTER_CHRISTMAS_DATE;

        // Act: generate an image for the theme
        await generateImageForMeal("key", "Lasagne", theme, date);

        // Assert: the scene has no Christmas in it
        expect(sentDescription()).not.toContain("Christmas");
      }
    );

    it("keeps the person's prop alongside the Christmas decorations", async () => {
      // Arrange: Ivik is the only photo on disk in December
      vi.mocked(readdir).mockResolvedValue(["ivik.jpg"] as never);

      // Act: generate a food truck image
      await generateImageForMeal("key", "Lasagne", "foodtruck", CHRISTMAS_DATE);

      // Assert: both the map and Christmas are asked for
      const description = sentDescription();
      expect(description).toContain("map of Greenland");
      expect(description).toContain("Christmas");
    });
  });

  describe("polling", () => {
    it("keeps polling while the execution is running", async () => {
      // Arrange
      vi.useFakeTimers();
      fetchMock
        .mockResolvedValueOnce(startedResponse())
        .mockResolvedValueOnce(runningResponse())
        .mockResolvedValueOnce(runningResponse())
        .mockResolvedValueOnce(successResponse())
        .mockResolvedValueOnce(imageResponse());

      // Act
      const promise = generateImageForMeal("key", "Lasagne", "neutral", MEAL_DATE);
      await vi.advanceTimersByTimeAsync(10_000);
      await promise;

      // Assert
      expect(fetchMock).toHaveBeenCalledTimes(5);
      expect(persistImageInCloud).toHaveBeenCalledOnce();
    });

    it("gives up when the execution never finishes", async () => {
      // Arrange
      vi.useFakeTimers();
      fetchMock.mockResolvedValueOnce(startedResponse());
      fetchMock.mockImplementation(async () => runningResponse());

      // Act
      const promise = generateImageForMeal("key", "Lasagne", "neutral", MEAL_DATE);
      const assertion = expect(promise).rejects.toThrow("timed out");
      await vi.advanceTimersByTimeAsync(4 * 60 * 1000);

      // Assert
      await assertion;
      expect(persistImageInCloud).not.toHaveBeenCalled();
    });
  });

  describe("failures", () => {
    it("throws when the execution fails", async () => {
      // Arrange
      fetchMock
        .mockResolvedValueOnce(startedResponse())
        .mockResolvedValueOnce(jsonResponse({ id: EXECUTION_ID, status: "failed" }));

      // Act
      const promise = generateImageForMeal("key", "Lasagne", "neutral", MEAL_DATE);

      // Assert
      await expect(promise).rejects.toThrow("failed");
      expect(persistImageInCloud).not.toHaveBeenCalled();
    });

    it("throws when Corax responds with an error status", async () => {
      // Arrange
      fetchMock.mockResolvedValueOnce(jsonResponse({}, 401));

      // Act
      const promise = generateImageForMeal("key", "Lasagne", "neutral", MEAL_DATE);

      // Assert
      await expect(promise).rejects.toThrow("401");
    });

    it("throws when the API key is missing", async () => {
      // Arrange
      vi.stubEnv("CORAX_API_KEY", "");

      // Act
      const promise = generateImageForMeal("key", "Lasagne", "neutral", MEAL_DATE);

      // Assert
      await expect(promise).rejects.toThrow("CORAX_API_KEY");
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("throws for an unsupported theme", async () => {
      // Arrange
      const unknownTheme = "unknown" as never;

      // Act
      const promise = generateImageForMeal(
        "key",
        "Lasagne",
        unknownTheme,
        MEAL_DATE
      );

      // Assert
      await expect(promise).rejects.toThrow("Unsupported theme");
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});

describe("themePrompts", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("covers every theme", () => {
    // Arrange
    const themeIds = Themes.map((theme) => theme.id).sort();

    // Act
    const describedThemes = Object.keys(themePrompts).sort();

    // Assert
    expect(describedThemes).toEqual(themeIds);
  });

  it("keeps the Monster cans in the sweatshop theme", () => {
    // Arrange / Act
    const description = themePrompts.sweatshop.describe("Lasagne");

    // Assert
    expect(description).toContain("Monster");
  });

  describe("food truck", () => {
    it("sets the scene at a food truck", () => {
      // Arrange / Act: describe the food truck scene
      const description = themePrompts.foodtruck.describe("Lasagne");

      // Assert: the setting is a food truck
      expect(description).toContain("Food truck");
    });

    it.each(["Lasagne", "Kyllingebryst med ris", "Oksekødsburger"])(
      "names no fast food chain for %s",
      (meal) => {
        // Arrange: poultry and burgers used to steer the scene to a chain
        const chains = ["KFC", "McDonald's", "Burger King"];

        // Act: describe the food truck scene
        const description = themePrompts.foodtruck.describe(meal);

        // Assert: none of the chains are mentioned
        for (const chain of chains) {
          expect(description).not.toContain(chain);
        }
      }
    );

    it("dresses the cook in an apron", () => {
      // Arrange / Act: describe the food truck scene
      const description = themePrompts.foodtruck.describe("Lasagne");

      // Assert: the apron is asked for
      expect(description).toContain("apron");
    });

    it("uses a photo from resources as context", () => {
      // Arrange / Act: look up the food truck prompt
      const { usesContextImage } = themePrompts.foodtruck;

      // Assert: it asks for a context image
      expect(usesContextImage).toBe(true);
    });
  });
});
