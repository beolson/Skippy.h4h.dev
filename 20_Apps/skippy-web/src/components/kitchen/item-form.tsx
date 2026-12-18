import { Button } from "@h4hkit/skippy-ui/components/button";
import { Input } from "@h4hkit/skippy-ui/components/input";
import { Label } from "@h4hkit/skippy-ui/components/label";
import {
  type GroceryItem,
  ItemDraft,
  type PhotoUpload,
  type Store,
} from "@h4hkit/skippy-kitchen-manager-contract";
import { useId, useState } from "react";
import { photoUrl, toPhotoUpload } from "@/lib/kitchen";

/**
 * An item's details: a name, and optionally a quantity, a note, a photo and store tags (FR-2).
 * For a new item, or one being changed.
 */
export function ItemForm({
  item,
  stores,
  submitLabel,
  busy,
  onSubmit,
  onCancel,
}: {
  item?: GroceryItem;
  stores: ReadonlyArray<Store>;
  submitLabel: string;
  busy: boolean;
  onSubmit: (draft: ItemDraft) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const id = useId();
  const [name, setName] = useState(item?.name ?? "");
  const [quantity, setQuantity] = useState(item?.quantity ?? "");
  const [note, setNote] = useState(item?.note ?? "");
  const [storeIds, setStoreIds] = useState<ReadonlyArray<number>>(item?.storeIds ?? []);
  const [photoId, setPhotoId] = useState(item?.photoId);
  const [upload, setUpload] = useState<PhotoUpload>();
  const [reading, setReading] = useState(false);
  // Bumped to empty the file input, which keeps its own value.
  const [fileInput, setFileInput] = useState(0);
  const [more, setMore] = useState(item !== undefined);

  const toggle = (storeId: number) =>
    setStoreIds(
      storeIds.includes(storeId)
        ? storeIds.filter((each) => each !== storeId)
        : [...storeIds, storeId],
    );

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const done = await onSubmit(
      new ItemDraft({
        name,
        ...(quantity.trim() ? { quantity } : {}),
        ...(note.trim() ? { note } : {}),
        storeIds,
        ...(upload ? { upload } : photoId === undefined ? {} : { photoId }),
      }),
    );
    // Saved: empty the form for the next item, store ticks included, but keep anything changed
    // while it was saving.
    if (done && !item) {
      const sent = { name, quantity, note, upload, storeIds };
      setName((now) => (now === sent.name ? "" : now));
      setQuantity((now) => (now === sent.quantity ? "" : now));
      setNote((now) => (now === sent.note ? "" : now));
      setUpload((now) => (now === sent.upload ? undefined : now));
      setStoreIds((now) => (now === sent.storeIds ? [] : now));
      if (sent.upload) setFileInput((n) => n + 1);
      setPhotoId(undefined);
    }
  };

  return (
    <form
      onSubmit={submit}
      className="grid gap-2"
      aria-label={item ? `Change ${item.name}` : "Add an item"}
    >
      <div className="flex flex-wrap items-end gap-2">
        <div className="grid min-w-40 flex-1 gap-1">
          <Label htmlFor={`${id}-name`}>Item</Label>
          <Input
            id={`${id}-name`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Milk"
          />
        </div>
        <div className="grid w-28 gap-1">
          <Label htmlFor={`${id}-quantity`}>Quantity</Label>
          <Input
            id={`${id}-quantity`}
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            placeholder="2 litres"
          />
        </div>
        <Button type="submit" disabled={busy || reading || name.trim() === ""}>
          {submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
      {!more ? (
        <Button
          type="button"
          variant="link"
          size="sm"
          className="justify-self-start px-0"
          onClick={() => setMore(true)}
        >
          Add a note, photo or store
        </Button>
      ) : (
        <div className="grid gap-2">
          <div className="grid gap-1">
            <Label htmlFor={`${id}-note`}>Note</Label>
            <Input
              id={`${id}-note`}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="The blue carton"
            />
          </div>
          {stores.length > 0 && (
            <fieldset className="flex flex-wrap items-center gap-3 text-sm">
              <legend className="mb-1 text-sm font-medium">Stores</legend>
              {stores.map((store) => (
                <label key={store.id} className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={storeIds.includes(store.id)}
                    onChange={() => toggle(store.id)}
                  />
                  {store.name}
                </label>
              ))}
            </fieldset>
          )}
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Label htmlFor={`${id}-photo`}>Photo</Label>
            {photoId !== undefined && !upload && (
              <>
                <img src={photoUrl(photoId)} alt="" className="size-12 rounded object-cover" />
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => setPhotoId(undefined)}
                >
                  Remove photo
                </Button>
              </>
            )}
            <input
              key={fileInput}
              id={`${id}-photo`}
              type="file"
              accept="image/*"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return setUpload(undefined);
                setReading(true);
                setUpload(await toPhotoUpload(file));
                setReading(false);
              }}
            />
          </div>
        </div>
      )}
    </form>
  );
}
