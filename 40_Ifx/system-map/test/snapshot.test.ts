import { fileURLToPath } from "node:url";
import { afterAll, expect, test } from "vite-plus/test";
import { analyze } from "../src/analyze/index";
import { compare } from "../src/compare";
import { git } from "../src/git/repo";
import { removeSnapshots, snapshot } from "../src/git/snapshot";

const root = fileURLToPath(new URL("../../..", import.meta.url));
afterAll(removeSnapshots);

test("a commit's snapshot analyzes like the working tree, with today's dependencies", () => {
  const head = git(root, ["rev-parse", "HEAD"]).trim();
  const old = analyze({ root: snapshot(root, head) });
  expect(old.diagnostics).toEqual([]);
  expect(old.services.length).toBeGreaterThan(0);
  const commit = { sha: head, short: head.slice(0, 7), subject: "", author: "", date: "" };
  expect(compare({ commit, map: old }, old, []).changes).toEqual({});
  // Contracts imported from other packages resolve inside the snapshot, as in the working tree.
  const now = analyze({ root });
  expect(old.services.map((each) => each.id).sort()).toEqual(
    now.services.map((each) => each.id).sort(),
  );
}, 120_000);
