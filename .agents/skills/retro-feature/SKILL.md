---
name: retro-feature
description: Wrap up a signed-off feature before release - write its as-is doc from the code, update the system docs, turn what was learned into better guidelines and skills, and delete its folder in 10_Docs/designs and its prototypes. Use after verify-feature, or whenever the user wants a retro, retrospective, lessons learned or close-out for a feature, or asks to replace its requirements and designs with documentation of what was built. Opening the pull request is release-feature's job.
---

# Retro a feature

Leave the project better prepared for the next feature. The plan did its job and goes away, one document describes what exists, and what was learned is written where the next feature will use it.

This happens on the feature branch, before release, so the main branch never holds a plan for something already built.

## Start

1. Read `10_Docs/Feature_Guidelines/project.md` and `10_Docs/Feature_Guidelines/retro-feature.md`, if they exist: where as-is docs go, an example to follow, and which system docs to keep current. They take precedence over this skill's defaults. Look up what they don't cover, ask only for what you can't find, and offer to record the answer there.
2. Find the feature: the part of the branch name after its prefix, with a folder in `10_Docs/designs/`. If there is no match, run `.agents/skills/define-feature/scripts/find-features.sh`, show what exists, and offer to switch. Never switch branches without the user's answer.
3. Check that `verification.md` records the user's sign-off. If it doesn't, suggest `verify-feature` first: deleting the plan of an unfinished feature loses the only record of what is missing.

## 1. Write the as-is doc

Write `10_Docs/features/<feature>.md`, unless the guidelines say otherwise, **from the code as built**. Use the requirements, designs and verification as a list of what to cover. Where they differ from the code, the code is right. If the feature extends one that already has a doc, update that doc instead.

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

## 2. Update the system docs

Find what the feature made untrue, in the docs the guidelines name and in any other that mentions what changed: lists of services or pages, setup steps, commands, diagrams. Change what is wrong, and don't repeat what the as-is doc says.

## 3. Learn from it

Look for evidence before asking: decisions that were reversed, what verification found, corrections to the design during the build, and commits that fixed earlier commits on the branch. Each is a place where something could have been caught sooner.

Show the user what you found in a few lines, with what you would change, and ask what went well or badly for them. They know things the branch doesn't show.

A lesson is worth keeping only if it would change what someone does next time. Put each where it will be read:

| The lesson is about…                              | Goes in                                               |
| ------------------------------------------------- | ----------------------------------------------------- |
| how this application is structured, or its data   | `10_Docs/System_Design_Guidelines/`                   |
| how this project does one of the steps            | `10_Docs/Feature_Guidelines/<skill>.md`               |
| the process itself, true for any project          | the skill                                             |
| something a tool could check                      | a check in the project, instead of a sentence         |

Propose the exact wording, and write only what the user agrees to. Write it as a rule with its reason, not as a story. Fix or replace an existing rule instead of adding one beside it, and suggest removing rules that got in the way. No lessons is a fine result.

Skills are shared between projects, so a change to one must not mention this project.

## 4. Delete the plan

First list what will go: the feature's folder in `10_Docs/designs/`, and its prototypes. Check that nothing in it is still needed, especially deferred requirements, which belong under **Not supported**. Git keeps the files only once they are committed, so commit any changes in the folder before deleting it.

Then delete it, search the docs, code and comments for links to it, and point them at the as-is doc.

## Finish

Run the project's checks, then commit and push. Commit the as-is doc and the deletion together. Changes to skills or guidelines get a commit of their own, so they are easy to find and to carry to another project.

Tell the user what was documented, what was learned, and what was deleted. The next step is `release-feature`, which they start.
