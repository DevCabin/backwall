# Backwall v1

**Working name:** Backwall  
**Repo:** `DevCabin/backwall`  
**Product:** Private sticky notes for the pages you visit, tied to your Google account.

## What ships

Open Backwall on a webpage, connect Google if needed, and leave yourself a plain-text sticky note. Add, edit, or delete notes. Close Chrome and return to the page later: open Backwall and the notes are there. Open that same page in a fresh Chrome profile, connect the same Google account, and the notes sync from Drive.

- Google accounts only. No separate Backwall account or anonymous release mode.
- Private by default, with no sharing controls in v1.
- Ordinary HTTP(S) pages that Chrome allows Backwall to access. Show a clear message on unsupported pages.
- No spray paint, public wall, friends, feed, real-time collaboration, or Backwall-operated backend. V2 adds read-only notes shared with specific Google accounts; the author retains edit and delete control.

## First user flow

1. Click the Backwall toolbar icon to open the current page’s notes.
2. If signed out, choose **Connect Google**. Show which account is connected.
3. Click **New note**, write, and click **Save**. Show **Saving**, **Saved**, or a clear failure with **Retry**. Never call a failed Drive write saved.
4. Return later and open Backwall to see the page’s notes. Edit or delete an existing note from the same panel.
5. Disconnect or switch accounts. Hide the previous account’s notes immediately; do not render any late response from the old session.

## Build choices

- **Extension:** Chrome Manifest V3, with TypeScript or plain JavaScript. Start with Chrome’s extension-owned side panel. It gives notes the feel of sticking to the current page without putting private note text into the site’s own document. A webpage overlay is not a privacy boundary. No content script is needed for v1 notes.
- **Page access:** Use temporary `activeTab` access after the toolbar click. If the panel stays open while navigating or switching tabs, clear the view and require a fresh grant when needed. Avoid broad site access and background browsing-history collection.
- **Page identity:** Start with origin + pathname. Exclude the query and fragment so tracking tokens or other URL extras aren’t saved by default. This means query-only and hash-only routes share a wall in v1; don’t silently claim otherwise. Keep the page title and note body out of diagnostic logs.
- **Google setup:** Register a stable dev extension ID and a Chrome Extension OAuth client, enable Drive API, and configure consent and test accounts. Request `drive.file` rather than access to the user’s whole Drive. Keep auth in extension-owned code; don't bundle a client secret or give page code tokens. Use a stable account identifier for isolation, not an email label alone.
- **Drive:** Use a normal private **Backwall** folder, not Drive’s unshareable hidden app-data folder. Store one small versioned JSON file per page with a page key and note records (`id`, `text`, `createdAt`, `updatedAt`). Look it up by app-owned metadata rather than resaving a new file on every visit. Check for changes since loading before overwriting. If the same note has changed elsewhere, preserve the draft and ask the user to reload or reconcile it. V1 does not promise simultaneous editing.
- **Privacy:** No shared database, public links, or tracking calls. Show the note as text, never as HTML. Validate imported or synced data. Keep signed-out tabs empty and isolate in-flight saves and reads by account and page. Drive is cloud storage, not local-only or end-to-end encryption.

## Build order

| Step | Deliverable | Done when |
| --- | --- | --- |
| 1. Extension shell | Toolbar action, side panel, page key, add/edit/delete UI with a local development store | A test note returns when the panel is reopened; another path shows a different set of notes. This is a development milestone, not a standalone release. |
| 2. Google connection | OAuth client, consent flow and account display | Connecting and disconnecting work with test accounts; denied or expired authorization is recoverable. |
| 3. Drive persistence | Find/create the private folder, fetch and save JSON, handle retry and deletion | A fresh profile with the same account gets the note and its edits; deletion stays deleted after reload. |
| 4. Release check | Regression and privacy checks on a few ordinary sites | Account B and signed-out views never see account A’s notes, stale writes do not alter the new account, query secrets are excluded, and unsupported pages fail cleanly. Test Drive failures and note text that looks like markup. |

**Success test:** On one URL, save a note in Chrome profile A. Reopen it in
profile B with the same Google account. Edit or delete it, reopen in A,
and see the change. Switch B to a different Google account and confirm
the original note never appears.

**First commit once the repo exists:** scaffold the extension and get one private note to survive reopening on the same test page. Add Google only after that works.

## References

- [Chrome Side Panel API](https://developer.chrome.com/docs/extensions/reference/api/sidePanel)
- [Chrome activeTab permission](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab)
- [Chrome extension OAuth setup](https://developer.chrome.com/docs/extensions/how-to/integrate/oauth)
- [Drive API scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)
- [Drive app-data limitations](https://developers.google.com/workspace/drive/api/guides/appdata)
