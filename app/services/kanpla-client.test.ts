import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearKanplaTokenCache,
  fetchWeekMenuFromKanpla,
} from "./kanpla-client";

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

describe("fetchWeekMenuFromKanpla", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    clearKanplaTokenCache();
    vi.stubEnv("KANPLA_EMAIL", "test@example.com");
    vi.stubEnv("KANPLA_PASSWORD", "secret");
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fetchMock.mockReset();
  });

  it("logs in once and reuses the cached token across week fetches", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ idToken: "token-1" }))
      .mockResolvedValueOnce(jsonResponse({ productsByDate: {} }))
      .mockResolvedValueOnce(jsonResponse({ productsByDate: {} }));

    await fetchWeekMenuFromKanpla("2026-12-14");
    await fetchWeekMenuFromKanpla("2026-12-21");

    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("invalidates the token and retries once on 401", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ idToken: "expired-token" }))
      .mockResolvedValueOnce(new Response("Unauthorized", { status: 401 }))
      .mockResolvedValueOnce(jsonResponse({ idToken: "fresh-token" }))
      .mockResolvedValueOnce(
        jsonResponse({
          productsByDate: {
            "2026-12-14": { products: [{ name: "Pizza", category: "main" }] },
          },
        })
      );

    const menu = await fetchWeekMenuFromKanpla("2026-12-14");

    expect(menu.productsByDate["2026-12-14"]?.products[0]?.name).toBe("Pizza");
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("throws when Firebase login fails or omits idToken", async () => {
    fetchMock.mockResolvedValueOnce(new Response("bad creds", { status: 400 }));
    await expect(fetchWeekMenuFromKanpla("2026-12-14")).rejects.toThrow(
      "Could not log in to Kanpla: 400"
    );

    fetchMock.mockResolvedValueOnce(jsonResponse({}));
    await expect(fetchWeekMenuFromKanpla("2026-12-14")).rejects.toThrow(
      "did not include an idToken"
    );
  });
});
