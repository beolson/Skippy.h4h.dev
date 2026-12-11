import { Outlet, createFileRoute } from "@tanstack/react-router";
import prototypesCss from "@/prototypes/index.css?url";

export const Route = createFileRoute("/prototypes")({
  head: () => ({
    meta: [{ title: "Skippy prototypes" }],
    links: [{ rel: "stylesheet", href: prototypesCss }],
  }),
  component: Outlet,
});
