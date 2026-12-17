import { Button } from "@h4hkit/skippy-ui/components/button";
import { Input } from "@h4hkit/skippy-ui/components/input";
import type {
  MealDraft,
  MealSuggestion,
  PlannedMeal,
  RecipeSummary,
} from "@h4hkit/skippy-kitchen-manager-contract";
import { SuggestionDraft } from "@h4hkit/skippy-kitchen-manager-contract";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Header } from "@/components/header";
import { DishPicker, type DishEntry, MealForm, toDishDraft } from "@/components/kitchen/meal-form";
import { attempt, dayLabel, nameOf } from "@/lib/kitchen";
import { useSession } from "@/lib/session";
import { addDays, dayKey, parseDay, startOfWeek } from "@/lib/time";
import { decode, encode, type Outcome } from "@/lib/wire";
import {
  AcceptSuggestionInput,
  acceptSuggestion,
  AddMealInput,
  addMeal,
  dismissSuggestion,
  findRecipes,
  getMeals,
  getMealSuggestions,
  MealsView,
  RecipesView,
  removeMeal,
  SuggestionsView,
  SuggestMealInput,
  suggestMeal,
  UpdateMealInput,
  updateMeal,
  withdrawSuggestion,
} from "@/server/kitchen";

type Search = { week?: string };

/** The weekly meal plan, Monday to Sunday, and members' meal suggestions (FR-32–38). */
export const Route = createFileRoute("/plan")({
  validateSearch: (search: Record<string, unknown>): Search =>
    typeof search.week === "string" && /^\d{4}-\d{2}-\d{2}$/.test(search.week)
      ? { week: search.week }
      : {},
  loaderDeps: ({ search }) => search,
  loader: async ({ context, deps }) => {
    const week = startOfWeek(deps.week ? parseDay(deps.week) : new Date());
    const [meals, suggestions, recipes] = await Promise.all([
      getMeals({ data: { from: dayKey(week), to: dayKey(addDays(week, 6)) } }),
      getMealSuggestions(),
      findRecipes({ data: { name: "" } }),
    ]);
    return { session: context.session, week: dayKey(week), meals, suggestions, recipes };
  },
  component: Plan,
});

/** What is open for editing: a new meal on a day, a planned meal, or a suggestion being accepted. */
type Editing =
  | { kind: "new"; day: string; dinner: boolean }
  | { kind: "meal"; meal: PlannedMeal }
  | { kind: "accept"; suggestion: MealSuggestion };

const entriesOf = (meal: PlannedMeal | MealSuggestion): Array<DishEntry> =>
  ("dishes" in meal ? meal.dishes : [meal.dish]).map((dish) =>
    dish.recipeId !== undefined
      ? { recipeId: String(dish.recipeId), words: "" }
      : { recipeId: "", words: dish.name },
  );

function Plan() {
  const data = Route.useLoaderData();
  const session = useSession(data.session);
  const me = session.member!;
  const isManager = me.role === "manager";
  const router = useRouter();
  const navigate = Route.useNavigate();
  const meals: ReadonlyArray<PlannedMeal> = useMemo(
    () => decode(MealsView, data.meals),
    [data.meals],
  );
  const suggestions: ReadonlyArray<MealSuggestion> = useMemo(
    () => decode(SuggestionsView, data.suggestions),
    [data.suggestions],
  );
  const recipes: ReadonlyArray<RecipeSummary> = useMemo(
    () => decode(RecipesView, data.recipes),
    [data.recipes],
  );
  const [editing, setEditing] = useState<Editing>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const week = parseDay(data.week);
  const days = Array.from({ length: 7 }, (_, i) => dayKey(addDays(week, i)));
  const thisWeek = dayKey(startOfWeek(new Date()));
  // Any current or future week can be planned (FR-32).
  const canPlan = isManager && data.week >= thisWeek;

  const change = async (run: () => Promise<Outcome<unknown>>) => {
    setBusy(true);
    const message = await attempt(run);
    setError(message);
    if (!message) {
      setEditing(undefined);
      await router.invalidate();
    }
    setBusy(false);
    return !message;
  };

  const save = (draft: MealDraft) => {
    if (!editing) return;
    void change(() =>
      editing.kind === "new"
        ? addMeal({ data: encode(AddMealInput, { draft }) })
        : editing.kind === "meal"
          ? updateMeal({ data: encode(UpdateMealInput, { id: editing.meal.id, draft }) })
          : acceptSuggestion({
              data: encode(AcceptSuggestionInput, { id: editing.suggestion.id, draft }),
            }),
    );
  };

  const go = (day: Date) => navigate({ search: { week: dayKey(day) } });
  const waiting = isManager
    ? suggestions
    : suggestions.filter((each) => each.suggestedBy === me.id);

  const formFor = (day: string) => {
    if (!editing) return null;
    if (editing.kind === "new" && editing.day === day) {
      return (
        <MealForm
          title={editing.dinner ? `Dinner on ${dayLabel(day)}` : `A meal on ${dayLabel(day)}`}
          day={day}
          {...(editing.dinner ? {} : { name: "" })}
          dishes={[]}
          recipes={recipes}
          busy={busy}
          onSave={save}
          onCancel={() => setEditing(undefined)}
        />
      );
    }
    return null;
  };

  return (
    <div className="min-h-svh">
      <Header member={me} />
      <main className="grid gap-4 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => go(addDays(week, -7))}>
            ← Week
          </Button>
          <Button variant="outline" size="sm" onClick={() => go(startOfWeek(new Date()))}>
            This week
          </Button>
          <Button variant="outline" size="sm" onClick={() => go(addDays(week, 7))}>
            Week →
          </Button>
          <h1 className="text-lg font-semibold">
            Meals, {dayLabel(days[0]!)} – {dayLabel(days[6]!)}
          </h1>
          {isManager && (
            <Link to="/groceries" search={{ suggest: true }} className="ml-auto">
              <Button>Make the grocery list</Button>
            </Link>
          )}
        </div>
        {error && (
          <p role="alert" className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">
            {error}
          </p>
        )}
        {editing?.kind === "accept" && (
          <MealForm
            title={`Put ${editing.suggestion.dish.name} on the plan`}
            day={
              editing.suggestion.day && editing.suggestion.day >= days[0]!
                ? editing.suggestion.day
                : days[0]!
            }
            dishes={entriesOf(editing.suggestion)}
            recipes={recipes}
            busy={busy}
            onSave={save}
            onCancel={() => setEditing(undefined)}
          />
        )}
        <div className="grid gap-2 md:grid-cols-7">
          {days.map((day) => {
            const planned = meals.filter((meal) => meal.day === day);
            const dinner = planned.filter((meal) => meal.name === undefined);
            const others = planned.filter((meal) => meal.name !== undefined);
            return (
              <section
                key={day}
                aria-label={dayLabel(day)}
                className={`flex min-h-40 flex-col gap-2 rounded-lg border p-2 ${day === dayKey(new Date()) ? "border-primary" : ""}`}
              >
                <h2 className="text-sm font-medium">{dayLabel(day)}</h2>
                {planned.length === 0 && (
                  <p className="text-xs text-muted-foreground">Nothing planned</p>
                )}
                {[...dinner, ...others].map((meal) =>
                  editing?.kind === "meal" && editing.meal.id === meal.id ? (
                    <MealForm
                      key={meal.id}
                      title={`Change ${meal.name ?? "dinner"}`}
                      day={meal.day}
                      {...(meal.name === undefined ? {} : { name: meal.name })}
                      dishes={entriesOf(meal)}
                      recipes={recipes}
                      busy={busy}
                      onSave={save}
                      onCancel={() => setEditing(undefined)}
                    />
                  ) : (
                    <div
                      key={meal.id}
                      aria-label={meal.name ?? "Dinner"}
                      className="rounded-md bg-muted px-2 py-1 text-sm"
                    >
                      <div className="text-xs text-muted-foreground">{meal.name ?? "Dinner"}</div>
                      {meal.dishes.map((dish, index) =>
                        dish.recipeId !== undefined ? (
                          <Link
                            key={index}
                            to="/recipes/$recipeId"
                            params={{ recipeId: String(dish.recipeId) }}
                            className="block underline"
                          >
                            {dish.name}
                          </Link>
                        ) : (
                          <div key={index}>{dish.name}</div>
                        ),
                      )}
                      {canPlan && (
                        <div className="mt-1 flex gap-1">
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => setEditing({ kind: "meal", meal })}
                          >
                            Change
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => change(() => removeMeal({ data: { id: meal.id } }))}
                          >
                            Remove
                          </Button>
                        </div>
                      )}
                    </div>
                  ),
                )}
                {formFor(day)}
                {canPlan && !(editing?.kind === "new" && editing.day === day) && (
                  <div className="mt-auto flex flex-wrap gap-1">
                    {dinner.length === 0 && (
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => setEditing({ kind: "new", day, dinner: true })}
                      >
                        Plan dinner
                      </Button>
                    )}
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => setEditing({ kind: "new", day, dinner: false })}
                    >
                      Add a meal
                    </Button>
                  </div>
                )}
              </section>
            );
          })}
        </div>

        <section aria-label="Meal suggestions" className="grid gap-2">
          <h2 className="font-semibold">
            {isManager ? "Waiting suggestions" : "Your suggestions"}
          </h2>
          {waiting.length === 0 && <p className="text-sm text-muted-foreground">None waiting.</p>}
          <ul className="grid gap-1">
            {waiting.map((suggestion) => (
              <li
                key={suggestion.id}
                aria-label={suggestion.dish.name}
                className="flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm"
              >
                <span className="font-medium">{suggestion.dish.name}</span>
                {suggestion.day && <span>for {dayLabel(suggestion.day)}</span>}
                {suggestion.note && (
                  <span className="text-muted-foreground">“{suggestion.note}”</span>
                )}
                <span className="text-xs text-muted-foreground">
                  from {nameOf(session.members, suggestion.suggestedBy)}
                </span>
                <span className="ml-auto flex gap-1">
                  {isManager && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setEditing({ kind: "accept", suggestion })}
                      >
                        Put on the plan
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() =>
                          change(() => dismissSuggestion({ data: { id: suggestion.id } }))
                        }
                      >
                        Dismiss
                      </Button>
                    </>
                  )}
                  {suggestion.suggestedBy === me.id && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() =>
                        change(() => withdrawSuggestion({ data: { id: suggestion.id } }))
                      }
                    >
                      Withdraw
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
          <SuggestMeal recipes={recipes} busy={busy} change={change} />
        </section>
      </main>
    </div>
  );
}

/** Any member suggests a meal: a recipe or words, with an optional day and note (FR-37). */
function SuggestMeal({
  recipes,
  busy,
  change,
}: {
  recipes: ReadonlyArray<RecipeSummary>;
  busy: boolean;
  change: (run: () => Promise<Outcome<unknown>>) => Promise<boolean>;
}) {
  const [dish, setDish] = useState<DishEntry>({ recipeId: "", words: "" });
  const [day, setDay] = useState("");
  const [note, setNote] = useState("");
  return (
    <form
      aria-label="Suggest a meal"
      className="flex flex-wrap items-end gap-2 rounded-lg border p-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const draft = new SuggestionDraft({
          dish: toDishDraft(dish),
          ...(day ? { day } : {}),
          ...(note.trim() ? { note } : {}),
        });
        if (await change(() => suggestMeal({ data: encode(SuggestMealInput, { draft }) }))) {
          setDish({ recipeId: "", words: "" });
          setDay("");
          setNote("");
        }
      }}
    >
      <div className="grid gap-1">
        <span className="text-sm font-medium">Suggest a meal</span>
        <DishPicker label="Suggestion" dish={dish} recipes={recipes} onChange={setDish} />
      </div>
      <Input
        aria-label="Suggested day"
        type="date"
        className="w-40"
        value={day}
        onChange={(e) => setDay(e.target.value)}
      />
      <Input
        aria-label="Suggestion note"
        placeholder="A note (optional)"
        className="w-56"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <Button type="submit" disabled={busy || (!dish.recipeId && !dish.words.trim())}>
        Suggest
      </Button>
    </form>
  );
}
