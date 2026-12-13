# Backwall: notice-only shared notes pilot

This is a two-account pilot, not a public launch. Private notes still use the
existing Chrome Extension OAuth client and Google Drive. Shared notes use a
separate service and an identity-only Google login. The service never receives
the private Drive access token or private notes that were not shared.

## What the recipient sees

Backwall's email includes the sender's verified Google email, the target page
address, and directions to open the extension. The email contains no note
body, preview, share token, or Drive link. Backwall displays the read-only
note in **Shared with you** on that exact page for the invited Google account.
Forwarding the notice does not grant access. **Shared by you → Revoke access**
removes future access. A recipient can still copy anything they already read.
The note is a snapshot; editing/deleting the private original does not change
it. Older Drive shares are separate; revoke those in Drive if no longer wanted.

## Start here: test on one Mac

You do not need a hosted server or DNS change for the first inbox test:

1. Use two separate Chrome profiles and two Google accounts you control. Use
   the exact email address associated with your Resend account as recipient B.
2. Create a **Web application** Google OAuth client with the exact redirect URI
   `http://127.0.0.1:8787/oauth/callback`. Keep your existing **Chrome
   Extension** client for private Drive notes. Put both accounts on the Cloud
   test-user list and in the service's `BACKWALL_TEST_USERS` setting.
3. Use the settings below with `BACKWALL_ORIGIN=http://127.0.0.1:8787`,
   `BACKWALL_MAIL_FROM=Backwall <onboarding@resend.dev>`, and a local private
   SQLite path. Keep the Resend key and Google web client secret on your Mac.
   Configure a **separate copy** of the extension with
   `node scripts/configure-sharing.mjs http://127.0.0.1:8787`.
4. Load the configured build in both profiles. In each profile, connect Drive
   and then click **Connect shared notes**. The service cannot deliver an
   invitation to an account that has not connected sharing yet.
5. Follow the pilot test below with a throwaway note. The loopback server only
   works on your Mac. For another device use an HTTPS host and a verified
   sending domain when addressing anyone other than your Resend account.

[Google's localhost OAuth rules](https://developers.google.com/identity/protocols/oauth2/web-server#uri-validation) ·
[Resend's test sender rules](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain)

## Setup

1. Choose an HTTPS origin and a persistent-volume Node 22+ host. The service
   uses a single Node process and SQLite; do not use an ephemeral filesystem
   or run several replicas with independent database files. The database
   contains shared note bodies and account information; keep the volume
   private, backed up and encrypted at rest for any real user pilot. Avoid
   logging request URL queries, bodies, or authorization headers at the proxy.
2. In the existing pilot Cloud project, create a **Web application** OAuth
   client for the service. Authorize exactly `https://YOUR-SERVICE/oauth/callback`
   (or `http://127.0.0.1:8787/oauth/callback` for local testing). Do not put its
   secret in the extension. Keep both pilot Google accounts on the test list
   if the project is in Testing.
3. Configure an email provider sender. This prototype uses Resend with a
   verified From address. Store all server secrets on the service host only.
   Use an isolated sending key for the pilot. There is no automatic fallback
   send on a mail failure, and provider acceptance is not inbox delivery.
4. Set the environment variables and start the service:

   | Variable | Purpose |
   |---|---|
   | `BACKWALL_ORIGIN` | Bare HTTPS origin (loopback HTTP also supported) |
   | `BACKWALL_DB` | SQLite path on a persistent private volume |
   | `BACKWALL_EXTENSION_ID` | `lginajcgjpndipgmkmpgehodnkbgblep` for current dev build |
   | `GOOGLE_WEB_CLIENT_ID` / `GOOGLE_WEB_CLIENT_SECRET` | Server OAuth client credentials |
   | `RESEND_API_KEY` / `BACKWALL_MAIL_FROM` | Sender credentials and From address |
   | `BACKWALL_TEST_USERS` | Comma-separated verified Google emails allowed in the pilot |
   | `PORT` / `BIND_HOST` | Defaults to port 8787 on 127.0.0.1 |

   ```sh
   node service/server.mjs
   node scripts/configure-google.mjs YOUR_EXISTING_CHROME_CLIENT_ID
   node scripts/configure-sharing.mjs https://YOUR-SERVICE
   ```

   If sharing is not configured, private notes continue to work and the new
   sharing controls are hidden. Do not put secrets in the ZIP or repository.

## Pilot test

Both accounts must load Backwall, connect their usual Google Drive account,
and click **Connect shared notes** once on a normal webpage. Use a throwaway
note and a public HTTPS page with a non-sensitive path. The page URL sent in
the email uses only the origin and path, not its query or fragment. Confirm:

1. Account A shares the note with B, and B's email contains no note or preview.
2. On that page, B sees the note under **Shared with you**, read-only.
3. Signed-out, wrong-account, and other-page views cannot open it.
4. A revokes access. After B reopens the panel, the note is gone.
5. A's original private note was never published or changed.

Run `node --test tests/*.test.mjs` for the local suite. The sharing service
test uses an actual HTTP server and SQLite with simulated Google and email
responses. Public rollout requires abuse prevention, retention and data
deletion handling, privacy review, and real provider verification.
