# Render Deployment

Magnum Opus is deployed as three Render resources managed by the root `render.yaml` Blueprint:

- `jordanhughes-pumpconfigurator-web` — React/Vite static site
- `jordanhughes-pumpconfigurator-api` — Express/Prisma Node.js web service
- `pumpconfigurator-db` — PostgreSQL 16 database

## Deploy

1. In Render, create a new Blueprint and connect `jordanhughes421/pumpconfigurator`.
2. Use the repository-root `render.yaml` when prompted.
3. Review the three resources and deploy the Blueprint.
4. Wait for the database, API, and frontend deployments to complete.
5. Verify the API health endpoint at `/api/health` and then load the frontend.

The API's `DATABASE_URL` is populated automatically from the Render Postgres connection string. The API uses Render's `PORT` variable in production and falls back to `API_PORT=3001` locally.

## CORS and public URLs

The Blueprint configures the default Render URLs:

- Frontend: `https://jordanhughes-pumpconfigurator-web.onrender.com`
- API: `https://jordanhughes-pumpconfigurator-api.onrender.com`

The frontend receives the API URL through `VITE_API_URL` at build time. The API accepts browser requests from `WEB_ORIGIN`. `WEB_ORIGIN` also supports a comma-separated allowlist if multiple frontend origins are needed.

If Render assigns different service hostnames, or after adding custom domains, update both variables in `render.yaml` (or in the Render dashboard) so that they match the deployed public URLs.

For example, with custom domains:

```text
VITE_API_URL=https://api.configure.example.com
WEB_ORIGIN=https://configure.example.com
```

## Database migrations

Production schema migrations run before each API deployment with:

```bash
pnpm --filter @magnum-opus/api exec prisma migrate deploy
```

Do not use `prisma migrate dev` in production.

## Seed data

The seed loads the reference catalog (pump families, sizes, curves, components, materials, certifications). It only inserts or upserts rows and never deletes, so projects and configurations are untouched, but it does reset catalog rows it owns (materials, certifications, component definitions) to the fixture values.

It does not run on ordinary deploys. To reseed after catalog fixtures change, set `SEED_ON_DEPLOY=true` on the API service and deploy; the pre-deploy step then runs the seed after `prisma migrate deploy`. Remove the variable afterward so later deploys skip it.

The sample catalog is seeded separately (`seed:template`, on every deploy) into a company of its own that nobody signs in to. Each company that signs up starts with a copy of it, and later changes to the fixtures reach new companies only.

## Company data

Every company account has its own catalog, prices, projects and quotes. The database enforces this with row level security: each company table has a `company_id` and the policy `company_rows`, and the API names the company with every statement (`apps/api/src/lib/prisma.ts`).

- The policies do not bind the owner of the tables, so the API takes on the role `<database>_app`, which the migration creates. Where the database user may not create roles, the policies are forced on the owner instead. The API refuses all company queries when neither holds.
- With forced policies, a plain `pg_dump` by the owner stops with an error. Use `PGOPTIONS="-c app.all_companies=on" pg_dump --enable-row-security ...`.
- A migration that reads or changes rows of a company table starts with `SELECT set_config('app.all_companies', 'on', false);` and names the `company_id` of rows it inserts.

Settings of the API service:

- `SIGN_UP=off` stops new companies from making an account. Invitations keep working.
- `CLAIM_CODE` (12 characters or more) lets the owner of the data from before accounts existed take it over at `/claim`. It works only while that company has no account; remove it afterwards.
- `SIGN_IN=off` opens the main company without an account. It is for development and tests only; never set it here.

## Two-step sign-in

An admin can turn it off for a colleague in Settings, under Users and sign-in. When the only admin of a company has lost both the phone and the backup codes, check that it is really them, then turn it off in the database:

```sql
UPDATE app_user SET two_step_secret = NULL, two_step_on_at = NULL, two_step_last_used = NULL, two_step_codes = '{}' WHERE email = '...';
```

## Email

The app sends email to confirm a sign-up, reset a forgotten password, confirm an address and invite colleagues. It uses SMTP, so any mail provider works. Set these on the API service in Render, under Environment; the service redeploys by itself:

| Variable | Value |
| --- | --- |
| `SMTP_HOST` | The provider's mail server, such as `smtp.gmail.com` |
| `SMTP_USER` | The user name, usually the email address |
| `SMTP_PASSWORD` | The password for SMTP. For Gmail this is an app password, which needs 2-step verification |
| `SMTP_PORT` | Optional, 587 unless the provider says otherwise |
| `EMAIL_FROM` | The sender address. Needed only when `SMTP_USER` is not an email address |

At start-up the API log says `Email: ready`, or why not. An email that could not be sent goes on the problem list in Settings. Links in emails open the first address of `WEB_ORIGIN`.

Without these settings everything keeps working: a sign-up is not confirmed, and an admin passes on invitation links and sets new passwords. Render's free web services block the SMTP ports, so the API needs a paid plan, as in `render.yaml`.

## Local development

Root API/database settings are documented in `.env.example`. The frontend API URL is documented in `apps/web/.env.example`.

Local defaults remain:

- API: `http://localhost:3001`
- Frontend: `http://localhost:5173`
- PostgreSQL: `localhost:5432`
