import { Button } from "@h4hkit/skippy-ui/components/button";
import { Input } from "@h4hkit/skippy-ui/components/input";
import {
  Recipe,
  type RecipeDraft,
  ReviewDraft,
  type Thumb,
} from "@h4hkit/skippy-kitchen-manager-contract";
import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Header } from "@/components/header";
import { RecipeEditor } from "@/components/kitchen/recipe-editor";
import { attempt, dayLabel, momentLabel, nameOf, photoUrl, today } from "@/lib/kitchen";
import { useSession } from "@/lib/session";
import { decode, encode, type Outcome } from "@/lib/wire";
import {
  getRecipe,
  getUnits,
  removeRecipe,
  removeReview,
  ReviewInput,
  reviewRecipe,
  UpdateRecipeInput,
  updateRecipe,
  UnitsView,
} from "@/server/kitchen";

/** One recipe: where to find it, ingredients, steps and reviews (FR-25–31). */
export const Route = createFileRoute("/recipes/$recipeId")({
  loader: async ({ context, params }) => ({
    session: context.session,
    recipe: await getRecipe({ data: { id: Number(params.recipeId) || 0, today: today() } }),
    units: await getUnits(),
  }),
  component: RecipePage,
});

function RecipePage() {
  const data = Route.useLoaderData();
  const session = useSession(data.session);
  const me = session.member!;
  const router = useRouter();
  const navigate = useNavigate();
  const loaded = data.recipe as Outcome<unknown>;
  const recipe = useMemo(() => (loaded.ok ? decode(Recipe, loaded.value) : undefined), [loaded]);
  const units = useMemo(() => decode(UnitsView, data.units), [data.units]);
  const [editing, setEditing] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const mine = recipe?.reviews.find((review) => review.memberId === me.id);
  const [comment, setComment] = useState(mine?.comment ?? "");

  if (!recipe) {
    return (
      <div className="min-h-svh">
        <Header member={me} />
        <main className="mx-auto grid max-w-3xl gap-4 p-4">
          <p>{loaded.ok ? "" : loaded.message}</p>
          <Link to="/recipes" className="underline">
            All recipes
          </Link>
        </main>
      </div>
    );
  }

  const mayChange = me.role === "manager" || recipe.addedBy === me.id;
  const change = async (run: () => Promise<Outcome<unknown>>) => {
    setBusy(true);
    const message = await attempt(run);
    setError(message);
    if (!message) await router.invalidate();
    setBusy(false);
    return !message;
  };

  const save = async (draft: RecipeDraft) => {
    if (
      await change(() =>
        updateRecipe({ data: encode(UpdateRecipeInput, { id: recipe.id, draft }) }),
      )
    )
      setEditing(false);
  };
  const review = (thumb: Thumb) =>
    change(() =>
      reviewRecipe({
        data: encode(ReviewInput, {
          id: recipe.id,
          review: new ReviewDraft({ thumb, ...(comment.trim() ? { comment } : {}) }),
        }),
      }),
    );
  const remove = async () => {
    setBusy(true);
    const message = await attempt(() => removeRecipe({ data: { id: recipe.id } }));
    setBusy(false);
    if (message) return setError(message);
    await navigate({ to: "/recipes" });
  };

  return (
    <div className="min-h-svh">
      <Header member={me} />
      <main className="mx-auto grid max-w-3xl gap-4 p-4">
        <Link to="/recipes" className="text-sm underline">
          All recipes
        </Link>
        {error && (
          <p role="alert" className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">
            {error}
          </p>
        )}
        {editing ? (
          <section className="rounded-lg border p-3">
            <RecipeEditor
              recipe={recipe}
              units={units}
              busy={busy}
              onSave={save}
              onCancel={() => setEditing(false)}
            />
          </section>
        ) : (
          <article className="grid gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold">{recipe.name}</h1>
              <span
                className="text-sm"
                aria-label={`${recipe.up} thumbs up, ${recipe.down} thumbs down`}
              >
                👍 {recipe.up} · 👎 {recipe.down}
              </span>
              {mayChange && (
                <span className="ml-auto flex gap-2">
                  <Button variant="outline" onClick={() => setEditing(true)}>
                    Edit
                  </Button>
                  <Button variant="destructive" onClick={() => setConfirmRemove(true)}>
                    Remove
                  </Button>
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Added by {nameOf(session.members, recipe.addedBy)} on {momentLabel(recipe.addedAt)}
            </p>
            {confirmRemove && (
              <section
                role="alertdialog"
                aria-label="Remove this recipe?"
                className="grid gap-2 rounded-lg border border-destructive p-3 text-sm"
              >
                {recipe.upcoming.length > 0 ? (
                  <p>
                    Planned meals use this recipe:{" "}
                    {recipe.upcoming
                      .map((use) => `${use.meal ?? "Dinner"} on ${dayLabel(use.day)}`)
                      .join(", ")}
                    . They'll keep its name, without the recipe.
                  </p>
                ) : (
                  <p>No planned meals use this recipe.</p>
                )}
                <div className="flex gap-2">
                  <Button variant="destructive" size="sm" disabled={busy} onClick={remove}>
                    Remove {recipe.name}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setConfirmRemove(false)}>
                    Keep it
                  </Button>
                </div>
              </section>
            )}
            {(recipe.url || recipe.citation || recipe.photoIds.length > 0) && (
              <section className="grid gap-2">
                <h2 className="font-semibold">Where to find it</h2>
                {recipe.url && (
                  <a
                    href={recipe.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="break-all underline"
                  >
                    {recipe.url}
                  </a>
                )}
                {recipe.citation && <p>{recipe.citation}</p>}
                <div className="flex flex-wrap gap-2">
                  {recipe.photoIds.map((photoId, index) => (
                    <a key={photoId} href={photoUrl(photoId)} target="_blank" rel="noreferrer">
                      <img
                        src={photoUrl(photoId)}
                        alt={`Recipe photo ${index + 1}`}
                        className="h-40 rounded object-cover"
                      />
                    </a>
                  ))}
                </div>
              </section>
            )}
            {recipe.sections.length === 0 && (
              <p className="text-sm text-muted-foreground">
                Not filled in yet: no ingredients or steps.
              </p>
            )}
            {recipe.sections.map((section, index) => (
              <section key={index} className="grid gap-2" aria-label={section.name}>
                {section.name && <h2 className="text-lg font-semibold">{section.name}</h2>}
                {section.ingredients.length > 0 && (
                  <div>
                    <h3 className="font-semibold">Ingredients</h3>
                    <ul className="list-disc pl-5">
                      {section.ingredients.map((each, i) => (
                        <li key={i}>
                          {(each.quantity !== undefined || each.unit) && (
                            <span>
                              {[each.quantity, each.unit?.name]
                                .filter((x) => x !== undefined)
                                .join(" ")}{" "}
                            </span>
                          )}
                          {each.name}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {section.steps.length > 0 && (
                  <div>
                    <h3 className="font-semibold">Steps</h3>
                    <ol className="list-decimal pl-5">
                      {section.steps.map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ol>
                  </div>
                )}
              </section>
            ))}
          </article>
        )}
        <section aria-label="Reviews" className="grid gap-2">
          <h2 className="font-semibold">Reviews</h2>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label="Your comment"
              placeholder="A comment (optional)"
              className="max-w-sm"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
            />
            <Button
              variant={mine?.thumb === "up" ? "default" : "outline"}
              disabled={busy}
              onClick={() => review("up")}
            >
              👍 Thumbs up
            </Button>
            <Button
              variant={mine?.thumb === "down" ? "default" : "outline"}
              disabled={busy}
              onClick={() => review("down")}
            >
              👎 Thumbs down
            </Button>
            {mine && (
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => change(() => removeReview({ data: { id: recipe.id } }))}
              >
                Remove my review
              </Button>
            )}
          </div>
          {recipe.reviews.length === 0 && (
            <p className="text-sm text-muted-foreground">No reviews yet.</p>
          )}
          <ul className="grid gap-1 text-sm">
            {recipe.reviews.map((each) => (
              <li key={each.memberId}>
                {each.thumb === "up" ? "👍" : "👎"}{" "}
                <span className="font-medium">{nameOf(session.members, each.memberId)}</span>
                {each.comment && <>: {each.comment}</>}
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
