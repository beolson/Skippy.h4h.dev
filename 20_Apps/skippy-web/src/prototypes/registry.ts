import { type ComponentType, createElement } from "react";
import type { View } from "./news";
import { Stereo } from "./stereo";
import { Garden } from "./garden";
import { Deepend } from "./deepend";
import { Trailhead } from "./trailhead";
import { Airmail } from "./airmail";
import { Balance } from "./balance";
import { Forecast } from "./forecast";
import { Gallerywall } from "./gallerywall";
import { Quilt } from "./quilt";
import { Skippyos } from "./skippyos";
import { CountertopPhone, CountertopWall } from "./countertop";
import { DollhousePhone, DollhouseWall } from "./dollhouse";
import { EnglishPhone, EnglishWall } from "./english";
import { FridgePhone, FridgeWall } from "./fridge";
import { FrontpagePhone, FrontpageWall } from "./frontpage";
import { GamenightPhone, GamenightWall } from "./gamenight";
import { LanesPhone, LanesWall } from "./lanes";
import { DailyPhone, DailyWall } from "./daily";
import { ExtraPhone, ExtraWall } from "./extra";
import { FunniesPhone, FunniesWall } from "./funnies";
import { MagazinePhone, MagazineWall } from "./magazine";
import { PressPhone, PressWall } from "./press";
import { MetroPhone, MetroWall } from "./metro";
import { OrbitPhone, OrbitWall } from "./orbit";
import { OrderupPhone, OrderupWall } from "./orderup";

export interface Prototype {
  slug: string;
  name: string;
  idea: string;
  strength: string;
  tradeoff: string;
  Wall: ComponentType;
  Phone: ComponentType;
}

const views = (concept: ComponentType<{ view: View }>) => ({
  Wall: () => createElement(concept, { view: "wall" }),
  Phone: () => createElement(concept, { view: "phone" }),
});

/** Round three: ten original concepts, each with its own pages. */
export const roundThree: Prototype[] = [
  {
    slug: "stereo",
    name: "Stereo",
    idea: "Dad's old hi-fi. Time is the tuner dial, plans are stations, and each person has a needle that swings as their list gets done.",
    strength: "You'll want to touch it. One glance at the dial shows the evening.",
    tradeoff: "Needs real craft to keep the metal and glass convincing.",
    ...views(Stereo),
  },
  {
    slug: "garden",
    name: "The garden",
    idea: "Four plants, one per person. Finish a to-do and a flower opens. Groceries are the harvest.",
    strength: "Gentle, visible rewards. The whole family's progress is one picture.",
    tradeoff: "Someone's plant will be bare, and everyone will see it.",
    ...views(Garden),
  },
  {
    slug: "deep-end",
    name: "The deep end",
    idea: "An aquarium. The surface is now and the sea floor is bedtime, with plans floating at their depth and a fish for each of you.",
    strength: "The best thing to have moving quietly on a wall all day.",
    tradeoff: "Exact times take a second look.",
    ...views(Deepend),
  },
  {
    slug: "trailhead",
    name: "Trailhead",
    idea: "A national park poster. The week is a mountain range, and busier days are taller peaks. Chores earn badges.",
    strength: "You see a hard week coming at a glance.",
    tradeoff: "The climb shows how busy a day is, not what's in it.",
    ...views(Trailhead),
  },
  {
    slug: "airmail",
    name: "Airmail",
    idea: "Skippy writes home. A postcard each day, dinners on stamps, and a letter waiting for each person.",
    strength: "The warmest. Feels like something someone made for you.",
    tradeoff: "The postcard needs a good sentence every day.",
    ...views(Airmail),
  },
  {
    slug: "balance",
    name: "Balance",
    idea: "A hanging sculpture. Each person's shape grows with their list, so a lopsided mobile means a lopsided week.",
    strength: "Art first. It could hang in a living room.",
    tradeoff: "Abstract. Guests won't know it's a to-do list.",
    ...views(Balance),
  },
  {
    slug: "forecast",
    name: "Family forecast",
    idea: "Your schedule as the weather. Busy days storm, free days shine, and checking off a list brings out the sun.",
    strength: "Everyone already knows how to read it.",
    tradeoff: "Could be mistaken for the real weather.",
    ...views(Forecast),
  },
  {
    slug: "gallery-wall",
    name: "The museum",
    idea: "A family museum. Dinner is the masterpiece, each day is an abstract painting, and portraits fill in as chores get done.",
    strength: "The calmest and most grown-up.",
    tradeoff: "Fewer facts on the wall at once.",
    ...views(Gallerywall),
  },
  {
    slug: "quilt",
    name: "The quilt",
    idea: "December, sewn together. Every day is a patch in the colors of whoever is busy.",
    strength: "The cosiest, and the best month view of them all.",
    tradeoff: "The pattern shows who, but you tap to see what.",
    ...views(Quilt),
  },
  {
    slug: "skippy-os",
    name: "SkippyOS",
    idea: "A home computer from 1997. Icons on the left, windows everywhere, and progress bars for people.",
    strength: "The most fun for teenagers, and adding features is just adding icons.",
    tradeoff: "Charming or ugly, depending on who you ask.",
    ...views(Skippyos),
  },
];

/** Round two: left-hand section buttons, a home page that rolls everything up, and a newspaper feel. */
export const roundTwo: Prototype[] = [
  {
    slug: "kitchen-press",
    name: "Kitchen press",
    idea: "Countertop's tiles and buttons, set in newspaper type. The closest to what you asked for.",
    strength: "The most information on one calm screen, and easy to add to.",
    tradeoff: "More app than newspaper.",
    Wall: PressWall,
    Phone: PressPhone,
  },
  {
    slug: "daily",
    name: "The Daily Skippy",
    idea: "Front page grown into a whole paper. The buttons are its sections, and stories continue inside.",
    strength: "The truest newspaper. Every headline takes you somewhere.",
    tradeoff: "Wordy, so it wants to be read up close.",
    Wall: DailyWall,
    Phone: DailyPhone,
  },
  {
    slug: "extra",
    name: "Extra!",
    idea: "A tabloid. One enormous pun, a cut-out picture, and wanted posters for the chores.",
    strength: "Readable from the next room, and funny.",
    tradeoff: "Someone, or Skippy, has to write the puns.",
    Wall: ExtraWall,
    Phone: ExtraPhone,
  },
  {
    slug: "magazine",
    name: "The weekend magazine",
    idea: "The glossy that comes with the paper. A cover at home, and a color for each section.",
    strength: "The best looking on a wall, and you know where you are by color.",
    tradeoff: "The cover shows the fewest details at once.",
    Wall: MagazineWall,
    Phone: MagazinePhone,
  },
  {
    slug: "funnies",
    name: "The funnies",
    idea: "The comics page. Your day runs in panels, narrated by Skippy.",
    strength: "The most fun to walk up to, with a character to build on.",
    tradeoff: "Busy. It's the loudest of the five.",
    Wall: FunniesWall,
    Phone: FunniesPhone,
  },
];

const roundOne: Prototype[] = [
  {
    slug: "countertop",
    name: "Countertop",
    idea: "Glazed tiles on a kitchen counter. Every feature is a tile on one grid.",
    strength: "Easiest to grow: a new feature is a new tile.",
    tradeoff: "The most familiar of the ten.",
    Wall: CountertopWall,
    Phone: CountertopPhone,
  },
  {
    slug: "lanes",
    name: "Four lanes",
    idea: "One column of colour per person, all on the same clock. Shared plans cross every lane.",
    strength: "Find your colour, see your evening and your list.",
    tradeoff: "Shows today in depth, not the week.",
    Wall: LanesWall,
    Phone: LanesPhone,
  },
  {
    slug: "metro",
    name: "Metro map",
    idea: "Each person is a subway line. Plans are stations, and lines merge when you're together.",
    strength: "Shows who is where, and when everyone meets up.",
    tradeoff: "Takes a day or two to learn to read.",
    Wall: MetroWall,
    Phone: MetroPhone,
  },
  {
    slug: "orbit",
    name: "Orbit",
    idea: "The day as a dial. Four rings turn around the clock, one for each person.",
    strength: "Readable as a clock from across the room. Dark, so it won't light up the kitchen.",
    tradeoff: "Short events get little room for a name.",
    Wall: OrbitWall,
    Phone: OrbitPhone,
  },
  {
    slug: "dollhouse",
    name: "Dollhouse",
    idea: "Your house with the front wall off. Each bedroom holds that person's list, and the kitchen holds the food.",
    strength: "Everything has a place. New features get a new room.",
    tradeoff: "Needs artwork for each room.",
    Wall: DollhouseWall,
    Phone: DollhousePhone,
  },
  {
    slug: "fridge",
    name: "Fridge door",
    idea: "The paper calendar, notepad and sticky notes you'd have anyway, under magnets.",
    strength: "Nobody needs to be taught how to use it. Shows the full month.",
    tradeoff: "Handwriting is slower to read from far away.",
    Wall: FridgeWall,
    Phone: FridgePhone,
  },
  {
    slug: "front-page",
    name: "Front page",
    idea: "A morning paper about your family. The day's big event is the headline.",
    strength: "One clear lead story a day, and it reads well over coffee.",
    tradeoff: "Headlines need good writing every day.",
    Wall: FrontpageWall,
    Phone: FrontpagePhone,
  },
  {
    slug: "order-up",
    name: "Order up",
    idea: "A diner pass. Dinners hang on the ticket rail and groceries print on the receipt.",
    strength: "The strongest for meal planning and shopping.",
    tradeoff: "The calendar takes second place to food.",
    Wall: OrderupWall,
    Phone: OrderupPhone,
  },
  {
    slug: "plain-english",
    name: "Plain English",
    idea: "No widgets. The screen tells you what's going on in a few big sentences.",
    strength: "The fastest to take in while walking past.",
    tradeoff: "Planning ahead needs a second screen.",
    Wall: EnglishWall,
    Phone: EnglishPhone,
  },
  {
    slug: "game-night",
    name: "Game night",
    idea: "The week is a board game. Dinners are spaces, to-dos are quests, groceries are loot.",
    strength: "Makes chores worth finishing, especially for Rose.",
    tradeoff: "Could feel young for Mya.",
    Wall: GamenightWall,
    Phone: GamenightPhone,
  },
];

export const prototypes: Prototype[] = [...roundThree, ...roundTwo, ...roundOne];
