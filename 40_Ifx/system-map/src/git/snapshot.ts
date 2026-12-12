import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { skippedFolders } from "../analyze/ts";
import { git } from "./repo";

/** Package name → folder, for every package.json under `root` outside node_modules and builds. */
const packagesUnder = (root: string): Map<string, string> => {
  const found = new Map<string, string>();
  const walk = (dir: string) => {
    const manifest = join(dir, "package.json");
    if (existsSync(manifest)) {
      try {
        const { name } = JSON.parse(readFileSync(manifest, "utf8")) as { name?: string };
        if (name && !found.has(name)) found.set(name, dir);
      } catch {
        // Not a readable manifest: no package here.
      }
    }
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory() && !skippedFolders.has(entry.name) && !entry.name.startsWith(".")) {
        walk(join(dir, entry.name));
      }
    }
  };
  walk(root);
  return found;
};

/**
 * Gives each package in the snapshot the `node_modules` its namesake has today. Links to our own
 * packages point into the snapshot, so a contract imported from another package is that
 * package's code at the same commit; links to anything else point at today's install.
 */
const linkDependencies = (current: string, snapshot: string) => {
  const currentPackages = packagesUnder(current);
  const snapshotPackages = packagesUnder(snapshot);
  const nameOfDir = new Map([...currentPackages].map(([name, dir]) => [realpathSync(dir), name]));

  const targetFor = (entry: string): string => {
    const stat = lstatSync(entry);
    if (!stat.isSymbolicLink()) return entry;
    let real: string;
    try {
      real = realpathSync(entry);
    } catch {
      return entry;
    }
    const ours = nameOfDir.get(real);
    return (ours && snapshotPackages.get(ours)) ?? real;
  };

  const mirror = (from: string, to: string) => {
    mkdirSync(to, { recursive: true });
    for (const entry of readdirSync(from, { withFileTypes: true })) {
      if (entry.name === ".bin") continue;
      const source = join(from, entry.name);
      const destination = join(to, entry.name);
      if (existsSync(destination)) continue;
      // `@scope/` folders hold links of their own.
      if (entry.name.startsWith("@") && entry.isDirectory()) {
        mirror(source, destination);
        continue;
      }
      symlinkSync(targetFor(source), destination);
    }
  };

  for (const [name, dir] of snapshotPackages) {
    const today = currentPackages.get(name);
    const modules = today && join(today, "node_modules");
    if (modules && existsSync(modules)) mirror(modules, join(dir, "node_modules"));
  }
  // The root's node_modules, which a workspace root usually has without being a package of ours.
  const rootModules = join(current, "node_modules");
  if (existsSync(rootModules) && !existsSync(join(snapshot, "node_modules"))) {
    mirror(rootModules, join(snapshot, "node_modules"));
  }
};

let snapshotsDir: string | undefined;
const snapshots = new Map<string, string>();

/**
 * The code at `sha`, ready to analyze: the repository's files at that commit, from `git archive`
 * (so nothing in `.git` changes), with today's dependencies linked in. Returns the folder that
 * corresponds to `root`. Snapshots are kept until `removeSnapshots`.
 */
export const snapshot = (root: string, sha: string): string => {
  const top = git(root, ["rev-parse", "--show-toplevel"]).trim();
  const inside = relative(realpathSync(top), realpathSync(root));
  let dir = snapshots.get(sha);
  if (!dir) {
    snapshotsDir ??= mkdtempSync(join(tmpdir(), "system-map-"));
    dir = join(snapshotsDir, sha);
    mkdirSync(dir, { recursive: true });
    const archive = execFileSync("git", ["archive", "--format=tar", sha], {
      cwd: top,
      maxBuffer: 1024 * 1024 * 1024,
    });
    execFileSync("tar", ["-x", "-C", dir], { input: archive });
    linkDependencies(top, dir);
    snapshots.set(sha, dir);
  }
  return inside ? join(dir, inside.split(sep).join(sep)) : dir;
};

/** Deletes every snapshot. Links are removed, never followed. */
export const removeSnapshots = () => {
  if (snapshotsDir) rmSync(snapshotsDir, { recursive: true, force: true });
  snapshotsDir = undefined;
  snapshots.clear();
};
