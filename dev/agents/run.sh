#!/bin/sh
# Connects the real command line programs of the agents with the built executable, in a container:
#   pnpm build:companion && dev/agents/run.sh
# Run it when an entry in apps/server/src/agents.ts changes, or when an agent does not find WP-Assistent any more.
set -e
root=$(cd "$(dirname "$0")/../.." && pwd)
docker build -q ${WPA_PULL:+--no-cache} -t wp-assistant-dev-agents "$root/dev/agents" >/dev/null
exec docker run --rm --init --name wp-assistant-dev-agents-check -v "$root/dist/companion:/opt/WP Assistent:ro" -v "$root/dev/agents:/check:ro" wp-assistant-dev-agents node /check/check.mjs
