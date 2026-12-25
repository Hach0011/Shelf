# Shelf

A vibe coded, self-hosted read-it-later app that runs in one container.

- Save pages with a Chromium extension, a bookmarklet, by pasting a link, or by sharing from your phone
- Clean reader view with focus mode, text size, serif or sans, and light, sepia or dark themes
- Works on phones and can be added to the home screen
- Claude summaries, only when you ask
- Instagram videos: what they're about, the transcript and any links mentioned
- Tags, favourites, archive, mark as unread, search and sorting (press `/` to search, `f` for focus mode)
- Highlights and notes, reading progress, and Markdown or JSON export
- A reading speed test, so reading times match how fast you read
- Thumbnails, and archive, delete or summarise one item or many from the list
- Import from Raindrop.io or another CSV, daily backups, and one-click updates from GitHub releases
- Several people, each with their own reading list and Claude API key, joining by invite link

## Start it

You need a machine with Docker (including Compose) and Git, with ports 80 and 443 free.

1. Get the code. `mkdir updates` makes sure that folder belongs to you and not to Docker:

   ```sh
   git clone https://github.com/Hach0011/Shelf.git && cd Shelf && mkdir updates
   ```

2. Build and start it:

   ```sh
   docker compose up -d --build
   ```

3. Open <http://localhost>, or the machine's address from another device, and create the admin account: a username,
   a password and, if you like, your Claude API key (create one at <https://platform.claude.com>). Without a key,
   everything works except summaries and Instagram video analysis. You can change the password and key later in **Settings > Account**.

Whoever opens a new install first becomes its admin, so set it up before anyone else can reach it, for example
before opening it to the internet, or put a `SETUP_CODE` in `.env` so only you can. Passwords are stored only as
hashes and API keys are encrypted. To update from the web app, see
[Updating](#updating).

## Users

Admins can invite people from **Admin > Users**, which makes a one-time link that works for 7 days. Each
person chooses their own username and password and gets their own reading list, highlights and access tokens,
which nobody else can see in the app. Each person adds their own Claude API key, so their summaries are billed
to them, or the first admin can share theirs without the other person seeing it: tick **Let them use my Claude key** when
creating the invite, or choose **Manage > Share my key** next to someone who has already joined.
A key the person saves themselves takes priority. Only admins can install updates, download the whole database,
and invite or remove people. That database holds everyone's lists and their API keys, encrypted. Removing someone deletes
everything they saved.

**Manage** next to each person can also:
- **Make admin** or **Make member**. Admins can do everything above, so only make someone an admin if you'd trust
  them with the server. Nobody can change their own role, so there is always at least one admin. The shared Claude
  key is always the first admin's, and other admins only use it if it's shared with them.
- **Reset password link**: a one-time link, shown once and good for 24 hours, that lets them choose a new password.
  Using it signs them out everywhere else.

Invited users can't save pages from your private network, and their videos are downloaded without your
Instagram cookies. Only admins' saves can do either.

Upgrading from before 1.8? Your password becomes an account named `admin`, which keeps everything you saved.
Sign in with `admin` and your usual password.

## Browser extension (Chrome, Edge, Brave and other Chromium browsers)

Open **Settings > Saving links** in the web app to download it, along with these steps. Browsers don't let a website
install an extension for you.

1. Extract the zip somewhere you'll keep it (or use the `extension` folder from this project).
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Choose **Load unpacked** and pick the `extension` folder.
4. In the web app, open **Settings > Access tokens** and create one.
5. Open the extension's **Options**, enter your `https://` address and the token, then **Save and test**.

Click the icon (or press Alt+Shift+S) to save the current page. It sends the page as you see it,
so articles behind a login still save. The popup then lets you add tags or mark it a favourite. Right-click
a link or a page to save it without opening the popup; the menu can be turned off in the extension's options.

The extension never holds your password. Its token can only save links, is stored on the server as a hash,
and can be revoked in Settings. It only connects over HTTPS (or to `localhost`), so set up [HTTPS](#https) first.
It removes form fields, scripts and embedded frames from a page before sending it. After updating from an older copy, click reload on
`chrome://extensions`, which also deletes the password it had stored.

### Bookmarklet

In any other browser, drag **Save to Shelf** from **Settings > Saving links** to the bookmarks bar.

## On your phone

Open the server's address on your phone. The layout adapts, and **Add to Home Screen** gives you an app icon.

To share links straight into it you have two options:

- **Android:** install it from an **HTTPS** address, and "Shelf" appears in the share sheet.
- **iPhone:** make a Shortcut (steps below).

### iPhone Shortcut

1. In **Settings > Access tokens**, create a token and copy it. It's only shown once.
2. In the Shortcuts app, make a new shortcut called "Add to Shelf". In its details, turn on **Show in Share Sheet**
   and set it to receive **URLs** only.
3. Add **Get Contents of URL** with the address `https://your-server/api/save`.
4. Set **Method** to `POST`.
5. Add a header named `Authorization` with the value `Bearer your-access-token`. Keep the word `Bearer` and the
   space after it.
6. Set **Request Body** to **JSON** and add one text field named `url`, with **Shortcut Input** as its value.

If it doesn't save, add a **Show Result** action at the end to see the server's reply.

## HTTPS

The extension, and sharing from Android, need HTTPS. Don't expose the app to the internet over plain HTTP. Pick one:

- **Your own certificate**, which the app serves itself.
- **A reverse proxy** you already run.
- **Tailscale** (`tailscale serve --bg 80`), which also lets you reach it away from home without opening a port.

### Your own certificate

With a certificate installed, the app also serves HTTPS on port 443. Point a name the certificate covers at
the server, then run these on the server, in the app's folder. Join your certificate and the CA bundle:

```sh
awk 1 your-certificate.crt your-bundle.ca-bundle > fullchain.pem
```

```sh
docker compose exec -T readlater sh -c 'umask 077; mkdir -p /data/certs; cat > /data/certs/fullchain.pem' < fullchain.pem
```

```sh
docker compose exec -T readlater sh -c 'umask 077; cat > /data/certs/key.pem' < your-private-key
```

```sh
docker compose restart
```

Do the same again when you renew the certificate. Delete any copy of the private key you left on the server.
Once a certificate is installed, plain HTTP (port 80) only sends visitors on to HTTPS, and browsers are told to
use HTTPS for this name from then on. **Admin** shows when the certificate expires, and a warning appears in
the sidebar in its last 30 days.

### Behind a reverse proxy

Send it to the app's plain HTTP port and don't install a certificate in the app. The proxy has to pass on the
`Host` header and set `X-Forwarded-Proto`, or the links the app makes will be wrong.

If the proxy runs on the same machine, put this in a file named `compose.override.yaml` next to `compose.yaml`, run
`docker compose up -d`, and point the proxy at `127.0.0.1:8080`. It frees ports 80 and 443 and makes the proxy the only
way in. Don't edit `compose.yaml` itself, because updates replace it. This needs Docker Compose 2.24.4 or newer.

```yaml
services:
  readlater:
    ports: !override
      - "127.0.0.1:8080:8080"
```

Ten failed attempts (a wrong password, access token or setup code) lock an address out for 15 minutes. Behind a proxy
every visitor shares the proxy's address, so set `TRUST_PROXY=1` to count each one separately, using the
`X-Forwarded-For` header. Only do that if the proxy is the sole way in, as above, or anyone reaching the app
directly can fake their address.

## Import and export

Under **Settings > Import & export**, upload a CSV exported from Raindrop.io. Titles, dates, tags, folders (as tags),
favourites, notes, highlights and cover images come across. Links you've already saved aren't added again.

A CSV from anywhere else works too if it has a `url` column. These are used when present: `title`, `excerpt`,
`note`, `folder`, `tags`, `created`, `cover`, `highlights` and `favorite`.

Article text is then fetched one page at a time. A page that can't be read keeps its imported excerpt and
gets a **Fetch article** button. Instagram videos are not analysed on import, so importing costs nothing:
open one and choose **Analyse with Claude**.

The same page exports everything you've saved, with tags, highlights and notes, as JSON or Markdown.

## Instagram videos

With a Claude API key set, save an Instagram reel or post link and it is analysed automatically, one at a time. The
server downloads the video, takes up to 20 still frames, transcribes the audio locally with Whisper, and sends the
frames, transcript and caption to Claude. The first video is slower because the speech model is downloaded.

**Instagram often refuses anonymous downloads.** If you see a "login required" or "rate-limit" error,
export your Instagram cookies in Netscape `cookies.txt` format to your Downloads folder and copy the file in:

```sh
docker compose cp "$HOME/Downloads/cookies.txt" readlater:/data/cookies.txt
```

Then delete the downloaded file. Only admins' videos use these cookies. They give full access to that account, so
keep them out of this folder and any other synced one. Instagram may also restrict accounts that download
automatically, so a spare account is safer than your main one.

If downloads stop working, update the downloader. yt-dlp is pinned to one release and checked before use. In
the `Dockerfile`, change the release in its address to the newest one from
<https://github.com/yt-dlp/yt-dlp/releases>, and the checksum to the `yt-dlp` line of that release's
`SHA2-256SUMS` file. Then rebuild:

```sh
docker compose up -d --build
```

Limits: photo-only posts and videos over 200 MB aren't supported, a "link in bio" can't be followed, and speech is assumed to be
English unless you set `WHISPER_LANGUAGE`.

## Settings

All optional. Put them in a `.env` file next to `compose.yaml`, then run `docker compose up -d` to apply them.

| Variable | Default | Purpose |
|---|---|---|
| `APP_PASSWORD` | | If there are no accounts yet, makes one named `admin` with this password (8+ characters) |
| `SETUP_CODE` | | 8+ characters. If set, creating the first account asks for it, so a stranger who finds a new install can't claim it |
| `SECRET_KEY` | | Any long text. Encrypts saved Claude keys with this instead of the key file in the data volume, so a copy of the whole volume doesn't reveal them. Set it before the first key is saved, or save the keys again |
| `ANTHROPIC_API_KEY` | | The admin's Claude API key, unless they save one in the app |
| `GITHUB_REPO` | `Hach0011/Shelf` | Where to check for new releases. Set it empty to stop |
| `TRUST_PROXY` | | `1` counts failed sign-ins per visitor behind a proxy. See [Behind a reverse proxy](#behind-a-reverse-proxy) |
| `ANTHROPIC_MODEL` | `claude-opus-5-5` | `claude-sonnet-5-5` costs about half as much |
| `WHISPER_MODEL` | `Xenova/whisper-base` | `Xenova/whisper-small` is more accurate and slower |
| `WHISPER_LANGUAGE` | `english` | Language spoken in videos |
| `VIDEO_MAX_FRAMES` | `20` | Fewer frames cost less but may miss on-screen text |

Summaries and video analysis are billed to the API account whose key is used. Article text (up to 100,000 characters), or a video's frames,
caption and transcript, are sent to Anthropic when you use them.

## Updating

The app checks the GitHub repository in `GITHUB_REPO` for a new release every 6 hours, or when you
click **Check now** in **Admin > Updates**, and shows a banner when there is one. Clicking **Install**
has the server download that release, build it, back up the database to `before-update.db` in the data volume,
and go back to the previous version if the new one doesn't start. The update page shows each step as it happens,
with the server's output underneath; it is also in `updates/build.log`. Afterwards the updater clears unused
Docker images and trims the build cache to about 2 GB, including any from other projects on that server.

Turn this on once, on a Linux server with cron and Python 3, as the user who runs Docker (user ID 1000):

```sh
bash install-updater.sh
```

That adds a cron job that runs `update.sh` every minute. It does nothing until you click **Install**.

If you'd rather not turn that on, update by hand in the app's folder. Once you've installed an update from the web app,
keep using the web app, because it replaces files that `git pull` would then refuse to overwrite.

```sh
git pull
```

```sh
docker compose up -d --build
```

To publish releases from your own copy, set `GITHUB_REPO` to it. Then set the new version in `package.json`, commit and push, then create a release on GitHub
whose tag is that version with a `v` in front, such as `v1.6.0`. Its description is shown as what's new. A
release whose `package.json` doesn't match its tag is refused. Pushing a tag isn't enough: the app only offers
published releases.

Installing a release runs its code on your server, so only use a repository whose owner you trust. If it's yours,
turn on two-factor sign-in for GitHub. To turn updating off, run `crontab -e` and delete the
`update.sh` line.

## Backup

The app copies the database once a day into `backups` in the data volume and keeps the newest 7. Those are on
the same disk as the app, so also keep a copy elsewhere: **Admin > Storage & backups** downloads the database.

To restore a downloaded database, run these in the app's folder. They replace everything saved since that copy:

```sh
docker compose stop
```

```sh
docker compose run --rm --no-deps -T readlater sh -c 'rm -f /data/readlater.db-wal /data/readlater.db-shm; cat > /data/readlater.db' < shelf-backup.db
```

```sh
docker compose start
```

Claude API keys in the database are encrypted with `secret.key` in the data volume (or `SECRET_KEY`), and the
download doesn't include that file. Restored onto a server without it, everything comes back except the keys,
which people save again in Settings. Pre-1.14 copies, including `before-update.db`, hold keys as plain text.

The downloaded database doesn't include pictures or Instagram cookies. To copy everything, stop the app and
copy the whole `data` volume. It holds API keys and cookies, so put it somewhere private that doesn't sync:

```sh
docker compose stop
```

```sh
docker compose cp readlater:/data "$HOME/readlater-backup"
```

```sh
docker compose start
```

## Development

Needs Node 24 and `ffmpeg`. Tests use a stand-in for the Claude API, so they cost nothing. Run them on Linux, as GitHub
Actions does: two of them fail on Windows.

```sh
npm ci
```

```sh
npm test
```
