import { Button } from "@h4hkit/skippy-ui/components/button";
import { Input } from "@h4hkit/skippy-ui/components/input";
import { Label } from "@h4hkit/skippy-ui/components/label";
import { DishDraft, MealDraft, type RecipeSummary } from "@h4hkit/skippy-kitchen-manager-contract";
import { useId, useState } from "react";

/** A dish as the form holds it: a recipe's id as text, or "" with words. */
export type DishEntry = { recipeId: string; words: string };

export const toDishDraft = (dish: DishEntry) =>
  dish.recipeId
    ? new DishDraft({ recipeId: Number(dish.recipeId) })
    : new DishDraft({ words: dish.words });

/** One dish: a recipe from the collection, or plain words such as "Leftovers" (FR-34). */
export function DishPicker({
  label,
  dish,
  recipes,
  onChange,
}: {
  label: string;
  dish: DishEntry;
  recipes: ReadonlyArray<RecipeSummary>;
  onChange: (dish: DishEntry) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <select
        aria-label={`${label}: recipe`}
        className="h-8 rounded-md border bg-background px-2 text-sm"
        value={dish.recipeId}
        onChange={(e) => onChange({ recipeId: e.target.value, words: "" })}
      >
        <option value="">Plain words…</option>
        {recipes.map((recipe) => (
          <option key={recipe.id} value={recipe.id}>
            {recipe.name}
          </option>
        ))}
      </select>
      {!dish.recipeId && (
        <Input
          aria-label={`${label}: words`}
          className="w-48"
          placeholder="Leftovers"
          value={dish.words}
          onChange={(e) => onChange({ recipeId: "", words: e.target.value })}
        />
      )}
    </div>
  );
}

/** A planned meal: its day (change it to move the meal), a name unless it's dinner, and dishes. */
export function MealForm({
  title,
  day,
  name,
  dishes,
  recipes,
  busy,
  onSave,
  onCancel,
}: {
  title: string;
  day: string;
  name?: string;
  dishes: ReadonlyArray<DishEntry>;
  recipes: ReadonlyArray<RecipeSummary>;
  busy: boolean;
  onSave: (draft: MealDraft) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [when, setWhen] = useState(day);
  const [named, setNamed] = useState(name ?? "");
  const [entries, setEntries] = useState<ReadonlyArray<DishEntry>>(
    dishes.length > 0 ? dishes : [{ recipeId: "", words: "" }],
  );

  return (
    <form
      aria-label={title}
      className="grid gap-2 rounded-md border bg-background p-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(
          new MealDraft({
            day: when,
            ...(named.trim() ? { name: named } : {}),
            dishes: entries.filter((each) => each.recipeId || each.words.trim()).map(toDishDraft),
          }),
        );
      }}
    >
      <div className="text-sm font-medium">{title}</div>
      <div className="flex flex-wrap gap-2">
        <div className="grid gap-1">
          <Label htmlFor={`${id}-day`}>Day</Label>
          <Input
            id={`${id}-day`}
            type="date"
            value={when}
            onChange={(e) => setWhen(e.target.value)}
          />
        </div>
        <div className="grid gap-1">
          <Label htmlFor={`${id}-name`}>Meal</Label>
          <Input
            id={`${id}-name`}
            placeholder="Dinner"
            value={named}
            onChange={(e) => setNamed(e.target.value)}
          />
        </div>
      </div>
      {entries.map((entry, index) => (
        <div key={index} className="flex items-center gap-1">
          <DishPicker
            label={`Dish ${index + 1}`}
            dish={entry}
            recipes={recipes}
            onChange={(next) => setEntries(entries.map((each, i) => (i === index ? next : each)))}
          />
          {entries.length > 1 && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => setEntries(entries.filter((_, i) => i !== index))}
            >
              Remove
            </Button>
          )}
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setEntries([...entries, { recipeId: "", words: "" }])}
        >
          Add a dish
        </Button>
        <Button type="submit" size="sm" disabled={busy}>
          Save meal
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
