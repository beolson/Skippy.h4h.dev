import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vite-plus/test";
import { changedFiles, commits, fileDiff } from "../src/git/repo";

let repo: string;
const run = (...args: Array<string>) =>
  execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
const write = (file: string, text: string) => writeFileSync(join(repo, file), text);
const commit = (message: string) => {
  run("add", "-A");
  run("commit", "-q", "-m", message);
  return run("rev-parse", "HEAD");
};

let branchPoint: string;
let first: string;
beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), "system-map-git-"));
  run("init", "-q", "-b", "main");
  run("config", "user.name", "Test");
  run("config", "user.email", "test@example.invalid");
  write("a.ts", "export const a = 1;\n");
  write("gone.ts", "export const gone = 1;\n");
  commit("on main");
  write("a.ts", "export const a = 2;\n");
  branchPoint = commit("main moves on");
  run("checkout", "-q", "-b", "feature");
  write("a.ts", "export const a = 3;\n");
  first = commit("first on the branch");
  rmSync(join(repo, "gone.ts"));
  commit("second on the branch");
  write("a.ts", "export const a = 4;\n");
  write("new.ts", "export const fresh = true;\n");
});
afterAll(() => rmSync(repo, { recursive: true, force: true }));

test("offers the branch's commits back to where it left the default branch", () => {
  const list = commits(repo);
  expect(list).toMatchObject({ branch: "feature", defaultBranch: "main", dirty: true });
  expect(list.commits.map((each) => each.subject)).toEqual([
    "second on the branch",
    "first on the branch",
    "main moves on",
  ]);
  expect(list.commits.at(-1)).toMatchObject({ sha: branchPoint, branchPoint: true });
});

test("on the default branch, offers its latest commits", () => {
  run("stash", "-q", "-u");
  run("checkout", "-q", "main");
  try {
    expect(commits(repo).commits.map((each) => each.subject)).toEqual(["main moves on", "on main"]);
  } finally {
    run("checkout", "-q", "feature");
    run("stash", "pop", "-q");
  }
});

test("lists the files changed since a commit, untracked ones included", () => {
  expect(changedFiles(repo, first)).toEqual([
    { path: "a.ts", change: "changed", added: 1, removed: 1 },
    { path: "gone.ts", change: "removed", added: 0, removed: 1 },
    { path: "new.ts", change: "added", added: 1, removed: 0 },
  ]);
});

test("diffs a file the way git does", () => {
  const diff = fileDiff(repo, first, "a.ts");
  expect(diff).toContain("--- a/a.ts\n+++ b/a.ts");
  expect(diff).toContain("-export const a = 3;\n+export const a = 4;");
  expect(fileDiff(repo, first, "new.ts")).toContain("+export const fresh = true;");
});
