import { PassThrough } from "node:stream";
import { createReadableStreamFromReadable } from "@react-router/node";
import { isbot } from "isbot";
import type { RenderToPipeableStreamOptions } from "react-dom/server";
import { renderToPipeableStream } from "react-dom/server";
import type { EntryContext } from "react-router";
import { ServerRouter } from "react-router";
import { migrateOnStartup } from "~/db/migrate";

const STREAM_TIMEOUT_MS = 60_000;

export default async function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  routerContext: EntryContext
) {
  await migrateOnStartup();

  const readyOption: keyof RenderToPipeableStreamOptions = isbot(
    request.headers.get("user-agent")
  )
    ? "onAllReady"
    : "onShellReady";

  return new Promise<Response>((resolve, reject) => {
    let shellRendered = false;
    let statusCode = responseStatusCode;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    const clearAbortTimer = () => {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId);
        timeoutId = undefined;
      }
    };

    const { pipe, abort } = renderToPipeableStream(
      <ServerRouter context={routerContext} url={request.url} />,
      {
        [readyOption]() {
          shellRendered = true;
          const body = new PassThrough();
          body.once("close", clearAbortTimer);
          body.once("end", clearAbortTimer);
          body.once("error", clearAbortTimer);

          const stream = createReadableStreamFromReadable(body);
          responseHeaders.set("Content-Type", "text/html");

          resolve(
            new Response(stream, {
              headers: responseHeaders,
              status: statusCode,
            })
          );

          pipe(body);
        },
        onShellError(error: unknown) {
          clearAbortTimer();
          reject(error);
        },
        onError(error: unknown) {
          statusCode = 500;
          if (shellRendered) {
            console.error(error);
          }
        },
      }
    );

    timeoutId = setTimeout(abort, STREAM_TIMEOUT_MS);
  });
}
