# Backwall

Private sticky notes for the webpages you visit.

This first development build saves notes **only in the current Chrome
profile**. Google sign-in, Drive sync and sharing are not connected. It
does not send note text, page addresses or telemetry anywhere.

## Try the local milestone

1. In Chrome, open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select this repository’s `extension` folder.
3. Visit a normal HTTP(S) webpage, then click **Backwall** in the Extensions
   menu or pin it to the toolbar. Add a note and click **Save note**.
4. Close the panel. Reopen Backwall on the same page and confirm the note
   returns. Visit a different path and confirm you see a different set.
   **Edit** and **Delete** change only the local notes on the active page.

No build step or npm packages. Run the tests with Node.js 22 or newer:

```sh
node --test tests/*.test.mjs
```

Backwall uses the extension’s side panel rather than inserting private text
into the webpage. Page identity is origin + path, deliberately ignoring the
query string and fragment. Click the toolbar icon again after switching
pages. Internal browser pages are not supported. Local storage is not
encrypted against access to the same operating-system or browser profile.

See [PLAN.md](PLAN.md) for the Google-only v1 plan. The next milestone is
Google sign-in followed by private Drive sync. No spray, public wall, or
sharing is included here.
