import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { attempt } from "@/lib/todos";
import type { Outcome } from "@/lib/wire";

/**
 * Makes changes through server functions. The page then reloads what it shows, whether the change
 * was saved or not: a change shows only once it is saved (FR-7), and one refused because someone
 * else changed the todo first shows the todo as it is now, with the message (FR-8).
 */
export const useChange = () => {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const change = async (run: () => Promise<Outcome<unknown>>) => {
    setBusy(true);
    const { message } = await attempt(run);
    setError(message);
    await router.invalidate();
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
