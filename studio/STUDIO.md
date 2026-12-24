# Reel Studio: setup guide

Reel Studio is a website for making reels: write or paste a script, edit the scenes and the look, make the video, preview it, download it, then **Post now** or **Schedule**. It runs free on Cloudflare (website, database and the posting clock) and uses GitHub Actions to make the videos. No credit card is needed anywhere.

It has **accounts**. You are the admin. You share one join link, and each person gets their own private space: their own reels, their own Instagram, their own free AI keys and their own default look. Nobody sees anyone else's things.

```
 You and the people you invite (phone or laptop)
   │
   ▼
 Reel Studio website ─ Cloudflare Worker + D1 database ───────────┐
   │  writes scripts with each person's Gemini key                │ every minute:
   │  "Make the video" ──▶ GitHub Actions (studio-render.yml)     │ posts due reels
   │                        voice + pictures/clips + music        │ to each person's
   │  ◀── preview + download (Cloudinary, kept 30 days) ◀─┘       ▼ Instagram
   └──────────────────────────────────────────────────────────▶ Instagram
```

Your Telegram bot keeps working as before.

---

## Already running the first version? Upgrade in 6 steps

1. **Upload the new files** to your repo (keep the folders):
   - `studio/worker/` (all the files in it), `studio/src/` (including the new `components/` folder), `studio/index.html`, `studio/scripts/build-profiles.mjs`, `studio/STUDIO.md`
   - `bot/studio.py`, `bot/render.py`, `bot/captions.py`, `bot/media.py`, `bot/config.py`
   - the new fonts in `content/assets/fonts/`
   - Keep **your** `studio/wrangler.toml` (it has your database ID and the `reels-bot` name).
2. Wait for Cloudflare to rebuild (**Deployments** tab shows *Ready*).
3. Open your website. It now shows **Set up Reel Studio**. Type your `STUDIO_PASSWORD` as the **setup code**, then pick a username and password. That makes you the admin.
4. Your existing reels, Instagram and Gemini key carry over to your account automatically (they come from the Worker secrets you already have).
5. Go to **Settings**: check your default look (fonts, colours, handle, logo, music).
6. Optional: set up the **Connect Instagram** button for other people (section below).

After that, `STUDIO_PASSWORD` is only a setup code. You log in with your username and password.

---

## First-time setup (new install)

### 1. Put the files in your GitHub repo

Upload the `studio` folder, the `bot` folder and `content/assets/fonts` into your **Reels-Bot** repo, keeping the folder structure. GitHub skips `.github` on upload, so create `.github/workflows/studio-render.yml` by hand: **Add file → Create new file**, name it `.github/workflows/studio-render.yml`, and paste the contents.

**Don't upload `state/`.**

### 2. Create the database (Cloudflare D1)

1. On **dash.cloudflare.com**, go to **Storage & databases → D1 SQL database → Create database**, name it `reel-studio`.
2. Copy its **Database ID**.
3. On GitHub, open `studio/wrangler.toml` → pencil icon → paste the ID in place of `PASTE-YOUR-D1-DATABASE-ID-HERE` → **Commit**.

Reel Studio creates its own tables the first time it runs.

### 3. Create the website (Cloudflare Worker from GitHub)

1. **Workers & Pages → Create → Import a repository** → pick **Reels-Bot**.
2. Settings: **Project name** must match `name` in `wrangler.toml` (for example `reels-bot`). **Root directory:** `studio`. **Build command:** `npm run build`. **Deploy command:** `npx wrangler deploy`.
3. **Deploy**, then copy your website address (like `https://reels-bot.<you>.workers.dev`).

### 4. Add the website's secrets

**Important:** go to **your Worker → Settings → Variables and secrets** (the *runtime* one at the top of the right-hand menu, **not** the one inside **Builds**). Add each as type **Secret**:

| Name | Value |
|---|---|
| `STUDIO_PASSWORD` | the **setup code** for creating the admin account (step 6) |
| `SESSION_SECRET` | any long random text (40+ characters). It signs logins **and encrypts everyone's saved keys**: if you ever change it, everyone is logged out and must re-enter their keys and reconnect Instagram. |
| `ENGINE_SECRET` | another long random text. GitHub needs the same value (step 5). |
| `GITHUB_TOKEN` | a fine-grained GitHub token for Reels-Bot with **Actions: Read and write** |
| `GEMINI_API_KEY` | *your* Gemini key (only the admin uses this one) |
| `IG_USER_ID`, `IG_ACCESS_TOKEN` | *your* Instagram (only the admin uses these; you can also connect on the Settings page instead) |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | your Cloudinary. Everyone's videos and uploads are stored here. |
| `IG_APP_ID`, `IG_APP_SECRET` | optional: turns on the **Connect Instagram** button (see below) |

Check it worked: open `https://<your-site>/api/health`. Each name should say `true` (the two `IG_APP_` ones only if you added them).

### 5. Connect GitHub back to the website

GitHub: **Reels-Bot → Settings → Secrets and variables → Actions → New repository secret**:

| Name | Value |
|---|---|
| `STUDIO_URL` | your website address, no `/` at the end |
| `STUDIO_ENGINE_SECRET` | exactly the same text as `ENGINE_SECRET` |

### 6. Create your admin account and try it

1. Open your website. It shows **Set up Reel Studio**. Enter `STUDIO_PASSWORD` as the setup code, choose a username and password.
2. **Settings** → check your default look.
3. **New reel → Write it for me**, type an idea → **Write the script** → **Make the video**. In GitHub's **Actions** tab a **Studio render** run starts; after a few minutes the video appears.
4. **Post now**, **Schedule**, or **Download video**.

**Tip:** on a phone, open the website and use **Add to Home Screen** so it works like an app.

---

## Inviting people

1. **People** (top menu, admin only) → **Copy link** under **Join link**, and send that one link to everyone you want. It works for as many people as you like.
2. They open the link, pick a username and password, and land on **Settings**, where the page walks them through:
   - **Instagram:** the Connect button (below), or pasting an access token.
   - **Gemini key** (free, 1 minute, needed to write scripts).
   - **Cloudflare key** (free, optional, for AI pictures. Without it, scenes use stock photos or their own uploads).
3. If the link gets shared too widely: **Make a new link** (the old one stops working; people who already joined aren't affected), or **Turn joining off** until you need it again.
4. If someone forgets their password: **People → Reset password** gives you a temporary one to send them.

### The "Connect Instagram" button (optional, recommended)

Without it, people have to paste an Instagram access token, which is fiddly. To turn the button on:

1. **developers.facebook.com → My Apps → your app → Instagram → API setup with Instagram login.**
2. Under **Set up Instagram business login → Business login settings**, add this **OAuth redirect URI** and save:
   `https://<your-site>/api/ig/callback`
3. On the same page, copy the **Instagram app ID** and **Instagram app secret**, and add them to the Worker as the secrets `IG_APP_ID` and `IG_APP_SECRET`.
4. For each person: **App roles → Roles → Add people → Instagram Tester** → their Instagram username. They accept it inside Instagram (**Settings → Website permissions / Apps and websites → Tester invites**). Their account must be **Professional** (Creator or Business).

While your Meta app is in development mode, only Instagram accounts added as testers can connect. That's fine for a small group.

---

## How things work

- **Statuses:** Draft → Making video → Ready to post → (Posting soon / Scheduled) → Posting → Posted.
- **Style tab** on each reel: caption font, size, colours, position, ALL CAPS; background music and its volume; handle, logo in the corner, end card text, background and headline colours, and the AI picture style. New reels start with the look from **Settings → Your default look**.
- **Your own pictures and clips:** each scene has **Use my own picture or clip**. A picture replaces the AI picture. A clip plays muted, looped or trimmed to the scene. Limits: pictures 10 MB, clips 100 MB, music 40 MB.
- **Editing:** changing scenes or the style means making the video again. Changing only the caption keeps the video.
- **Downloads:** every finished video has **Download video**. Videos are kept for **30 days**, then deleted automatically so the free storage doesn't fill up (the reel itself stays; you can make the video again).
- **Instagram tokens** renew themselves every ~20 days.
- **Profiles, voices and banned phrases** come from `config/profiles/*.yaml`, shared by everyone and by the Telegram bot.

## Privacy notes

- Each person's keys and Instagram token are stored **encrypted** and never shown again in full, not even to the admin.
- The render job runs in **your GitHub repo**. If the repo is **public**, its Actions logs are public too. Keys are masked in the logs, but a reel's ID (made from its title) shows in the run name. If that bothers you, make the repo **private**: GitHub gives private repos 2,000 free Actions minutes a month, which is roughly 300 to 400 videos.
- Everyone's videos and uploads are stored in **your** Cloudinary account.

## Free limits

- Cloudflare Workers: 100,000 requests a day. D1: free. Scheduled check every minute: free.
- GitHub Actions: free on a public repo; 2,000 minutes a month on a private one.
- Gemini and Cloudflare AI pictures: each person's own free allowance.
- Cloudinary (shared): 25 free credits a month. With videos deleted after 30 days, this covers a small group comfortably.

## If something goes wrong

- **"The website can't see …" / everything `false` on `/api/health`:** the secrets are in the **Builds** box instead of the runtime **Variables and secrets**.
- **Can't log in:** usernames aren't case-sensitive, passwords are. After 8 wrong tries, wait 15 minutes. The admin can reset passwords on **People**.
- **"GitHub refused to start the render":** `GITHUB_TOKEN` is wrong or lacks **Actions: Read and write**, or `studio-render.yml` is missing.
- **Stuck on "Making video":** GitHub → Actions → **Studio render** → look at the red step.
- **"bad engine secret":** `STUDIO_ENGINE_SECRET` (GitHub) and `ENGINE_SECRET` (Cloudflare) don't match.
- **Connect Instagram says the redirect URI is invalid:** the address in the Meta dashboard must be exactly `https://<your-site>/api/ig/callback`.
- **Posting failed:** the reason is on the reel page. Fix it, then **Post now** again.

## Running it on your computer (optional, for developers)

```bash
cd studio
npm install
# create studio/.dev.vars with the secrets from step 4 (NAME=value per line)
npm run dev                      # builds the website and runs it at http://localhost:8787
```
