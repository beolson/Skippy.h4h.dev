import { execFileSync } from "node:child_process";
import type { ChangedFile, Commit, CommitList } from "../model";

/** Runs git in `root`, without a shell. */
export const git = (root: string, args: ReadonlyArray<string>, allowFailure = false): string => {
  try {
    return execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    // `git diff --no-index` exits 1 when the files differ, with the diff on stdout.
    const stdout = (error as { stdout?: string }).stdout;
    if (allowFailure && typeof stdout === "string") return stdout;
    throw error;
  }
};

const tryGit = (root: string, args: ReadonlyArray<string>) => {
  try {
    return git(root, args).trim();
  } catch {
    return undefined;
  }
};

/** Whether `root` is inside a git work tree. */
export const isRepository = (root: string) =>
  tryGit(root, ["rev-parse", "--is-inside-work-tree"]) === "true";

const separator = "\u001f";
const format = ["%H", "%h", "%s", "%an", "%cI"].join("%x1f");

const parseLog = (output: string): Array<Commit> =>
  output
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [sha = "", short = "", subject = "", author = "", date = ""] = line.split(separator);
      return { sha, short, subject, author, date };
    });

/** The branch `origin/HEAD` points at, or `main`, or `master`. */
const defaultBranchOf = (root: string): string => {
  const remote = tryGit(root, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  if (remote) return remote;
  for (const candidate of ["main", "master"]) {
    if (tryGit(root, ["rev-parse", "--verify", "--quiet", `${candidate}^{commit}`]))
      return candidate;
  }
  return "HEAD";
};

const maxCommits = 100;
const commitsOnDefaultBranch = 30;

/**
 * The commits to compare with: HEAD back to where the branch left the default branch, that
 * commit included. On the default branch itself, its latest commits.
 */
export const commits = (root: string): CommitList => {
  const head = git(root, ["rev-parse", "HEAD"]).trim();
  const branch = tryGit(root, ["rev-parse", "--abbrev-ref", "HEAD"]) ?? "HEAD";
  const defaultBranch = defaultBranchOf(root);
  const dirty = git(root, ["status", "--porcelain"]).trim() !== "";
  const branchPoint = tryGit(root, ["merge-base", "HEAD", defaultBranch]);

  let list: Array<Commit>;
  if (!branchPoint || branchPoint === head) {
    list = parseLog(
      git(root, ["log", `--format=${format}`, `--max-count=${commitsOnDefaultBranch}`, "HEAD"]),
    );
  } else {
    list = parseLog(
      git(root, ["log", `--format=${format}`, `--max-count=${maxCommits}`, `${branchPoint}..HEAD`]),
    );
    const [point] = parseLog(git(root, ["log", `--format=${format}`, "-1", branchPoint]));
    if (point) list.push({ ...point, branchPoint: true });
  }
  return {
    branch,
    defaultBranch: defaultBranch.replace(/^origin\//, ""),
    head,
    dirty,
    commits: list,
  };
};

/** Untracked files that aren't ignored: new files git doesn't know about yet. */
const untracked = (root: string) =>
  git(root, ["ls-files", "--others", "--exclude-standard", "-z"]).split("\0").filter(Boolean);

/** The files that differ between `base` and the working tree, with lines added and removed. */
export const changedFiles = (root: string, base: string): Array<ChangedFile> => {
  const files: Array<ChangedFile> = [];
  // --numstat -z: "added\tremoved\tpath\0" or, for a rename, "added\tremoved\t\0from\0to\0".
  const numstat = git(root, ["diff", "--numstat", "-z", "-M", base]).split("\0");
  const status = new Map<string, string>();
  const statusOut = git(root, ["diff", "--name-status", "-z", "-M", base]).split("\0");
  for (let i = 0; i < statusOut.length - 1;) {
    const code = statusOut[i] ?? "";
    if (code.startsWith("R") || code.startsWith("C")) {
      status.set(statusOut[i + 2] ?? "", code[0] ?? "M");
      i += 3;
    } else {
      status.set(statusOut[i + 1] ?? "", code[0] ?? "M");
      i += 2;
    }
  }
  for (let i = 0; i < numstat.length - 1;) {
    const [added = "0", removed = "0", path = ""] = (numstat[i] ?? "").split("\t");
    let from: string | undefined;
    let to = path;
    if (path === "") {
      from = numstat[i + 1];
      to = numstat[i + 2] ?? "";
      i += 3;
    } else {
      i += 1;
    }
    const code = status.get(to);
    files.push({
      path: to,
      ...(from ? { from } : {}),
      change: code === "A" ? "added" : code === "D" ? "removed" : "changed",
      added: added === "-" ? 0 : Number(added),
      removed: removed === "-" ? 0 : Number(removed),
    });
  }
  for (const path of untracked(root)) {
    const diff = fileDiff(root, base, path);
    files.push({
      path,
      change: "added",
      added: diff.split("\n").filter((line) => line.startsWith("+") && !line.startsWith("+++"))
        .length,
      removed: 0,
    });
  }
  return files.sort((a, b) => a.path.localeCompare(b.path));
};

/** A unified diff of one file, from `base` to the working tree. */
export const fileDiff = (root: string, base: string, path: string, from?: string): string => {
  if (untracked(root).includes(path)) {
    return git(root, ["diff", "--no-color", "--no-index", "--", "/dev/null", path], true);
  }
  const paths = from && from !== path ? [from, path] : [path];
  return git(root, ["diff", "--no-color", "-M", base, "--", ...paths]);
};
