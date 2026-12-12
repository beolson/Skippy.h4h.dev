import { createFileRoute } from "@tanstack/react-router";

/**
 * Liveness for Aspire's health check. It touches nothing, so probing it never writes to the
 * database or calls a manager.
 */
export const Route = createFileRoute("/health")({
  server: {
    handlers: {
      GET: () =>
        new Response("ok", {
          headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" },
        }),
    },
  },
});
