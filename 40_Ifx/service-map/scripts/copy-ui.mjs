// Copies the built UI into this package's dist, so the published CLI serves it.
import { cpSync, existsSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

const from = fileURLToPath(new URL("../../service-map-ui/dist", import.meta.url));
const to = fileURLToPath(new URL("../dist/ui", import.meta.url));
if (!existsSync(from)) throw new Error(`The UI is not built: ${from}`);
rmSync(to, { recursive: true, force: true });
cpSync(from, to, { recursive: true });
