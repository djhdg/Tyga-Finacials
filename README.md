# Tyga-Finacials
Gamma Signals

## Server-side integrations

The application includes authenticated server endpoints for Telegram notifications and Composio Gmail connection. These endpoints require a deployment platform that supports Node.js server-side functions; the static frontend alone cannot run them.

### Runtime setup

- Node.js 22.22.3 or newer.
- Install dependencies with `npm install`.
- Configure the following server-only environment variables:
  - `COMPOSIO_API_KEY` — Composio Platform project key.
  - `TELEGRAM_BOT_TOKEN` — Telegram bot token.
  - `FIREBASE_API_KEY` — optional override for the Firebase Web API key used to verify ID tokens.
- Never place server secrets in browser code, local storage, or committed files.

### Firebase authentication and Firestore

Deploy the repository's `firestore.rules` before enabling the new registration flow. Firebase Authentication Email/Password sign-in must be enabled. After the rules are deployed, the existing administrator should sign in and open account management once to migrate legacy passcodes and profile records into the new per-record collections. Verify the migrated records before removing any legacy data.

Existing Firebase Authentication accounts and passwords are not migrated or changed. Removing a Tyga profile revokes Tyga app access but does not delete the corresponding Firebase Authentication account.

### Telegram

Users configure their Telegram chat ID in the app. The bot token is read only from the server-side `TELEGRAM_BOT_TOKEN` variable. Existing browser-stored bot tokens are no longer used.

### Composio

Composio uses per-Firebase-user sessions. The current UI supports Gmail connection and connection-status checks only; Gmail read/send workflows are not enabled.

### Validation and release precautions

Run `npm test` to execute the risk-control, Deriv proposal, scalping, and server-security self-tests. GitHub Actions also performs syntax checks.

Do not enable live Deriv execution until the updated Firestore rules and server environment are configured and a complete demo-account execution test has passed. Automated self-tests do not replace that end-to-end test.
