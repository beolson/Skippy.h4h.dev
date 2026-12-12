import { analyze } from "./analyze/index";
import { compare } from "./compare";
import { changedFiles, commits, fileDiff, isRepository } from "./git/repo";
import { removeSnapshots, snapshot } from "./git/snapshot";
import type { CommitList, SystemDiff, SystemMap } from "./model";

/** A request the caller got wrong, such as a commit that isn't offered. */
export class BadRequest extends Error {}

/**
 * Comparing the working tree with earlier commits: the commits offered, the comparison with one,
 * and the diff of a file. A base commit is analyzed once and kept.
 */
export class Versions {
  private readonly bases = new Map<string, SystemMap>();

  constructor(
    private readonly root: string,
    private readonly ifx: string | undefined,
    private readonly current: () => SystemMap,
  ) {}

  /** Undefined when `root` isn't in a git repository. */
  static at(root: string, ifx: string | undefined, current: () => SystemMap) {
    return isRepository(root) ? new Versions(root, ifx, current) : undefined;
  }

  commits(): CommitList {
    return commits(this.root);
  }

  compare(sha: string): SystemDiff {
    const commit = this.commit(sha);
    let base = this.bases.get(commit.sha);
    if (!base) {
      base = analyze({
        root: snapshot(this.root, commit.sha),
        ...(this.ifx ? { ifx: this.ifx } : {}),
      });
      this.bases.set(commit.sha, base);
    }
    return compare({ commit, map: base }, this.current(), changedFiles(this.root, commit.sha));
  }

  /** The unified diff of a file that changed since `sha`. */
  diff(sha: string, path: string): string {
    const commit = this.commit(sha);
    const file = changedFiles(this.root, commit.sha).find(
      (each) => each.path === path || each.from === path,
    );
    if (!file) throw new BadRequest(`${path} has not changed since ${commit.short}.`);
    return fileDiff(this.root, commit.sha, file.path, file.from);
  }

  close() {
    removeSnapshots();
  }

  /** Only the commits offered can be compared with. */
  private commit(sha: string) {
    const commit = this.commits().commits.find((each) => each.sha === sha);
    if (!commit) throw new BadRequest(`${sha} is not one of the commits to compare with.`);
    return commit;
  }
}
