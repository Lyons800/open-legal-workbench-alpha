# Preserve your preview

These examples use the manual configuration. If you enabled an assistant, pass the same Compose
files to every command. For example, use `docker compose -f ollama.yaml` in a release bundle or
`docker compose -f compose.yaml -f compose.ollama.yaml` in a source checkout.

`docker compose down` stops the preview. Restart with `docker compose up --wait` from the same
directory. Compose uses its project name to find the data volume. Avoid `down -v` and volume
pruning. Application and ingestion processes access PostgreSQL over a private Unix socket. Only the
setup job runs as the database owner. The database has no network interface.

## Back up and restore

Run these commands in a POSIX shell, including WSL on Windows. The dump contains documents,
questions, password hashes, invitation records and sessions. Keep it private and outside the
checkout. Use a new backup path each time. Stop writes before taking the snapshot.

```sh
umask 077
docker compose stop app ingestion
docker compose exec -T db pg_dump -Fc -U postgres postgres > ../workbench.dump
docker compose up --wait
```

Check the dump exit status. Restore only a trusted archive from this preview, into a **new** project
name, with the original version of the application. Start just its empty database. The role creation
fails if the application has already been set up. Stop on any error.

```sh
export COMPOSE_PROJECT_NAME=workbench-recovery
export WORKBENCH_PORT=4312
docker compose up --wait db
docker compose exec -T db psql -U postgres -v ON_ERROR_STOP=1 -c \
  'CREATE ROLE legal_workbench_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS'
docker compose exec -T db pg_restore -U postgres --single-transaction -d postgres < ../workbench.dump
```

After restoring an account-enabled backup, invalidate restored sessions and unused codes before
starting the app. Skip this cleanup only for older backups without account tables.

```sh
docker compose exec -T db psql -U postgres -v ON_ERROR_STOP=1 -c \
  'TRUNCATE workbench.authentication_sessions, legal_preview.operator_codes, legal_preview.invitations'
```

Start the restored project with `docker compose up --wait`. Open
[the restored copy](http://localhost:4312) in a separate browser profile. Check a matter, source and
saved citation. Close that shell to clear the project and port overrides.

For upgrades, back up and test a restore first. Stop the old project with `docker compose down`,
then install the reviewed version in the same directory. From a source checkout, run
`docker compose up --build --wait`. With a bundle, load any included images and run
`docker compose up --wait`. Setup applies outstanding migrations. Roll back by restoring the backup
to a fresh project on the old revision. Do not run an older image against a migrated volume.
