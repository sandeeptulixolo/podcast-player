# Public Podcast Player v2 — Secure Google Drive Edition

`mobile-v2/` is a standalone static PWA (zero build step, zero secrets in Git) that streams your `.m4a` episodes, `.turns.json`, `.section.md`, `.anchors.json`, and diagrams directly from **Google Drive**—removing the GitHub repository size limit completely.

## Folder Structure in Google Drive

Upload your book podcast folder(s) into one root Google Drive folder (for example `PodcastLibrary/`):

```text
PodcastLibrary/
  Becoming-LLM-Engineer/
    book/
      podcast/
        index.json
        chapter07-context-engineering/
          04-7-1-the-window-is-a-budget-not-a-container.m4a
          04-7-1-the-window-is-a-budget-not-a-container.turns.json
          04-7-1-the-window-is-a-budget-not-a-container.section.md
          04-7-1-the-window-is-a-budget-not-a-container.anchors.json
```

(Or point directly at a single `podcast/` folder that contains `index.json`.)

---

## Channel A (Recommended, $0, No Backend): Direct Google OAuth 2.0

Best for personal listening across your phone and PC with zero server maintenance.

1. Open [Google Cloud Console](https://console.cloud.google.com/) → create/select a project → enable **Google Drive API**.
2. Go to **APIs & Services → OAuth consent screen** → choose **External**, add your Google email as a Test User, and add scope `https://www.googleapis.com/auth/drive.readonly`.
3. Go to **APIs & Services → Credentials → Create Credentials → OAuth client ID → Web application**.
4. Under **Authorized JavaScript origins**, add your public player URL (e.g. `https://sandeeptulixolo.github.io` and optionally `http://127.0.0.1:8124` for local testing).
5. Copy the **Client ID** (`xxxx.apps.googleusercontent.com`).
6. Deploy `mobile-v2/` to GitHub Pages (or any static host), open it, paste the **Client ID** and your **Google Drive folder URL/ID**, and click **Sign in with Google & Load**.

**Security**: Read-only scope (`drive.readonly`), short-lived OAuth token kept only in `sessionStorage`/memory, sent directly to `www.googleapis.com` over HTTPS, and never committed to Git.

---

## Channel B (Shared Access / No OAuth Popup): Secure Cloudflare Worker Proxy

Best if you want to open the public player with a single **Access Key** without clicking Google Sign-In every hour.

1. In Google Cloud Console, create a **Service Account**, download its JSON key, and share your Google Drive root folder with the Service Account's email (**Viewer** permission only).
2. Deploy `worker/drive-proxy.js` to a free **Cloudflare Worker** (100,000 free requests/day) and store the 5 encrypted secrets via `wrangler secret put`:
   - `DRIVE_ROOT_FOLDER_ID`
   - `SA_CLIENT_EMAIL`
   - `SA_PRIVATE_KEY`
   - `PLAYER_ACCESS_KEY` (any strong random passphrase you invent)
   - `ALLOWED_ORIGIN` (e.g. `https://sandeeptulixolo.github.io`)
3. In Player v2 Settings, switch to **🛡️ Secure Proxy**, paste your Worker HTTPS URL and Access Key, and click **Connect Proxy & Load**.
