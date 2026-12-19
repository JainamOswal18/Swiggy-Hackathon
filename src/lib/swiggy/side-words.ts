/** Dishes that are not a meal on their own (fallback when Gemini is unavailable). */
export const SIDE_RE =
  /dessert|sweet|beverage|drink|shake|juice|lassi|coffee|\btea\b|side|extra|add[- ]?on|raita|salad|soup|dip|sauce|papad|chutney|dhokla|khandvi|shrikhand|jamun|kheer|halwa|ladoo|laddu|barfi|rasgulla|ice cream|fries|samosa\b(?! pav)|kachori\b|cookie|brownie|cake|pastry|mojito|soda|water/i;

/** Names that make an item a meal whatever else they mention (e.g. "Vada pav combo + chutney"). */
export const MEAL_RE =
  /combo|thali|meal|party pack|biryani|pulao|fried rice|\brice\b|roll\b|sandwich|bhaji|noodles|wrap|burger|pizza|khichdi|misal|paratha|parantha/i;

export const isSideName = (name: string) => SIDE_RE.test(name) && !MEAL_RE.test(name);
