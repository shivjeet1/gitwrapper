# gitwrapper

A single-page dashboard for any public GitHub profile. Enter a handle and get identity, repository stats, a year of contributions, top repositories, language mix, and recent public activity in one quiet interface.

The Hugo site is a static shell. All GitHub data is fetched in the browser. There is no login, token, backend, database, or build-time account.

## Stack

- Hugo (tested with 0.167 extended) for the static shell
- Vanilla ES modules bundled by Hugo's `js.Build`
- Hand-written CSS with local design tokens
- Self-hosted Archivo and IBM Plex Mono
- Octicons for interface icons
- Pure Node test runner for formatter and calendar logic

No runtime dependencies, no npm install required to build or serve the site.

## Quick start

```sh
hugo server
```

Open <http://localhost:1313>. Try `torvalds`, `sindresorhus`, or `octocat`.

To build the production output:

```sh
hugo --gc --minify
```

The site is written to `public/` and can be hosted on any static host.

## Configuration

Edit `hugo.yaml`:

```yaml
baseURL: "https://example.com/"   # change this before deploying
params:
  examples: ["torvalds", "sindresorhus", "octocat"]
  cacheTTL: 900                    # profile cache, seconds
  contributionsCacheTTL: 3600      # contribution cache, seconds
  githubAPI: "https://api.github.com"
  contributionsAPI: "https://github-contributions-api.jogruber.de/v4"
  repoPageCap: 2                   # max 100-repo pages fetched per profile
  featuredRepoCount: 6
  activityLimit: 8
  recentSearchLimit: 5
```

`repoPageCap` is clamped to 1–3 in the client. A profile with more than 300 public repositories shows the fetched subset, not the full list.

If you change `githubAPI` or `contributionsAPI`, also update the production CSP in `layouts/partials/head.html` so `connect-src` allows the new origins.

## Data sources

- **GitHub REST API** — profile, repositories, and public events. The unauthenticated limit is **60 requests per hour per IP**. A typical profile load uses 3–4 requests.
- **GitHub Contributions API by jogruber** — the 365-day contribution calendar, including private-contribution counts when the profile owner has enabled them. Its limit is **10 requests per 10 seconds**.

Both services are called directly from the browser. The client normalizes, validates, and renders only the public fields it needs.

### Fallbacks

- If the contribution service fails, the dashboard builds a 90-day calendar from public events instead and labels the panel “Public activity.”
- If the contribution service fails but a cached calendar exists, the cached calendar is shown with a note.
- If a refresh fails while cached data is available, the cached dashboard stays on screen with a retry banner.
- A missing profile produces a dedicated 404 state. Rate-limit errors include the reset time when GitHub provides it.
- Repositories, events, and contributions are fetched independently, so one failing endpoint does not blank the whole dashboard.

## Caching

The browser caches snapshots in `localStorage`:

- Profile data: 15 minutes by default
- Contribution data: 1 hour by default
- Recent searches: last 5 handles
- Entries older than 7 days are pruned on load

A fresh profile cache is rendered without a network request. Stale data is rendered immediately while a refresh runs in the background (stale-while-revalidate). Use **Refresh** to force a network read.

## Sharing and navigation

- The current profile is stored in the URL as `?u=username`.
- **Share** copies the canonical profile URL to the clipboard.
- The header moon/sun button switches between the paper light theme and an AMOLED black theme. The choice is stored locally.
- Browser back and forward work between profiles and the landing view.
- Press <kbd>/</kbd> to focus the search input.
- In the contribution grid, use arrow keys, Home, and End to inspect days.

## Privacy

Everything runs client-side. There is no analytics, tracking pixel, cookie, or server-side proxy. The only outbound requests go to GitHub, the jogruber contributions API, and GitHub's avatar CDN. Cached data stays in the visitor's browser and can be removed with **Clear** on the recent searches or by clearing site data.

The production build sends a Content Security Policy that allows scripts and styles only from the site itself, images from GitHub's avatar host, and connections only to the two API hosts. Inline URLs from profile data are sanitized to `http`/`https` before rendering.

## Tests

```sh
node --test tests/*.test.mjs
```

The tests cover username normalization, URL sanitization, formatters, UTC date parsing, contribution calendar layout, month labels, streak math, event-calendar fallback, API error classification, and cache TTL/pruning behavior.

## Project structure

```text
assets/
  css/            design tokens, shell, dashboard, heatmap, responsive rules
  js/
    main.js       orchestration: search, cache, fetch, URL, errors
    api.js        GitHub and contribution API clients
    cache.js      localStorage snapshots and recent searches
    format.js     formatters, username and URL validation
    heatmap.js    contribution and event calendar builders
    render.js     DOM rendering and UI state
    theme-init.js applies the saved theme before first paint
content/
  _index.md
layouts/
  baseof.html
  home.html
  partials/       head, header, footer, icon sprite
static/
  fonts/          Archivo, IBM Plex Mono, OFL license
  favicon.svg
  og.png
tests/
hugo.yaml
```

## Credits

- [Archivo](https://github.com/Omnibus-Type/Archivo) by Omnibus-Type and [IBM Plex Mono](https://github.com/IBM/plex) by IBM, licensed under the SIL Open Font License. License text is in `static/fonts/OFL.txt`.
- [Octicons](https://github.com/primer/octicons) by GitHub, MIT licensed.
- [GitHub Contributions API](https://github-contributions-api.jogruber.de/) by jogruber.

This project is not affiliated with GitHub.
