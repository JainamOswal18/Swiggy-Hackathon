import type { Course, Cuisine } from "../types";

/**
 * Course and cuisine from menu text. Swiggy menus give category titles
 * ("Soups", "Main Course", "Beverages") and dish names, not courses, so
 * live menus are classified here; Gemini corrects the guesses it is shown.
 */

const COURSE_RULES: [Course, RegExp][] = [
  ["soup", /\bsoups?\b|shorba|manchow|rasam\b/i],
  ["drink", /beverage|drinks?\b|juice|shake|lassi|coffee|\btea\b|mocktail|soda|cola|buttermilk|chaas|mojito|smoothie|lemonade|water\b/i],
  ["dessert", /dessert|sweets?\b|ice ?cream|kulfi|gulab jamun|jamun|rasgulla|halwa|kheer|phirni|shrikhand|brownie|pastry|cake|kesari|rabdi|custard|falooda|mithai|ladoo|barfi/i],
  [
    "starter",
    /starter|appeti[sz]er|snacks?\b|small plates|tikka(?! (roll|wrap|sandwich|masala|biryani))|kebab|kabab|65\b|manchurian(?! (gravy|rice|noodles))|chilli (paneer|chicken|potato)|fries|nuggets|pakoda|pakora|bhaji(?!.*pav)|vada(?! pav)|samosa|spring roll|momos?|dhokla|cutlet|chaat|bhel|pani ?puri|idli\b(?!.*(combo|meal|thali))/i,
  ],
  [
    "main",
    /main course|thali|meal|combo|biryani|pulao|rice\b|noodles|dosa|uttapam|curry|dal\b|paneer (butter|tikka masala|makhani)|naan|roti|paratha|roll\b|wrap\b|sandwich|burger|pizza|pav bhaji|vada pav|misal|khichdi|chawal|bowl\b/i,
  ],
];

/** Course from category title first (more reliable), then the dish name. */
export function courseOf(name: string, category = ""): { course: Course; sure: boolean } {
  for (const [course, re] of COURSE_RULES) if (category && re.test(category)) return { course, sure: true };
  for (const [course, re] of COURSE_RULES) if (re.test(name)) return { course, sure: true };
  return { course: "main", sure: false };
}

const DISH_CUISINE: [Cuisine, RegExp][] = [
  ["chinese", /manchurian|manchow|hakka|noodles|fried rice|schezwan|szechuan|chilli (paneer|chicken|potato)|spring roll|momos?|sweet corn soup|hot (and|&) sour|dim sum|chopsuey/i],
  ["south", /dosa|idli|uttapam|vada sambar|medu vada|sambar|rasam|appam|pongal|upma|filter coffee|kesari|neer mor|curd rice|bisi bele|podi/i],
  ["biryani", /biryani|dum\b/i],
  ["street", /pav bhaji|vada pav|misal|bhel|pani ?puri|sev puri|dahi puri|chaat|kanda bhaji|sabudana|poha|dabeli|frankie|dhokla|khandvi|kachori|samosa/i],
  ["fastfood", /burger|pizza|sandwich|fries|nuggets|wrap\b|roll\b|pasta|hot dog|garlic bread|brownie|cold coffee|iced tea/i],
  ["north", /paneer|dal makhani|dal tadka|rajma|chole|naan|roti|kulcha|paratha|thali|kebab|kabab|tikka|butter chicken|kadai|korma|shorba|lassi|jeera rice|tandoori|malai|kofta|pulao|gulab jamun|phirni|kulfi/i],
];

const RESTAURANT_CUISINE: [Cuisine, RegExp][] = [
  ["chinese", /chinese|asian|thai|tibetan|momo/i],
  ["south", /south indian|udupi|chettinad|kerala|andhra|dosa/i],
  ["biryani", /biryani|hyderabadi/i],
  ["street", /street|chaat|maharashtrian|snacks|gujarati|jain|mumbai/i],
  ["fastfood", /burger|pizza|fast food|american|cafe|sandwich|rolls|wraps|italian|bakery/i],
  ["north", /north indian|punjabi|mughlai|thali|tandoor|rajasthani|dhaba/i],
];

export function restaurantCuisine(cuisines: string): Cuisine {
  return RESTAURANT_CUISINE.find(([, re]) => re.test(cuisines))?.[0] ?? "north";
}

/** Cuisine of a dish: its name when that's telling, else the restaurant's. */
export function cuisineOf(name: string, restaurantCuisines: string): Cuisine {
  return DISH_CUISINE.find(([, re]) => re.test(name))?.[0] ?? restaurantCuisine(restaurantCuisines);
}

export const COURSE_LABEL: Record<Course, string> = {
  soup: "Soup",
  starter: "Starter",
  main: "Main course",
  dessert: "Dessert",
  drink: "Drinks",
};

export const CUISINE_LABEL: Record<Cuisine | "any", string> = {
  north: "North Indian",
  south: "South Indian",
  chinese: "Chinese",
  street: "Street food",
  biryani: "Biryani",
  fastfood: "Fast food",
  any: "Any cuisine",
};

export const COURSE_EMOJI: Record<Course, string> = {
  soup: "🥣",
  starter: "🥟",
  main: "🍛",
  dessert: "🍨",
  drink: "🥤",
};
