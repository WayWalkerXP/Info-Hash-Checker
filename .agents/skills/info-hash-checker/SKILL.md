---
name: info-hash-checker
description: >-
  Repository guide for the Info-Hash-Checker (InfoHash Tracker) Chrome Manifest V3 extension.
  Use when developing, debugging, reviewing, or extending any part of this repository, including
  magnet info-hash capture, visit session tracking, popup settings and JSON backups, or
  Audiobookshelf search and duplicate checking.
---

# Info-Hash-Checker Repository Guide

Info-Hash-Checker (**InfoHash Tracker**) is a zero-dependency, vanilla JavaScript and HTML **Chrome Extension (Manifest V3)** with no build step, bundler, or `package.json`. Edits take effect by reloading the unpacked extension in Chrome.

---

## Architecture & File Map

| File | Context | Responsibility |
| :--- | :--- | :--- |
| `manifest.json` | Extension config | MV3 manifest (`storage` permission, `<all_urls>` host permission). Registers `background.js` as service worker, `popup.html` as action popup, and two `<all_urls>` content-script entries: `["capture-magnet.js"]` and `["abs-match.js", "check-infohash.js"]`. |
| `abs-match.js` | Shared (3 contexts + Node) | Pure helper module exposing `globalThis.InfohashAbs` and conditionally exporting `module.exports = globalThis.InfohashAbs`. Handles URL normalization, title/author/series matching, author input parsing, book metadata extraction, duration/bitrate/channel formatting, and natural numeric sorting. |
| `capture-magnet.js` | Content script | Active only when `window.location.href.startsWith(bookUrl)`. Tracks 30-minute visit sessions and records clicked `a[href^='magnet:']` 40-char hex `btih` info hashes into `chrome.storage.local`. |
| `check-infohash.js` | Content script | Active only when `window.location.href.startsWith(bookUrl)`. Scans `<td>` pairs for `"info hash:"` to linkify plain hashes into `magnet:` links, marks previously downloaded hashes with a gold banner and viewport border, renders the optional floating last-visit panel, extracts `.postTitle h1` and `span.author`, and mounts the **Check Audiobookshelf** button and Shadow-DOM search modal (`#infohash-tracker-abs-dialog-host`) with its 8-column results table. |
| `background.js` | MV3 service worker | Loads `abs-match.js` via `importScripts("abs-match.js")`. Handles `chrome.runtime.onMessage` (`"abs-search"`, `"abs-check"`, `"abs-test"`). All Audiobookshelf HTTP calls must run here so `absApiKey` stays out of page contexts and avoids page CORS, CSP, and mixed-content restrictions. |
| `popup.html`, `popup.js` | Extension popup | Loads `abs-match.js` then `popup.js`. Edits settings (`bookUrl`, `showLastVisitBox`, `absServerUrl`, `absApiKey`), tests Audiobookshelf connectivity (`"abs-test"`), and exports/restores JSON backups (`append` or `replace` mode). |

### Shared Module Contract (`abs-match.js`)
- Loaded via `importScripts("abs-match.js")` in `background.js`, content-script array before `check-infohash.js`, and `<script src="abs-match.js">` in `popup.html`.
- Keep `abs-match.js` as a plain IIFE attaching `globalThis.InfohashAbs` (with `if (typeof module !== "undefined" && module.exports) module.exports = globalThis.InfohashAbs;`). Do **not** switch it to ES module `import`/`export` syntax without migrating all three consumers and `manifest.json`.
- Keep existing exports (`normalizeServerUrl`, `stripTrailingAuthors`, `titlesLikelyMatch`, `authorsLikelyMatch`, `selectDuplicateMatches`) backward-compatible because `popup.js` and `check-infohash.js` depend on them directly.

---

## `chrome.storage.local` & Backup Contracts

Preserve existing storage keys and backup schema compatibility so upgrades do not wipe user history or break existing backup JSON files.

- **Settings keys**:
  - `bookUrl`: URL prefix string used to gate `capture-magnet.js` and `check-infohash.js`.
  - `showLastVisitBox`: boolean (default `true`).
  - `absServerUrl`: normalized `http://` or `https://` base URL without trailing slash, credentials, query, or hash.
  - `absApiKey`: Audiobookshelf Bearer token.
- **Tracking & session keys** (`SITE_NAME = "torrent_site"`):
  - `infoHashes`: array of lowercase 40-character hex SHA-1 BitTorrent info hashes (`/^[a-f0-9]{40}$/`).
  - `torrent_site_previous_session_started_at`: ISO timestamp or `null`.
  - `torrent_site_current_session_started_at`: ISO timestamp or `null`.
  - `torrent_site_last_activity_at`: ISO timestamp or `null`.
  - `torrent_site_last_magnet_click`: ISO timestamp or `null`.
- **Backup JSON (`schemaVersion: 1`)**:
  - Exports `{ schemaVersion, exportedAt, previousSessionStartedAt, currentSessionStartedAt, lastActivityAt, lastMagnetClick, infoHashes }`.
  - Intentionally omits `absServerUrl`, `absApiKey`, and `bookUrl` so exported backups never leak credentials.

---

## Audiobookshelf API Quirks & Matching Rules

Audiobookshelf's REST endpoints return different item shapes depending on the route. Account for these when modifying `background.js` or `abs-match.js`:

1. **Search buckets (`GET /api/libraries/:id/search?q=...`)**:
   - `payload.book`: array of `{ libraryItem }` (**expanded** items) matching only `title`, `subtitle`, `asin`, and `isbn` — it does **not** return matches on author or series names.
   - `payload.series`: array of `{ series: { id, name }, books: [...] }` (or `{ id, name, books }` on older versions). Each book in `books` is **unexpanded** and has `media.authors = []` and `media.series = []` stripped by the ABS server.
   - `payload.authors`: matching author records; fetching `GET /api/authors/:id?include=items` returns **minified** items (includes `authorName`, `narratorName`, `seriesName` string like `"Series #1"`, and `duration`, but omits `audioFiles` and the structured `metadata.series` array).
2. **Item expansion**:
   - Pre-filter candidates losslessly (e.g., on `title`/`subtitle` and known `seriesName`) before expanding so large author bibliographies do not over-fetch.
   - Expand unexpanded candidate IDs via `POST /api/items/batch/get` (`{ libraryItemIds }`) with a fallback to `GET /api/items/:id?expanded=1` for older servers whenever `audioFiles` (`bitRate`, `channels`) or structured `metadata.series` (`name`, `sequence`) are needed.
3. **Audio metadata extraction**:
   - Exclude tracks where `file.exclude === true`.
   - Compute `Bitrate` as a duration-weighted average of `file.bitRate` (bps -> rounded `kbps`) across valid audio files.
   - Compute `Channels` by picking the dominant channel layout by total duration so short stereo publisher intros do not override mono audiobooks.
4. **Results table columns**:
   - Keep the 8-column order expected by users: `Title` (clickable link to `${serverUrl}/item/${encodeURIComponent(id)}`), `Author`, `Narrator`, `Series`, `Series Part`, `Length`, `Bitrate`, `Channels`.

---

## UI, Security, and Code Style Conventions

- **Shadow DOM isolation**: Render complex injected UI (such as `#infohash-tracker-abs-dialog-host`) inside an open Shadow Root with `:host { all: initial; }` so host torrent-site CSS (`table`, `td`, `input`, `button`, `a`) cannot corrupt layout. Stop propagation of `keydown`, `keyup`, and `keypress` events while modals are open (while handling `Escape` to dismiss).
- **XSS safety**: Never interpolate scraped page content or Audiobookshelf API metadata into `innerHTML`. Construct elements with `document.createElement` and `textContent`, validate link URLs against `/^https?:\/\//i`, and set `target="_blank"` with `rel="noopener noreferrer"`.
- **Visual palette**: Match the extension's dark charcoal (`#222` / `#181818`) background, white text, and `gold` borders/accents.
- **Line endings**: Preserve each file's existing line endings to avoid noisy whole-file diffs:
  - **CRLF**: `manifest.json`, `capture-magnet.js`, `check-infohash.js`
  - **LF**: `abs-match.js`, `background.js`, `popup.html`, `popup.js`, `README.md`

---

## Verification Checklist

Run these checks after making edits and before committing:

1. **Validate `manifest.json`**:
   ```bash
   python3 -m json.tool manifest.json > /dev/null
   ```
2. **Syntax & unit check JavaScript files**:
   - If `node` is available:
     ```bash
     for f in *.js; do node --check "$f"; done
     ```
     and exercise `require("./abs-match.js")` pure helpers (parsing, matching, formatting, sorting) with `node -e`.
   - If `node` is not available in the container, validate balanced JS delimiters/strings/template literals with Python and review `git diff` carefully.
3. **Check line endings and diff cleanliness**:
   ```bash
   git status --short && git diff --stat
   ```
   Confirm no unintended CRLF/LF conversion occurred across unmodified lines.
4. **Manual browser verification**:
   - Reload the unpacked extension at `chrome://extensions` (required for `manifest.json` and `background.js` service-worker updates).
   - Refresh an open page matching the configured `bookUrl` (required for `capture-magnet.js` / `check-infohash.js` content-script updates) and verify popup settings, magnet capture, info-hash detection, and the Audiobookshelf search modal.
