import { Link, createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return (
    <main className="flex min-h-svh flex-col items-start gap-4 p-6">
      <h1 className="text-2xl font-medium">Skippy</h1>
      <p className="text-muted-foreground">Nothing here yet.</p>
      <Link to="/prototypes" className="underline">
        Layout prototypes
      </Link>
    </main>
  );
}
