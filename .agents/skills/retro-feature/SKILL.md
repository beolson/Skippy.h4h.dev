---
name: retro-feature
description: Wrap up a signed-off feature before release - bring its requirements and designs in 10_Docs/features up to date with the code, write its README describing what was built, update the system docs, review the branch and its conversations for issues the user or reviews had to catch and turn them into better guidelines and skills, and delete its design.json and prototypes. Use after verify-feature, or whenever the user wants a retro, retrospective, lessons learned or close-out for a feature, or asks to document what was built. Opening the pull request is release-feature's job.
---

# Retro a feature

Leave the project better prepared for the next feature. The feature's folder stays as its record: its requirements, designs and verification describe what was built, a README describes what exists, and what was learned is written where the next feature will use it. A later feature that needs to know why this one works as it does reads its folder.

This happens on the feature branch, before release, so the main branch never holds documents that describe something other than the code.

## Start

1. Read `10_Docs/Feature_Guidelines/project.md` and `10_Docs/Feature_Guidelines/retro-feature.md`, if they exist: where the feature's folder is, an example README to follow, and which system docs to keep current. They take precedence over this skill's defaults. Look up what they don't cover, ask only for what you can't find, and offer to record the answer there.
2. Find the feature: the part of the branch name after its prefix, with a folder in `10_Docs/features/`. If there is no match, run `.agents/skills/define-feature/scripts/find-features.sh`, show what exists, and offer to switch. Never switch branches without the user's answer.
3. Check that `verification.md` records the user's sign-off. If it doesn't, suggest `verify-feature` first: closing out an unfinished feature leaves its folder claiming more than exists.

## 1. Bring the requirements and designs up to date

The feature's `functional-requirements.md`, `system-design.md` and `ui-design.md`, where there is one, must describe what was built, since they will be read long after the branch is gone. Compare each with the code:

- Where they differ, the code is right, unless the difference is a bug: then raise it instead of documenting it.
- Change a requirement in place and keep its number. A requirement that wasn't built stays, marked "Not built" with the reason, so no number is reused.
- Keep the decisions as they were recorded, and add any made during the build that are missing. Never invent a reason.
- Leave `verification.md` as it is: it records what was checked and when.

If the feature changed what an earlier feature does, change that feature's requirements and README too, and say which feature changed it.

## 2. Write the README

Write `README.md` in the feature's folder, unless the guidelines say otherwise, **from the code as built**: what exists now, for someone who has never heard of the feature. Use the requirements, designs and verification as a list of what to cover, and link to them for detail instead of copying it.

Cover these, leaving out what doesn't apply:

- what the feature is, in two or three sentences;
- **What people can do**, by screen or flow;
- **How it works:** the services, jobs and main flows;
- **Data:** what is stored, and the rules that aren't obvious from the tables;
- **Configuration and setup**, linking to the instructions instead of copying them;
- **Not supported:** what was left out or deferred;
- **Known gaps:** real limitations, including what verification couldn't check;
- **Why it works this way:** the decisions someone might otherwise undo. Take these from the recorded decisions. Never invent a reason.

Check each statement against the code.

## 3. Update the system docs

Find what the feature made untrue, in the docs the guidelines name and in any other that mentions what changed: lists of services or pages, setup steps, commands, diagrams. Change what is wrong, and don't repeat what the README says.

## 4. Learn from it

Look for evidence before asking. Each item is a place where something could have been caught sooner.

- **The branch:** decisions that were reversed, what verification found, corrections to the design during the build, and commits that fixed earlier commits.
- **The conversations:** run `scripts/conversations.py <branch>` (in this skill's folder). It prints every session on the branch, from Claude Code's transcripts: the steps run, each message the user wrote with what Claude had just said, answers to questions, interruptions, refused tool calls and code-review findings. Read all of it. Look for what the user had to catch: a correction, a "why does it…" that exposed a mistake or a gap, a guideline they rejected, a requirement added late, a step interrupted or run again, a finding from a review. If it finds no transcripts, say so and go on with the branch.

For each issue, name the step that should have caught it and what would have made it do so: a question `define-feature` should ask, a guideline a design should have checked, a test, a check a tool could run. Some issues are just the user changing their mind, and need nothing.

Show the user what you found in a few lines, each issue with the change you would make, and ask what went well or badly for them. They know things the conversations don't show.

A lesson is worth keeping only if it would change what someone does next time. Put each where it will be read:

| The lesson is about…                              | Goes in                                               |
| ------------------------------------------------- | ----------------------------------------------------- |
| how this application is structured, or its data   | `10_Docs/System_Design_Guidelines/`                   |
| how this project does one of the steps            | `10_Docs/Feature_Guidelines/<skill>.md`               |
| the process itself, true for any project          | the skill                                             |
| something a tool could check                      | a check in the project, instead of a sentence         |

Propose the exact wording, and write only what the user agrees to. Write it as a rule with its reason, not as a story. Fix or replace an existing rule instead of adding one beside it, and suggest removing rules that got in the way. No lessons is a fine result.

Skills are shared between projects, so a change to one must not mention this project.

## 5. Delete what only served the build

Two things go: the feature's `*.design.json` and its prototypes. A design file proposes changes, so once built, the system map would show every later change to the same code as a difference from it. `system-design.md` keeps its decisions. A prototype was made-up data for a design that the code now shows for real.

List what will go, commit any changes to it first so git keeps them, then delete it. Search the docs, code and comments for links to it, and point them at `system-design.md`, `ui-design.md` or the README.

## Finish

Run the project's checks, then commit and push. Commit the feature's folder and the deletions together. Changes to skills or guidelines get a commit of their own, so they are easy to find and to carry to another project.

Tell the user what was brought up to date, what was documented, what was learned, and what was deleted. The next step is `release-feature`, which they start.
