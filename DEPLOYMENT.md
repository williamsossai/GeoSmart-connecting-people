# GeoSmart deployment guide (Render + Firestore)

This repository uses a single Express/Node server to serve the built React
application and the `/api` endpoints. Deploy it as a **Render Node web service**,
not as a static site. The PWA manifest and service worker are served by that same
application.

## Target production architecture

- **Render:** hosts the Express/Node application and built React frontend.
- **Firebase Authentication:** manages user identity and sign-in.
- **Cloud Firestore:** primary application database and source of truth.
- **Supabase Storage:** stores profile avatars, family stories and other media.
- **Cloudflare:** manages the custom domain, DNS and edge security.

This deployment does **not** provision or require PostgreSQL. Do not add
`DATABASE_URL`, create a Render PostgreSQL instance, or run Drizzle migrations
for this deployment.

## What the Blueprint does

- Installs the locked pnpm dependencies.
- Runs TypeScript validation and builds the React frontend plus Express server.
- Starts the production server with `pnpm start`.
- Uses `/api/health` as the HTTP health check.
- Prompts for Firebase and Supabase configuration without putting secrets in Git.

## Required setup in Render

1. Connect this GitHub repository and select the branch containing this Blueprint.
2. Review the service and choose an instance plan. A free instance is suitable for
   an initial technical trial, but its sleep/ephemeral-storage limitations make it
   unsuitable for dependable production use.
3. In Render > the GeoSmart service > Environment > Secret Files, add
   `firebase-service-account.json` containing a service account for Firebase
   project `outstanding-tractor-wfs6l`. Keep it private; never commit it to Git.
   The Blueprint points Application Default Credentials to this file.
4. Set `SUPABASE_URL` and `SUPABASE_SECRET_KEY` to the production Supabase
   project URL and the server-side key expected by the application. Never use an
   anon/public key for server-side storage administration.
5. Confirm Firebase Authentication's authorised domains include the eventual
   Render hostname and, later, the custom domain.
6. Deploy and check `https://<render-hostname>/api/health`.
7. Test Google sign-in, profile edits, family relationships, invitations, branch
   permissions, family groups, stories, media uploads and admin workflows before
   inviting external users.
8. Verify that media uploads and retrieval use Supabase Storage successfully.
   Render's local filesystem is ephemeral unless a persistent disk is configured.

## Important application compatibility note

The current repository contains both a substantial Firestore implementation and
a legacy PostgreSQL/Drizzle repository used by a number of Express API routes.
The current frontend uses Firestore functions directly for many core workflows.
When PostgreSQL is not configured, the legacy repository deliberately falls back
to an in-memory mock database.

That fallback is **not persistent**: data written through those legacy API routes
can disappear when the process restarts, and reads may return mock/empty data.
Therefore, deploying without PostgreSQL is appropriate only after confirming
that the live frontend workflows use Firestore, or after replacing any required
legacy API route with a Firestore-backed implementation. Do not rely on mock
database responses for real user data.

The `/api/health` endpoint currently reports `database: mock` when PostgreSQL
is absent. This is a legacy PostgreSQL status indicator; it does not test
Firestore connectivity. A successful HTTP health response alone does not prove
that Firestore or Supabase is configured correctly.

## Data and security

- This deployment does not copy, migrate, or modify existing Firestore data.
- Keep Firestore Security Rules and Firebase Authentication configuration
  aligned with the deployed application.
- Never paste secrets into chat, issues, pull requests, or source files.
- Do not store user uploads on Render's local filesystem as the permanent copy.
- Test user export, account deletion, sharing permissions and invitation flows
  with test accounts before production launch.

## Rollback

Render can redeploy a previous successful deployment. Keep application changes
small and reversible. Back up important Firestore data using an appropriate
Firestore export/backup process before making material schema or rules changes.
