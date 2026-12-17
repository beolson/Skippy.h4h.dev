import type { Member } from "@h4hkit/skippy-account-manager-contract";
import { PhotoUpload } from "@h4hkit/skippy-kitchen-manager-contract";
import { DateTime } from "effect";
import type { Outcome } from "@/lib/wire";
import { dayKey, parseDay } from "@/lib/time";

/** Today, as the household's `YYYY-MM-DD`: the browser's own day. */
export const today = () => dayKey(new Date());

/** "Tue", for a `YYYY-MM-DD`. */
export const weekday = (day: string) =>
  parseDay(day).toLocaleDateString(undefined, { weekday: "short" });

/** "Tue 3 Dec", for a `YYYY-MM-DD`. */
export const dayLabel = (day: string) =>
  parseDay(day).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });

/** A moment, in the browser's zone: "3 Dec, 10:02". */
export const momentLabel = (at: DateTime.Utc) =>
  new Date(DateTime.toEpochMillis(at)).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

/** A member's name by id; removed members keep theirs (FR-40). */
export const nameOf = (members: ReadonlyArray<Member>, id: number | undefined) =>
  id === undefined ? "someone" : (members.find((each) => each.id === id)?.displayName ?? "someone");

/** The longest side a photo is kept at: enough to read a label or a cookbook page. */
const maxSide = 1600;

/**
 * A photo from a file input, made smaller and a JPEG, so it uploads quickly from a phone. A file
 * the browser can't draw, such as HEIC on some browsers, is sent as it is.
 */
export const toPhotoUpload = async (file: File): Promise<PhotoUpload> => {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85),
    );
    if (blob)
      return new PhotoUpload({
        contentType: "image/jpeg",
        bytes: new Uint8Array(await blob.arrayBuffer()),
      });
  } catch {
    // Sent as it is, below.
  }
  return new PhotoUpload({
    contentType: file.type || "application/octet-stream",
    bytes: new Uint8Array(await file.arrayBuffer()),
  });
};

export const photoUrl = (photoId: number) => `/photos/${photoId}`;

/** What the member is told when a change couldn't be saved at all, such as with no connection. */
export const unsaved = "That wasn't saved. Check your connection and try again.";

/**
 * Makes a change through a server function. Its message, if it was refused or couldn't be saved;
 * nothing when it was done (FR-20: the page shows a change only once it is saved).
 */
export const attempt = async (
  change: () => Promise<Outcome<unknown>>,
): Promise<string | undefined> => {
  try {
    const outcome = await change();
    return outcome.ok ? undefined : outcome.message;
  } catch {
    return unsaved;
  }
};
