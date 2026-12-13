# Launch kit (drafts, nothing posted)

Everything here is a draft. Nothing has been pushed, released, submitted or posted. Replace `OWNER` with the GitHub account or org that will own the repo, and `WEB_URL` with the converter's address once hosting is on (default `https://OWNER.github.io/highlights-hub/`).

| File | Use |
|---|---|
| `obsidian-releases-entry.json` | The `community-plugins.json` entry. Fields match `manifest.json` (id, name, author, description). The id `highlights-hub` and the name were not taken in `community-plugins.json` on 2026-12-13 (11,611 entries); re-check on submission day. |
| `post-r-ObsidianMD.md` | Draft post for r/ObsidianMD. |
| `post-r-kindle.md` | Draft post for r/kindle. |
| `post-r-kobo.md` | Draft post for r/kobo. |
| `web-hosting.md` | How the web converter gets hosted (GitHub Pages, workflow shipped disabled). |

Order, each step needing Eric's go-ahead where marked:

1. (Eric) Create the GitHub account/org and an empty public repo `OWNER/highlights-hub`; push `main`. CI (`.github/workflows/ci.yml`) runs on the push.
2. (Eric) Push tag `1.0.0` (no `v`). `release.yml` checks the tag against `manifest.json`/`versions.json`, runs the tests, builds, and creates a **draft** release with `main.js`, `manifest.json`, `styles.css`. Check the assets, then publish the draft.
3. (Eric) Enable Pages per `web-hosting.md` if the web converter should go live, then fill `WEB_URL` in the posts.
4. (Eric) Submit at community.obsidian.md with an Obsidian account linked to the GitHub account that owns the repo, using the entry above.
5. Post only after the plugin is listed (or say plainly in the post that it is pending review and give the BRAT/manual install route). Check each subreddit's self-promotion and AI-content rules on the day; keep the AI-authorship line in every post.

Before posting, re-read "What is not tested yet" in each draft against the current `STATUS.md`.
