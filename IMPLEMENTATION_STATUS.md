# Implementation status

Last updated: 2026-12-26. **The frontend is ready to be deployed as a demo on sample data.** The backend covers sign-in, settings, attendance, backups and Telegram; the other modules have no API yet, so the system as a whole is not ready for production.

[x] done and checked, [~] frontend done on sample data, server side missing or partly done, [ ] not done.

- [x] Inspect existing prototype and preserve UI/reusable code
- [~] Align existing documentation and navigation to WMS (navigation, README and env example done; `infrastructure/` notes still describe the old product)
- [x] Configure Next.js / FastAPI / PostgreSQL and migrations (Docker Compose: database, migration, API, worker)
- [~] Authentication, workspace membership, RBAC and audit
- [~] Employees and settings
- [~] Projects and tasks
- [~] Attendance and leave/permission
- [~] QR attendance (screens, settings and rules on sample data; the API exists with few tests, see Remaining)
- [~] Infinite scrolling in every table (done and checked on sample data; not yet against a real API)
- [~] Documents and private storage
- [~] Meetings and task conversion
- [~] Dashboard, reports, notifications
- [ ] Replace mock APIs, add seed data and integrate modules
- [~] Essential security, integration and responsive checks
- [x] Backup & Restore (API, worker, settings page; tried end to end in a browser with test containers)
- [~] Telegram (API, worker, settings page, account linking; never tried with the real Telegram; many events wait for their module's API)
- [~] Frontend on Vercel at `wms.smemini.online` (prepared and rehearsed locally; not deployed, DNS not set)
- [x] Build, local startup, deployment and backup documentation

## Decisions
- 2026-12-25, user: the backend uses uv, never pip.
- 2026-12-25, user: build the frontend first on sample data that follows the real `/api/v1` contract; the backend is paused.
- 2026-12-25, user: no platform administration portal. There is one app; workspace administrators work inside it.
- 2026-12-26, user: no Help & Support. The page, menu entries and texts were removed, also from `PROJECT_SPEC.md`.
- 2026-12-26, user: settings use the shadcn block `sidebar-13`. Personal and workspace settings are one dialog; `/settings?tab=…` opens it. The block was adapted by hand because `shadcn add` would create a second `/dashboard` page.
- 2026-12-26, user: pages have no description; the title and tabs are on the left and search, filters and buttons on the right of the same row (`PageHeader`, `PageTabs`, `PageTools`). Dates use the shadcn date picker (`components/shared/date-picker.tsx`, `react-day-picker`). Tables with actions end in an "Actions" column with a "…" menu (`rowActions` of `ListTable`); lists and detail pages share `project-actions`, `employee-actions` and `meeting-actions`. Breadcrumbs follow the shadcn style: Home › … › parent › current.
- 2026-12-26, user: QR attendance added. While it was being built the user wrote "for now need backend yet", taken as "no backend for now": the backend part was stopped where it was.
- QR attendance: tapping "Scan to check in/out" allows one scan, so check-out needs no second confirmation. The QR picture is an address (`/attendance/scan?code=…`), so a phone's camera app works too. The `qr` package makes and reads codes, because Safari can't read them by itself. The check-in card is now at the top of the dashboard.
- 2026-12-26, user: tables scroll without end instead of having pages. It lives in `ListTable` and `useList` only. Records load 50 at a time. A change reloads what is loaded in blocks of 200 and keeps the place; if the total changed between two pages, the loaded part is read again so nothing repeats or is skipped. Above 100 rows only the visible ones are drawn (`@tanstack/react-virtual`). Lists with more than 1,000 loaded rows skip the timed refresh and only reload after a change made in this browser or the Refresh button.
- "Select all" selects the loaded rows, never records that were not loaded. The task board still shows the first 200 tasks.
- `Permissions-Policy` now allows camera and location for this app only (`next.config.ts`); both were blocked before.
- 2026-12-26, user: Backup & Restore and Telegram added; this restarted the backend. Full backups cover every workspace, so they need a right that is only given on the server (`system-admin`). Backup jobs are recorded in SQLite in the backup folder, so a restore can't erase them. A restore goes into a second database that then swaps names with the live one. Telegram messages wait in a PostgreSQL table; one worker sends them and makes the backups.
- 2026-12-26, user: the frontend goes to Vercel without the backend. The sample data is on because no API address is set, not because the API fails: silently showing sample data while the API is down could pass for real data. Only the sign-in page may be listed by search engines; `robots.txt` blocks nothing, because a blocked page can't show its `noindex`.
- With an API, Vercel passes `/api/v1` on to it (`WMS_API_ORIGIN`). A direct call to `api.…` would sign in, but every change would fail: the page can't read the CSRF cookie of another host.
- The app never falls back to sample data by itself. Setting `NEXT_PUBLIC_WMS_API_BASE_URL` switches it to the API.
- Permission checks in the sample API and hidden buttons are not security. The backend must enforce every rule again.

## Changed paths
- `frontend/lib/{api,config,mock,i18n}`, `lib/{auth-routing,session,navigation,preferences,labels,formatters}*`, `proxy.ts`
- `frontend/components/{shared,layout,settings}`, `frontend/features/*`, `frontend/app/*`, `frontend/tests/*`
- QR attendance: `frontend/features/attendance/*`, `features/settings/{attendance-rules.tsx,use-workspace-settings.ts}`, `lib/mock/{qr,time}.ts`, `lib/location.ts`, `hooks/use-live-refresh.ts`, `app/display`, `app/(app)/attendance/*`
- Infinite scrolling: `components/shared/{list-table,kit}.tsx`, `lib/api/{infinite-query,data-version,api-client}.ts`, `lib/mock/{core,drive}.ts` (folders were cut off at 200 items), `tests/integration/infinite-list.test.tsx`, `tests/e2e/infinite-scroll.spec.ts`
- Backup and Telegram: `backend/app/{worker,cli}.py`, `app/api/{backups,telegram}.py`, `app/services/{ops,pg,storage,backup,restore,telegram,telegram_events,telegram_link,reminders}.py`, `app/core/crypto.py`, `alembic/`, `backend/tests/`, `backend/Dockerfile`, `docker-compose.yml`, `docker-compose.test.yml`; `frontend/features/settings/{backup,telegram}-section.tsx`, `components/settings/telegram-account.tsx`, `lib/mock/{system.ts,telegram-events.json}`; `docs/`
- Deployment: `frontend/{next.config.ts,package.json,.env.example}`, `app/{layout.tsx,robots.ts,opengraph-image.png}`, titles for six pages, `lib/config/env.ts`, `tests/e2e/public-pages.spec.ts`; `public/og.png` of the previous product was removed
- `.env.example`, `README.md`, this file
- About 154 frontend files of the previous product were removed (administration portal, billing, OCR, assistant, API platform and others). The whole original is in `backups/original-prototype.tar.gz`.

## Checks run on 2026-12-26
- A clean copy with only the files Git would send, built with the commands of `vercel.json`: passed. All browser tests were run against that build.
- `tsc`, `eslint`, `next build`: passed. `vitest run`: 129 tests passed. `playwright test` in Chrome: 32 tests passed: QR attendance, infinite scrolling, every page as administrator, roles, sign-in, documents, reports, settings, backup and Telegram pages, search engine rules, and no page wider than the screen at 360, 768 and 1440 px.
- Backend tests on PostgreSQL 18 with a pretend Telegram: 61 passed. Migrations up, down and up again: passed. `ruff`: one line too long, in a comment of `backend/tests/conftest.py`.
- With real containers (API, worker, database) in a browser: backup, download, upload, wrong password, restore, sign-in afterwards, restore history, Telegram events and preview; sign-in, saving and upload through the site's own address (`WMS_API_ORIGIN`). A worker killed during a restore finished it on the next start.
- Size of the first load (compressed scripts and styles): sign-in about 300 KB, dashboard 445 KB. Settings, sample data and the QR reader load only when needed, so nothing was changed here.
- Looked at in screenshots: main pages in light mode, some in dark mode, at phone width and in Khmer; the backup and Telegram pages on desktop and phone.
- Scrolling with 1,500 of 5,013 employees loaded: 17 ms per normal step (worst 24 ms), 53 ms for a jump far away (worst 94 ms), 34 rows drawn.
- Not checked: the site on Vercel itself, a real Telegram bot, a second backup folder on a real network share, backups of many gigabytes, infinite scrolling against a real database, QR scanning on real Android and iOS phones and in Safari, printing a code, other browsers, dragging cards on the board (the menu was tested).

## Remaining
- To deploy: push to GitHub, create the Vercel project and the DNS record (README.md).
- No API yet: projects, tasks, employees, departments (only a list), requests, documents, meetings, users and roles. With an API address set, those pages show errors. Telegram events of these modules (requests, projects, tasks, meetings, documents) are prepared but never sent until then.
- QR attendance on the server has an API and announces events, but only few automated tests; it was not tried with the real app.
- Compose doesn't pass on `WMS_ROLLBACK_DAYS` (7 is used).
- `infrastructure/README.md` still describes the previous product.
- Khmer texts need review by a native speaker. Dates, the sample data, messages from the API and a few labels for screen readers stay English.
- With thousands of employees the dashboard is slow on sample data, because the browser works out all attendance itself. The API must do this in the database.
- The sample data has a new shape (`DB_VERSION` 3), so browsers with older sample data start again from the seed.

## Migration notes
`0001` creates the tables, `0002` adds Telegram and the system administrator right. Both only add. They were run on empty test databases, which are deleted; no existing database was touched.
