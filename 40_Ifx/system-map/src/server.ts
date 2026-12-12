import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import type { Designs } from "./design/designs";
import type { SystemMap } from "./model";
import { BadRequest, type Versions } from "./versions";

const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
  // libavoid's router: browsers compile WebAssembly as it streams in only with this type.
  ".wasm": "application/wasm",
};

export interface ServerOptions {
  readonly port: number;
  readonly host: string;
  /** The built UI: a folder with `index.html`. */
  readonly uiDir: string;
  /** Returns the map, re-analyzing when `refresh` is true. */
  readonly getMap: (refresh: boolean) => SystemMap;
  /** Comparing with earlier commits; absent outside a git repository. */
  readonly versions?: Versions | undefined;
  /** The design proposals. */
  readonly designs: Designs;
}

type Response = import("node:http").ServerResponse;

const send = (response: Response, status: number, type: string, body: string) => {
  response.writeHead(status, { "content-type": type, "cache-control": "no-store" });
  response.end(body);
};

/** Answers with what `make` returns: JSON or text, a 400 for a bad request, a 500 otherwise. */
const answer = (response: Response, make: () => unknown) => {
  try {
    const body = make();
    if (typeof body === "string") send(response, 200, "text/plain; charset=utf-8", body);
    else send(response, 200, contentTypes[".json"] ?? "application/json", JSON.stringify(body));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    send(response, error instanceof BadRequest ? 400 : 500, "text/plain; charset=utf-8", message);
  }
};

/**
 * Serves the UI, with `index.html` for any other path, and:
 *
 * - `GET /api/map`, the map (add `?refresh=1` to re-analyze);
 * - `GET /api/commits`, the commits to compare with (404 outside a git repository);
 * - `GET /api/compare?base=<sha>`, what changed since that commit;
 * - `GET /api/diff?base=<sha>&file=<path>`, a unified diff of a file that changed;
 * - `GET /api/designs`, the design proposals;
 * - `GET /api/design?file=<path>`, what a design would change;
 * - `GET /api/design-diff?file=<path>&type=<id>`, a unified diff of a type a design changes.
 */
export const startServer = (options: ServerOptions): Promise<Server> =>
  new Promise((resolve, reject) => {
    const root = normalize(options.uiDir + sep);
    const server = createServer((request, response) => {
      const url = new URL(request.url ?? "/", "http://localhost");
      if (request.method !== "GET" && request.method !== "HEAD") {
        response.writeHead(405).end();
        return;
      }
      const query = (name: string) => url.searchParams.get(name) ?? "";
      const versions = options.versions;
      switch (url.pathname) {
        case "/api/designs":
          answer(response, () => options.designs.list());
          return;
        case "/api/design":
          answer(response, () => options.designs.compare(query("file")));
          return;
        case "/api/design-diff":
          answer(response, () => options.designs.typeDiff(query("file"), query("type")));
          return;
        case "/api/map":
          answer(response, () => options.getMap(url.searchParams.has("refresh")));
          return;
        case "/api/commits":
        case "/api/compare":
        case "/api/diff":
          if (!versions) {
            send(response, 404, "text/plain; charset=utf-8", "Not a git repository.");
            return;
          }
          if (url.pathname === "/api/commits") answer(response, () => versions.commits());
          if (url.pathname === "/api/compare")
            answer(response, () => versions.compare(query("base")));
          if (url.pathname === "/api/diff") {
            answer(response, () => versions.diff(query("base"), query("file")));
          }
          return;
      }
      let file = normalize(join(root, decodeURIComponent(url.pathname)));
      if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) {
        file = join(root, "index.html");
      }
      if (!existsSync(file)) {
        response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
        response.end("The UI is not built. Run the package's build script.");
        return;
      }
      response.writeHead(200, {
        "content-type": contentTypes[extname(file)] ?? "application/octet-stream",
      });
      response.end(readFileSync(file));
    });
    server.once("error", reject);
    server.listen(options.port, options.host, () => resolve(server));
  });
