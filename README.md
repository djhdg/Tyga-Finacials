# Tyga-Finacials
Gamma Signals

## Composio integration

Composio is wired into the server side of the application using the current `@composio/core` SDK. The browser must never receive the project API key.

### Server setup

1. Use Node.js 22.22.3+.
2. Install dependencies with `npm install`.
3. Set `COMPOSIO_API_KEY` in the deployment environment.
4. Deploy the `api/` functions on a serverless host such as Vercel.
5. Check `GET /api/composio/health` to confirm the server can see the configuration.

The current frontend is a static/Jekyll-style site, so the Composio key is intentionally kept out of `index.html` and other browser assets. User-scoped Composio sessions should be added only after the application's real authenticated user/tenant identity is available on the server.


## Server-side integration configuration

Set these variables in the Vercel project environment (Production, Preview, and Development as appropriate):

- `COMPOSIO_API_KEY`: Composio Platform project key. The app currently supports per-user Gmail connection and connection-status checks.
- `TELEGRAM_BOT_TOKEN`: Telegram bot token. It is read only by the server API; never put it in browser storage or source control.
- `FIREBASE_API_KEY`: optional override for the public Firebase Web API key used by the server to verify Firebase ID tokens. If omitted, the app's public Firebase project key is used.

The Firebase Authentication Email/Password provider must be enabled. After deploying the auth migration, sign in once as the existing administrator so legacy passcodes and user profiles are copied into the new per-record collections. Do not delete legacy records until that migration is verified.

Telegram alerts now require the server-side `TELEGRAM_BOT_TOKEN` and a user's Telegram chat ID. Existing browser-stored Telegram bot tokens are no longer read and are cleared when the new notification script loads.

Firestore rules must be deployed from `firestore.rules` before relying on the new per-record registration flow. Existing Firebase Auth accounts remain in Firebase Authentication; migration copies their Tyga profile records, not passwords or authentication credentials.
