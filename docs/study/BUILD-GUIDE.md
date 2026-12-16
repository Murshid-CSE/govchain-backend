# Build a civic reporting and audit portal

## Plan the first usable journey

A citizen signs in, files a report, gets a tracking ID and later opens the record. Add an audit entry in the same transaction as the report. This vertical path defines the API, schema and UI before maps, budget views and chat are added. Decide who can view and edit each record, including pending moderation, before adding endpoints.

## Architecture

```text
React/Vite on Vercel → Express /api/v1 on Render → Prisma → Neon PostgreSQL
                                  ├→ object storage for attachments
                                  └→ optional Gemini reply, local guidance fallback
```

`server.js` starts the server. `src/app.js` assembles middleware and modules. `src/modules` holds routes, input validation, controllers and service operations, while `prisma/schema.prisma` models persistence. Client routes and pages are under `client/src`. Follow `ReportIssuePage.tsx` through the API wrapper to the issues service and through `TrackIssuePage.tsx` for a public lookup.

## Database and authorization

Users belong to roles and staff can be linked to departments. An Issue stores the reporter, category, status, public tracking ID and location fields. Child rows model attachments, comments, votes of support and follows. Grievances have a parallel response flow. Departments can own work tasks, tenders and budget allocations. Expenditures link to allocations and polls use separate options and votes. Moderation decisions record review actions. AuditEvent records the action, actor or subject as available, timestamp, details, current hash and previous hash.

Use bcrypt for password hashes and signed JWTs for authenticated requests. Apply role and ownership checks in server queries and handlers. Zod rejects malformed requests before they reach services. Restrict visibility for pending or private records even when a visitor knows a tracking ID. For files, validate type and size and keep production attachments in S3-compatible storage so a service restart does not remove them.

## Build the features in dependency order

1. Implement registration and login. Save a password hash, issue a token on success, then call an authenticated endpoint. Test absent and expired tokens, wrong passwords and wrong roles. The React auth context handles session state and redirects.
2. Implement creation. Validate input and generate an `ISS` tracking ID with year and random suffix. Back it with a uniqueness constraint and bounded collision retries. A read-before-write check alone would allow simultaneous requests to select the same ID.
3. Append audit evidence in the report transaction. Hash canonical event data plus the previous hash using SHA-256. For example, changing the title in event A changes its digest and the saved previous hash of B no longer matches. Serialize appends with a PostgreSQL transaction advisory lock so concurrent writers cannot both select the same predecessor. If append fails, roll back the report. A hash chain detects inconsistencies when checked against a trusted copy or checkpoint. A privileged writer who can replace the entire chain remains a separate threat.
4. Render a tracking confirmation and give the user a direct route to the record. Use generalized map coordinates on public views and preserve the report list if tile requests fail. Keep loading, empty and error states distinct. The bundled bilingual audit example recomputes a real digest even while the live API is starting.
5. Add the optional assistant. `chat.routes.js` validates messages and caps requests. `conversation.js` routes local guidance, draft logic and optional Gemini generation. Keep model output advisory. Require the citizen to review a draft, sign in and confirm submission. Preserve English and Tamil responses and show when the provider falls back.
6. Build department and staff views after authorization works. Build the UI around permissions and verify the same checks at the API because a visitor can call endpoints without using the UI.

## Local setup and release

Use Node.js, npm and Docker. Run `npm ci` at the repository root and `npm ci --prefix client`. Copy `.env.example` to `.env`, set a local PostgreSQL URL, random JWT secret and local CORS origin. Use the repository’s Compose configuration for the disposable Postgres instance, then run `npx prisma generate`, `npm run db:deploy` and `npm run seed`. Start `npm run dev` and `npm run client:dev` separately. The API uses port 5000 and the client 5173. Seed credentials are for your local disposable environment. Keep secrets outside Git.

Deploy the API per `render.yaml` using the free service, scoped Neon credentials and server-side secrets. Apply committed migrations to a backed-up target before rollout. Set `VITE_API_BASE_URL` to the production API base in Vercel and deploy the `client` root. Pin the allowed CORS origin. Enable an optional Gemini key only in the backend. Liveness `/api/v1/health` is used by UptimeRobot every five minutes. Readiness additionally queries the database. This keeps routine probes cheap while letting failure diagnosis distinguish process and data access.

## Verification and recovery

Run `npm run test:all` and the browser journey against disposable seeded PostgreSQL. Inspect workflow setup for the exact test environment. Assert one successful report creates one tracking ID and one new audit event. Force an append error locally and verify both writes roll back. Check concurrent submissions, public and owner visibility, optional attachments, tiles outage, and English and Tamil provider replies plus fallback.

| Symptom | First check |
|---|---|
| Frontend loads but live API waits | Check monitor frequency, liveness and database readiness separately. |
| Login fails only from Vercel | Compare CORS origin, API URL, token expiration and backend logs. |
| Tracking shows nothing | Verify confirmed ID, ownership and the moderation state. |
| Audit verification fails | Preserve evidence, locate the first inconsistent event and compare against a trusted checkpoint before repairing. |
| Chat shows local guidance | Confirm Gemini opt-in, provider configuration, quota and sanitized backend diagnostics. |

Practice by adding an issue-category filter. First define visible results for anonymous visitors and report owners. Implement and test the backend query, add a frontend control, then verify bookmarks and empty states. Use a fresh account to test the real flow and compare the saved row and audit event with the interface.

## Live verification

On 16 December 2026, a fresh browser after 15 minutes without test visits rendered the live homepage and loaded live reports. A separate live run after a 15-minute wait passed login, a synthetic report submission and tracking, and Gemini responses in English and Tamil. UptimeRobot checked the API every five minutes.
