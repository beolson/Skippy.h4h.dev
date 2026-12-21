# System setup

What you configure and provide so members can sign in and the shared calendar can link Google and
iCloud accounts. Without any of it, Skippy still runs in development: dev sign-in lets invited
members in, they keep events created in the app, and iCloud linking works. Signing in with Entra
needs the app registration in [10_Docs/features/sign-in/README.md](10_Docs/features/sign-in/README.md); Google linking needs the
OAuth client described below.

| What                                                         | Who provides it                     | Needed for                                      |
| ------------------------------------------------------------ | ----------------------------------- | ----------------------------------------------- |
| [Entra app registration](10_Docs/features/sign-in/README.md) | You, once, in the hero4hire tenant  | Signing in, and inviting household members      |
| Session key                                                  | Generated for you by the apphost    | Sealing the sign-in cookie                      |
| [Credentials key](#credentials-key)                          | Generated for you by the apphost    | Storing linked accounts' credentials, encrypted |
| [Google OAuth client](#google-calendar)                      | You, once, in Google Cloud          | Linking Google Calendar accounts                |
| [Apple app-specific passwords](#icloud-calendar)             | Each member, for their own Apple ID | Linking iCloud calendars                        |

The apphost (`50_Infrastructure/apphost/apphost.mts`) reads these from its Aspire secrets and passes
them to `startup`, `worker` and `web`. The commands below run from the repository root. Leave out a
secret's value and `aspire secret set` prompts for it, which keeps it out of your shell history.

## Credentials key

Linked accounts' credentials (Google refresh tokens, Apple app-specific passwords) are stored
encrypted with AES-256-GCM. The key is derived from the `credentials-key` parameter. The apphost
generates a random 64-character value the first time it runs and keeps it in its secrets, so there
is nothing to do for development.

- **Keep it.** If the key is lost or changed, the stored credentials can't be read, and every member
  has to link their accounts again. Their events stay until the next sync fails.
- **See it** with `aspire secret get Parameters:credentials-key --apphost 50_Infrastructure/apphost`.
- **Set your own** (any random string of at least 32 characters) before the first run, or to move an
  installation:

  ```sh
  aspire secret set Parameters:credentials-key --apphost 50_Infrastructure/apphost
  # paste, for example, the output of: openssl rand -base64 48
  ```

## Google Calendar

Skippy reads Google calendars with OAuth: each member signs in with Google and allows read-only
access to their calendars. For that, Google needs to know the app. You register it once, in a Google
Cloud project of your own.

### 1. Create the project and enable the API

1. Open <https://console.cloud.google.com/> and create a project, for example "Skippy".
2. Go to **APIs & Services → Library**, find **Google Calendar API** and click **Enable**.

### 2. Configure the consent screen

Go to **APIs & Services → OAuth consent screen** (shown as **Google Auth Platform** in newer
consoles).

1. **App name**: Skippy. **User support email** and **developer contact**: your own address.
2. **Audience**: **External**, unless every member is in your Google Workspace organization, in
   which case **Internal** is simpler and has no test-user limit.
3. **Data access** (scopes): add
   - `https://www.googleapis.com/auth/calendar.readonly`, to read calendars and events;
   - `openid` and `email`, so Skippy can show which Google account was linked.
4. **Test users** (External only): add the Google account of every household member who will link
   Google. Only these accounts can link while the app is in testing.

> **Testing mode expires links after 7 days.** While an External app's publishing status is
> **Testing**, Google expires its refresh tokens after a week: the account shows **Needs
> reconnecting** and its member links it again. To stop that, click **Publish app**. Because
> `calendar.readonly` is a sensitive scope, members then see a "Google hasn't verified this app"
> warning when linking (**Advanced → Go to Skippy** continues). Google's verification only matters if
> you open Skippy to more than 100 users.

### 3. Create the OAuth client

Go to **APIs & Services → Credentials → Create credentials → OAuth client ID**.

1. **Application type**: **Web application**. **Name**: Skippy.
2. **Authorized redirect URIs**: add the address Google sends members back to after they allow
   access. It is the web app's address followed by `/accounts/google/callback`. For development:

   ```text
   http://localhost:5180/accounts/google/callback
   ```

   Google compares it exactly (scheme, host, port and path), so it must match the value you give
   Skippy in the next step. For a deployed Skippy, add its public HTTPS address as well, for example
   `https://skippy.example.home/accounts/google/callback`.

3. Click **Create**, and copy the **Client ID** and **Client secret**.

### 4. Give Skippy the client

```sh
aspire secret set Parameters:google-client-id --apphost 50_Infrastructure/apphost
aspire secret set Parameters:google-client-secret --apphost 50_Infrastructure/apphost
aspire secret set Parameters:google-redirect-uri http://localhost:5180/accounts/google/callback --apphost 50_Infrastructure/apphost
```

When `google-client-id` and `google-redirect-uri` are set, the apphost passes all three to the apps
and **pins the web app to the redirect URI's port** (5180 above). Open Skippy at that address, for
example <http://localhost:5180>: Google sends the browser back to it. Restart `just dev` after
changing them.

### 5. Link an account

In Skippy, sign in, open **Accounts** and click **Link Google Calendar**. Google asks you to
allow read-only access. After it sends you back, click **Find calendars**, tick the calendars the
household should see, and **Save**. The first sync runs at once; after that, every account syncs on
its own schedule (15 minutes by default).

## iCloud Calendar

Apple has no OAuth for calendars. Each member links iCloud with their Apple ID and an
**app-specific password**, which only works for calendar, contacts and mail access, and which they
can revoke at any time. There is nothing to configure in Skippy or at Apple for the system as a
whole.

Each member:

1. Makes sure their Apple ID has two-factor authentication on (app-specific passwords need it).
2. Signs in at <https://account.apple.com>, opens **Sign-In and Security → App-Specific Passwords**,
   and generates one named "Skippy". Apple shows it once, as `xxxx-xxxx-xxxx-xxxx`. See
   <https://support.apple.com/en-us/102654>.
3. In Skippy, opens **Accounts**, clicks **Link iCloud Calendar**, and enters their Apple ID and the
   password. Skippy checks it with iCloud before saving it, encrypted, and never shows it again.
4. Clicks **Find calendars**, ticks the calendars to share, and **Save**s.

If the member later revokes the password or changes their Apple ID password (which revokes every
app-specific password), the account shows **Needs reconnecting**. They make a new password and link
again.

## Environment variables

`just dev` and `just uat` go through the apphost, which sets everything above from its secrets. This
is every variable the apps read, for running one on its own:

| Variable                   | Apps                 | Required   | Meaning                                                                                                                                       |
| -------------------------- | -------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `DB_URI`                   | all                  | yes        | The Postgres connection string.                                                                                                               |
| `LOG_LEVEL`                | all                  | no         | Minimum Effect log level; `Info` by default.                                                                                                  |
| `CREDENTIALS_KEY`          | all                  | yes        | The credentials key: a random string of at least 32 characters.                                                                               |
| `CREDENTIALS_KEY_ID`       | all                  | no         | The key's id, stored with every ciphertext; `k1` by default.                                                                                  |
| `GOOGLE_CLIENT_ID`         | all                  | for Google | The OAuth client's id.                                                                                                                        |
| `GOOGLE_CLIENT_SECRET`     | all                  | for Google | The OAuth client's secret.                                                                                                                    |
| `GOOGLE_REDIRECT_URI`      | all                  | for Google | The registered redirect URI. Google is offered only when all three are set.                                                                   |
| `REQUIRED_FEATURES`        | web                  | no         | What every connection must allow, comma-separated; `calendar.read` by default.                                                                |
| `ENTRA_TENANT_ID`          | all                  | for Entra  | The tenant. ID tokens must carry it as `tid`.                                                                                                 |
| `ENTRA_CLIENT_ID`          | all                  | for Entra  | The app registration.                                                                                                                         |
| `ENTRA_CLIENT_SECRET`      | all                  | for Entra  | Its secret: for sign-in (web) and Graph (UserAccessMembers).                                                                                  |
| `ENTRA_REDIRECT_URI`       | all                  | for Entra  | The registered callback. Its origin is where invited guests land.                                                                             |
| `BOOTSTRAP_MANAGER_EMAILS` | all                  | no         | Comma-separated: who becomes a manager on first sign-in, without an invitation.                                                               |
| `SESSION_KEY`              | web                  | yes        | Seals the session cookie: a random string of at least 32 characters.                                                                          |
| `AUTH_DEV_LOGIN`           | web (dev)            | no         | `true` turns on dev sign-in, in a dev build only.                                                                                             |
| `S3_ENDPOINT`              | startup, web, worker | yes        | The S3 endpoint photos are kept at, such as Garage's S3 API.                                                                                  |
| `S3_REGION`                | startup, web, worker | no         | The bucket's region; `garage` by default.                                                                                                     |
| `S3_ACCESS_KEY_ID`         | startup, web, worker | yes        | The access key's id.                                                                                                                          |
| `S3_SECRET_ACCESS_KEY`     | startup, web, worker | yes        | The access key's secret.                                                                                                                      |
| `S3_BUCKET`                | startup, web, worker | yes        | The bucket. `startup` makes it if it isn't there.                                                                                             |
| `HOUSEHOLD_TIME_ZONE`      | web, worker          | no         | The household's IANA time zone, such as `America/Chicago`, for todos' today: due, overdue, expired and repeats. The server's zone by default. |

Locally, Aspire runs [Garage](https://garagehq.deuxfleurs.fr/) (`50_Infrastructure/garage/garage.toml`) with one node and its data in the `skippy-garage` volume, makes a key for each run and sets the `S3_*` variables; there is nothing to set up. Elsewhere, give the apps a bucket and a key that can read and write it.

`startup` needs the credentials key too, because it builds the same services to migrate their
tables. Without all four `ENTRA_*` settings, sign-in with Entra is off and the directory is local.

## Before Skippy leaves the house

Members sign in with Entra, and only invited members get in. Serve Skippy over HTTPS when it is
reachable from anywhere but your machine: the session cookie is marked `Secure` only over https.
Dev sign-in is compiled out of production builds.
