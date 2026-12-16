# GovChain engineering stack

[Start the step-by-step build guide](BUILD-GUIDE.md)

[Track a sample report](https://govchain-self.vercel.app/track/ISS-2026-24968183676) · [Source](https://github.com/Murshid-CSE/govchain-backend)

| Area | Implementation |
|---|---|
| Languages and UI | JavaScript for the API, TypeScript/TSX for the client, SQL and CSS. React, React Router, Vite, Tailwind CSS, Leaflet, OpenStreetMap tiles and Lucide React. |
| API and identity | Node.js, Express, Prisma ORM and migrations, Zod validation, bcryptjs password hashing, JSON Web Tokens and role-based access control. Helmet, CORS and express-rate-limit middleware. |
| Data and files | PostgreSQL on Neon. Multer handles uploads and the AWS SDK S3 client supports S3-compatible object storage. |
| Tracking and audit | Random numeric tracking suffixes, a database uniqueness constraint and bounded collision retries. Report creation and audit insertion share one transaction. SHA-256 links each audit event to its predecessor. A transaction-scoped advisory lock serializes concurrent audit appends. |
| Testing and delivery | Node test runner, Playwright, GitHub Actions, TypeScript checks and Oxlint. Vercel hosts the client and Render runs the API. Docker Compose and HAProxy support separate replica/failover tests. |
| Evidence | 50 concurrent issue and grievance submissions on disposable PostgreSQL produced 50 distinct tracking IDs and 50 audit events. Audit failure rolled back each type of report. The public login, submission and tracking path was also verified. |

## Browser release check

This check creates a synthetic citizen and public report on the live demo. Use Node.js, Microsoft Edge and Playwright. From the repository root run `npm ci`, then `node docs/study/check-live.cjs`.
