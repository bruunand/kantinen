import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
} from "react-router";
import stylesUrl from "~/styles/global.css?url";
import type { Route } from "./+types/root";

export const links: Route.LinksFunction = () => [
  {
    rel: "stylesheet",
    href: stylesUrl,
  },
];

export default function App() {
  return (
    <html lang="da">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body>
        <Outlet />
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const message = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : "Kunne ikke indlæse menuen lige nu.";

  return (
    <html lang="da">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Kantinen - CWO Huset</title>
        <Links />
      </head>
      <body>
        <main className="centerWrapper">
          <p className="meal mainCourse">{message}</p>
        </main>
        <Scripts />
      </body>
    </html>
  );
}
