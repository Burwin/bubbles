# bubbles — Initial Google Cloud Deploy Plan

Target infrastructure (BUB-5):
- **GCP Project:** `harris-family-archive`
- **Region:** `us-central1`
- **Runtime:** Google Cloud Run (single service `bubbles` serving both `apps/api` and the built `apps/web` static bundle)
- **Database:** Cloud Firestore (Native mode) in `harris-family-archive`, collection `chores` (auto-seeded with the 15 home maintenance chores on first start when empty)
- **Suggested Hostname:** `bubbles.harrisfamily.dev` (or a subdomain of an existing domain Michael owns)

## Environment Variables (Cloud Run)

| Variable | Value / Source |
| --- | --- |
| `NODE_ENV` | `production` |
| `STORAGE_BACKEND` | `firestore` |
| `GOOGLE_CLOUD_PROJECT` | `harris-family-archive` |
| `OWNER_EMAIL` | `burwin.harris@gmail.com` |
| `GOOGLE_CLIENT_ID` | OAuth 2.0 Web Client ID (from step 2 below) |
| `SESSION_SECRET` | Random 32-byte hex secret stored in Secret Manager (`bubbles-session-secret`) |

> `ALLOW_DEV_AUTH` is never set in production, and the server refuses to enable it whenever `NODE_ENV=production`.

## One-Time Setup Steps (Need Owner Approval Before Executing)

1. **Confirm custom hostname:** Approve `bubbles.harrisfamily.dev` (or pick another hostname) and confirm where DNS is hosted.
2. **Create Google OAuth 2.0 Web Client:** In Google Cloud Console (`harris-family-archive` → APIs & Services → Credentials), create an OAuth 2.0 Client ID (Web application) with:
   - Authorized JavaScript origin: `https://bubbles.harrisfamily.dev` (and the Cloud Run `.run.app` URL if testing before DNS)
   - Authorized redirect URI: `https://bubbles.harrisfamily.dev`
3. **Create Secret Manager secret:** Store a generated 32-byte random `SESSION_SECRET` as `bubbles-session-secret` and grant the Cloud Run service account `roles/secretmanager.secretAccessor`.
4. **Verify Firestore & IAM:** Confirm Firestore is enabled in `harris-family-archive` and grant the Cloud Run service account `roles/datastore.user`.
5. **Deploy Cloud Run service & Cloud Build trigger:** Create a Cloud Build trigger on pushes to `master` that builds `Dockerfile` and deploys to Cloud Run (`bubbles`, `us-central1`, `--allow-unauthenticated` because the app enforces Google Sign-In + owner-only check in `apps/api`).
6. **Map custom domain & DNS:** Create a Cloud Run domain mapping for `bubbles.harrisfamily.dev` and add the CNAME / A / AAAA DNS records at the DNS registrar.
