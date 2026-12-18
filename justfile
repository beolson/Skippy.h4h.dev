set shell := ["bash", "-euo", "pipefail", "-c"]

apphost := "50_Infrastructure/apphost/apphost.mts"

# Aspire installs the apphost with `--ignore-workspace`, so it can't see `allowBuilds` in
# pnpm-workspace.yaml and fails on esbuild's skipped build script. Make that a warning.
export pnpm_config_strict_dep_builds := "false"

# List recipes
default:
    @just --list

# Install dependencies, the Git hook and Playwright browsers; restore the apphost
setup:
    vp install
    vp config --hooks --no-agent
    vp -C 60_UAT exec playwright install chromium
    aspire restore --apphost {{ apphost }}

# Set up or tear down sign-in in the Entra tenant: `just entra setup --manager-email EMAIL`, `just entra teardown`
entra *args:
    50_Infrastructure/entra/entra.sh {{ args }}

# Start the whole app through Aspire
dev:
    aspire run --apphost {{ apphost }}

# Verify format, lint and types, and the service rules the compiler can't see (system-map check)
check: _routes _system-map
    vp check
    node 40_Ifx/system-map/dist/cli.mjs check --root .

# Auto-fix format and lint
fix: _routes
    vp check --fix

# Run Vitest in every package
test:
    vp run -r test

# Start Aspire, wait for web, run Playwright, then always stop Aspire
uat:
    #!/usr/bin/env bash
    set -euo pipefail
    trap 'aspire stop --apphost {{ apphost }} || true' EXIT
    # The apphost leaves out the Entra settings, so no test reaches the tenant.
    SKIPPY_UAT=1 aspire start --apphost {{ apphost }}
    aspire wait web --apphost {{ apphost }}
    UAT_BASE_URL="$(aspire describe web --format Json --apphost {{ apphost }} \
        | node -p 'JSON.parse(require("node:fs").readFileSync(0, "utf8")).resources[0].urls.find((url) => url.name === "http").url')"
    export UAT_BASE_URL
    vp -C 60_UAT exec playwright test

# Production build
build:
    vp run -r build

# Generate a Drizzle migration from a ResourceAccess package's schema changes,
# e.g. `just db-generate 30-skippy-order-access-postgres add-status`
db-generate package name:
    vp -C 30_Packages/{{ package }} exec drizzle-kit generate --name {{ name }}

# Stop the app and delete the local data: the database and the photos. The next `just dev` or `just uat` starts empty
[confirm("Delete the local database and photos? [y/N]")]
db-reset:
    #!/usr/bin/env bash
    set -euo pipefail
    runtime="${ASPIRE_CONTAINER_RUNTIME:-$(command -v docker >/dev/null && echo docker || echo podman)}"
    aspire stop --apphost {{ apphost }} >/dev/null 2>&1 || true
    "$runtime" volume rm --force skippy-postgres-data skippy-garage
    echo "Deleted. The next start migrates an empty database and makes a new bucket."

# Run the system startup tasks (such as migrations) against DB_URI. `just dev` and `just uat` do this first.
startup:
    vp -C 20_Apps/skippy-cli run startup

# Serve diagrams of the services, their call chains and the schema, on http://127.0.0.1:4310
map: (_system-map)
    node 40_Ifx/system-map/dist/cli.mjs serve --root . --designs 10_Docs/features

# List what a design proposal still needs built, and its problems, e.g. `just design 10_Docs/features/x/x.design.json`
design file: (_system-map)
    node 40_Ifx/system-map/dist/cli.mjs design --root . {{ file }}

# Write the system map as JSON, e.g. `just map-json map.json`
map-json out="system-map.json": (_system-map)
    node 40_Ifx/system-map/dist/cli.mjs json --root . --out {{ out }}

_system-map:
    vp -C 40_Ifx/system-map run build > /dev/null

# Everything CI verifies: check, test and build
ci: check test build

# Type checking needs the generated route tree, which is not committed.
_routes:
    vp -C 20_Apps/skippy-web exec tsr generate
