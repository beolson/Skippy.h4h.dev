# The base-class workspace

A fixture for `system-map`'s test of base classes (`test/bases.test.ts`). One ResourceAccess
contract, `FeedAccess`, has a base class with the shared code (`feed-access-base`) and two
subclasses in their own packages: `feed-access-rss`, which takes a second dependency through its own
constructor, and `feed-access-atom`, which inherits the base's constructor.

The base class holds a store (`EntryStore`) rather than writing the table itself, as a module's
services share one: the analyzer must follow `this.entries.store(…)` into it to find the table.

The base package also exports a helper function, which the export rule must report.

It is analyzed, never run. Its packages are pnpm workspace members only so their imports resolve.

`http-utility-fetch` implements `HttpUtility` twice, in the shapes the analyzer must follow to find
an operation's code: a shorthand property naming a local constant, and a factory function.

`feed-access-plain` implements `FeedAccess` twice, without a base class, in the shapes the analyzer
must follow to find an operation's code: shorthand properties naming local constants, and a
factory function.
