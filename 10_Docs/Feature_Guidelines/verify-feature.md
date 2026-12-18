# Guidelines for verify-feature

- **Running the app:** `just dev`. Find its address with `aspire describe web --apphost 50_Infrastructure/apphost/apphost.mts`. Driving the app by hand reaches real services if they are configured, so don't send invitations or link accounts that way: leave those to the user.
- **Signing in:** without Entra, the sign-in page offers **Dev sign-in** ([sign-in.md](../features/sign-in/README.md#without-entra-dev-sign-in)). With Entra configured, ask the user to sign in, or check through a Playwright test in `just uat`.
- **Two people at once:** use two browser contexts, as `60_UAT/tests/household.spec.ts` does.
- **Empty states:** they can't be seen while the local database holds test data. Ask before running `just db-reset`, which deletes the local database and photos.
- **Logs:** `aspire logs <web|worker|startup> --apphost 50_Infrastructure/apphost/apphost.mts`. Traces are in the dashboard.
- **Calls in the wrong direction:** compare the branch with `main` in `just map`.
