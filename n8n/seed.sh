#!/bin/sh
# Prepares the bundled n8n from .env and the workflow files, then starts it.
# Nothing is imported again until a workflow file, a setting or this script changes.

workflows=/seed/workflows
marker=/home/node/.n8n/.seeded

# The settings go through a pipe: printf is part of the shell, so they never appear in a process argument.
fingerprint() {
  {
    sha256sum "$0" "$workflows"/*.json
    printf '%s\n' "$READER_SHARED_KEY" "$ANTHROPIC_API_KEY" \
      "$IMAP_HOST" "$IMAP_PORT" "$IMAP_USER" "$IMAP_PASSWORD"
  } | sha256sum | cut -d ' ' -f 1
}

import_credentials() (
  # Kept in memory, readable by this user only, and removed also when the import fails.
  umask 077
  file=$(mktemp /dev/shm/credentials.XXXXXX) || exit 1
  trap 'rm -f "$file"' EXIT

  node -e '
    const { READER_SHARED_KEY, ANTHROPIC_API_KEY, IMAP_HOST, IMAP_PORT, IMAP_USER, IMAP_PASSWORD } = process.env;
    const port = Number(IMAP_PORT || 993);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      console.error("IMAP_PORT is not a port number. Correct it in .env, or leave it empty for 993.");
      process.exit(1);
    }
    console.log(JSON.stringify([
      {
        id: "anthropic-reader",
        name: "Claude API key",
        type: "anthropicApi",
        data: { apiKey: ANTHROPIC_API_KEY },
      },
      {
        id: "reader-key",
        name: "Reader key",
        type: "httpHeaderAuth",
        data: { name: "X-Api-Key", value: READER_SHARED_KEY },
      },
      {
        id: "invoice-mailbox",
        name: "Invoice mailbox",
        type: "imap",
        data: {
          host: IMAP_HOST,
          port,
          secure: port !== 143,
          user: IMAP_USER,
          password: IMAP_PASSWORD,
        },
      },
    ]));
  ' > "$file" || exit 1

  # n8n makes its newer encryption keys at the end of its first start, and without them the import
  # refuses to run. "false" encrypts with the key in n8n's own settings file, which it also reads.
  N8N_ENV_FEAT_ENCRYPTION_KEY_ROTATION=false \
    n8n import:credentials --input="$file"
)

# Each n8n command takes several seconds to start, so one import takes both workflows.
import_workflows() (
  file=$(mktemp) || exit 1
  trap 'rm -f "$file"' EXIT

  node -e '
    const { readFileSync } = require("node:fs");
    const files = process.argv.slice(1);
    console.log(JSON.stringify(files.map((file) => JSON.parse(readFileSync(file, "utf8")))));
  ' "$workflows/invoice-upload.json" "$workflows/invoice-mailbox.json" > "$file" || exit 1

  n8n import:workflow --input="$file"
)

# Importing a workflow also unpublishes it, so without a mailbox the second one stays off.
seed() {
  import_credentials &&
    import_workflows &&
    n8n publish:workflow --id=invoice-upload &&
    { [ -z "$IMAP_HOST" ] || n8n publish:workflow --id=invoice-mailbox; }
}

# n8n marks a mail as read before the app has it. A mail taken while the app is still starting would
# not become an invoice.
wait_for_app() {
  limit=$(($(date +%s) + 60))
  until timeout 5 wget -q -O /dev/null http://api:8080/api/health 2>/dev/null; do
    if [ "$(date +%s)" -ge "$limit" ]; then
      echo "The app did not answer within 60 seconds. Starting n8n anyway."
      return
    fi
    sleep 1
  done
}

if [ -z "$ANTHROPIC_API_KEY" ]; then
  echo "No AI key set: invoices will fail to read."
fi

current=$(fingerprint)
if [ "$(cat "$marker" 2>/dev/null)" = "$current" ]; then
  echo "Credentials and workflows are up to date."
else
  echo "Importing credentials and workflows. This takes a minute."
  # Removed first: after a failed import the old marker would no longer be true.
  rm -f "$marker"
  if seed; then
    echo "$current" > "$marker"
    echo "Credentials and workflows are ready."
  else
    echo "IMPORT FAILED: invoices may not be read. The reason is above. The next start tries again."
  fi
fi

wait_for_app
exec /docker-entrypoint.sh "$@"
