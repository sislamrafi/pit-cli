export const PIT_INTEGRATION_SKILL = `---
name: pit-integration
description: Use when connecting this project to another service, writing integration code, or asked how another sub-project's API/contracts work. Also use after making changes to this service's public API, events, or config that other services would need to know about.
---

# pit-integration

## Reading other services' contracts (before writing integration code)

1. Run \`pit pull\` to sync the latest integration docs AND shared files of every sibling
   subproject in this PIT project into \`.pit/cache/\` and \`.pit/shared/\`. If it says the repo
   isn't connected, ask the user to run \`pit login\` and \`pit connect --project <slug>\` first.
2. Read \`.pit/cache/INDEX.md\` — one line per subproject (with a short description) and one
   line per shared file. This is cheap to read and enough to decide what's relevant.
3. Open ONLY the \`.pit/cache/<slug>.md\` files relevant to the integration you're writing,
   and follow their API routes, request/response shapes, auth, and config contracts exactly.
   Do not guess a sibling service's API when a cached doc exists for it.
4. If you need a literal shared artifact — a proto file, a common JSON schema, shared config —
   look under \`.pit/shared/<slug>/<path>\` (populated by \`pit pull\`) and import/copy the exact
   file rather than recreating it from the doc's description.

## Common shareable files (proto files, JSON schemas, shared config)

Any file matching a shared-file pattern (\`**/*.proto\`, \`**/*.avsc\`, \`**/*.thrift\`,
\`schema/**\`, \`shared/**\`, \`common/**\`, \`contracts/**\`, \`openapi.*\`, \`**/*.schema.json\`, or
whatever \`shared_file_globs\` is configured in \`.pit/config.json\`) is tracked automatically —
you don't need to do anything special when creating or editing one. The Stop hook detects the
change and pushes its current content directly (no LLM step needed, since the file itself
already IS the artifact — nothing to summarize). If the repo isn't connected or not logged in,
it will say so; run \`pit connect --project <slug>\` / \`pit login\` and then \`pit push\`.

## After changing this service's own public surface

Do **not** edit \`.pit/INTEGRATION.md\` yourself — the PIT Stop hook detects the change and
updates it automatically at the end of the turn. After it has been updated, publish it for
other teams by running \`pit push\` (skip if the repo isn't connected to a PIT server). \`pit
push\` also publishes any changed shared files matching the patterns above.

## Notes

- \`pit init\` requires the repo to already be a git repository. If \`git init\` has never been
  run here, do that first (ask the user if unsure).
- \`pit status\` shows the current PIT branch, sync state, and pending integration changes.
- PIT follows the checked-out git branch by default; \`pit branch <name>\` hard-switches it and
  \`pit branch --auto\` re-links it to git.
`;
