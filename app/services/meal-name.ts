export const getNameForMeal = (meal: string) =>
  `${getEmoji(meal)} ${soupParser(meal)}`;

/** The emoji for the first keyword the meal matches, or a plate when none do. */
export const getEmoji = (meal: string) => getMatchingEmojis(meal)[0] ?? "🍽";

/**
 * Every emoji the meal has a keyword for, in priority order. Shows what a dish
 * contains even when an earlier emoji wins, like the chicken in a chicken burger.
 */
export const getMatchingEmojis = (meal: string): string[] => {
  const normalizedMeal = meal.toLowerCase();

  return MEAL_EMOJIS.filter(([keywords]) =>
    keywords.some((keyword) => normalizedMeal.includes(keyword))
  ).map(([, emoji]) => emoji);
};

// Order matters: the first match is the emoji shown on the menu
const MEAL_EMOJIS: ReadonlyArray<readonly [readonly string[], string]> = [
  [["hare"], "🐇"],
  [["vegetar", "vegan", "dahl"], "🥦"],
  [["chili"], "🌶"],
  [["burger", "bøfsandwich"], "🍔"],
  [["hotdog"], "🌭"],
  [["pizza"], "🍕"],
  [["kalkun"], "🦃"],
  [["diablo", "djævle"], "😈"],
  [["kylling", "høns", "cordon bleu", "chicken"], "🐔"],
  [["fisk", "torsk", "laks"], "🐟"],
  [["bøf", "okse", "kalv"], "🐮"],
  [
    [
      "gris",
      "svin",
      "medister",
      "flæsk",
      "skinke",
      "hamburgerryg",
      "pork",
      "boller i karry",
      "frikadelle",
    ],
    "🐷",
  ],
  [["pasta", "lasagne"], "🍝"],
  [["ris"], "🍚"],
  [["jul"], "🎅"],
  [["påske"], "🐰"],
  [["halloween"], "🎃"],
  [["høst"], "👨‍🌾"],
  [["kartofler"], "🥔"],
  [["æg"], "🥚"],
  [["suppe"], "🥣"],
  [["skildpadde"], "🐢"],
];

const soupParser = (meal: string) => meal.replace(/suppe/gi, "vand");
