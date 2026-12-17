import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateImagesForCurrentWeek } from "~/services/image-generation";
import { action } from "./generate";

vi.mock("~/services/image-generation", () => ({
  generateImagesForCurrentWeek: vi.fn(),
}));

const callAction = (url: string, headers: HeadersInit = {}) =>
  action({
    request: new Request(url, { method: "POST", headers }),
    params: {},
    context: {} as never,
    url: new URL(url),
    pattern: "/generate",
  });

describe("POST /generate", () => {
  beforeEach(() => {
    vi.stubEnv("GENERATE_ENDPOINT_TOKEN", "secret-token");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.mocked(generateImagesForCurrentWeek).mockReset();
  });

  it("returns 401 when Authorization header is missing", async () => {
    const response = await callAction("https://kantinen.test/generate");
    expect(response.status).toBe(401);
  });

  it("returns 403 when token is wrong (same or different length)", async () => {
    const wrongShort = await callAction("https://kantinen.test/generate", {
      Authorization: "wrong",
    });
    expect(wrongShort.status).toBe(403);

    const wrongSameLen = await callAction("https://kantinen.test/generate", {
      Authorization: "secret-tokeX",
    });
    expect(wrongSameLen.status).toBe(403);
  });

  it("returns 404 when no meals are found", async () => {
    vi.mocked(generateImagesForCurrentWeek).mockResolvedValue({
      daysWithMeals: 0,
      generated: 0,
      backfilled: 0,
      skipped: 0,
      failed: 0,
    });

    const response = await callAction("https://kantinen.test/generate", {
      Authorization: "secret-token",
    });

    expect(response.status).toBe(404);
  });

  it("returns 200 with summary on success and passes force=true", async () => {
    const summary = {
      daysWithMeals: 5,
      generated: 20,
      backfilled: 0,
      skipped: 0,
      failed: 0,
    };
    vi.mocked(generateImagesForCurrentWeek).mockResolvedValue(summary);

    const response = await callAction(
      "https://kantinen.test/generate?force=TRUE",
      { Authorization: "secret-token" }
    );

    expect(generateImagesForCurrentWeek).toHaveBeenCalledWith(true);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(summary);
  });

  it("returns 500 with summary when any theme fails", async () => {
    const summary = {
      daysWithMeals: 1,
      generated: 3,
      backfilled: 0,
      skipped: 0,
      failed: 1,
    };
    vi.mocked(generateImagesForCurrentWeek).mockResolvedValue(summary);

    const response = await callAction("https://kantinen.test/generate", {
      Authorization: "secret-token",
    });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual(summary);
  });
});
