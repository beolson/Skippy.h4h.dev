import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { attempt } from "@/lib/todos";
import type { Outcome } from "@/lib/wire";

/**
 * Makes changes through server functions. The page then reloads what it shows, whether the change
 * was saved or not: a change shows only once it is saved (FR-7), and one refused because someone
 * else changed the todo first shows the todo as it is now, with the message (FR-8). When the
 * server couldn't be reached at all, the page stays as it was, with the message: reloading would
 * fail too, and replace the page with an error.
 */
export const useChange = () => {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const change = async (
    run: () => Promise<Outcome<unknown>>,
    options?: {
      /** Someone else changed it first: close what shows the old version, such as an editor. */
      onStale?: () => void;
    },
  ) => {
    setBusy(true);
    const { message, tag, reached } = await attempt(run);
    setError(message);
    if (reached) await router.invalidate();
    if (tag === "TodoChanged") options?.onStale?.();
    setBusy(false);
    return message === undefined;
  };
  return { busy, error, setError, change };
};

/** The message a refused change left, for the page to show. */
export function ErrorAlert({ error }: { error: string | undefined }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">
      {error}
    </p>
  );
}
