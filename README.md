# GuestEntryList

An account-free guest pass and event check-in platform with an invite-only organizer beta. This source release reflects the latest deployed application, with deployment-specific secrets, invitation seed, and database records excluded.

## Run locally

Requirements: Node.js 22.13+ (with `node:sqlite`), npm, Bash. No application dependencies to install.

```bash
npm run dev
# Open http://localhost:3000
```

The local preview uses an in-memory SQLite adapter and fictional demo guests. Data resets when restarted. Local-only administrator setup at `/#admin` uses the clearly marked test code in `tests/preview.mjs`; never use that code or the preview secrets in production. Create an administrator, issue an invite to a test organizer, and log in from `/#account`. Guests use their unique pass without an account.

```bash
npm test
npm run build
npm run validate
```

`worker/index.js` is generated from the editable worker modules and bundled assets by `scripts/compose.mjs`. The build produces `dist/server/index.js` and copies SQL migrations. No generated bundle is required in version control.

## Structure

- `worker/`: frontend, API, offline check-in, pricing and service worker
- `assets/`: images, fonts, QR and spreadsheet libraries
- `drizzle/`: ordered SQLite/D1 schema migrations; migration 0006 is intentionally a no-op in this portable release
- `tests/`: automated API, auth, sharing, pricing, UI and offline tests; preview server
- `docs/`: beta release, pricing and invitation implementation notes
- `design/`: logo and design assets

## Deploying your own instance

The application is a Cloudflare-compatible JavaScript Worker with a D1-style `DB` binding. Set up a new D1 database, apply the SQL migrations in numeric order, and bind it as `DB`. Build and deploy `dist/server/index.js` as an ES module, with the provider-specific hosting configuration for your own project. `.openai/hosting.json` preserves binding information for Sites packaging; supply your own project identifier when deploying on Sites. No production database or external-provider secrets are included.

Set fresh server-side secrets (do not commit them):

- `ADMIN_SETUP_TOKEN`: unpredictable, one-time bootstrap secret for the first administrator
- `PASSWORD_PEPPER`: independent high-entropy password hashing secret; keep stable for existing users
- `PUBLIC_APP_ORIGIN`: your canonical HTTPS origin for invitation links
- `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`: configure only after verifying your own Brevo sender
- `BREVO_ENABLED`: leave false/unset until actual provider credentials and delivery are validated; true enables reviewed bulk email sending

The beta supports pricing and entitlements, but payment checkout, automated WhatsApp/SMS delivery, provider delivery webhooks and production physical-device testing remain pending. Local provider tests use mocked delivery, not real messages. Manual WhatsApp and email composers require the organizer to send the invitation themselves. Do not deploy with local test secrets or enable live delivery without testing and consent controls.
