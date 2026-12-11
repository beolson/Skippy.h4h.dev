import { Button } from "@h4hkit/skippy-ui/components/button";
import { Input } from "@h4hkit/skippy-ui/components/input";
import { Label } from "@h4hkit/skippy-ui/components/label";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { getHome, getRecent, welcomeLater } from "@/server/welcomes";

export const Route = createFileRoute("/")({
  loader: () => getHome(),
  component: Home,
});

function Home() {
  const loaded = Route.useLoaderData();
  const [recent, setRecent] = useState(loaded.recent);
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  // The form works only once React has hydrated the page.
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);

  // While a slow welcome is being delivered in the background, refresh the list until it is.
  const pending = recent.some((w) => w.status === "pending");
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => void getRecent().then(setRecent), 1000);
    return () => clearInterval(timer);
  }, [pending]);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    const result = await welcomeLater({ data: { name } });
    setError(result.ok ? undefined : result.error);
    if (result.ok) setName("");
    setRecent(await getRecent());
  }

  return (
    <main className="flex min-h-svh flex-col items-start gap-6 p-6">
      <h1 className="text-2xl font-medium">{loaded.welcome.message}</h1>

      <form onSubmit={(event) => void onSubmit(event)} className="flex items-center gap-2">
        <Label htmlFor="name">Name</Label>
        <Input id="name" value={name} onChange={(event) => setName(event.target.value)} />
        <Button type="submit" disabled={!hydrated}>
          Welcome slowly
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}

      <section aria-labelledby="recent" className="flex flex-col gap-2">
        <h2 id="recent" className="text-lg font-medium">
          Recent welcomes
        </h2>
        <ul className="flex flex-col gap-1 text-sm">
          {recent.map((w) => (
            <li key={w.id} data-status={w.status}>
              {w.message} <span className="text-muted-foreground">({w.status})</span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
