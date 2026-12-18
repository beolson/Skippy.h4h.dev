---
name: system-map
description: Read and use the system map, the tool in 40_Ifx/system-map that maps a service-ifx workspace's services, contracts, call chains, jobs and tables, and that shows and checks proposed designs (*.design.json). Use this whenever the user mentions the system map, `just map`, `just design` or a design.json file; asks what services exist, what calls what, what a use case touches, or which service owns a table; wants to see or compare the system's structure; or when you need to write, edit, check or show a proposed design. Prefer it to grepping the packages for structural questions.
---

# System map

The map is read from the code by the TypeScript compiler, so it is current by construction. Use it for structure: who calls whom, in what order, and which tables an operation touches. Read the source for how an operation does its work.

What belongs in which service is not the map's concern. For that, use the `system-design-rules` skill.

## Commands

Run these from the repo root.

| Command                | Does                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------- |
| `just map-json <out>`  | Writes the whole map as JSON                                                                |
| `just design <file>`   | Lists what a design would add (`+`), change (`~`) and remove (`-`); fails on its problems   |
| `just map`             | Serves the diagrams on http://127.0.0.1:4310 until stopped                                  |
| `just check`           | Includes `system-map check`, which fails when the **code** breaks a structural rule         |

Without `just`, the same commands are `node 40_Ifx/system-map/dist/cli.mjs json|design|serve|check --root .`, after `vp -C 40_Ifx/system-map run build`.

## Reading the map

The JSON is several hundred kilobytes, so don't read it whole. Write it to a temporary folder, never into the repo, and condense it:

```bash
just map-json <tmp>/map.json
node .agents/skills/system-map/scripts/describe-map.mjs <tmp>/map.json            # everything, condensed
node .agents/skills/system-map/scripts/describe-map.mjs <tmp>/map.json calendar   # only names containing "calendar"
```

This prints each client's calls, each service's operations with their signatures and calls, the jobs with their handlers, and the tables with their columns. For a type's source, look it up by name in the JSON's `types`. The JSON's full shape is in `40_Ifx/system-map/src/model.ts`.

Write the map again after the code changes: the file is a snapshot.

The analysis doesn't follow calls made through a variable that could hold different services, or helpers imported from another package. It reports what it couldn't place as diagnostics. When a chain looks too short, check the source before concluding that a call isn't made.

## Writing a design

A design is a `*.design.json` file that proposes changes to services, contracts, calls, jobs and tables before any code is written. It belongs at `10_Docs/features/<feature>/<feature>.design.json`, where `just map` finds it. It lives only until the feature is built: then `retro-feature` deletes it, since it would show later changes to the code as differences, and the feature's `system-design.md` keeps its decisions.

Read [references/design-format.md](references/design-format.md) before writing or editing one. The format is strict: an unknown key is an error.

1. Read the current map first. Most design mistakes come from guessing the id, signature or calls of something that exists.
2. State only what changes. Anything left out stays as it is.
3. Run `just design <file>` after every edit, and fix every problem before showing it to the user.
4. Read its list of changes, not only whether it passed. A `~` you didn't intend usually means an operation's `calls` left out a call the code makes.

`just design` checks that the design fits the code. It doesn't check that the design is a good one, or that it follows the layer, naming or table rules. `system-design-rules` has a script for the first two.

## Showing the user

`just map` runs until stopped, so run it in the background, and stop the one you started when the review is over. If port 4310 is taken, find out which folder that server is serving. If it is another checkout, the design won't be listed there. Leave that server running and serve this one on another port:

```bash
node 40_Ifx/system-map/dist/cli.mjs serve --root . --designs 10_Docs/features --port 4311
```

Tell the user to open the URL and choose the design by its title under **Compare with**, at the top of the sidebar. Added items are marked **+**, changed **•** and removed **−**. Modules start closed, as one box, and a double-click opens them. Choosing an operation in the sidebar numbers the calls in its chain. Notes appear in the details panel. The page reloads within 2 seconds of the design file changing, so the user can leave it open while you edit. It doesn't notice code changes: use **Refresh** for those.

You can't see the page, so describe the design from the file and the output of `just design`, not from how you imagine the diagram looks.

## After the design is built

Each part that matches the code drops out of the list. When `just design <file>` says **nothing left to build**, the code matches the design.
