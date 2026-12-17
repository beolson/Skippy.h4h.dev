import { Button } from "@h4hkit/skippy-ui/components/button";
import { Input } from "@h4hkit/skippy-ui/components/input";
import { Label } from "@h4hkit/skippy-ui/components/label";
import {
  IngredientDraft,
  type PhotoUpload,
  type Recipe,
  RecipeDraft,
  RecipePhotoDraft,
  RecipeSectionDraft,
  type Unit,
} from "@h4hkit/skippy-kitchen-manager-contract";
import { useState } from "react";
import { photoUrl, toPhotoUpload } from "@/lib/kitchen";

type PhotoEntry = { photoId: number } | { upload: PhotoUpload; preview: string };
/** As typed: the quantity's text, and the unit's id or "" for none. */
type IngredientEntry = { name: string; quantity: string; unitId: string };
/** A part of the recipe, such as "For the sauce": its ingredients, and its steps one per line. */
type SectionEntry = { name: string; ingredients: ReadonlyArray<IngredientEntry>; steps: string };

const blankIngredient: IngredientEntry = { name: "", quantity: "", unitId: "" };
const blankSection: SectionEntry = { name: "", ingredients: [blankIngredient], steps: "" };

/**
 * A recipe's name, where to find it (a link, photos such as cookbook pages, or a note), and its
 * ingredients, each with a quantity in one of the household's units, and steps. Both can be grouped
 * into named parts, such as "For the sauce". Only the name is required (FR-25, 26).
 */
export function RecipeEditor({
  recipe,
  units,
  busy,
  onSave,
  onCancel,
}: {
  recipe?: Recipe;
  units: ReadonlyArray<Unit>;
  busy: boolean;
  onSave: (draft: RecipeDraft) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(recipe?.name ?? "");
  const [url, setUrl] = useState(recipe?.url ?? "");
  const [citation, setCitation] = useState(recipe?.citation ?? "");
  const [photos, setPhotos] = useState<ReadonlyArray<PhotoEntry>>(
    recipe?.photoIds.map((photoId) => ({ photoId })) ?? [],
  );
  const [sections, setSections] = useState<ReadonlyArray<SectionEntry>>(
    recipe && recipe.sections.length > 0
      ? recipe.sections.map((section) => ({
          name: section.name ?? "",
          ingredients: section.ingredients.map((each) => ({
            name: each.name,
            quantity: each.quantity === undefined ? "" : String(each.quantity),
            unitId: each.unit === undefined ? "" : String(each.unit.id),
          })),
          steps: section.steps.join("\n"),
        }))
      : [blankSection],
  );
  const [reading, setReading] = useState(false);

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    onSave(
      new RecipeDraft({
        name,
        ...(url.trim() ? { url } : {}),
        ...(citation.trim() ? { citation } : {}),
        photos: photos.map((photo) =>
          "photoId" in photo
            ? new RecipePhotoDraft({ photoId: photo.photoId })
            : new RecipePhotoDraft({ upload: photo.upload }),
        ),
        sections: sections.map(
          (section) =>
            new RecipeSectionDraft({
              ...(section.name.trim() ? { name: section.name } : {}),
              ingredients: section.ingredients
                .filter((each) => each.name.trim())
                .map(
                  (each) =>
                    new IngredientDraft({
                      name: each.name,
                      ...(each.quantity.trim() ? { quantity: Number(each.quantity) } : {}),
                      ...(each.unitId ? { unitId: Number(each.unitId) } : {}),
                    }),
                ),
              steps: section.steps
                .split("\n")
                .map((step) => step.trim())
                .filter(Boolean),
            }),
        ),
      }),
    );
  };

  const setSection = (index: number, change: Partial<SectionEntry>) =>
    setSections(sections.map((each, i) => (i === index ? { ...each, ...change } : each)));
  const setIngredient = (
    part: number,
    index: number,
    field: keyof IngredientEntry,
    value: string,
  ) =>
    setSection(part, {
      ingredients: sections[part]!.ingredients.map((each, i) =>
        i === index ? { ...each, [field]: value } : each,
      ),
    });

  return (
    <form
      onSubmit={save}
      className="grid gap-4"
      aria-label={recipe ? `Change ${recipe.name}` : "New recipe"}
    >
      <div className="grid gap-1">
        <Label htmlFor="recipe-name">Name</Label>
        <Input id="recipe-name" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <fieldset className="grid gap-2">
        <legend className="text-sm font-medium">Where to find it</legend>
        <div className="grid gap-1">
          <Label htmlFor="recipe-url">Web link</Label>
          <Input
            id="recipe-url"
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://"
          />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="recipe-citation">Note</Label>
          <Input
            id="recipe-citation"
            value={citation}
            onChange={(e) => setCitation(e.target.value)}
            placeholder="Joy of Cooking, p. 212"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {photos.map((photo, index) => (
            <div
              key={"photoId" in photo ? `p${photo.photoId}` : photo.preview}
              className="relative"
            >
              <img
                src={"photoId" in photo ? photoUrl(photo.photoId) : photo.preview}
                alt={`Recipe photo ${index + 1}`}
                className="size-20 rounded object-cover"
              />
              <Button
                type="button"
                size="xs"
                variant="secondary"
                className="absolute top-0 right-0"
                onClick={() => setPhotos(photos.filter((_, i) => i !== index))}
              >
                Remove
              </Button>
            </div>
          ))}
          <Label htmlFor="recipe-photos" className="text-sm">
            Photos of the recipe
          </Label>
          <input
            id="recipe-photos"
            type="file"
            accept="image/*"
            multiple
            onChange={async (e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              setReading(true);
              const added = await Promise.all(
                files.map(async (file) => {
                  const upload = await toPhotoUpload(file);
                  const bytes = new Uint8Array(upload.bytes);
                  return {
                    upload,
                    preview: URL.createObjectURL(new Blob([bytes], { type: upload.contentType })),
                  };
                }),
              );
              setPhotos((current) => [...current, ...added]);
              setReading(false);
            }}
          />
        </div>
      </fieldset>
      {sections.map((section, part) => {
        const grouped = sections.length > 1;
        /** Labels name the part only when there are several. */
        const of = grouped ? ` of part ${part + 1}` : "";
        return (
          <fieldset
            key={part}
            className={grouped ? "grid gap-2 rounded-md border p-2" : "grid gap-2"}
          >
            {grouped && (
              <Input
                aria-label={`Name of part ${part + 1}`}
                placeholder="For the sauce"
                value={section.name}
                onChange={(e) => setSection(part, { name: e.target.value })}
              />
            )}
            <div className="text-sm font-medium">Ingredients</div>
            {section.ingredients.map((each, index) => (
              <div key={index} className="flex gap-2">
                <Input
                  aria-label={`Ingredient ${index + 1}${of}`}
                  placeholder="Onions"
                  value={each.name}
                  onChange={(e) => setIngredient(part, index, "name", e.target.value)}
                />
                <Input
                  aria-label={`Quantity of ingredient ${index + 1}${of}`}
                  className="w-24"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  placeholder="2"
                  value={each.quantity}
                  onChange={(e) => setIngredient(part, index, "quantity", e.target.value)}
                />
                <select
                  aria-label={`Unit of ingredient ${index + 1}${of}`}
                  className="h-8 rounded-md border bg-background px-2 text-sm"
                  value={each.unitId}
                  onChange={(e) => setIngredient(part, index, "unitId", e.target.value)}
                >
                  <option value="">No unit</option>
                  {units.map((unit) => (
                    <option key={unit.id} value={unit.id}>
                      {unit.name}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setSection(part, {
                      ingredients: section.ingredients.filter((_, i) => i !== index),
                    })
                  }
                >
                  Remove
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="justify-self-start"
              aria-label={`Add an ingredient${grouped ? ` to part ${part + 1}` : ""}`}
              onClick={() =>
                setSection(part, { ingredients: [...section.ingredients, blankIngredient] })
              }
            >
              Add an ingredient
            </Button>
            <textarea
              aria-label={`Steps${of}`}
              className="min-h-28 rounded-md border bg-background p-2 text-sm"
              placeholder="Steps, one per line"
              value={section.steps}
              onChange={(e) => setSection(part, { steps: e.target.value })}
            />
            {grouped && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="justify-self-start"
                onClick={() => setSections(sections.filter((_, i) => i !== part))}
              >
                Remove this part
              </Button>
            )}
          </fieldset>
        );
      })}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="justify-self-start"
        onClick={() => setSections([...sections, blankSection])}
      >
        {sections.length > 1 ? "Add a part" : 'Group into parts, such as "For the sauce"'}
      </Button>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy || reading || name.trim() === ""}>
          Save recipe
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
