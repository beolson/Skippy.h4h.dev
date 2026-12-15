# Sign-in and the household

Members sign in with **Microsoft Entra**, in the hero4hire workforce tenant. Household members who
aren't part of the tenant are **B2B guests**: a manager invites them from Skippy's **Household**
page, Entra emails them the invitation, and they sign in with **Google** (through the tenant's
Google federation) or with a one-time code Entra emails them. Skippy decides who is in the
household and what they may do; Entra only says who signed in. Without Entra (`just dev`, `just
uat`), a dev-only sign-in takes its place.

## What members and managers can do

- **Sign in.** The sign-in page sends the browser to Entra and back. Someone Entra signs in who
  isn't an active member is turned away with the reason: "You haven't been invited to this
  household" or "You're no longer a member of this household". **Sign out** ends the session here
  and at Entra, and comes back to the sign-in page.
- **See the household.** Every member sees the **Household** page: each active member's name,
  color, email ("No email" for one who can't sign in), whether they can sign in ("Can't sign in",
  "Invited" or "Signed in") and whether they are a manager. Only managers can change anything.
- **Add a member** (managers). A name, a color, a role, and an email or none. With an email they are
  invited at once ("Add and invite"). Without one, such as for a young child, they can't sign in,
  but can be tagged on events and have a color. If Entra refuses the invitation, the member stays,
  to invite again.
- **Colors.** A member's color comes from a fixed palette of twelve: tomato, orange, amber, lime,
  green, teal, sky, blue, indigo, violet, pink, slate. A new member gets the first color no active
  member has (the add panel marks colors in use); two members may share a color if a manager
  chooses so.
- **Edit a member** (managers): name, color and role. Making the household's only manager a member
  is refused: there is always at least one manager.
- **Invite, or invite again** (managers). The edit panel's **Invitation** section sets the email and
  sends the invitation, or sends it again. Once a member has signed in, their email can't change:
  they are whoever Entra signed in.
- **Remove a member** (managers). Not yourself, and not the last manager. The manager chooses what
  happens to their events:
  - **Keep their events on the calendar.** The events stay, tagged with the member as before (the
    removed member keeps their name and color for those tags). Their linked accounts are
    disconnected and never sync again.
  - **Remove their events.** A queued job removes each linked account with its synced events, takes
    the member's tag off the household's own events, and deletes an event of ours that no one else
    is on, as a new version, so it stays recoverable from its history.

  Either way, the member is out at once: their next request goes to sign-in, and their linked
  accounts' credentials are wiped. A guest Skippy invited is also deleted from Entra.

- **Bulk changes** (managers). **Select** shows checkboxes on the household list; with members
  picked, a manager can make them all members or managers, resend the invitations of those still
  invited, or remove them all (keeping or removing their events). Each member is one command in
  turn, through the same rules as the edit panel, so some can be refused while the rest go through;
  the page reports how many were done and why each refusal happened.
- **Rejoin after removal.** A removed member can't be brought back, but a manager can add them again
  as a new member, with their email. The new member is bound to the same Entra user (or to the new
  guest, if Skippy deleted the old one); the removed member's row stays, with its name and color,
  for the tags on old events. A bootstrap manager (below) who was removed and signs in again comes
  back as a new manager.

## How it works

- **The services.** `AccountManager` ([10-skippy-account-manager](../../30_Packages/10-skippy-account-manager))
  holds the rules in two of its services: `session.signIn(identity)` (called by the web app's
  callback), and `members`, with `add`, `update`, `invite` and `remove`, each taking the actor's
  id, and `list()`, which returns removed members too, so their tags on kept events still show a
  name and color.
  `UserAccessMembers` ([30-skippy-user-access-postgres](../../30_Packages/30-skippy-user-access-postgres))
  keeps the members (`byObjectId`, `list`, `get`, `add`, `update`, `invite`, `recordSignIn`,
  `remove`) and reaches the Entra directory. Removing events is the
  `remove-member` job, run in the worker by IntegrationManager's `cleanup.removeMember`, which calls
  `CalendarAccessSchedule.removeAccount` and `UserAccessAccounts.remove` for each of the member's accounts
  and then `CalendarAccessSchedule.removeMember` for the tags. The job's id is the member's id, and every
  step is safe to repeat.
- **Signing in.** `/auth/login` sends the browser to Entra (the OIDC authorization code flow, with
  PKCE, as a confidential client, `prompt=select_account`). What the callback must check (state,
  nonce, PKCE verifier, where to return) waits in a second sealed cookie, `skippy-sign-in`, for 10
  minutes. Entra sends the browser back to `/auth/callback`, where the web server redeems the code,
  validates the ID token (signature, issuer, audience, expiry, nonce, and that `tid` is our tenant),
  and drops the tokens. The identity is the token's `oid`, its `email` (or `preferred_username`) and
  `name`. `AccountManagerSession.signIn` finds the member bound to that object id and records the sign-in;
  a removed one is refused. The code is in [40_Ifx/auth](../../40_Ifx/auth) (OIDC and sealing,
  nothing about the household) and `20_Apps/skippy-web/src/server/auth.ts`.
- **The session cookie.** The browser gets one cookie, `skippy-session`: `HttpOnly`,
  `SameSite=Lax`, `Secure` over https, sealed (encrypted and authenticated, JWE `dir` + `A256GCM`)
  with `SESSION_KEY`, holding only the member's id and Entra object id, for 30 days.
- **Every request is checked on the server.** A global server-function middleware
  (`20_Apps/skippy-web/src/server/middleware.ts`) reads the session and, through
  `AccountManagerMembers.list`, refuses every server function, except the public `getSession` and
  `getSignInOptions`, unless the session's member is still active. The root route sends anyone not
  signed in to `/sign-in`, but that only decides what to show: the middleware is what protects the
  data. Each change to the household is passed the signed-in member's id as the actor, and
  AccountManager refuses it unless that actor is an active manager.
- **The first manager.** Anyone whose email is in `BOOTSTRAP_MANAGER_EMAILS` (compared without case)
  becomes a manager the first time they sign in, without an invitation: a member is made on the
  spot, bound to their object id, with the first unused color. If an active member already has the
  email, they're refused and must be invited instead. Refused sign-ins are logged with the email and
  object id Entra sent, so a manager can tell which email to invite.
- **Inviting.** With an email, `UserAccessMembers.invite` stores the email (refused if an active member
  has it), then calls Microsoft Graph's `POST /invitations` with an app-only token (client
  credentials) and `sendInvitationMessage`: Entra creates the guest (or returns the user already in
  the tenant) and emails the invitation, which lands the guest on Skippy's origin. The member is
  then bound to that user's object id, and `invited_at` is set. Each step is safe to repeat, which
  is how "send again" works. If a removed member still holds that object id, it is released to the
  new member first.
- **Removing.** `UserAccessMembers.remove`, in one transaction: the member's status becomes
  `removed` and their email is cleared; every linked account loses its credential and scopes and
  becomes `removing` (events removed) or `disconnected` (events kept). Then, only if Skippy invited
  the member, it asks Graph for the user and deletes it only if its `userType` is `Guest`: a member
  of the tenant (someone with a hero4hire account) is never deleted. If Graph refuses, the member is
  removed anyway and AccountManager logs a warning; the guest is left for you to delete by hand.
- **Without Entra, nothing reaches it.** With no `ENTRA_*` settings, UserAccessMembers's directory is local:
  inviting binds the member to `dev:<email>`, which dev sign-in produces, and removing deletes
  nothing. `just uat` never gets the Entra settings, even when they are configured. And the Graph
  directory itself refuses to invite a reserved test address (`.test`, `.example`, `.invalid`,
  `.localhost`, `example.com`/`.net`/`.org`), so a test run configured with Entra by mistake can't
  fill the tenant with guests.

## Data

The `user.members` table ([schema](../../30_Packages/30-skippy-user-access-postgres/src/schema.ts)),
one row per member, ever. A removed member's row stays, because events and their history refer to
it.

| Column                     | Meaning                                                                                                                                                                                                  |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `display_name`             | The name shown everywhere.                                                                                                                                                                               |
| `email`                    | The invited email. No two active members share one, whatever its case. Cleared on removal.                                                                                                               |
| `entra_object_id`          | Unique: the Entra user (`oid`) the member signs in as; `dev:<email>` without Entra. Kept on removal, so sign-in can tell a removed member from a stranger, until a new member is bound to the same user. |
| `role`                     | `manager` or `member` (the default).                                                                                                                                                                     |
| `color`                    | A palette name; the UI owns the hex. A color outside today's palette shows as slate.                                                                                                                     |
| `status`                   | `active` or `removed`.                                                                                                                                                                                   |
| `invited_at`               | When Skippy last sent an invitation. Set means Skippy invited them, so removal may delete the guest.                                                                                                     |
| `signed_in_at`             | The last sign-in. Set means the member shows as "Signed in" and their email can't change.                                                                                                                |
| `created_by`, `updated_by` | The member who made the change; none for a bootstrap manager.                                                                                                                                            |

A member with no `entra_object_id` shows as "Can't sign in"; one with an object id but no `signed_in_at` is
"Invited". A linked account (`user.accounts`) of a member removed with their events kept is `disconnected`:
its credential is gone and it never syncs again.

## Setup

Entra is one of the things Skippy needs set up once; the rest (Google Calendar, Apple, the
keys) is in [SystemSetup.md](../../SystemSetup.md).

You need to be a Global Administrator (or Application Administrator plus Privileged Role
Administrator, for the consent) in the tenant. The `az` commands below run as you.

### The short way: `just entra`

```sh
just entra setup --manager-email you@example.com
```

does steps 1, 2 and 4 below: it creates (or updates) the `Skippy` app registration, its client
secret (straight into the Aspire secrets), the Graph permissions and admin consent, and stores the
settings. It is safe to run again. Options: `--rotate-secret` replaces the client secret,
`--invite-only` grants only `User.Invite.All`. `just entra teardown` deletes the app registration
and those secrets (guests stay in the tenant). Google federation (step 3) is still yours to do.

The steps it runs, by hand:

### 1. The app registration

```sh
TENANT=f6821287-a91f-47bc-8ab5-3125ca123350   # hero4hire
az login --tenant $TENANT
az ad app create --display-name Skippy --sign-in-audience AzureADMyOrg \
  --web-redirect-uris http://localhost:5180/auth/callback \
  --optional-claims '{"idToken":[{"name":"email","essential":false},{"name":"preferred_username","essential":false}]}'
```

Note its `appId`. Add a deployed Skippy's `https://…/auth/callback` to the redirect URIs as well.
Entra compares them exactly, so the one you give Skippy must match.

Then create the service principal and a client secret:

```sh
az ad sp create --id <appId>
ENTRA_SECRET=$(az ad app credential reset --id <appId> --display-name skippy --years 1 --query password -o tsv) \
  && aspire secret set Parameters:entra-client-secret --envvar ENTRA_SECRET --apphost 50_Infrastructure/apphost
unset ENTRA_SECRET
```

The secret goes straight into the apphost's secrets without being shown. (`aspire secret set` doesn't
read a piped value, so it takes it from the variable.) The reset replaces the app's existing secrets,
so running it again is also how you recover from a secret that got lost, and how you renew it when it
expires.

### 2. Graph permissions, for invitations

Skippy invites and removes guests with **application** permissions, granted with admin consent:

| Permission           | Why                                                                            |
| -------------------- | ------------------------------------------------------------------------------ |
| `User.Invite.All`    | Invite a guest (`POST /invitations`).                                          |
| `User.ReadWrite.All` | Check that a user is a guest, and delete the guest when the member is removed. |

```sh
GRAPH=00000003-0000-0000-c000-000000000000
az ad app permission add --id <appId> --api $GRAPH \
  --api-permissions 09850681-111b-4a89-9bed-3f2cae46d706=Role 741f803b-c850-494e-b5df-cde7c675a1ca=Role
az ad app permission admin-consent --id <appId>
```

Check that the grant took: `az rest --url https://graph.microsoft.com/v1.0/servicePrincipals/<sp object id>/appRoleAssignments`
should list both roles. `admin-consent` can return without granting anything; then grant it in
the Entra admin center (App registrations → Skippy → API permissions → Grant admin consent), or let
`just entra setup` do it: it posts the app role assignments directly.

`User.ReadWrite.All` lets Skippy change or delete **any** user in the tenant. Skippy's code only
deletes guests it invited, but the permission is that broad, so keep the client secret safe. Without
it, invitations still work (with `User.Invite.All` alone), and removing a member leaves the guest in
Entra for you to delete by hand; Skippy logs a warning.

### 3. Google federation

So Gmail guests can sign in with Google rather than an emailed code:

1. In Google Cloud (the same project as the calendar client is fine), create an **OAuth client ID**
   of type **Web application**, named "Skippy sign-in", with these **Authorized redirect URIs**:

   ```text
   https://login.microsoftonline.com/te/f6821287-a91f-47bc-8ab5-3125ca123350/oauth2/authresp
   https://login.microsoftonline.com/te/beolsonhero4hire.onmicrosoft.com/oauth2/authresp
   ```

2. In the Entra admin center, open **External Identities → All identity providers → Google**, and
   enter its client ID and secret.

Guests who already redeemed an invitation with an emailed code (such as an existing Gmail guest)
keep signing in that way. Guests invited after this sign in with Google.

### 4. Give Skippy the settings

```sh
aspire secret set Parameters:entra-tenant-id f6821287-a91f-47bc-8ab5-3125ca123350 --apphost 50_Infrastructure/apphost
aspire secret set Parameters:entra-client-id <appId> --apphost 50_Infrastructure/apphost
aspire secret set Parameters:entra-redirect-uri http://localhost:5180/auth/callback --apphost 50_Infrastructure/apphost
aspire secret set Parameters:bootstrap-manager-email beolson@hero4hire.com --apphost 50_Infrastructure/apphost
```

When `entra-client-id` and `entra-redirect-uri` are set, the apphost passes the four `ENTRA_*`
settings to `web`, `worker` and `startup`, and pins the web app to the redirect URI's port (5180;
use the same port as Google Calendar's redirect URI). Restart `just dev` after changing them.

`session-key`, which seals the session cookie, is generated by the apphost on its first run and kept
in its secrets. Changing it signs everyone out.

## Without Entra: dev sign-in

With no Entra settings, `just dev` still works: the sign-in page offers **Dev sign-in**, which signs
in as any email that a manager invited (or a bootstrap email) without asking anyone. Invitations
don't reach Entra then: UserAccessMembers binds the member to `dev:<email>`, which dev sign-in produces.

Dev sign-in exists only in a dev build (`import.meta.env.DEV`) with `AUTH_DEV_LOGIN=true`, which the
apphost sets for `just dev` and `just uat`. A production build compiles it out: `/auth/dev-login`
answers 404, whatever the environment says. `just uat` never uses Entra, even when it is configured: the apphost leaves the Entra settings out, and UserAccessMembers never invites a reserved test address (`.test`, `example.com`, …) through Graph. UAT signs in this way as `uat-manager@skippy.test`, a
bootstrap email the apphost adds; `.test` is a reserved domain, so no real person has it.

## Settings

| Variable                   | Apps      | Meaning                                                                         |
| -------------------------- | --------- | ------------------------------------------------------------------------------- |
| `ENTRA_TENANT_ID`          | all       | The tenant. ID tokens must carry it as `tid`.                                   |
| `ENTRA_CLIENT_ID`          | all       | The app registration.                                                           |
| `ENTRA_CLIENT_SECRET`      | all       | Its secret: for sign-in (web) and Graph (UserAccessMembers).                    |
| `ENTRA_REDIRECT_URI`       | all       | The registered callback. Its origin is where invited guests land.               |
| `BOOTSTRAP_MANAGER_EMAILS` | all       | Comma-separated: who becomes a manager on first sign-in, without an invitation. |
| `SESSION_KEY`              | web       | Seals the session cookie: a random string of at least 32 characters.            |
| `AUTH_DEV_LOGIN`           | web (dev) | `true` turns on dev sign-in, in a dev build only.                               |

Without all four `ENTRA_*` settings, sign-in with Entra is off and the directory is local.

## Not supported

- **One household.** Every member is in it; there is no second household, and no one belongs to
  several.
- **Two roles.** A manager changes the household; a member only sees it. Members can't change even
  their own name or color.
- **Only the hero4hire tenant.** Someone signs in as a tenant member or as a guest a manager invited;
  there is no self-sign-up and no other tenant.
- **No undo of a removal.** A removed member is added again as a new member; their old events,
  tags and linked accounts stay with the removed one.
- **No email change after sign-in.** To move a member to another email, remove them and add them
  again.

## Known gaps

- **Bulk changes aren't atomic.** They run one command per member from the browser; leaving the page
  midway leaves the rest undone.
- **The session isn't revoked on sign-out.** Signing out deletes the cookie in the browser, but a
  copy of it stays valid for its 30 days, unless the member is removed or `SESSION_KEY` changes.
- **The session's object id isn't checked.** Each request checks only that the session's member id
  is an active member; the Entra object id in the cookie is kept but not compared.
- **A guest Graph won't delete stays in Entra.** With `--invite-only`, or if Graph fails, removing a
  member leaves their guest for you to delete by hand; only a warning in the logs says so.
- **"Invited" doesn't track the invitation.** It means Skippy sent one and the member hasn't signed
  in to Skippy yet; whether they redeemed it in Entra isn't known.

## Why it works this way

- **The existing hero4hire workforce tenant, with B2B guests**, not a new customer (External ID)
  tenant: the tenant was already there to use. Household members outside it are guests that Entra
  invites by email, and Google federation lets Gmail users sign in with the account they have.
- **Roles and colors live in Skippy's database**, not in Entra app roles or groups: managers manage
  the household from the app, and Entra only answers who signed in.
- **Skippy deletes only guests it invited**, and checks `userType` before it does: the Graph
  permission it needs (`User.ReadWrite.All`) would let it delete anyone in the tenant.
- **Actor ids are passed explicitly** (`members.add(actorId, …)`, and on to UserAccessMembers), not read
  from an ambient session: the services know nothing about cookies, check the actor's role
  themselves, and record who made each change.
- **OIDC and the cookie are plumbing** in `40_Ifx/auth` and the web app, not services: they hold no
  household rules, which stay in AccountManager.
- **The middleware protects the data**, not the routes: server functions can be called directly, so
  a route guard alone wouldn't.
