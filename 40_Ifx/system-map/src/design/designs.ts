import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { changesBetween } from "../compare";
import { git } from "../git/repo";
import type { DesignEntry, SystemDiff, SystemMap } from "../model";
import { BadRequest } from "../versions";
import { applyDesign } from "./apply";
import { parseDesign } from "./format";

export const designSuffix = ".design.json";

const slash = (path: string) => path.split(sep).join("/");

/**
 * Compares the code with the design in `path`: what building it would add, change and remove.
 * A design that can't be read is reported as a problem, with nothing changed.
 */
export const designDiff = (root: string, path: string, current: SystemMap): SystemDiff => {
  const file = slash(relative(root, path));
  const modified = statSync(path).mtimeMs;
  const parsed = parseDesign(readFileSync(path, "utf8"));
  if ("error" in parsed) {
    return {
      base: { kind: "design", design: { file, title: file, modified, notes: {} } },
      baseMap: current,
      map: current,
      changes: {},
      files: [],
      problems: [{ level: "error", message: parsed.error, file }],
    };
  }
  const { design } = parsed;
  const applied = applyDesign(current, design, file);
  return {
    base: {
      kind: "design",
      design: {
        file,
        title: design.title,
        ...(design.summary === undefined ? {} : { summary: design.summary }),
        modified,
        notes: applied.notes,
      },
    },
    baseMap: current,
    map: applied.map,
    changes: changesBetween(current, applied.map),
    files: [],
    problems: applied.problems,
  };
};

/** The unified diff of a type's source, from the code to what a design proposes. */
const sourceDiff = (before: string, after: string, line: number) => {
  const folder = mkdtempSync(join(tmpdir(), "system-map-design-"));
  try {
    // Lines up the diff's line numbers with the file the type is declared in.
    const padding = "\n".repeat(Math.max(0, line - 1));
    writeFileSync(join(folder, "code"), `${padding}${before}\n`);
    writeFileSync(join(folder, "design"), `${padding}${after}\n`);
    return git(folder, ["diff", "--no-color", "--no-index", "--", "code", "design"], true);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
};

/**
 * The design files under a folder, at any depth: a feature keeps its design beside its
 * requirements, as `<folder>/<feature>/<feature>.design.json`.
 */
export const designFiles = (folder: string): Array<string> =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : designFiles(path);
    return entry.isFile() && entry.name.endsWith(designSuffix) ? [path] : [];
  });

/** The designs in a folder and its subfolders: listing them, and comparing the code with one. */
export class Designs {
  constructor(
    private readonly root: string,
    /** The designs folder, absolute. */
    private readonly folder: string,
    private readonly current: () => SystemMap,
  ) {}

  /** Newest first. */
  list(): Array<DesignEntry> {
    if (!existsSync(this.folder)) return [];
    return designFiles(this.folder)
      .map((path) => {
        const parsed = parseDesign(readFileSync(path, "utf8"));
        const design = "design" in parsed ? parsed.design : undefined;
        return {
          file: slash(relative(this.root, path)),
          title: design?.title ?? slash(relative(this.folder, path)),
          ...(design?.summary === undefined ? {} : { summary: design.summary }),
          modified: statSync(path).mtimeMs,
        };
      })
      .sort((a, b) => b.modified - a.modified);
  }

  compare(file: string): SystemDiff {
    return designDiff(this.root, this.path(file), this.current());
  }

  /** The diff of a type's source, from the code to the design. */
  typeDiff(file: string, type: string): string {
    const diff = this.compare(file);
    const proposed = diff.map?.types.find((each) => each.id === type);
    if (!proposed) throw new BadRequest(`${file} has no type ${type}.`);
    const now = diff.baseMap.types.find((each) => each.id === type);
    const source = (each: typeof proposed) =>
      each.declarations.map((declaration) => declaration.source).join("\n");
    return sourceDiff(now ? source(now) : "", source(proposed), proposed.line);
  }

  /** Only the designs listed can be opened. */
  private path(file: string) {
    if (!this.list().some((each) => each.file === file)) {
      throw new BadRequest(`${file} is not one of the designs.`);
    }
    return resolve(this.root, file);
  }
}
