/** Sample data for the layout prototypes. Nothing here is real or saved. */

export type PersonId = "dana" | "b" | "rose" | "mya";

export interface Person {
  id: PersonId;
  name: string;
  initial: string;
}

export interface FamilyEvent {
  /** Hours since midnight, e.g. 17.5 is 5:30 PM. */
  start: number;
  end: number;
  title: string;
  who: PersonId[];
}

export interface Day {
  dow: string;
  short: string;
  date: number;
  events: FamilyEvent[];
  meal: { name: string; note: string; cook?: PersonId };
}

export interface Todo {
  text: string;
  done?: boolean;
}

export const people: Person[] = [
  { id: "dana", name: "Dana", initial: "D" },
  { id: "b", name: "B", initial: "B" },
  { id: "rose", name: "Rose", initial: "R" },
  { id: "mya", name: "Mya", initial: "M" },
];

export const personById = Object.fromEntries(people.map((p) => [p.id, p])) as Record<
  PersonId,
  Person
>;

export const everyone: PersonId[] = ["dana", "b", "rose", "mya"];

/** The prototypes are frozen at Friday, December 11, 2026, 3:42 PM. */
export const now = 15.7;
export const nowLabel = "3:42";

export const days: Day[] = [
  {
    dow: "Friday",
    short: "Fri",
    date: 11,
    events: [
      { start: 7.25, end: 8, title: "Jazz band", who: ["rose"] },
      { start: 9, end: 10, title: "Dentist", who: ["b"] },
      { start: 12.5, end: 13.5, title: "Lunch with Priya", who: ["dana"] },
      { start: 15, end: 18, title: "Bakery shift", who: ["mya"] },
      { start: 16, end: 17.5, title: "Volleyball", who: ["rose"] },
      { start: 17.5, end: 18, title: "Pick up Rose", who: ["b", "rose"] },
      { start: 18.5, end: 19.5, title: "Taco night", who: everyone },
      { start: 19.5, end: 21.5, title: "Movie night", who: everyone },
    ],
    meal: { name: "Tacos", note: "Beef, beans, all the toppings", cook: "b" },
  },
  {
    dow: "Saturday",
    short: "Sat",
    date: 12,
    events: [
      { start: 9, end: 12, title: "Tournament", who: ["rose"] },
      { start: 14, end: 16, title: "Pick out the tree", who: everyone },
    ],
    meal: { name: "Thai takeout", note: "After the tree" },
  },
  {
    dow: "Sunday",
    short: "Sun",
    date: 13,
    events: [
      { start: 10, end: 12, title: "Pancakes at Grandma's", who: everyone },
      { start: 16, end: 17, title: "Essay read-through", who: ["mya", "dana"] },
    ],
    meal: { name: "Roast chicken", note: "Potatoes, green beans", cook: "dana" },
  },
  {
    dow: "Monday",
    short: "Mon",
    date: 14,
    events: [
      { start: 7.25, end: 8, title: "Jazz band", who: ["rose"] },
      { start: 18, end: 19, title: "Yoga", who: ["dana"] },
    ],
    meal: { name: "Baked ziti", note: "Garlic bread", cook: "mya" },
  },
  {
    dow: "Tuesday",
    short: "Tue",
    date: 15,
    events: [
      { start: 16, end: 17, title: "Orthodontist", who: ["rose", "dana"] },
      { start: 19, end: 21, title: "Basketball", who: ["b"] },
    ],
    meal: { name: "Chicken soup", note: "From Sunday's roast", cook: "dana" },
  },
  {
    dow: "Wednesday",
    short: "Wed",
    date: 16,
    events: [
      { start: 15, end: 17.5, title: "Bakery shift", who: ["mya"] },
      { start: 18.5, end: 20, title: "Winter concert", who: everyone },
    ],
    meal: { name: "Grilled cheese", note: "Quick, before the concert", cook: "rose" },
  },
  {
    dow: "Thursday",
    short: "Thu",
    date: 17,
    events: [
      { start: 9, end: 10, title: "Furnace service", who: ["b"] },
      { start: 19, end: 21, title: "Book club", who: ["dana"] },
    ],
    meal: { name: "Stir-fry", note: "Broccoli, rice", cook: "b" },
  },
];

export const today = days[0]!;
export const upcoming = today.events.filter((e) => e.end > now);

/** Month view extras: day of December to short label. December 1, 2026 is a Tuesday. */
export const monthNotes: Record<number, { title: string; who: PersonId[] }> = {
  2: { title: "Book club", who: ["dana"] },
  4: { title: "Pizza", who: everyone },
  5: { title: "Lights up", who: ["b"] },
  8: { title: "Basketball", who: ["b"] },
  9: { title: "Bakery", who: ["mya"] },
  11: { title: "Taco night", who: everyone },
  12: { title: "Tree!", who: everyone },
  13: { title: "Grandma's", who: everyone },
  14: { title: "Yoga", who: ["dana"] },
  15: { title: "Ortho", who: ["rose"] },
  16: { title: "Concert", who: ["rose"] },
  17: { title: "Book club", who: ["dana"] },
  18: { title: "Last final", who: ["mya"] },
  19: { title: "Sleepover", who: ["rose"] },
  22: { title: "Basketball", who: ["b"] },
  24: { title: "Grandma's", who: everyone },
  25: { title: "Christmas", who: everyone },
  31: { title: "New Year's", who: everyone },
};

export const groceries: {
  aisle: string;
  items: { name: string; qty?: string; got?: boolean }[];
}[] = [
  {
    aisle: "Produce",
    items: [
      { name: "Avocados", qty: "4" },
      { name: "Limes", qty: "3" },
      { name: "Cilantro" },
      { name: "Broccoli", qty: "2" },
    ],
  },
  {
    aisle: "Dairy",
    items: [
      { name: "Milk", qty: "1 gal" },
      { name: "Shredded cheese" },
      { name: "Eggs", got: true },
    ],
  },
  {
    aisle: "Meat",
    items: [{ name: "Whole chicken" }, { name: "Ground beef", got: true }],
  },
  {
    aisle: "Pantry",
    items: [{ name: "Taco shells", qty: "2" }, { name: "Ziti" }, { name: "Paper towels" }],
  },
];

export const groceryItems = groceries.flatMap((g) => g.items);
export const groceriesLeft = groceryItems.filter((i) => !i.got).length;

export const todos: Record<PersonId, Todo[]> = {
  dana: [
    { text: "Sign field trip form" },
    { text: "Call Grandma" },
    { text: "Order teacher gifts", done: true },
  ],
  b: [
    { text: "Take out recycling" },
    { text: "Fix porch light" },
    { text: "Buy a tree stand", done: true },
  ],
  rose: [
    { text: "Science worksheet" },
    { text: "Practice clarinet" },
    { text: "Pack volleyball bag", done: true },
  ],
  mya: [
    { text: "Finish college essay" },
    { text: "Put gas in the car" },
    { text: "Unload dishwasher", done: true },
  ],
};

export const todosLeft = Object.values(todos)
  .flat()
  .filter((t) => !t.done).length;

/** 17.5 becomes "5:30". */
export function clock(hours: number): string {
  const h = Math.floor(hours);
  const m = Math.round((hours - h) * 60);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")}`;
}

export function ampm(hours: number): string {
  return `${clock(hours)} ${hours < 12 ? "AM" : "PM"}`;
}

export function whoLabel(who: PersonId[]): string {
  return who.length === 4 ? "Everyone" : who.map((id) => personById[id].name).join(" + ");
}
