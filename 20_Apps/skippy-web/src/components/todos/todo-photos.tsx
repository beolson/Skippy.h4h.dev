/** Where a todo's or a suggestion's photo is served. */
export const photoUrl = (photoId: number) => `/todo-photos/${photoId}`;

/** A todo's photos, small; each opens full size. */
export function TodoPhotos({
  photoIds,
  title,
}: {
  photoIds: ReadonlyArray<number>;
  title: string;
}) {
  if (photoIds.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {photoIds.map((photoId, index) => (
        <a key={photoId} href={photoUrl(photoId)} target="_blank" rel="noreferrer">
          <img
            src={photoUrl(photoId)}
            alt={`Photo ${index + 1} of ${title}`}
            className="size-10 rounded object-cover"
          />
        </a>
      ))}
    </span>
  );
}
