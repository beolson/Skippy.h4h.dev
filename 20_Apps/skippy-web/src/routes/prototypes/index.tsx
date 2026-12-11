import { Link, createFileRoute } from "@tanstack/react-router";
import { Fit } from "@/prototypes/kit";
import { NewsProvider } from "@/prototypes/news";
import { prototypes, roundThree, roundTwo } from "@/prototypes/registry";

export const Route = createFileRoute("/prototypes/")({ component: Gallery });

function Gallery() {
  return (
    <main className="gal">
      <header className="gal-head">
        <h1>Ways to lay out Skippy</h1>
        <p>
          The top fifteen click through, and the first ten of those are new. Open one and use the
          buttons on the left, or tap any headline, day, dinner or name. The plans, meals and lists
          are made up.
        </p>
      </header>
      <ol className="gal-list">
        {prototypes.map(({ slug, name, idea, strength, tradeoff, Wall, Phone }, i) => (
          <li key={slug} className="gal-item">
            {i === 0 ? <h2 className="gal-round">New: ten original concepts</h2> : null}
            {i === roundThree.length ? <h2 className="gal-round">The newspaper five</h2> : null}
            {i === roundThree.length + roundTwo.length ? (
              <h2 className="gal-round">The first ten</h2>
            ) : null}
            <div className="gal-text">
              <h2>{name}</h2>
              <p>{idea}</p>
              <dl>
                <dt>Best at</dt>
                <dd>{strength}</dd>
                <dt>Trade-off</dt>
                <dd>{tradeoff}</dd>
              </dl>
            </div>
            <div className="gal-shots">
              <Link
                to="/prototypes/$slug"
                params={{ slug }}
                search={{ view: "wall" }}
                className="gal-wall"
                aria-label={`Open ${name} on the wall screen`}
              >
                <div inert>
                  <Fit as="wall">
                    <NewsProvider>
                      <Wall />
                    </NewsProvider>
                  </Fit>
                </div>
              </Link>
              <Link
                to="/prototypes/$slug"
                params={{ slug }}
                search={{ view: "phone" }}
                className="gal-phone"
                aria-label={`Open ${name} on a phone`}
              >
                <div inert>
                  <Fit as="phone">
                    <NewsProvider>
                      <Phone />
                    </NewsProvider>
                  </Fit>
                </div>
              </Link>
            </div>
          </li>
        ))}
      </ol>
    </main>
  );
}
