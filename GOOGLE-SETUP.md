# Connect Backwall to Google for testing

This build is wired for Google OAuth and private Drive notes. It needs a
Chrome Extension OAuth client created in your Google Cloud project before
the real sign-in can be tested. It will not upload notes from the earlier
local prototype.

## 1. Create the client in your Google Cloud account

1. Create or select a **Backwall test project**. Enable the **Google Drive API**.
2. Under **Google Auth Platform**, configure Branding and Audience. If
   using External / Testing, add the Google account you will use with this
   Chrome profile as a test user.
3. Under **Data Access**, use only identity (`openid`, email) and
   `https://www.googleapis.com/auth/drive.file`. Do not add the full Drive
   scope.
4. Under **Clients → Create Client**, select **Chrome Extension**. Enter
   `lginajcgjpndipgmkmpgehodnkbgblep` for **Item ID**. This is the unpacked
   development extension ID. Confirm Chrome shows the same ID when you load
   the extension. No Web Store publication is needed for this development
   flow; the store-assigned ID, if different, needs separate configuration.
5. Copy the **OAuth client ID** ending in `.apps.googleusercontent.com`.
   It is the public identifier, not an API key, client secret, or access token.

[Google’s client creation guide](https://developers.google.com/workspace/guides/create-credentials) ·
[Chrome unpacked extension OAuth guidance](https://github.com/GoogleChrome/modern-web-guidance/blob/main/skills/chrome-extensions/references/extensions/auth-identity.md)

## 2. Configure the unpacked build

If you have Node.js 22 or newer, run from this directory:

```sh
node scripts/configure-google.mjs 'PASTE_YOUR_OAUTH_CLIENT_ID_HERE'
```

Or edit `extension/manifest.json` and replace only the
`oauth2.client_id` placeholder. Leave `key` unchanged. Keep your test
client configuration local. Then reload Backwall at `chrome://extensions`
or choose **Developer mode → Load unpacked** and select `extension`.

Open a page, click Backwall, and choose **Connect Google**. Grant access to
the extension's own files. If Google rejects the request, check the exact
extension ID, the **Chrome Extension** client type, the test-user list and
Drive API enablement. Do not widen the Drive scope. Disconnect in Backwall
clears its extension session and token cache; it does not sign you out of
Chrome itself or erase Drive notes.

## 3. Verify with a throwaway note

1. On a public test page, save a note. Backwall creates a private
   **Backwall** folder in Drive on the first save and stores only the
   note record and a page key derived from origin + path. Query strings
   and fragments are excluded.
2. In a fresh Chrome profile with the same Google account and extension ID,
   connect and revisit the page. Verify the note appears and edits persist.
3. Disconnect and check that the pane empties. Repeat in a profile signed
   into a second Google account and verify it cannot see the first note.

This is sequential sync. If Backwall detects a change since loading, it
refuses the write and lets you copy the draft and reload. It has no atomic
multi-device editing guarantee. It refuses shared Drive files and folders.
Drive cloud notes are not end-to-end encrypted.
