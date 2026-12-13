# Sign-in and the household

Members sign in with **Microsoft Entra**, in the hero4hire workforce tenant. Household members who
aren't part of the tenant are **B2B guests**: a manager invites them from Skippy, Entra emails them
the invitation, and they sign in with **Google** (through the tenant's Google federation) or with a
one-time code Entra emails them. Skippy decides who is in the household and what they may do; Entra
only says who signed in.

## How it works

- **Signing in.** `/auth/login` sends the browser to Entra (the OIDC authorization code flow, with
  PKCE, as a confidential client). Entra sends it back to `/auth/callback`, where the web server
  redeems the code, validates the ID token (signature, issuer, audience, expiry, nonce, and that
  `tid` is our tenant), and drops the tokens. `AccountManager.signIn` finds the member bound to the
  user's object id (`oid`). The browser gets one cookie, `skippy-session`: `HttpOnly`, `SameSite=Lax`,
  `Secure` over https, sealed (encrypted and authenticated) with `SESSION_KEY`, holding only the
  member's id and object id, for 30 days. The code is in `40_Ifx/auth` (OIDC and sealing, nothing
  about the household) and `20_Apps/skippy-web/src/server/auth.ts`.
- **Every request is checked on the server.** A global server-function middleware
  (`src/server/middleware.ts`) refuses every server function, except the public `getSession` and
  `getSignInOptions`, unless the session's member is still active. The root route sends anyone not
  signed in to `/sign-in`, but that only decides what to show: the middleware is what protects the
  data.
- **The first manager.** Anyone whose email is in `BOOTSTRAP_MANAGER_EMAILS` becomes a manager the
  first time they sign in, without an invitation. Set yours as `bootstrap-manager-email`.
- **Inviting.** A manager adds a member on the **Household** page, with an email or without one. With
  an email, UserAccess calls Microsoft Graph's invitation API: Entra creates the guest (or finds the
  user already in the tenant) and emails the invitation, and the member is bound to that user's
  object id. A member without an email, such as a young child, can't sign in, but can be tagged on
  events and has a color. Anyone else who signs in through Entra is turned away: "You haven't been
  invited".
- **Managers** can add, invite (or invite again), rename, recolor and remove members, and make others
  managers. The household always keeps at least one manager, and no one can remove themselves.
- **Removing a member** stops them at once: their next request goes to sign-in, and signing in again
  says they're no longer a member. Their linked calendars stop syncing, and their credentials are
  wiped. The manager chooses what happens to their events: **keep** them (they stay, tagged as
  before), or **remove** them (a queued job, `remove-member`, removes their accounts' events, takes
  their tag off shared events, and deletes events no one else is on, recoverably). If the member was
  a guest Skippy invited, the guest is deleted from Entra too. A member of the tenant (someone with a
  hero4hire account) is never deleted from Entra by Skippy.

## Setting up Entra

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
don't reach Entra then: UserAccess binds the member to `dev:<email>`, which dev sign-in produces.

Dev sign-in exists only in a dev build (`import.meta.env.DEV`) with `AUTH_DEV_LOGIN=true`, which the
apphost sets for `just dev` and `just uat`. A production build compiles it out: `/auth/dev-login`
answers 404, whatever the environment says. `just uat` never uses Entra, even when it is configured: the apphost leaves the Entra settings out, and UserAccess never invites a reserved test address (`.test`, `example.com`, …) through Graph. UAT signs in this way as `uat-manager@skippy.test`, a
bootstrap email the apphost adds; `.test` is a reserved domain, so no real person has it.

## Settings

| Variable                   | Apps      | Meaning                                                                         |
| -------------------------- | --------- | ------------------------------------------------------------------------------- |
| `ENTRA_TENANT_ID`          | all       | The tenant. ID tokens must carry it as `tid`.                                   |
| `ENTRA_CLIENT_ID`          | all       | The app registration.                                                           |
| `ENTRA_CLIENT_SECRET`      | all       | Its secret: for sign-in (web) and Graph (UserAccess).                           |
| `ENTRA_REDIRECT_URI`       | all       | The registered callback. Its origin is where invited guests land.               |
| `BOOTSTRAP_MANAGER_EMAILS` | all       | Comma-separated: who becomes a manager on first sign-in, without an invitation. |
| `SESSION_KEY`              | web       | Seals the session cookie: a random string of at least 32 characters.            |
| `AUTH_DEV_LOGIN`           | web (dev) | `true` turns on dev sign-in, in a dev build only.                               |

Without all four `ENTRA_*` settings, sign-in with Entra is off and the directory is local.
