<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Iran Pulse Essentials

- Read `README.md` first for product context and setup.
- Keep UI and behavior stable unless the user explicitly asks for changes.
- Cache model: serve cached brief immediately; stale live briefs refresh in the background; first live run is still manual.
- Use `[iran-pulse:*]` logs via `src/lib/logger.ts` for server-side changes.
- Keep comments/docstrings in English.
- Verify with `npm run build` and then `npm run typecheck` (in that order, not in parallel).
