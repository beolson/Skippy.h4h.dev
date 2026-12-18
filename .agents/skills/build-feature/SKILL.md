---
name: build-feature
description: Implement a designed feature from its folder in 10_Docs/features - the functional requirements, the system design and, if there is one, the UI design - with tests, until the code matches the design and the project's checks pass. Use whenever the user wants to build, implement, code or continue a feature that has been through define-feature and design-feature-system, or says the design is approved and asks to go ahead. Not for designing, and not for small fixes outside a feature.
---

# Build a feature

Turn the approved design into working, tested code. The design was settled with the user in earlier sessions, so the feature's folder is the whole handoff: if something seems undecided, look there before asking.

## Start

1. Read `10_Docs/Feature_Guidelines/project.md` and `10_Docs/Feature_Guidelines/build-feature.md`, if they exist: the commands, the build docs and the project's rules. They take precedence over this skill's defaults. Look up what they don't cover, ask only for what you can't find, and offer to record the answer there.
2. Find the feature: the part of the branch name after its prefix, with a folder in `10_Docs/features/`. If there is no match, run `.agents/skills/define-feature/scripts/find-features.sh`, show what exists, and offer to switch. Never switch branches without the user's answer.
3. Read everything in the feature's folder, decisions included, then `system-design-rules` and the project's guidelines.
   - Without requirements or an approved system design, stop and suggest the step that is missing. Open questions in either file come first: settle them with the user.
   - Without `ui-design.md`, a feature with screens gets a UI of your choosing. Say so in a sentence and go on; the user chose to skip that step.
4. See what is already built: the design check (`just design <file>`) lists what is left, and the branch's commits say what was done. You may be resuming.

Then tell the user the order you will build in, and any question that really blocks you. Ask those one at a time. A typical one is how to test against an outside service before its credentials exist.

## Build

Work from the bottom up, so each layer is tested before something relies on it: contracts first, then resource access, engines, managers, the apps' wiring, and screens last.

- **Build what the design says.** The services, operations, calls and tables are settled, and how an operation does its work is yours to decide.
- **Test as you go.** Each operation's rules and failures are tested against stand-ins for what it calls. The main flows get end-to-end tests. Name the requirement a test covers where that isn't obvious: verification looks for it.
- **Build the unhappy paths along with the feature.** The requirements state them, and they are what gets forgotten.
- **Screens:** with a UI design, follow its layout, words and states, reusing the prototype's markup without importing from the prototype. Without one, follow the app's existing pages and components, pick the plainest layout that meets the requirements, and cover the empty, loading and failed states.
- **Outside services:** use fakes in tests, so that no test can reach a real one. Keep the provider's reason in errors and logs, because "HTTP 403" alone can't be diagnosed.
- **Setup outside the repo:** prefer a script that can set up and tear down, and that checks it is signed in to the right place rather than signing in itself. Secrets go straight into the project's secret store. Try manual steps before handing them over.
- **Commit in coherent steps** on the feature branch, so the work can be resumed and reviewed. A fix to a tool or the framework gets a commit of its own.

### When the design doesn't hold

Sometimes the code shows that the design is wrong. Don't quietly build something else, and don't force a design that doesn't fit.

- **A small correction,** such as an extra field or a missed call: change the design file, add a line to `## Decisions` in `system-design.md`, and go on. Mention it at the end.
- **A change in structure,** such as a new service, a table that works differently, or a responsibility that moves: stop and settle it with the user first.
- **A change in what the feature does:** always the user's decision. Once they agree, change `functional-requirements.md` first.

## Finish

The build is done when:

1. the design check says nothing is left to build;
2. every requirement is built, or the user agreed to defer it and the reason is recorded in `system-design.md`;
3. the project's checks pass, end-to-end tests included. If those can't run beside something the user has running, ask them to stop it. Don't skip them.

Push the branch, then report briefly:

- what was built, and where it differs from the design;
- the UI choices you made, if there was no UI design;
- what passed and what you couldn't run, with the output of anything that failed;
- what the user needs to set up;
- how to start it and what to try first.

The next step is `verify-feature`. Suggest a fresh session for it: whoever wrote the code tends to see what they meant to write.
