# Reel Studio: setup guide

Reel Studio is a website for your reels: write or paste a script, edit the scenes, make the video, preview it, then **Post now** or **Schedule**. It runs free on Cloudflare (website, database and the posting clock) and uses your existing GitHub setup to make the videos. No credit card is needed anywhere.

```
 You (phone or laptop)
   │
   ▼
 Reel Studio website ─ Cloudflare Worker + D1 database ───────────┐
   │  writes scripts with Gemini                                   │ every minute:
   │  "Make the video" ──▶ GitHub Actions (studio-render.yml)      │ posts due reels
   │                        voice + AI pictures + video            │ to Instagram
   │  ◀── preview (Cloudinary) ◀──────┘                            ▼
   └───────────────────────────────────────────────────────────▶ Instagram
```

Your Telegram bot keeps working as before. You can use both while you get used to the website.

**Time needed:** about 30 minutes, once.

---

## 1. Put the new files in your GitHub repo

From the zip, upload these into your **Reels-Bot** repo, keeping the folder structure:

| What | Where |
|---|---|
| the whole `studio` folder (skip `node_modules`, `dist`, `.dev.vars` if you see them) | `studio/` |
| `bot/studio.py`, `bot/cli.py`, `bot/render.py`, `bot/writer.py` | `bot/` |
| `.github/workflows/studio-render.yml` | GitHub skips `.github` on upload, so create it by hand: **Add file → Create new file**, name it `.github/workflows/studio-render.yml`, and paste the contents |

**Don't upload `state/`.**

## 2. Create the database (Cloudflare D1)

1. Go to **dash.cloudflare.com** and log in. Use the same account as your AI pictures.
2. In the left menu, go to **Storage & databases → D1 SQL database → Create database**.
3. Name it `reel-studio` → **Create**.
4. Copy the **Database ID** shown on the database page (a long code like `3f2a…`).
5. On GitHub, open `studio/wrangler.toml` → pencil icon → replace `PASTE-YOUR-D1-DATABASE-ID-HERE` with your ID → **Commit**.

You don't need to create any tables. Reel Studio creates them by itself the first time it runs.

## 3. Create the website (Cloudflare Worker from GitHub)

1. In Cloudflare, go to **Workers & Pages → Create → Import a repository** (sometimes shown as *Connect to Git* or *Continue with GitHub*).
2. Allow Cloudflare to access your GitHub and pick the **Reels-Bot** repo.
3. Fill in the settings:
   - **Project name:** `reel-studio`. It must match `name` in `wrangler.toml`.
   - **Root directory** (may be under *Advanced settings*): `studio`
   - **Build command:** `npm run build`
   - **Deploy command:** `npx wrangler deploy`
4. Click **Deploy**. The first build takes 1–3 minutes.
5. When it's done, Cloudflare shows your website address, like `https://reel-studio.<your-name>.workers.dev`. **Copy it.**

From now on, every time you change files in the repo, Cloudflare rebuilds the website automatically.

> Cloudflare's menus get renamed from time to time. If a button isn't where this guide says, look for the same idea nearby, or send Claude a screenshot.

## 4. Add the website's secrets

In Cloudflare: **Workers & Pages → reel-studio → Settings → Variables and secrets → Add**. Choose type **Secret** for each:

| Name | Value |
|---|---|
| `STUDIO_PASSWORD` | the password you'll log in with (make it strong) |
| `SESSION_SECRET` | any long random text (40+ characters), e.g. from a password generator |
| `ENGINE_SECRET` | another long random text (different from the one above). You'll also put it in GitHub (step 5) |
| `GITHUB_TOKEN` | a GitHub fine-grained token with **Actions: Read and write** on Reels-Bot. You can reuse your cron-job.org token. |
| `GEMINI_API_KEY` | your Gemini key (same as the GitHub secret) |
| `IG_USER_ID` | your Instagram user ID (same as the GitHub secret) |
| `IG_ACCESS_TOKEN` | your Instagram token (same as the GitHub secret) |
| `CLOUDINARY_CLOUD_NAME` | same as the GitHub secret |
| `CLOUDINARY_API_KEY` | same as the GitHub secret |
| `CLOUDINARY_API_SECRET` | same as the GitHub secret |

Saving a secret updates the website within seconds.

> Reel Studio keeps its own copy of the Instagram token and **renews it by itself** every ~20 days, so you don't need to update it here again.

## 5. Connect GitHub back to the website

In GitHub: **Reels-Bot → Settings → Secrets and variables → Actions → New repository secret**:

| Name | Value |
|---|---|
| `STUDIO_URL` | your website address from step 3, e.g. `https://reel-studio.your-name.workers.dev` (no `/` at the end) |
| `STUDIO_ENGINE_SECRET` | exactly the same text as `ENGINE_SECRET` in step 4 |

Your existing secrets (Cloudinary, Cloudflare AI pictures, Pexels, Gemini) are reused by the render job automatically.

## 6. Try it

1. Open your website address and log in with `STUDIO_PASSWORD`.
2. Click **Check connections** at the bottom. You should see your Instagram username, Gemini, and the GitHub token.
3. **New reel → Write it for me → Short (~30s)**, type an idea → **Write the script**.
4. Check the scenes, change anything you like → **Make the video**. In GitHub's **Actions** tab you'll see a **Studio render** run start. After a few minutes the video appears in the phone frame.
5. **Post now** (it goes out within a minute or two) or **Schedule** (pick a date and time).

**Tip:** on your phone, open the website and use **Add to Home Screen**, so it works like an app.

---

## How things work

- **Statuses:** Draft → Making video → Ready to post → (Posting soon / Scheduled) → Posting → Posted. Rejected and Needs attention can be fixed and made again.
- **Editing:** you can change scenes on drafts, ready, failed and rejected reels. Changing scenes means making the video again. Changing only the caption keeps the video.
- **Scheduling** is exact to the minute: Cloudflare checks every minute and posts what's due.
- **Your own scripts:** choose **I have a script** and paste SCENE / Visual: / VO: / Text: / PAUSE lines. Every VO and Text line is kept exactly. There's no length limit, so long scripts work too.
- **Profiles, voices, art styles and banned phrases** come from `config/profiles/*.yaml`, the same files the Telegram bot uses. Edit them on GitHub, and both the bot and the website pick up the changes.

## Free limits (more than enough for you)

- Cloudflare Workers: 100,000 requests a day. D1 database: free. One scheduled check per minute: free.
- GitHub Actions: free (public repo).
- Gemini, Cloudflare AI pictures and Cloudinary: your existing free allowances. Each reel uses one picture per scene.

## If something goes wrong

- **Can't log in:** check `STUDIO_PASSWORD` is set in step 4 (as a Secret, on the `reel-studio` Worker).
- **"GitHub refused to start the render (401/403/404)":** `GITHUB_TOKEN` is wrong or lacks **Actions: Read and write**, or `studio-render.yml` isn't in `.github/workflows/`.
- **Stuck on "Making video" for a long time:** open GitHub → Actions → **Studio render** and look at the red step. After 45 minutes the website marks it *Needs attention* with a hint.
- **Render failed with "401" or "bad engine secret":** `STUDIO_ENGINE_SECRET` (GitHub) and `ENGINE_SECRET` (Cloudflare) aren't exactly the same.
- **Posting failed:** the reason is shown on the reel page. Fix it, then press **Post now** again.

## Running it on your computer (optional, for developers)

```bash
cd studio
npm install
cp .dev.vars.example .dev.vars   # fill in test values
npm run dev                      # builds the website and runs it at http://localhost:8787
```
