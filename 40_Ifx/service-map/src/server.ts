import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import type { ServiceMap } from "./model";

const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
};

export interface ServerOptions {
  readonly port: number;
  readonly host: string;
  /** The built UI: a folder with `index.html`. */
  readonly uiDir: string;
  /** Returns the map, re-analyzing when `refresh` is true. */
  readonly getMap: (refresh: boolean) => ServiceMap;
}

/**
 * Serves `GET /api/map` (add `?refresh=1` to re-analyze) and the UI, with `index.html` for any
 * other path.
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
      if (url.pathname === "/api/map") {
        try {
          const body = JSON.stringify(options.getMap(url.searchParams.has("refresh")));
          response.writeHead(200, {
            "content-type": contentTypes[".json"],
            "cache-control": "no-store",
          });
          response.end(body);
        } catch (error) {
          response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
          response.end(error instanceof Error ? error.message : String(error));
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
