# Work Management System

Projects, tasks, employees, attendance, leave, documents, meetings and reports for one company. The scope is in `PROJECT_SPEC.md`, the progress in `IMPLEMENTATION_STATUS.md`.

The frontend runs on sample data kept in the browser, or on the API. The backend covers sign-in, settings, attendance, backups and Telegram; projects, tasks, employees, requests, documents and meetings have no API yet, so use sample data to see the whole app.

## QR attendance

Employees > Attendance has Scan QR, My attendance, Records and QR stations; the rules are under Settings > Attendance. To try it: as an administrator open QR stations, choose "Open QR screen" in the station's menu, then scan as an employee.

- Phones only allow the camera and location on `https://` pages (or `localhost`), so testing on a phone needs an HTTPS address, such as the Vercel one.
- Sample data lives in each browser. A phone accepts the sample stations' codes with the default settings, but its check-ins and any changed settings only reach other devices with the backend.
- Codes in the sample data are not protected; the backend signs them.

## Run the frontend

Needs Node 24 and pnpm.

```
cd frontend
pnpm install
pnpm dev
```

Open http://localhost:3000. With sample data, any password of 8 or more characters works:

| Role | Email |
| --- | --- |
| Admin | sokha@example.com |
| Manager | sreymom@example.com |
| Employee | bopha@example.com |

## Check it

```
npx eslint
npx vitest run
npx playwright test
npx next build
```

The Playwright tests use the installed Google Chrome and start the app if it isn't running.

## Deploy the frontend on Vercel

Only `frontend/` is deployed: no FastAPI, no PostgreSQL. Without an API address the site shows sample data, stored in each visitor's browser.

> With sample data anyone can sign in with the accounts above. Never enter real company or personal data on the demo.

1. Push the repository to GitHub. On Vercel: Add New > Project > import it.
2. Settings of the project:

   | Setting | Value |
   | --- | --- |
   | Root Directory | `frontend` |
   | Framework, install and build command, region | leave as they are; `frontend/vercel.json` sets them |
   | Output Directory | leave empty |
   | Node.js version | 24.x (set by `package.json`) |
   | Production branch | your main branch |

3. Environment variables: **none are needed for the demo**. They are public and built into the pages, so deploy again after a change.

   | Variable | When |
   | --- | --- |
   | `WMS_API_ORIGIN` | Later: address of the API, e.g. `https://api.smemini.online`. This site passes `/api/v1` on to it. |
   | `NEXT_PUBLIC_WMS_API_BASE_URL` | Later, together with it: `https://wms.smemini.online` (this site). Turns the sample data off. |
   | `NEXT_PUBLIC_WMS_DEMO` | `false` turns the sample data off without an API. `vercel.json` uses `true` if it isn't set. |
   | `NEXT_PUBLIC_SITE_URL` | Only if the address isn't `https://wms.smemini.online`. |

4. Deploy, then Settings > Domains > add `wms.smemini.online`. Vercel shows a CNAME value that is **unique to the project**.
5. On Namecheap: Domain List > Manage (`smemini.online`) > Advanced DNS > Add New Record:

   | Type | Host | Value | TTL |
   | --- | --- | --- | --- |
   | CNAME Record | `wms` | the value from Vercel, e.g. `xxxxxxxx.vercel-dns-017.com` | Automatic |

   - Host is only `wms`, not the whole name. Remove any other record with the host `wms`; leave all others (`@`, `www`, mail) alone.
   - If Vercel also asks for a TXT record (the domain is used by another Vercel account), add it with the host `_vercel`.
   - If Advanced DNS isn't available, the domain uses other nameservers: add the record there.
6. Wait until Vercel shows "Valid Configuration", usually within minutes. The HTTPS certificate is made automatically.

**Later, with the API:** set both variables above on Vercel, and `WMS_ALLOWED_ORIGINS=https://wms.smemini.online` on the API. The browser then only talks to this site, which the sign-in needs. `WMS_TRUSTED_PROXIES` on the API must count Vercel as well as your own reverse proxy. Large backup files are better downloaded and uploaded near the server, because Vercel stops slow requests. The app never falls back to sample data when the API is down; it says that it isn't available. If the API is offline for longer, remove both variables and deploy again to get the demo back.

**Search engines:** only the sign-in page may be listed. Every other page has `noindex` and sends signed-out visitors to sign in.

## Run the backend

Needs Docker. Copy `.env.example` to `.env`, fill in the password and the two keys, then:

```
docker compose up -d --build
docker compose run --rm api python -m app.cli create-workspace "My company" admin@example.com
docker compose run --rm api python -m app.cli system-admin admin@example.com     # may back up and restore
```

For sample people in development: `docker compose run --rm api python -m app.cli seed`. Tests: `docker compose -f docker-compose.test.yml run --build --rm test`, then the same file with `down`.

More: [backup and restore](docs/backup-restore.md), [Telegram](docs/telegram-integration.md).
