export const PIT_INTEGRATION_SKILL = `---
name: pit-integration
description: Use when connecting this project to another service, writing integration code, or asked how another sub-project's API/contracts work. Also use after making changes to this service's public API, events, or config that other services would need to know about.
---

# pit-integration

Before writing code that calls another service, run:

\`\`\`
pit context pull --for <subproject-name>
\`\`\`

Then read \`.pit/cache/<subproject-name>.md\` for that service's current API, events, auth, and
config contract before writing integration code.

After changing this service's own public API, events, or required config: do **not** edit
INTEGRATION.md yourself. \`pit run-stop-check\` (wired up via the Stop hook) will detect the
change and update INTEGRATION.md automatically once this turn ends. Editing it directly here
would race with that hook and could double-write or conflict.
`;
