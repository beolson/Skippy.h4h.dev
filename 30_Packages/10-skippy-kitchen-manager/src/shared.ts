/**
 * What the kitchen manager's services share: who the actor is, checking drafts, and mapping the
 * access's records to this contract's types. Private to the package.
 */
import {
  type ItemRecord,
  type ItemVersionRecord,
  PhotoUploadRecord,
} from "@h4hkit/skippy-kitchen-access-contract";
import {
  type ChangeKind,
  FieldChange,
  GroceryItem,
  ItemChange,
  type PhotoUpload,
} from "@h4hkit/skippy-kitchen-manager-contract";
import type { MemberRecord, UserAccessMembers } from "@h4hkit/skippy-user-access-contract";
import { Effect, Option } from "effect";

/** The actor, if they are an active member. */
export const actorOf = (members: UserAccessMembers["Service"], actorId: number) =>
  members
    .get(actorId)
    .pipe(
      Effect.orDie,
      Effect.map(Option.filter((member: MemberRecord) => member.status === "active")),
    );

/** Whether the actor is an active household manager. */
export const isManager = (actor: Option.Option<MemberRecord>) =>
  Option.isSome(actor) && actor.value.role === "manager";

/** Whether the actor may change something `ownerId` added: their own, or any for a manager. */
export const mayChange = (actor: Option.Option<MemberRecord>, ownerId: number | undefined) =>
  Option.isSome(actor) && (actor.value.role === "manager" || actor.value.id === ownerId);

export const tidy = (text: string | undefined): string | undefined => {
  const result = text?.trim().replace(/\s+/g, " ");
  return result ? result : undefined;
};

/** The largest photo taken, in bytes. */
export const maxPhotoBytes = 10 * 1024 * 1024;

/** Why a photo can't be kept, if it can't. */
export const photoProblem = (upload: PhotoUpload | undefined): string | undefined =>
  upload === undefined
    ? undefined
    : !upload.contentType.startsWith("image/")
      ? "A photo must be an image."
      : upload.bytes.length > maxPhotoBytes
        ? "A photo can be at most 10 MB."
        : upload.bytes.length === 0
          ? "The photo is empty."
          : undefined;

export const toUpload = (upload: PhotoUpload | undefined) =>
  upload === undefined
    ? undefined
    : new PhotoUploadRecord({ contentType: upload.contentType, bytes: upload.bytes });

export const toItem = (record: ItemRecord) =>
  new GroceryItem({
    id: record.id,
    version: record.version,
    name: record.name,
    ...(record.quantity === undefined ? {} : { quantity: record.quantity }),
    ...(record.note === undefined ? {} : { note: record.note }),
    ...(record.photoId === undefined ? {} : { photoId: record.photoId }),
    state: record.state,
    storeIds: record.storeIds,
    ...(record.checkedAt === undefined ? {} : { checkedAt: record.checkedAt }),
    ...(record.notFoundAt === undefined ? {} : { notFoundAt: record.notFoundAt }),
    ...(record.notFoundStoreId === undefined ? {} : { notFoundStoreId: record.notFoundStoreId }),
    ...(record.wrongReason === undefined ? {} : { wrongReason: record.wrongReason }),
    addedAt: record.createdAt,
    ...(record.createdBy === undefined ? {} : { addedBy: record.createdBy }),
  });

const storesOf = (version: ItemVersionRecord) =>
  version.stores.map((store) => store.name).join(", ");

/** The fields an edit changed, from one version to the next. */
const fieldChanges = (before: ItemVersionRecord, after: ItemVersionRecord) => {
  const changes: Array<FieldChange> = [];
  const compare = (
    field: FieldChange["field"],
    was: string | undefined,
    now: string | undefined,
  ) => {
    if (was === now) return;
    changes.push(
      new FieldChange({
        field,
        ...(was === undefined || was === "" ? {} : { before: was }),
        ...(now === undefined || now === "" ? {} : { after: now }),
      }),
    );
  };
  compare("name", before.name, after.name);
  compare("quantity", before.quantity, after.quantity);
  compare("note", before.note, after.note);
  compare("photo", before.photoId?.toString(), after.photoId?.toString());
  compare("stores", storesOf(before), storesOf(after));
  return changes;
};

/** What a version did, compared with the one before it (FR-41). */
const kindOf = (before: ItemVersionRecord | undefined, after: ItemVersionRecord): ChangeKind => {
  if (!before) return "added";
  if (after.deleted && !before.deleted) return "removed";
  if (before.state === "to_get" && after.state === "in_cart") return "checked-off";
  if (before.state === "in_cart" && after.state === "bought") return "confirmed";
  if (before.state === "in_cart" && after.state === "to_get") {
    return after.wrongReason !== undefined ? "wrong" : "unchecked";
  }
  if (after.notFoundAt !== undefined && before.notFoundAt === undefined) return "not-found";
  if (after.notFoundAt === undefined && before.notFoundAt !== undefined) return "found";
  return "edited";
};

/** An item's versions, oldest first, as its changes, newest first. */
export const toChanges = (versions: ReadonlyArray<ItemVersionRecord>) =>
  versions
    .map((version, index) => {
      const before = versions[index - 1];
      const kind = kindOf(before, version);
      const detail =
        kind === "not-found"
          ? version.notFoundStore
          : kind === "wrong"
            ? version.wrongReason
            : undefined;
      return new ItemChange({
        version: version.version,
        kind,
        fields: kind === "edited" && before ? fieldChanges(before, version) : [],
        ...(detail === undefined ? {} : { detail }),
        at: version.updatedAt,
        ...(version.updatedBy === undefined ? {} : { by: version.updatedBy }),
      });
    })
    .reverse();

/** A recipe's quantity in words, such as "1.5 cup"; none when it has neither. */
export const quantityWords = (quantity: number | undefined, unit: string | undefined) =>
  [quantity === undefined ? undefined : String(quantity), unit].filter(Boolean).join(" ") ||
  undefined;
