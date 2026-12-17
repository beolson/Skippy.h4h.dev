import { Button } from "@h4hkit/skippy-ui/components/button";
import { Input } from "@h4hkit/skippy-ui/components/input";
import {
  Recipe,
  type RecipeDraft,
  type RecipeSummary,
  type Unit,
} from "@h4hkit/skippy-kitchen-manager-contract";
import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Header } from "@/components/header";
import { RecipeEditor } from "@/components/kitchen/recipe-editor";
import { attempt, nameOf, unsaved } from "@/lib/kitchen";
import { useSession } from "@/lib/session";
import { decode, encode } from "@/lib/wire";
import {
  AddRecipeInput,
  addRecipe,
  addUnit,
  findRecipes,
  getUnits,
  RecipesView,
  UnitsView,
} from "@/server/kitchen";

type Search = { name?: string };

/** The recipe collection: find by name (FR-30), and add one (FR-25); managers add units (FR-42). */
export const Route = createFileRoute("/recipes/")({
  validateSearch: (search: Record<string, unknown>): Search =>
    typeof search.name === "string" && search.name !== "" ? { name: search.name } : {},
  loaderDeps: ({ search }) => search,
  loader: async ({ context, deps }) => ({
    session: context.session,
    recipes: await findRecipes({ data: { name: deps.name ?? "" } }),
    units: await getUnits(),
  }),
  component: Recipes,
});

function Recipes() {
  const data = Route.useLoaderData();
  const session = useSession(data.session);
  const recipes: ReadonlyArray<RecipeSummary> = useMemo(
    () => decode(RecipesView, data.recipes),
    [data.recipes],
  );
  const units: ReadonlyArray<Unit> = useMemo(() => decode(UnitsView, data.units), [data.units]);
  const search = Route.useSearch();
  const navigate = useNavigate();
  const [query, setQuery] = useState(search.name ?? "");
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const add = async (draft: RecipeDraft) => {
    setBusy(true);
    try {
      const outcome = await addRecipe({ data: encode(AddRecipeInput, { draft }) });
      if (!outcome.ok) return setError(outcome.message);
      const recipe = decode(Recipe, outcome.value);
      await navigate({ to: "/recipes/$recipeId", params: { recipeId: String(recipe.id) } });
    } catch {
      setError(unsaved);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-svh">
      <Header member={session.member!} />
      <main className="mx-auto grid max-w-3xl gap-4 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-lg font-semibold">Recipes</h1>
          <form
            role="search"
            className="ml-auto flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void navigate({ to: "/recipes", search: query.trim() ? { name: query.trim() } : {} });
            }}
          >
            <Input
              aria-label="Find recipes by name"
              placeholder="Find by name"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <Button type="submit" variant="outline">
              Find
            </Button>
          </form>
          {!adding && <Button onClick={() => setAdding(true)}>New recipe</Button>}
        </div>
        {error && (
          <p role="alert" className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">
            {error}
          </p>
        )}
        {adding && (
          <section className="rounded-lg border p-3">
            <RecipeEditor
              units={units}
              busy={busy}
              onSave={add}
              onCancel={() => setAdding(false)}
            />
          </section>
        )}
        {recipes.length === 0 && (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            {search.name
              ? `No recipe is called anything like "${search.name}".`
              : "No recipes yet. Add the first one."}
          </p>
        )}
        <ul className="grid gap-2">
          {recipes.map((recipe) => (
            <li key={recipe.id}>
              <Link
                to="/recipes/$recipeId"
                params={{ recipeId: String(recipe.id) }}
                className="flex flex-wrap items-center gap-3 rounded-lg border p-3 hover:bg-muted"
              >
                <span className="font-medium">{recipe.name}</span>
                {!recipe.filledIn && (
                  <span className="rounded bg-muted px-1.5 text-xs">Not filled in</span>
                )}
                <span
                  className="ml-auto text-sm"
                  aria-label={`${recipe.up} thumbs up, ${recipe.down} thumbs down`}
                >
                  👍 {recipe.up} · 👎 {recipe.down}
                </span>
                <span className="w-full text-xs text-muted-foreground">
                  Added by {nameOf(session.members, recipe.addedBy)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
        {session.member!.role === "manager" && <ManageUnits units={units} />}
      </main>
    </div>
  );
}

/** The units ingredients are measured in; managers add more (FR-42). */
function ManageUnits({ units }: { units: ReadonlyArray<Unit> }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  return (
    <details className="rounded-lg border p-3">
      <summary className="cursor-pointer font-semibold">Units</summary>
      <div className="mt-2 grid gap-2">
        <p className="text-sm" aria-label="Units">
          {units.map((unit) => unit.name).join(", ")}
        </p>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <form
          className="flex items-center gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const message = await attempt(() => addUnit({ data: { name } }));
            setError(message);
            if (!message) {
              setName("");
              await router.invalidate();
            }
            setBusy(false);
          }}
        >
          <Input
            aria-label="New unit"
            placeholder="New unit"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button size="sm" variant="outline" type="submit" disabled={busy || !name.trim()}>
            Add
          </Button>
        </form>
      </div>
    </details>
  );
}
