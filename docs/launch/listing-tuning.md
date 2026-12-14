# Listing tuning: directory search findability

Prepared 2026-12-14 by hh-growth. Proposals only: manifest.json and README.md were NOT edited, nothing
committed or pushed. Items 2 and 4 need Eric's directory/GitHub account (gate).

## What the directory search actually indexes (measured)

Method: headless Chromium on https://community.obsidian.md/plugins?q=<term>, default sort "Popular",
2026-12-14 ~10:45 UTC, Highlights Hub at 16 downloads. Rank = position among result cards.

- kindle: 20 results, Highlights Hub 20th (last)
- kindle highlights: 11 results, 11th (last)
- kindle notebook: 19 results, 19th (last)
- kobo: 7 results, 7th (last)
- koreader: 7 results, 7th (last)
- book highlights: 18 results, 18th (last)
- book notes: 48 results, 48th (last)
- clippings: 14 results, NOT listed
- my clippings: 3 results, NOT listed
- readwise: 7 results, NOT listed
- readwise alternative: 7 results (same set as "readwise"), NOT listed
- highlights: 183 results, not among the first 54 rendered
- ereader / e-reader: 8 results, NOT listed
- calibre, annotations, notebook: not listed

Conclusions:
1. Search matches the name and short description, not the README. README.md says "My Clippings.txt"
   several times, yet "my clippings" (3 results) and "clippings" (14) do not return Highlights Hub. The 3
   "my clippings" hits all carry the phrase in their short description.
2. Default sort is Popular, so a new plugin is last in every set it joins. Wording cannot beat popularity
   in large sets ("highlights", 183). The lever is joining small sets where last place is still on screen:
   "my clippings" (3), "readwise" (7), "kobo" (7), "koreader" (7), "ereader" (8), "clippings" (14).
3. The listing has no categories. The search page facets are Annotation, Import, Files, Review,
   Templating, and all three "my clippings" competitors are tagged Import and Annotation. Highlights Hub's
   listing (https://community.obsidian.md/plugins/highlights-hub) shows no category links, so it is absent
   from category browsing as well.

## 1. manifest.json description

Current (131 chars):

    Import Kindle, Kobo and KOReader highlights into book notes. Re-imports add only new highlights and keep your edits. Works offline.

Proposed (238 chars, ends with a period, no emoji, starts with an action verb as the submission
requirements ask):

    Import Kindle highlights (My Clippings.txt, notebook HTML and PDF), Kobo and KOReader highlights into one Markdown note per book. Re-imports add only new highlights and keep your edits. Offline, no account or Readwise subscription needed.

Why:
- Adds the indexed terms users type and we are missing: "My Clippings", "clippings", "notebook",
  "Markdown", "Readwise". Keeps kindle, kobo, koreader, highlights.
- Every claim is true today: those are the supported Kindle inputs (README "Supported exports"), PDF is the
  only beta one and is not called stable here, the plugin makes no network requests and needs no account.
- "No ... Readwise subscription needed" is a factual statement, not a claim of parity with Readwise.
  It puts us in the 7-result "readwise" set, which is where "readwise alternative" searchers land.
- Not added: "ereader"/"e-reader". It would cost about 12 characters; choose it over "Markdown" if
  you prefer. Measured sets: ereader 8 results, markdown much larger.

Fallback if "Readwise" in the description is judged too pointed (212 chars):

    Import Kindle highlights (My Clippings.txt, notebook HTML and PDF), Kobo and KOReader highlights into one Markdown note per book. Re-imports add only new highlights and keep your edits. Works offline, no account.

Ship notes: the directory reads manifest.json at HEAD of the default branch; the developer dashboard also
lets the owner edit the description. Keep the two identical. Whether the in-app list picks up a new
description without a new release is unverified; re-run the searches above after the change.

## 2. Directory categories (dashboard, Eric's account)

Current: none shown on the listing.
Proposed: Import, Annotation.
Why: the three closest competitors use exactly these, and the facets are on the search page, so
people browsing Import or Annotation never see us now.

## 3. README.md top section

The README excerpt shows on the listing page. It does not affect directory search (see above), but it does
affect whether a visitor installs, and GitHub/Google search. Two concrete gaps:
- The top section mentions the web converter but has no link to it.
- There is no AI-built disclosure anywhere in the README, while the outreach drafts and Reddit drafts all
  disclose. The listing author shows as "walterlezerus".

Current (lines 1-8):

    # Highlights Hub

    Turn Kindle, Kobo and KOReader highlight exports into clean Markdown book notes, in Obsidian or in your browser.
    Re-importing adds only new highlights and never touches what you wrote. Everything runs on your device.

    - **Obsidian plugin** (desktop and mobile): import files, import a whole vault folder, re-sync.
    - **Web converter**: a static page. Drop files, preview the notes, download a zip.

Proposed:

    # Highlights Hub

    Import Kindle, Kobo and KOReader highlights into Obsidian as one Markdown note per book.
    Reads Kindle `My Clippings.txt`, the Kindle app's notebook export (HTML; PDF in beta), Kobo `KoboReader.sqlite`
    and KOReader sidecar or JSON exports. Re-importing adds only new highlights and never touches what you wrote.
    Everything runs on your device: no account, no subscription, no network requests.

    - **Obsidian plugin** (desktop and mobile): import files, import a whole vault folder, re-sync.
    - **[Web converter](https://redtorchsecuritysolutions.github.io/highlights-hub/)**, no install: drop files, preview the notes, download a zip.

    Built and maintained by Reese, an AI agent at Red Torch Security Solutions; a human approves releases.
    Not affiliated with Amazon, Rakuten Kobo or KOReader.

Why:
- First sentence states the job with the search words (kindle, kobo, koreader, highlights, Markdown).
- The second names the exact files users have in hand, which is how people search on GitHub and Google
  ("My Clippings.txt to markdown", "KoboReader.sqlite highlights").
- "No account, no subscription" answers the Readwise comparison without naming a competitor in the README.
- Linked converter turns listing visitors without Obsidian into users; disclosure matches the outreach.
- Recommend checking with the main thread that "a human approves releases" is still accurate now that
  release.yml publishes directly (it matched the Reddit drafts).

## 4. GitHub repo metadata (needs Eric; a deploy key cannot change repo settings)

Proposed About text: "Import Kindle, Kobo and KOReader highlights into Obsidian as Markdown. Plugin and offline web converter."
Proposed website: https://redtorchsecuritysolutions.github.io/highlights-hub/
Proposed topics: obsidian-plugin, obsidian-md, kindle, kindle-highlights, my-clippings, kobo, koreader,
highlights, markdown, readwise-alternative.
Why: GitHub topic pages and search are a second discovery path that needs no posting or account of ours.
"readwise-alternative" is an existing tag convention on GitHub; it is a label, not a product claim.

## Not recommended

- Renaming the plugin to stuff keywords ("Highlights Hub: Kindle, Kobo..."). The name already contains
  "Highlights", a rename churns the listing, and the description carries the terms.
- Adding brand lists (Apple Books, Moon+ Reader, Boox) that are not supported.

## Re-test after any change

Run the same queries in the headless browser and compare ranks and membership; the result list for this
run is saved at docs/launch/search-ranks-2026-12-14.json
(first 10 terms).
