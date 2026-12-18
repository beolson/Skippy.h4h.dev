---
name: design-feature-system
description: Turn a feature's functional requirements into a system design with the user - find the feature and its branch, evaluate the requirements against the current system and the design rules, settle open questions by interview, propose a design in the system map, refine it live, then write and push a short system-design.md. Use this after define-feature, or whenever the user wants to design, architect or work out the services, contracts, jobs or tables for a feature, continue or revise such a design, or asks "what's next" once requirements are written. This is software structure, not screens (design-feature-ui) or code (build-feature).
---

# Design the system for a feature

Work out with the user which services, contracts, calls, jobs and tables a feature needs. The result is the input to a build step, done by someone who wasn't in this conversation.

The step before is `define-feature`, which writes the requirements. This skill writes no implementation code. Along the way it uses two others:

- **`system-design-rules`**: what belongs where, and who may call whom.
- **`system-map`**: reading the current system, and writing, checking and showing a design.

Everything goes in the feature's folder, `10_Docs/features/<feature>/`:

| File                         | Holds                                                       |
| ---------------------------- | ----------------------------------------------------------- |
| `functional-requirements.md` | What the feature must do. The input                         |
| `<feature>.design.json`      | The proposed structure, shown by the system map             |
| `system-design.md`           | The decisions as they are made, then the finished summary   |

## 1. Find the feature

First read `10_Docs/Feature_Guidelines/project.md` and `10_Docs/Feature_Guidelines/design-feature-system.md`, if they exist. They say how this project works, and take precedence over this skill's defaults.

Run `.agents/skills/define-feature/scripts/find-features.sh`. It shows the current branch, whether the part after its prefix (`feature/guest-invitations` → `guest-invitations`) matches a folder with requirements, and which features exist elsewhere.

**The branch matches:** say which feature you are designing, and continue.

**It doesn't match:** show what you found, and offer to move to a feature branch. Ask with AskUserQuestion when there is a choice to make. Never switch without the user's answer, because they may have work in progress.

- The requirements are on another branch: offer to switch to it. If only the remote has it, switching creates the local branch.
- They are in the working tree, with no branch of their own: offer to create `feature/<feature>` from an up-to-date `main`. Requirements that aren't committed yet come along when you switch.
- There are several: ask which, recommending the one that has requirements and no design yet.
- There are none: say so, and suggest `define-feature`. Don't design from a description in the chat, since the requirements would exist only in this conversation.

If there are uncommitted changes that aren't this feature's, say what they are and ask what to do with them before switching. If the branch is checked out in another worktree, git refuses to switch to it: tell the user which folder to work in.

**If the folder already has a design or a `system-design.md`,** you are resuming. Read both, say where things stand and what is open, and continue from there instead of starting over.

## 2. Understand it

Don't ask the user for anything you can find here.

1. Read the requirements in full, including constraints and open questions.
2. Load `system-design-rules`, and read every file in `10_Docs/System_Design_Guidelines/`.
3. Load `system-map`, and read the map as it is now. Open the source only where the map can't answer.
4. Evaluate the requirements against both. For each area of behavior, work out:
   - what the system already does, and which service the rest belongs to;
   - what is likely to change on its own, since that is what earns a service;
   - what data it needs, who owns it, and what happens to data people already have;
   - what happens later or repeatedly, which needs a job or a timer;
   - what must be reached outside the system, and the accounts or keys that takes;
   - which current behavior changes for other features.

Then tell the user, in a few sentences, how you read the feature: what fits what exists, what is new, and which questions matter most. This lets them correct a misreading before it shapes every question.

If requirements contradict each other, or leave out something the design depends on, raise it as a question. The answer is a change to the requirements, so once the user agrees, edit `functional-requirements.md`, keeping the existing numbers. Don't settle it silently in the design.

## 3. Settle the open questions

Ask only what **changes the structure** and what neither the requirements, the rules nor the code answers: which area of the business owns something, whether a thing is its own resource, what runs in the background, how far a new feature reaches into an existing service, which history is kept. How an operation does its work is for the build.

When the rules already settle a question, apply them and tell the user, instead of asking.

Ask **one question at a time with the AskUserQuestion tool**, as `define-feature` does, and follow one line of thought to its end before starting the next. Begin with the decision that most others depend on, usually which managers and resources there are, then the data, then background work and outside systems.

For each question:

- Make it stand on its own, since the user may see only the question. Say what it is about in terms of the feature, not only in service names.
- Offer 2 to 4 options that lead to genuinely different designs. Put the one you recommend first, marked "(Recommended)". In each description, say what the option makes easy and what it costs.
- Disagree when you have a reason to, and say what the consequence would be. If the user still prefers their way, follow it and record the reason.

**Record each decision at once** under `## Decisions` in `system-design.md`: one dated line, with the reason. Create the file at the first decision, using the template below with only the title and that section. A long interview can be cut off or cleared at any point, and reasons that exist only in the chat are lost.

Match the length to the feature. Some have one real question, and some have none. Once the remaining questions are easier to answer by looking at a picture, go on to the proposal.

## 4. Propose

1. Write `<feature>.design.json`, following `system-map`. Start from the fewest services that do the job. Use `notes` to say why each item exists, and for anything the format can't express.
2. Run `just design <file>`, then the rules' `check-layers.mjs`, and fix every problem. Then go through the review questions in `system-design-rules`.
3. Walk through the requirements one by one: which operation makes each one true? One that nothing provides is a gap in the design. An operation that no requirement needs should go.
4. Start the map, as `system-map` describes, and give the user the URL and the design's title under **Compare with**.

Present it in this shape:

- **The idea**, in two or three sentences.
- **Services:** a table of what is new or changed, what each does, and its operations.
- **Data:** the tables, by schema.
- **Main flows:** the two or three use cases that show how it works, as call chains.
- **You need to provide:** accounts, keys or anything outside the repo, or "nothing".
- **Worth a look:** the one or two choices you are least sure of, and why.
- **Open questions:** numbered, or "none".

End your turn there and ask for feedback in plain text. Don't use AskUserQuestion for this: its dialog can cover what the user needs to read, and feedback on a design rarely fits a list of options.

## 5. Refine it live

The user has the map open, and it reloads when the file changes. For each round of feedback:

1. Answer questions first. "Why is X separate?" asks for a reason, not for a change. Change it once they say so.
2. Edit the design, then run both checks again before replying, so the user never looks at a broken design.
3. Record new decisions, and correct any that no longer hold.
4. Say what changed and why, in a few lines rather than presenting the whole design again. Say so if the change affected something they didn't ask about, or if a requirement is no longer met.
5. End with the open questions that are left, or "none".

When a piece of feedback is really a standing rule ("we never keep a separate history table"), offer to record it in the guidelines, as `system-design-rules` describes.

If the map or the framework can't express what the design needs, say so before fixing it. A small fix goes on this branch in a commit of its own, so the pull request stays readable. For a big one, offer a separate branch.

## 6. Finalize

When the feedback has run out and no questions are open, offer to finalize, and say what that does: write the summary, then commit and push to the feature branch. Wait for a clear yes. "Looks good" about one change isn't approval of the whole.

Then:

1. Complete `system-design.md` from the template. Keep it short: the design file holds the detail, and this explains it.
2. Run both checks a last time, and check that the summary and the design agree.
3. Follow the project's git rules (`CLAUDE.md`), including what to run before a push. Commit only this feature's folder, plus any guidelines the user agreed to change, then push the branch. If a check or the push fails, report that instead of working around it.
4. Stop the map server if you started it.

Give the user the branch, the commit and the path of the summary. Then stop. The next step, which they start, is `design-feature-ui` if the feature has screens worth designing first, otherwise `build-feature`. Without a UI design, the build chooses the UI itself.

## Template for system-design.md

Leave out a section that would be empty, except **Open questions**, where "None" tells the reader it was considered.

```markdown
# {Feature name}: system design

{Two or three sentences: the idea of the design, and how it fits what exists.}

Requirements: [functional-requirements.md](functional-requirements.md). Structure: [{feature}.design.json]({feature}.design.json), shown by `just map`.

## Services

| Service | New or changed | What it encapsulates |
| ------- | -------------- | -------------------- |

## Main flows

{The use cases that show how the parts work together, each as a short numbered chain of calls.}

## Data

{The tables by schema, one line each, and what happens to existing data.}

## Requirements

| Requirements | Provided by |
| ------------ | ----------- |

{Every requirement, in ranges where one operation provides several. Name those the structure can't show, such as how fast a page updates, so the build doesn't miss them.}

## What you need to provide

{Accounts, keys and setup outside the repo.}

## Decisions

- {YYYY-MM-DD}: {What was decided, and why. Include an alternative only if someone would otherwise suggest it again.}

## Open questions

- {What is unsettled, and what depends on it.}
```
