# Guidelines for release-feature

- **Checks:** `just ci` and `just uat`, on the branch with `main` merged in.
- **Migrations:** if `main` brought in a migration for a package this branch also migrates, run `vp -C 30_Packages/<package> exec drizzle-kit check`.
- **Merging:** with a merge commit, through `gh pr merge --merge`. Then delete the branch locally and on GitHub.
