import { useCallback, useEffect } from "react";
import {
  Form,
  Link,
  useNavigate,
  useSearchParams,
  useSubmit,
} from "react-router";
import { getMealDateFromParams, toDateString } from "~/services/date";
import { FALLBACK_IMAGE, getAvailableImages } from "~/services/image";
import { getCurrentMeals } from "~/services/meal";
import {
  getAdjacentTheme,
  getRequestedTheme,
  getThemeFromParams,
  Themes,
} from "~/services/theme";
import type { Route } from "./+types/_index";

/** Page title, plus a link preview showing the same image as the page itself. */
export const meta = ({ loaderData }: Route.MetaArgs) => {
  const title = { title: "Kantinen - CWO Huset" };
  // There is no loader data when the loader failed
  if (!loaderData) {
    return [title];
  }

  const imageUrl = loaderData.backgroundImageUrl;
  return [
    title,
    { property: "og:image", content: imageUrl },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:image", content: imageUrl },
  ];
};

export async function loader({ request }: Route.LoaderArgs) {
  const { date, defaultDate, weekDates } = getMealDateFromParams(request);
  const [meals, availableImages] = await Promise.all([
    getCurrentMeals(date),
    getAvailableImages(date),
  ]);

  const availableThemes = availableImages.map((image) => image.theme);
  const theme = getThemeFromParams(request, availableThemes);
  const backgroundImageUrl =
    availableImages.find((image) => image.theme === theme)?.url ??
    FALLBACK_IMAGE;
  // Kept separate from the shown theme so a day without the requested theme
  // doesn't make the user lose it when navigating on to the next day
  const preferredTheme = getRequestedTheme(request) ?? theme;
  const themeOptions = Themes.filter(({ id }) => availableThemes.includes(id));

  return {
    theme,
    preferredTheme,
    themeOptions,
    meals,
    date: toDateString(date),
    defaultDate: toDateString(defaultDate),
    weekDates: weekDates.map(toDateString),
    backgroundImageUrl,
  };
}

export default function Index({ loaderData }: Route.ComponentProps) {
  const {
    theme,
    preferredTheme,
    themeOptions,
    meals,
    date,
    defaultDate,
    weekDates,
    backgroundImageUrl,
  } = loaderData;
  const submit = useSubmit();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const dayIndex = weekDates.indexOf(date);
  const previousDate = dayIndex > 0 ? weekDates[dayIndex - 1] : undefined;
  const nextDate =
    dayIndex < weekDates.length - 1 ? weekDates[dayIndex + 1] : undefined;

  const themeIds = themeOptions.map(({ id }) => id);
  const previousTheme = getAdjacentTheme(themeIds, theme, "previous");
  const nextTheme = getAdjacentTheme(themeIds, theme, "next");

  const linkToTheme = useCallback(
    (target: string) => {
      const params = new URLSearchParams(searchParams);
      params.set("theme", target);
      return { search: params.toString() };
    },
    [searchParams]
  );

  const linkToDate = useCallback(
    (target: string) => {
      const params = new URLSearchParams(searchParams);
      if (target === defaultDate) {
        params.delete("date");
      } else {
        params.set("date", target);
      }
      if (preferredTheme) {
        params.set("theme", preferredTheme);
      }
      return { search: params.toString() };
    },
    [searchParams, defaultDate, preferredTheme]
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      ) {
        return;
      }

      // A focused select already changes its value (and submits) on up/down
      const isSelectFocused = event.target instanceof HTMLSelectElement;
      const isVerticalArrow =
        event.key === "ArrowUp" || event.key === "ArrowDown";
      if (isSelectFocused && isVerticalArrow) {
        return;
      }

      if (event.key === "ArrowLeft" && previousDate) {
        navigate(linkToDate(previousDate));
      } else if (event.key === "ArrowRight" && nextDate) {
        navigate(linkToDate(nextDate));
      } else if (event.key === "ArrowUp" && previousTheme) {
        navigate(linkToTheme(previousTheme));
      } else if (event.key === "ArrowDown" && nextTheme) {
        navigate(linkToTheme(nextTheme));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    navigate,
    previousDate,
    nextDate,
    previousTheme,
    nextTheme,
    linkToDate,
    linkToTheme,
  ]);

  return (
    <main>
      {themeOptions.length > 0 && (
        <nav>
          <Form>
            {date !== defaultDate && (
              <input type="hidden" name="date" value={date} />
            )}
            <select
              name="theme"
              value={theme ?? ""}
              onChange={(event) => submit(event.currentTarget.form)}
            >
              {themeOptions.map(({ id, displayName }) => (
                <option key={id} value={id}>
                  {displayName}
                </option>
              ))}
            </select>
          </Form>
        </nav>
      )}
      <div className="centerWrapper">
        <div className="day-navigation">
          {previousDate ? (
            <Link
              to={linkToDate(previousDate)}
              prefetch="render"
              className="day-nav-link"
              aria-label="Forrige dag"
            >
              ‹
            </Link>
          ) : (
            <span className="day-nav-link day-nav-disabled">‹</span>
          )}
          <p className="meal-date">
            {new Date(date).toLocaleDateString("da-DK", {
              weekday: "long",
              day: "numeric",
              month: "long",
              // Meal dates are UTC midnight, so the viewer's zone would shift them
              timeZone: "UTC",
            })}
          </p>
          {nextDate ? (
            <Link
              to={linkToDate(nextDate)}
              prefetch="render"
              className="day-nav-link"
              aria-label="Næste dag"
            >
              ›
            </Link>
          ) : (
            <span className="day-nav-link day-nav-disabled">›</span>
          )}
        </div>
        <hr />
        {meals.map((meal, index) => (
          <p key={index} className="meal mainCourse">
            {meal.text}
          </p>
        ))}
        <img src={backgroundImageUrl} alt="" className="background" />
      </div>
      <a
        href="https://trifork.com/corax-ai/"
        className="powered-by"
        target="_blank"
        rel="noreferrer"
      >
        Powered by Corax AI
      </a>
    </main>
  );
}
