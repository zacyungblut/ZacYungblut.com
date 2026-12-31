<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Music discovery platform

Acquisition pages use isolated `discovery_*` tables and `src/lib/discovery/`, leaving the existing app catalog intact. Read `docs/music-discovery.md` for consent, delivery claims, qualification and deployment boundaries. Use `src/components/discovery/ui.tsx` primitives for acquisition UI. Never send a real SMS or conversion from automated tests. Unknown SMS outcomes require reconciliation, never replay. Do not apply hosted migrations or change DNS as part of local development. Use Node 24.
