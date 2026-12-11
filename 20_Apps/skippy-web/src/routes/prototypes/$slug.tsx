import { useCallback } from "react";
import { Link, createFileRoute, notFound, useNavigate } from "@tanstack/react-router";
import { Fit } from "@/prototypes/kit";
import { NewsProvider, type Page, pages } from "@/prototypes/news";
import { prototypes } from "@/prototypes/registry";

interface Search {
  /** Force one layout. Left out, the screen width decides. */
  view?: "wall" | "phone";
  /** Which page of an interactive prototype is open. In the URL so the back button works. */
  page?: Page;
  /** Hide the prototype switcher, for trying a design on the real panel. */
  bare?: boolean;
}

export const Route = createFileRoute("/prototypes/$slug")({
  validateSearch: (search: Record<string, unknown>): Search => ({
    ...(search.view === "wall" || search.view === "phone" ? { view: search.view } : {}),
    ...(pages.includes(search.page as Page) ? { page: search.page as Page } : {}),
    ...(search.bare === true ? { bare: true } : {}),
  }),
  beforeLoad: ({ params }) => {
    if (!prototypes.some((p) => p.slug === params.slug)) throw notFound();
  },
  component: Viewer,
});

function Viewer() {
  const { slug } = Route.useParams();
  const { view, bare, page } = Route.useSearch();
  const navigate = useNavigate();
  const onPage = useCallback(
    (to: Page) =>
      void navigate({
        to: "/prototypes/$slug",
        params: { slug },
        search: (prev) => ({ ...prev, page: to }),
      }),
    [navigate, slug],
  );
  const index = prototypes.findIndex((p) => p.slug === slug);
  const current = prototypes[index]!;
  const prev = prototypes[(index + prototypes.length - 1) % prototypes.length]!;
  const next = prototypes[(index + 1) % prototypes.length]!;
  const { Wall, Phone } = current;

  return (
    <div className="view" data-view={view ?? "auto"}>
      <NewsProvider key={slug} page={page} onPage={onPage}>
        <div className="view-screen view-wall">
          <Fit as="wall">
            <Wall />
          </Fit>
        </div>
        <div className="view-screen view-phone">
          <Fit as="phone">
            <Phone />
          </Fit>
        </div>
      </NewsProvider>
      {bare ? null : (
        <nav className="view-bar" aria-label="Prototypes">
          <Link to="/prototypes">All</Link>
          <span className="view-pager">
            <Link
              to="/prototypes/$slug"
              params={{ slug: prev.slug }}
              search={{ view }}
              aria-label={`Previous: ${prev.name}`}
            >
              ←
            </Link>
            <span>{current.name}</span>
            <Link
              to="/prototypes/$slug"
              params={{ slug: next.slug }}
              search={{ view }}
              aria-label={`Next: ${next.name}`}
            >
              →
            </Link>
          </span>
          <span className="view-modes">
            <Link to="/prototypes/$slug" params={{ slug }} search={{ view: "wall", page }}>
              Wall
            </Link>
            <Link to="/prototypes/$slug" params={{ slug }} search={{ view: "phone", page }}>
              Phone
            </Link>
          </span>
        </nav>
      )}
    </div>
  );
}
