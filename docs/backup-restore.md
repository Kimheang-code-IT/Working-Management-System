# Backup & restore

Settings > Backup & Restore. A backup holds everything on the server, for every workspace, so only a **system administrator** can use it. That right is given on the server, never in the app:

```
docker compose run --rm api python -m app.cli system-admin someone@example.com            # --remove takes it away
```

The person also needs a role with the `backups.*` permissions (Admin has them).

## What is needed

| Setting | Meaning |
| --- | --- |
| `WMS_ENCRYPTION_KEY` | Encrypts backups and the Telegram token. At least 32 random characters, different from `WMS_SECRET_KEY`. Without it there are no backups. |
| `WMS_BACKUP_DIR` | Private folder for archives and the record of jobs (`operations.db`). Compose: volume `backups`. |
| `WMS_BACKUP_OFFSITE_DIR` | Optional second folder, normally a mounted network share. Copies are encrypted and compared after copying. |
| `WMS_MAX_BACKUP_MB` | Largest archive that may be uploaded or unpacked (10240). |
| `WMS_ROLLBACK_DAYS` | How long the replaced database is kept after a restore (7). Compose doesn't pass this one on. |

The **worker** (`app.worker`) must run: it makes the backups. If it is off, jobs wait and the page says so.

> **Keep a copy of `.env` away from the server, above all `WMS_ENCRYPTION_KEY`.** Without that key no backup can be opened. Secrets are never put in a backup in readable form; the bot token inside it is encrypted with the same key.

## What a backup contains

`<name>.wmsbackup` is one encrypted, tamper-proof file: a `pg_dump` of the database, the document files, and a manifest with row counts, checksums, PostgreSQL version and migration. Sign-in sessions are left out. "Database only" leaves out the document files. A backup is read back completely before it counts as completed; "Incomplete" means that some document files were missing (see its details).

Automatic backups: daily, weekly or monthly. A missed time is caught up once, a failed one is tried 3 times. Retention deletes only automatic backups, never the newest good one.

## Restore

Choose Restore… on a backup, or Upload one first.

1. The archive is checked: key, checksums, contents, versions.
2. You enter your password and type `RESTORE`.
3. It is restored into a **separate** database and compared with the manifest. Everyone can still work.
4. Maintenance starts. A safety backup is made; if that fails, nothing is changed.
5. The two databases swap names. Missing document files are added; existing ones are never deleted.
6. Everyone signs in again.

If anything fails before step 5 the current data stays as it was. If the server stops in the middle, the worker finishes or cancels the job when it starts again. "Undo restore…" in Restore history brings the replaced database back while it is kept.

## When nobody can sign in, or on a new server

1. Install the same or a newer version of the app and the same PostgreSQL major version, with the **old** `WMS_ENCRYPTION_KEY`.
2. `docker compose up -d --build`, then `docker compose stop worker`.
3. Restore, with the folder that holds the archive mounted:
   ```
   docker compose run --rm -v /path/to/folder:/in:ro api python -m app.cli restore /in/name.wmsbackup
   ```
4. `docker compose start worker`

Make a backup by hand: `docker compose run --rm api python -m app.cli backup`.

**Switching back by hand** if undo isn't possible: stop `api` and `worker`, then in the `postgres` database rename the current one away and `wms_before_xxxxxxxx` to `wms` (`ALTER DATABASE … RENAME TO …`), and start both again.

## Good to know

- Try a restore regularly on a separate machine; a backup nobody has restored is only a hope.
- A backup on the same server doesn't survive the loss of that server. Use the second folder or download copies.
- Restoring doesn't bring back `.env`, TLS certificates or the web server's settings.
