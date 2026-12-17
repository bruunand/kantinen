import { timingSafeEqual } from "node:crypto";
import { generateImagesForCurrentWeek } from "~/services/image-generation";
import { getRequiredEnv } from "~/services/variables";
import type { Route } from "./+types/generate";

export const action = async ({ request }: Route.ActionArgs) => {
  const authToken = request.headers.get("Authorization");
  if (!authToken) {
    return new Response("Unauthorized", { status: 401 });
  }
  if (!tokensMatch(authToken, getRequiredEnv("GENERATE_ENDPOINT_TOKEN"))) {
    return new Response("Unauthorized", { status: 403 });
  }

  const replaceExistingImages =
    new URL(request.url).searchParams.get("force")?.toLowerCase() === "true";

  const summary = await generateImagesForCurrentWeek(replaceExistingImages);
  if (summary.daysWithMeals === 0) {
    return new Response("No meals found", { status: 404 });
  }

  return Response.json(summary, {
    status: summary.failed > 0 ? 500 : 200,
  });
};

const tokensMatch = (provided: string, expected: string): boolean => {
  const providedBytes = Buffer.from(provided);
  const expectedBytes = Buffer.from(expected);
  if (providedBytes.length !== expectedBytes.length) {
    return false;
  }
  return timingSafeEqual(providedBytes, expectedBytes);
};
