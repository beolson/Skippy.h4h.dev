# The base-class workspace

A fixture for `system-map`'s test of base classes (`test/bases.test.ts`). One ResourceAccess
contract, `FeedAccess`, has a base class with the shared code (`feed-access-base`) and two
subclasses in their own packages: `feed-access-rss`, which takes a second dependency through its own
constructor, and `feed-access-atom`, which inherits the base's constructor.

The base package also exports a helper function, which the export rule must report.

It is analyzed, never run. Its packages are pnpm workspace members only so their imports resolve.
