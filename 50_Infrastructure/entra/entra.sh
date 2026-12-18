#!/usr/bin/env bash
# Sets up, or tears down, Skippy's sign-in in the Entra tenant, and the apphost's Aspire secrets
# for it. See 10_Docs/features/sign-in/README.md for what each step is for.
#
#   just entra setup --manager-email you@example.com   # create or update everything
#   just entra setup --rotate-secret                   # also replace the client secret
#   just entra teardown                                # delete the app registration and secrets
#
# Sign in to the tenant with az first, as a Global Administrator (admin consent needs one); the
# script only checks that az is signed in to the right tenant. Setup is safe to run
# again: it finds the app registration by name and brings it up to date.
set -euo pipefail

TENANT_ID="${ENTRA_TENANT_ID:-f6821287-a91f-47bc-8ab5-3125ca123350}" # hero4hire
APP_NAME="${ENTRA_APP_NAME:-Skippy}"
REDIRECT_URI="${ENTRA_REDIRECT_URI:-http://localhost:5180/auth/callback}"
APPHOST="$(cd "$(dirname "${BASH_SOURCE[0]}")/../apphost" && pwd)"

GRAPH=00000003-0000-0000-c000-000000000000
USER_INVITE_ALL=09850681-111b-4a89-9bed-3f2cae46d706
USER_READWRITE_ALL=741f803b-c850-494e-b5df-cde7c675a1ca
SECRETS=(entra-tenant-id entra-client-id entra-client-secret entra-redirect-uri bootstrap-manager-email)

usage() {
  cat <<EOF
Usage: $(basename "$0") setup [--manager-email EMAIL] [--rotate-secret] [--invite-only]
       $(basename "$0") teardown [--yes]

setup     Creates (or updates) the "$APP_NAME" app registration in tenant $TENANT_ID, with
          redirect URI $REDIRECT_URI, a client secret and the Graph permissions,
          grants admin consent, and stores the settings in the apphost's Aspire secrets.
  --manager-email EMAIL  Who becomes the household's first manager on first sign-in.
  --rotate-secret        Replace the client secret even if one is already stored.
  --invite-only          Grant only User.Invite.All, not User.ReadWrite.All. Removing a member
                         then leaves their guest account in Entra, for you to delete by hand.

teardown  Deletes the app registration (and its service principal and consent) and the Aspire
          secrets setup stored. Guest users it invited stay in the tenant.
  --yes                  Don't ask for confirmation.

Environment: ENTRA_TENANT_ID, ENTRA_APP_NAME, ENTRA_REDIRECT_URI override the defaults above.
EOF
}

say() { printf '\033[1m==> %s\033[0m\n' "$*"; }

aspire_secret() { aspire secret "$@" --apphost "$APPHOST" --non-interactive --nologo >/dev/null; }

require_tools() {
  for tool in az aspire; do
    command -v "$tool" >/dev/null || { echo "$tool isn't installed." >&2; exit 1; }
  done
}

check_tenant() {
  local current
  current="$(az account show --query tenantId -o tsv 2>/dev/null || true)"
  if [[ -z "$current" ]]; then
    echo "You aren't signed in to az. Run: az login --tenant $TENANT_ID --allow-no-subscriptions" >&2
    exit 1
  fi
  if [[ "$current" != "$TENANT_ID" ]]; then
    echo "az is signed in to tenant $current, not $TENANT_ID. Switch with:" \
      "az login --tenant $TENANT_ID --allow-no-subscriptions" >&2
    exit 1
  fi
}

find_app() {
  az ad app list --filter "displayName eq '$APP_NAME'" --query "[0].appId" -o tsv
}

setup() {
  local manager_email="" rotate=false invite_only=false
  while (($#)); do
    case "$1" in
      --manager-email) manager_email="${2:?--manager-email needs a value}"; shift 2 ;;
      --rotate-secret) rotate=true; shift ;;
      --invite-only) invite_only=true; shift ;;
      *) usage >&2; exit 2 ;;
    esac
  done
  require_tools
  check_tenant

  local app_id
  app_id="$(find_app)"
  if [[ -z "$app_id" ]]; then
    say "Creating the app registration \"$APP_NAME\""
    app_id="$(az ad app create --display-name "$APP_NAME" --sign-in-audience AzureADMyOrg \
      --query appId -o tsv)"
  else
    say "Updating the app registration \"$APP_NAME\" ($app_id)"
  fi
  # Keep any redirect URIs already registered (such as a deployed Skippy's), and add ours.
  local -a uris
  mapfile -t uris < <(az ad app show --id "$app_id" --query "web.redirectUris[]" -o tsv)
  [[ " ${uris[*]} " == *" $REDIRECT_URI "* ]] || uris+=("$REDIRECT_URI")
  az ad app update --id "$app_id" --web-redirect-uris "${uris[@]}" \
    --optional-claims '{"idToken":[{"name":"email","essential":false},{"name":"preferred_username","essential":false}]}'

  if ! az ad sp show --id "$app_id" >/dev/null 2>&1; then
    say "Creating its service principal"
    az ad sp create --id "$app_id" >/dev/null
  fi

  if $rotate || ! aspire_secret get Parameters:entra-client-secret 2>/dev/null; then
    say "Creating a client secret, straight into the Aspire secrets"
    # Replaces the app's other secrets: a lost one stops working.
    ENTRA_SECRET="$(az ad app credential reset --id "$app_id" --display-name skippy --years 1 \
      --query password -o tsv 2>/dev/null)"
    export ENTRA_SECRET
    aspire_secret set Parameters:entra-client-secret --envvar ENTRA_SECRET
    unset ENTRA_SECRET
  else
    say "Keeping the stored client secret (--rotate-secret replaces it)"
  fi

  say "Granting the Graph permissions"
  local -a wanted=("$USER_INVITE_ALL")
  $invite_only || wanted+=("$USER_READWRITE_ALL")
  local -a roles=()
  local role
  for role in "${wanted[@]}"; do roles+=("$role=Role"); done
  # What the app asks for (shown in the portal). Replaced, so --invite-only drops ReadWrite.
  az ad app permission delete --id "$app_id" --api "$GRAPH" >/dev/null 2>&1 || true
  az ad app permission add --id "$app_id" --api "$GRAPH" --api-permissions "${roles[@]}" \
    >/dev/null 2>&1
  # The grants themselves (admin consent), made directly: `az ad app permission admin-consent`
  # can return without granting anything.
  local sp_id graph_sp_id assigned
  sp_id="$(az ad sp show --id "$app_id" --query id -o tsv)"
  graph_sp_id="$(az ad sp show --id "$GRAPH" --query id -o tsv)"
  local assignments="https://graph.microsoft.com/v1.0/servicePrincipals/$sp_id/appRoleAssignments"
  for role in "$USER_INVITE_ALL" "$USER_READWRITE_ALL"; do
    assigned="$(az rest --method GET --url "$assignments" \
      --query "value[?appRoleId=='$role' && resourceId=='$graph_sp_id'].id | [0]" -o tsv)"
    if [[ " ${wanted[*]} " == *" $role "* ]]; then
      [[ -n "$assigned" ]] || az rest --method POST --url "$assignments" \
        --headers Content-Type=application/json \
        --body "{\"principalId\":\"$sp_id\",\"resourceId\":\"$graph_sp_id\",\"appRoleId\":\"$role\"}" \
        >/dev/null
    elif [[ -n "$assigned" ]]; then
      az rest --method DELETE --url "$assignments/$assigned" >/dev/null
    fi
  done
  for role in "${wanted[@]}"; do
    assigned="$(az rest --method GET --url "$assignments" \
      --query "value[?appRoleId=='$role'].id | [0]" -o tsv)"
    if [[ -z "$assigned" ]]; then
      echo "Graph permission $role wasn't granted. Grant admin consent in the Entra admin" \
        "center: App registrations → $APP_NAME → API permissions." >&2
      exit 1
    fi
  done
  echo "Granted: User.Invite.All$($invite_only || echo ", User.ReadWrite.All")"
  echo "(A new grant can take a few minutes to reach the tokens Skippy gets.)"

  say "Storing the settings in the Aspire secrets"
  aspire_secret set Parameters:entra-tenant-id "$TENANT_ID"
  aspire_secret set Parameters:entra-client-id "$app_id"
  aspire_secret set Parameters:entra-redirect-uri "$REDIRECT_URI"
  if [[ -n "$manager_email" ]]; then
    aspire_secret set Parameters:bootstrap-manager-email "$manager_email"
  elif ! aspire_secret get Parameters:bootstrap-manager-email 2>/dev/null; then
    echo "No first manager set: run again with --manager-email, or no one can sign in (every" \
      "sign-in is refused as not invited)." >&2
    exit 1
  fi

  cat <<EOF

Done. Restart \`just dev\`, open http://localhost:5180 and sign in.
Still yours to do once: Google federation (10_Docs/features/sign-in/README.md, step 3), so Gmail guests can
sign in with Google instead of an emailed code.
EOF
}

teardown() {
  local yes=false
  while (($#)); do
    case "$1" in
      --yes) yes=true; shift ;;
      *) usage >&2; exit 2 ;;
    esac
  done
  require_tools
  check_tenant

  local app_id
  app_id="$(find_app)"
  if ! $yes; then
    echo "This deletes ${app_id:+the app registration \"$APP_NAME\" ($app_id) and }the Aspire" \
      "secrets: ${SECRETS[*]}. Members can't sign in afterwards."
    read -r -p "Continue? [y/N] " answer
    [[ "$answer" == [yY]* ]] || exit 1
  fi

  if [[ -n "$app_id" ]]; then
    say "Deleting the app registration ($app_id)"
    # Its service principal, secret and admin consent go with it.
    az ad app delete --id "$app_id"
  else
    say "No app registration named \"$APP_NAME\""
  fi

  say "Deleting the Aspire secrets"
  local name
  for name in "${SECRETS[@]}"; do
    aspire_secret delete "Parameters:$name" 2>/dev/null || true
  done
  echo "Done. Guest users Skippy invited are still in the tenant; delete them in the Entra admin" \
    "center if you no longer want them."
}

case "${1:-}" in
  setup) shift; setup "$@" ;;
  teardown) shift; teardown "$@" ;;
  -h | --help | help) usage ;;
  *) usage >&2; exit 2 ;;
esac
