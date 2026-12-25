# Claude Code project instructions
Read PROJECT_SPEC.md before changing code. Adapt the existing prototype in place; never create a replacement application or redesign shared UI. Required stack: Next.js, FastAPI, PostgreSQL. Keep scope limited to the specification.

Inspect repository, current Git changes, routes, components, theme, authentication, mock API, package manifests and database before edits. Preserve user changes; never reset, force-push, drop databases or delete user data. If a migration risks data loss, stop that operation and document the safe alternative. Use current compatible stable dependencies and official docs. Reuse established conventions.

Update existing documentation to match the WMS requirements, removing obsolete product instructions while preserving relevant history. Maintain IMPLEMENTATION_STATUS.md with checklist, changed paths, decisions, migration notes, tests actually run and remaining blockers. Resume incomplete work rather than duplicating completed features.

QR attendance is part of the Attendance module (rules in PROJECT_SPEC.md). The server decides who is scanning, the time, the status and whether a code is valid; never trust these from the browser, and never skip a rule that is switched on. Every scan rule in frontend/lib/mock/qr.ts must also exist in the backend.

Every table uses the shared `ListTable` with `useList` (`frontend/components/shared`): infinite scrolling over the paged API, never page buttons, page sizes or a second table component. New list endpoints return `{items, total, page, page_size}` in a stable order (unique tiebreak) and accept `page_size` up to 200; exports ignore paging.

Backup & Restore and Telegram (docs/backup-restore.md, docs/telegram-integration.md): slow or failing work runs in `app/worker.py`, never in a request. New business events call `publish()`/`notify()` inside the same transaction. Never return, log or back up a secret in readable form. Backup permissions only count for `is_system_admin`.

The frontend is deployed on Vercel from `frontend/` (README.md). A new page needs a `title`; every page is `noindex` except sign-in.

Implement in dependency order: existing UI adaptation and shared contracts; database/auth/RBAC; employees/settings; projects/tasks; attendance/requests; documents; meetings; dashboard/reports/notifications; integration and focused verification. Continue without routine confirmations; resolve ordinary implementation decisions using the specification. Do not add unrelated features or unnecessary infrastructure. Keep changes small and maintainable; test affected behavior efficiently, then run final essential checks. Replace mocks with real API integration and seed development data. Report failures honestly and do not claim production readiness without verification.
