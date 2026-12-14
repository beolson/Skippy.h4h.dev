import { DatabaseUtility } from "@h4hkit/skippy-database-utility-contract";
import {
  UserAccessAccounts,
  UserAccessCredentials,
  UserAccessError,
  UserAccessMembers,
} from "@h4hkit/skippy-user-access-contract";
import { ResourceAccess } from "@h4hkit/service-ifx";
import { Config, Effect, Option } from "effect";
import { FetchHttpClient } from "effect/http";
import { makeAccounts } from "./accounts";
import { keyFromSecret, makeCipher } from "./crypto";
import { makeCredentials } from "./credentials";
import { type GraphDirectoryConfig, localDirectory, makeGraphDirectory } from "./graph-directory";
import { makeMembers } from "./members";
import { UserStore } from "./store";

/** Google's client, when all three settings are there; the app runs without it. */
const GoogleConfig = Config.all({
  clientId: Config.option(Config.String("GOOGLE_CLIENT_ID")),
  clientSecret: Config.option(Config.Redacted("GOOGLE_CLIENT_SECRET")),
  redirectUri: Config.option(Config.String("GOOGLE_REDIRECT_URI")),
}).pipe(Config.map(Option.all));

/**
 * The Entra directory, when the app's registration is configured (`ENTRA_TENANT_ID`,
 * `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`, and `ENTRA_REDIRECT_URI`, whose origin invited guests
 * land on); without it, the local directory of dev and UAT.
 */
const EntraConfig = Config.all({
  tenantId: Config.option(Config.String("ENTRA_TENANT_ID")),
  clientId: Config.option(Config.String("ENTRA_CLIENT_ID")),
  clientSecret: Config.option(Config.Redacted("ENTRA_CLIENT_SECRET")),
  appUrl: Config.option(
    Config.String("ENTRA_REDIRECT_URI").pipe(Config.map((uri) => `${new URL(uri).origin}/`)),
  ),
}).pipe(Config.map((each): Option.Option<GraphDirectoryConfig> => Option.all(each)));

/** `UserAccessMembers` in Postgres, through `DatabaseUtility`; the Entra directory over fetch. */
export const UserAccessMembersPostgres = ResourceAccess.layer(
  UserAccessMembers,
  Effect.gen(function* () {
    const { drizzle: db } = yield* DatabaseUtility;
    const entra = yield* EntraConfig;
    const directory = yield* Option.match(entra, {
      onNone: () => Effect.succeed(localDirectory),
      onSome: (config) => makeGraphDirectory(config, FetchHttpClient.layer),
    });
    return makeMembers(new UserStore(db), directory);
  }),
);

/** `UserAccessAccounts` in Postgres, through `DatabaseUtility`. */
export const UserAccessAccountsPostgres = ResourceAccess.layer(
  UserAccessAccounts,
  Effect.map(DatabaseUtility, ({ drizzle }) => makeAccounts(new UserStore(drizzle))),
);

/**
 * `UserAccessCredentials` in Postgres, through `DatabaseUtility`; Google and iCloud over fetch. The
 * only layer that needs `CREDENTIALS_KEY`.
 */
export const UserAccessCredentialsPostgres = ResourceAccess.layer(
  UserAccessCredentials,
  Effect.gen(function* () {
    const { drizzle: db } = yield* DatabaseUtility;
    const google = yield* GoogleConfig;
    const key = yield* keyFromSecret(
      yield* Config.String("CREDENTIALS_KEY_ID").pipe(Config.withDefault("k1")),
      yield* Config.Redacted("CREDENTIALS_KEY"),
    ).pipe(
      Effect.mapError(
        () =>
          new UserAccessError({
            message:
              "CREDENTIALS_KEY must be a random secret of at least 32 characters, with a plain key id.",
          }),
      ),
    );
    return makeCredentials(new UserStore(db), {
      cipher: makeCipher(key),
      google,
      http: FetchHttpClient.layer,
    });
  }),
);
