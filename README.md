# pit

`pit` (Project Integration Tool) keeps a service's `.pit/INTEGRATION.md` doc fresh, versioned, and
automatically shared with whoever needs to connect to it — without a human writing or
copy-pasting docs.

**Core loop:**

1. You work on a sub-project (a service, a frontend, anything) inside Claude Code as normal.
2. When Claude finishes a turn, `pit` checks whether anything changed that affects how other
   services would integrate with this one (routes, schemas, events, env contracts).
3. If so, Claude is invoked briefly to update `.pit/INTEGRATION.md`, and `pit` pushes the new version
   to the PIT server.
4. When a developer on a _different_ sub-project needs to integrate with this one, `pit` pulls
   the latest `.pit/INTEGRATION.md` into Claude's context automatically.

## Status

This repository is early — currently just `pit --version` / `pit --help` and the internal
config/git-helper utilities that later commands build on. See the sibling `frontend/` and
`backend/` repositories for the rest of the PIT toolchain (dashboard + API server).

## Distribution

`pit` ships as a standalone native executable — no Node.js or npm required to run it. Binaries
are compiled with [Bun](https://bun.sh) for macOS, Linux, and Windows.

## Development

Requires [Bun](https://bun.sh) (`curl -fsSL https://bun.sh/install | bash`).

```sh
bun install         # install dependencies
bun run dev -- --help   # run the CLI from source
bun test            # run tests
bun run lint         # lint
bun run typecheck    # type-check
bun run build:current  # compile a binary for your current platform → dist/pit
bun run build:all      # cross-compile binaries for macOS/Linux/Windows
```
