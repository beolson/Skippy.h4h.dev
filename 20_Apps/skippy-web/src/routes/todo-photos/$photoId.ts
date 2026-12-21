import { TodoManagerTodos } from "@h4hkit/skippy-todo-manager-contract";
import { createFileRoute } from "@tanstack/react-router";
import { Effect, Option } from "effect";
import { resolveViewer } from "@/server/middleware";
import { run } from "@/server/runtime";

/**
 * A todo's or a suggestion's photo, for signed-in members only. A photo never changes once
 * stored, so the browser may keep it.
 */
export const Route = createFileRoute("/todo-photos/$photoId")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const viewer = await resolveViewer();
        if (!viewer.member) return new Response("Sign in to see photos.", { status: 401 });
        const id = Number(params.photoId);
        if (!Number.isSafeInteger(id) || id <= 0) return new Response("Not found", { status: 404 });
        const photo = await run(
          TodoManagerTodos.use((m) => m.photo(viewer.member!.id, id)).pipe(
            Effect.map(Option.getOrUndefined),
          ),
        );
        if (!photo) return new Response("Not found", { status: 404 });
        return new Response(new Uint8Array(photo.bytes), {
          headers: {
            "Content-Type": photo.contentType,
            "Cache-Control": "private, max-age=31536000, immutable",
          },
        });
      },
    },
  },
});
