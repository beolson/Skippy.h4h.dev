# Designs

A design proposes changes to the services, their contracts, the calls between them and the database schema, before any code is written. It doesn't cover how an operation does its work. The format and how a design is applied are in [system-map.md](../system-map.md#designing-changes). [example-read-receipts.design.json](example-read-receipts.design.json) shows the whole format.

## Working on a design with an agent

1. **Propose.** The agent writes `10_Docs/designs/<name>.design.json`. It follows the [service taxonomy](../system-taxonomy.md): which layer each service belongs in, who may call whom, and the naming.
2. **Check.** `just design 10_Docs/designs/<name>.design.json` lists what the design adds, changes and removes, and fails on any problem. The agent fixes the problems before showing the design to the user.
3. **Review.** The user opens `just map` and picks the design under **Compare with**. The diagram marks everything it adds, changes and removes, and the details panel shows the agent's notes.
4. **Refine.** The user says what to change and the agent edits the file. The open page updates within 2 seconds.
5. **Implement.** The agent builds from the design. As each part matches the design, it drops out of `just design`'s list. When the command says **nothing left to build**, the code matches the design.
6. **Commit** the design with the code, as its spec. Delete or update it once it no longer describes the code you mean to have.
