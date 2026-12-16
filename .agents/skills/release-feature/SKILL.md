---
name: release-feature
description: Release a finished feature - bring its branch up to date with main, run the full checks, and open a pull request to main that explains what it does, how it was verified and what to set up; merge and clean up when the user says so. Use after retro-feature, or whenever the user wants to release, ship, open or update the pull request for, or merge a feature built with this process. For an unfinished feature, it says what is missing first.
---

# Release a feature

Get the finished feature into the main branch, with a pull request that someone who wasn't there can judge.

## Start

1. Read `10_Docs/Feature_Guidelines/project.md` and `10_Docs/Feature_Guidelines/release-feature.md`, if they exist: the branch rules, the checks, and what else a release involves. They take precedence over this skill's defaults. Look up what they don't cover, ask only for what you can't find, and offer to record the answer there.
2. Find the feature from the branch name, the part after its prefix. By now its folder in `10_Docs/designs/` should be gone, and its as-is doc should exist.
3. Check that it is ready: signed off, as-is doc written, plan deleted, nothing uncommitted. The sign-off is in the branch's history:

   ```bash
   git log --diff-filter=D --format=%h -1 -- 10_Docs/designs/<feature>/verification.md   # the commit that deleted it
   git show <that commit>~1:10_Docs/designs/<feature>/verification.md
   ```

If something is missing, say what, and which step provides it. The user may still decide to release: then the pull request says what was skipped.

## 1. Bring the branch up to date

Fetch, and merge the main branch into the feature branch. Don't rebase or force-push a branch that has been pushed, unless the project does. Resolve conflicts by what both sides intended, and ask when you can't tell.

Look at what came in, not only at the conflicts. A clean merge can still break things: two new database migrations, a contract that changed, a rule that was added. The guidelines may say how to check migrations.

## 2. Check

Run everything the project requires, end-to-end tests included, on the merged result. If something fails, fix it and run it again. A fix that changes what the feature does needs the user. Don't open a pull request as ready while a check fails.

## 3. Open the pull request

Read the whole difference from main first, for anything that shouldn't go out: secrets, leftover debugging, unrelated files, links to the deleted plan.

Push, then open the pull request, or update the one that exists. The title says what people can now do. In the description:

- **What it does**, for someone who has never heard of the feature, with a link to the as-is doc;
- **How it works**, in a few lines: what is new or changed in the system;
- **What else changed:** existing behavior, tools, guidelines or skills;
- **How it was verified:** the checks that passed, how many requirements are met, and each one that is deferred, different or unchecked;
- **To deploy:** migrations, settings, accounts, and any order that matters;
- **Where the plan is:** the last commit that has the requirements and designs.

Leave out sections with nothing to say. Give the user the link, and what they need to do.

## 4. Merge

Merge only when the user says to. Opening the pull request isn't permission to merge it, and neither are passing checks.

When they ask, check that the pull request's own checks have passed and that main hasn't moved in a way that matters. Merge the way the project does. Then switch to the main branch, update it, and delete the feature branch locally and on the remote, if that is the project's practice. Before deleting, confirm that the merge is on main.

Finish with anything the user still has to do, such as setup in production.
