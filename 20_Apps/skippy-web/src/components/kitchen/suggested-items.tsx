import { Button } from "@h4hkit/skippy-ui/components/button";
import { Input } from "@h4hkit/skippy-ui/components/input";
import { type IngredientSuggestion, Suggestions } from "@h4hkit/skippy-kitchen-manager-contract";
import { useEffect, useState } from "react";
import { dayLabel, today, unsaved } from "@/lib/kitchen";
import { decode } from "@/lib/wire";
import { getSuggestions } from "@/server/kitchen";

/** "1 for Tacos (Tue, Dec 3), 2 for Soup (Thu, Dec 5)": each upcoming meal's need (FR-11). */
const needsOf = (suggestion: IngredientSuggestion) =>
  suggestion.needs
    .map(
      (need) =>
        `${need.quantity ? `${need.quantity} for ` : "For "}${need.dish} (${dayLabel(need.day)})`,
    )
    .join(", ");

/**
 * Suggested items while making the list: the staples, and the upcoming meals' ingredients. Each
 * is added only when chosen; they are worked out afresh each time it opens (FR-8–13).
 */
export function SuggestedItems({
  version,
  onAddStaple,
  onAddIngredient,
  onClose,
}: {
  /** Changes when the list does, so what is on it shows. */
  version: number;
  onAddStaple: (boughtItemId: number) => Promise<void>;
  onAddIngredient: (name: string, quantity: string) => Promise<void>;
  onClose: () => void;
}) {
  const [suggestions, setSuggestions] = useState<Suggestions>();
  const [error, setError] = useState<string>();
  const [quantities, setQuantities] = useState<Record<string, string>>({});

  useEffect(() => {
    let replaced = false;
    getSuggestions({ data: { today: today() } })
      .then((json) => !replaced && setSuggestions(decode(Suggestions, json)))
      .catch(() => !replaced && setError(unsaved.replace("wasn't saved", "couldn't be loaded")));
    return () => {
      replaced = true;
    };
  }, [version]);

  return (
    <section aria-label="Suggested items" className="grid gap-3 rounded-lg border p-3">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Suggested items</h2>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {!suggestions && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
      {suggestions && (
        <>
          <div className="grid gap-1">
            <h3 className="text-sm font-medium">For the meals coming up</h3>
            {suggestions.ingredients.length === 0 && (
              <p className="text-sm text-muted-foreground">
                No planned meals from today have recipes with ingredients.
              </p>
            )}
            <ul className="grid gap-1">
              {suggestions.ingredients.map((each) => (
                <li key={each.name} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium">{each.name}</span>
                  <span className="text-muted-foreground">{needsOf(each)}</span>
                  {each.onList ? (
                    <span className="ml-auto text-xs text-muted-foreground">On the list</span>
                  ) : (
                    <span className="ml-auto flex items-center gap-1">
                      <Input
                        aria-label={`Quantity of ${each.name}`}
                        className="h-7 w-24"
                        placeholder="Quantity"
                        value={quantities[each.name] ?? ""}
                        onChange={(e) =>
                          setQuantities({ ...quantities, [each.name]: e.target.value })
                        }
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onAddIngredient(each.name, quantities[each.name] ?? "")}
                      >
                        Add {each.name}
                      </Button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
          <div className="grid gap-1">
            <h3 className="text-sm font-medium">Bought most often</h3>
            {suggestions.staples.length === 0 && (
              <p className="text-sm text-muted-foreground">
                Nothing bought in the last 3 months yet.
              </p>
            )}
            <ul className="grid gap-1">
              {suggestions.staples.map(({ item, onList }) => (
                <li key={item.id} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium">{item.name}</span>
                  <span className="text-muted-foreground">
                    {[item.quantity, item.note].filter(Boolean).join(" · ")}
                  </span>
                  {onList ? (
                    <span className="ml-auto text-xs text-muted-foreground">On the list</span>
                  ) : (
                    <Button
                      className="ml-auto"
                      size="sm"
                      variant="outline"
                      onClick={() => onAddStaple(item.id)}
                    >
                      Add {item.name}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </section>
  );
}
