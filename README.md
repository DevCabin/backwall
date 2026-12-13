# Backwall

Private sticky notes for the webpages you visit, stored in your Google Drive.
See [PLAN.md](PLAN.md) for scope and [GOOGLE-SETUP.md](GOOGLE-SETUP.md) to
configure the OAuth test client. The repository ships no credentials and
does not migrate notes from the previous local prototype.

## Try the Google-enabled development build

1. Configure the Google test client in [GOOGLE-SETUP.md](GOOGLE-SETUP.md).
2. In Chrome, open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select this repository's `extension` folder.
4. Visit an ordinary HTTP(S) page, click **Backwall**, then choose
   **Connect Google**. Add a note and click **Save note**.
5. Reopen Backwall on the same page. A connected profile with the same
   Google account should load your note from Drive.

No npm packages or build step. Run the tests with Node.js 22 or newer:

```sh
node --test tests/*.test.mjs
```

Notes stay in the extension side panel, not the page document. The extension
requests scoped access to its own Google Drive files, not the user's whole
Drive. It makes no Backwall server or telemetry calls. Page identity is
origin + path; query strings and fragments are not saved. There is no
sharing, public wall, paint, or background browsing in this build. Live
Google consent and cross-profile sync still require your configured client
and a real test account.

## Sharing beta

Share creates a separate read-only snapshot in your Google Drive containing the
selected note and its page address (origin and path only). It never shares the
private note file or folder. By default Share and email asks Google Drive to email the recipient an
invitation. Uncheck the email option to share without a notification; the
link remains available either way. The recipient opens it in Drive using the exact Google
account you selected. Revoke access using Drive's Share menu for the copy.
Edits or deletion of the original note do not change the shared snapshot.
In-page reception is not included in this beta.
