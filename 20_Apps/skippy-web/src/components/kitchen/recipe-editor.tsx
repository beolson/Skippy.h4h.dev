import { Button } from "@h4hkit/skippy-ui/components/button";
import { Input } from "@h4hkit/skippy-ui/components/input";
import { Label } from "@h4hkit/skippy-ui/components/label";
import {
  IngredientDraft,
  type PhotoUpload,
  type Recipe,
  RecipeDraft,
  RecipePhotoDraft,
  StepSection,
  type Unit,
} from "@h4hkit/skippy-kitchen-manager-contract";
import { useState } from "react";
import { photoUrl, toPhotoUpload } from "@/lib/kitchen";

type PhotoEntry = { photoId: number } | { upload: PhotoUpload; preview: string };
type SectionEntry = { name: string; steps: string };
/** As typed: the quantity's text, and the unit's id or "" for none. */
type IngredientEntry = { name: string; quantity: string; unitId: string };

const blankIngredient: IngredientEntry = { name: "", quantity: "", unitId: "" };

/**
 * A recipe's name, where to find it (a link, photos such as cookbook pages, or a note), its
 * ingredients, each with a quantity in one of the household's units, and its steps, grouped or not.
 * Only the name is required (FR-25, 26).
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
  const [ingredients, setIngredients] = useState<ReadonlyArray<IngredientEntry>>(
    recipe?.ingredients.map((each) => ({
      name: each.name,
      quantity: each.quantity === undefined ? "" : String(each.quantity),
      unitId: each.unit === undefined ? "" : String(each.unit.id),
    })) ?? [blankIngredient],
  );
  const [sections, setSections] = useState<ReadonlyArray<SectionEntry>>(
    recipe && recipe.sections.length > 0
      ? recipe.sections.map((section) => ({
          name: section.name ?? "",
          steps: section.steps.join("\n"),
        }))
      : [{ name: "", steps: "" }],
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
        ingredients: ingredients
          .filter((each) => each.name.trim())
          .map(
            (each) =>
              new IngredientDraft({
                name: each.name,
                ...(each.quantity.trim() ? { quantity: Number(each.quantity) } : {}),
                ...(each.unitId ? { unitId: Number(each.unitId) } : {}),
              }),
          ),
        sections: sections
          .map(
            (section) =>
              new StepSection({
                ...(section.name.trim() ? { name: section.name } : {}),
                steps: section.steps
                  .split("\n")
                  .map((step) => step.trim())
                  .filter(Boolean),
              }),
          )
          .filter((section) => section.steps.length > 0 || section.name),
      }),
    );
  };

  const setIngredient = (index: number, field: keyof IngredientEntry, value: string) =>
    setIngredients(
      ingredients.map((each, i) => (i === index ? { ...each, [field]: value } : each)),
    );
  const setSection = (index: number, field: keyof SectionEntry, value: string) =>
    setSections(sections.map((each, i) => (i === index ? { ...each, [field]: value } : each)));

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
      <fieldset className="grid gap-2">
        <legend className="text-sm font-medium">Ingredients</legend>
        {ingredients.map((each, index) => (
          <div key={index} className="flex gap-2">
            <Input
              aria-label={`Ingredient ${index + 1}`}
              placeholder="Onions"
              value={each.name}
              onChange={(e) => setIngredient(index, "name", e.target.value)}
            />
            <Input
              aria-label={`Quantity of ingredient ${index + 1}`}
              className="w-24"
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              placeholder="2"
              value={each.quantity}
              onChange={(e) => setIngredient(index, "quantity", e.target.value)}
            />
            <select
              aria-label={`Unit of ingredient ${index + 1}`}
              className="h-8 rounded-md border bg-background px-2 text-sm"
              value={each.unitId}
              onChange={(e) => setIngredient(index, "unitId", e.target.value)}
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
              onClick={() => setIngredients(ingredients.filter((_, i) => i !== index))}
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
          onClick={() => setIngredients([...ingredients, blankIngredient])}
        >
          Add an ingredient
        </Button>
      </fieldset>
      <fieldset className="grid gap-2">
        <legend className="text-sm font-medium">Steps</legend>
        {sections.map((section, index) => (
          <div key={index} className="grid gap-1 rounded-md border p-2">
            {sections.length > 1 && (
              <Input
                aria-label={`Name of part ${index + 1}`}
                placeholder="For the sauce"
                value={section.name}
                onChange={(e) => setSection(index, "name", e.target.value)}
              />
            )}
            <textarea
              aria-label={sections.length > 1 ? `Steps of part ${index + 1}` : "Steps"}
              className="min-h-28 rounded-md border bg-background p-2 text-sm"
              placeholder="One step per line"
              value={section.steps}
              onChange={(e) => setSection(index, "steps", e.target.value)}
            />
            {sections.length > 1 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="justify-self-start"
                onClick={() => setSections(sections.filter((_, i) => i !== index))}
              >
                Remove this part
              </Button>
            )}
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="justify-self-start"
          onClick={() => setSections([...sections, { name: "", steps: "" }])}
        >
          Group the steps into parts
        </Button>
      </fieldset>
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
