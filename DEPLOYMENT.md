# GeoSmart deployment guide (Render)

This repository uses a single Express/Node server to serve both the built React
application and the `/api` endpoints. Deploy it as a **Render Node web service**,
not as a static site. The PWA manifest and service worker are served by that same
application.

## What the Blueprint does

- Installs the locked pnpm dependencies.
- Runs TypeScript validation and builds the React frontend plus Express server.
- Starts the production server with `pnpm start`.
- Uses `/api/health` as the HTTP health check.
- Prompts for database and Supabase credentials without putting secrets in Git.

The Blueprint intentionally does **not** create a PostgreSQL database or choose a
paid compute plan. Select the Render plan and region after reviewing current
pricing, and connect a production PostgreSQL database. Keep the database and web
service in the same region where possible.

## Required setup in Render

1. Connect this GitHub repository and select the branch containing this Blueprint.
2. Review the service and choose an instance plan. Do not use a free instance for
   a production launch where reliable availability is required.
3. Set `DATABASE_URL` to the production PostgreSQL connection string. Do not use
   the AI Studio mock database. Back up any existing data before running migrations.
4. In Render > the GeoSmart service > Environment > Secret Files, add a file named
   `firebase-service-account.json`. Paste the Firebase service-account JSON for
   project `outstanding-tractor-wfs6l`. Keep it private; never commit it to Git.
   The Blueprint points Firebase Admin's Application Default Credentials to this file.
5. Set `SUPABASE_URL` and `SUPABASE_SECRET_KEY` to the production Supabase
   project URL and a server-side secret/service-role key. Never use an anon/public
   key for server-side storage administration. The app creates/checks private
   `profile-avatars` and `family-stories` buckets when required.
6. Confirm the Firebase Authentication authorised domains include the eventual
   Render hostname and, later, the custom domain.
7. Run database migrations against the production database only after confirming
   the target database and taking a backup:
   `pnpm run db:migrate`.
8. Deploy, then check `https://<render-hostname>/api/health`. It must report
   `status: ok` and `database: connected` (not `mock`).
9. Test Google sign-in, profile edits, family invitations, family media uploads,
   avatar/message media, and PWA installation on Android, iOS and desktop before
   inviting real users.

## Important production cautions

- The app currently falls back to an in-memory mock database when
  `DATABASE_URL` is missing or the database cannot be reached. A health response
  showing `database: mock` is **not** a production-ready state. Do not launch until
  the health endpoint reports `database: connected`.
- Family story storage supports private Supabase Storage. Some avatar and message
  media code paths also have local-disk fallbacks. Render's local filesystem is
  ephemeral unless a persistent disk is explicitly configured, so verify those
  paths use Supabase successfully before production launch.
- This Blueprint does not migrate or copy existing AI Studio data. Treat the
  production database as a separate environment and plan a reviewed data migration
  if existing test/family data must be retained.
- Do not paste secrets into chat, issues, pull requests, or source files.
- Add the final Render hostname and custom domain to Firebase Authentication's
  authorised domains. Configure Cloudflare DNS only after the Render service is
  deployed and its hostname is known.

## Rollback

Render can redeploy a previous successful deployment. Database migrations may
not be automatically reversible; take a database backup before each production
migration and keep application and schema changes coordinated.
