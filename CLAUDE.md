# CLAUDE.md — Working guide for this repository

This file is the onboarding brief for an agent (or contributor) picking up a task
here. It captures the project structure, the build/test/release procedures, the
tools, and the decided constraints — so you can start work without re-discovering
the codebase. Keep it accurate: update it when procedures or constraints change.

---

## 1. What this repository is

Two Manifest V3 browser extensions (Chrome, Edge **and** Firefox) that organize AI
conversations into folders and provide a reusable prompt library:

- **AI Folders for Gemini (GF; "Gemini Folders" until 5.0.0)** — Google Gemini only.
  Current version **5.1.0** (5.1.0: save by drop, title re-read at Save — §7; what's-new page §10b). **Renamed after a trademark complaint**: on 21/12/2026
  the Chrome Web Store relayed a GEMINI complaint from Tracer (Google's
  brand-enforcement vendor, case 705497408-1880139) against "Gemini" in the item
  title, with 7 days to comply. 5.0.0 is the answer, and its rules are permanent:
  - **our brand leads, "Gemini" is only a compatibility descriptor after it** —
    "AI Folders for Gemini", localized from AF's own `appTitle` (fr "Dossiers IA
    pour Gemini"; SOV languages use a parenthesis, ja "AI フォルダ（Gemini 用）").
    Never "Gemini" as the first word or as the product name. That dozens of other
    extensions do is no defence: complaints are filed item by item;
  - **the icon is a folder** (AI Folders' outline) in the indigo of Gemini's own
    buttons, with a white four-pointed sparkle at its centre. The maintainer's
    choice, made knowing the risk: the sparkle is Gemini's symbol, so if a second
    complaint targets the logo, this is what changes next (a non-Gemini glyph in
    the same place). The pre-5.0.0 icon was the bare star in Gemini's
    blue-violet gradient. `icons/gemini.png` stays: in the
    welcome page's site row it identifies the site we work with (§10);
  - **every listing ends with a non-affiliation disclaimer** (before the
    cross-promotion section, so `drop_cross_promo` cannot cut it), and the site
    footer carries one (`TM_NOTE`, `i18n-manual.js`);
  - **`masterFolderName` was deliberately NOT renamed** ("Gemini Folders (Sync)"):
    `findMasterFolders` finds the bookmark mirror by name and
    `syncToBookmarksTree` deletes what it finds, so a new name would orphan every
    existing mirror, and AF's name would make each extension delete the other's.
    It lives in the user's own bookmarks, not in any listing.
  Internal slugs (`gemini-folders`, zip names, the store-publisher item, the
  uninstall URL registered by `setUninstallURL`) are unchanged.
  `tests/gemini-trademark.test.js` guards all of the above.
- **AI Folders (AF)** — 17 web platforms (Gemini, Claude, ChatGPT, Copilot,
  DeepSeek, Grok, Perplexity, Baidu, Z.ai, Kimi, Qwen, Meta AI, Mistral, Poe,
  Duck.ai, Pi, Character.AI) **+ a user-configured local LLM**. You.com was
  retired in 1.7.3 and survives as a visuals-only `retired` entry (§8).
  Two more registry facts land in 1.7.3, both in §8: **Kimi is two domains**
  (`kimi.ai` internationally — the default — and `kimi.com` for China, one
  `altDomains` entry, so a conversation saved on either resolves to one key),
  and **Duck.ai was
  `noSave`** from 09/2026 to 1.10.2 — it had stopped giving each conversation
  its own address, so saving was off there while injection and the `#` trigger
  kept working. It is saveable again (`?chatID=`, §8). `noSave` and
  `retired` are deliberately different sizes of switch; don't merge them.
  Copilot covers **four hosts**, all `altDomains` of one site rather than four
  sites: same product, same title strategy, same editor — only the address
  differs by account and by rollout stage. `copilot.microsoft.com` (the former
  consumer address); `m365.cloud.microsoft`, added in 1.7.1, where a work
  account's tenant-bound Microsoft 365 Copilot lived, so an organisation's users
  never touched the consumer domain and the extension did nothing at all for them
  (issue #82); and, since 1.7.3, `copilot.com` — the unified consumer/commercial
  app a new conversation now opens at, whichever account you sign in with, so it
  is also the site's primary `domain` and its `newConvUrl` — plus
  `copilot.cloud.microsoft`, the commercial address Microsoft is redirecting
  `m365.cloud.microsoft` to over 09-10/2026 (MC1462915). That last one is
  declared **before** the redirect lands, which is the whole lesson of #82 and of
  the Baidu move (§8): a manifest match pattern cannot follow a 302, so a host
  added only once users complain is a host that was broken for a month.
  Current version **1.11.0** (1.11.0: save by drop, title re-read at Save —
  §7, what's-new page §10b; 1.10.3: ten locales whose context menu, toast or
  review banner still called the product "Gemini" folders, copied from GF). The popup's per-site "new conversation" buttons
  are generated from the `SITES` registry (site-config.js) into wrapping
  grid rows — adding a site does not touch popup.html.
  **Site logos**: the extension ships pre-rasterized PNGs
  (`extensions/ai-folders/icons/`, some with a `-light` theme variant) —
  inline SVG `url(#gradient)` fills do NOT render in the popup, don't go back
  to them. The vector sources live in `assets/site-logos/` (reference for the
  website/screenshots/videos); regenerate the PNGs with
  `node tools/generate-site-icons.js` (needs Chrome) after changing one.
  Gemini Folders has an `icons/` directory too, holding only `gemini.png` — the
  welcome page's site row needs the real Gemini mark, which is not the same image
  as GF's own `icon.svg` (§10). Keep the two `gemini.png` copies identical.

Both are built from one shared codebase in `src/`, with a thin per-extension
overlay in `extensions/<name>/`. The build merges the two.

Public site / store-referenced privacy policy: **https://aifolders.xyz**
(served from `docs/`, GitHub Pages).

---

## 2. Repository structure

```
src/                         Shared code (copied into every build)
  utils.js                   Storage (loadData/saveData), LZString compression +
                             chunking (makeChunks/assembleChunks), bookmark mobile
                             sync (syncToBookmarksTree), prompt injection
                             (injectPromptIntoEditor / insertSuggestionsInEditor),
                             title extraction, sort helpers, isSafeUrl/normalizeUrl,
                             import merge (mergeImportData/normalizePromptData)
  folders.js                 Folder/conversation rendering + actions (rename, move,
                             delete, pin, tab groups)
  prompts.js                 Prompt library UI (list, inline edit/auto-save, per-row
                             actions, search/sort)
  popup-core.js              Shared popup wiring: i18n pass (applyCommonI18n),
                             clearable search, save-conversation flow, mode toggle,
                             sort menu, mobile-sync toggle, import/export
  icons.js                   The one registry of interface glyphs (see §7, Icons)
  ui.js                      showCustomModal (Enter/Escape/backdrop), storage bar,
                             review banner
  bulk-actions.js            Multi-select bar (move/delete)
  prompt-trigger.js          Content script: `#name` + Space trigger (isolated world)
  import.js / import.html    Standalone import page (Firefox can't open a file
                             picker from a popup)
  welcome.html / .js / .css  First-run page, opened once on fresh install (see §10).
                             Shared; text from each extension's _locales, site logos
                             from its site-config.js. Styled after aifolders.xyz
  popup.css                  Shared styles
  lz-string.min.js           Vendored LZString (excluded from coverage)

extensions/ai-folders/       AF overlay (overrides/adds files on top of src/)
  manifest.json  popup.html  popup.js  background.js  site-config.js
  popup-extra.css            AF-only CSS (inherits src/popup.css, adds tweaks)
  _locales/                  43 locales (messages.json)
  icon*.png / *.svg
extensions/gemini-folders/   GF overlay (same set, no popup-extra.css)

tests/                       Jest suites (jsdom). setup.js mocks chrome.* + LZString.
                             ~270 tests, ~65% coverage. Pure-logic + DOM behaviour.
                             Subdir: stats-collector/.
  store-publisher-config.test.js  Guards store-publisher.config.json (see §12)
  marketing-listings.test.js      Guards the claims in Marketing/*/Promo*.txt

Marketing/
  ai-folders/  gemini-folders/   Promo<LANG>.txt (43 each) = store listing text,
                                  screenshots/, promo tiles, icon-300x300*.png,
                                  DEVELOPMENT_STORY.md
  (Generators were removed — edit Promo*.txt and _locales by hand. The one
   exception is the 300x300 store logo: `node tools/generate-store-icon.js`
   re-renders it from each extension's own icon.svg, so the listing and the
   installed button cannot drift apart. Partner Center takes that size; the
   extension ships 16/48/128, none close enough to upscale.)

docs/                        Static GitHub Pages site (aifolders.xyz)
  index.html, privacy.html   GENERATED, English (x-default). Never edit by hand
  <lang>/index.html, …       GENERATED, one dir per other language (fr, pt-br…)
  sitemap.xml                GENERATED (86 URLs)
  site/privacy-i18n.js       Privacy policy text, 43 languages (window.AF_PRIVACY)
  site/app.js  styles.css    Page builders (run by tools/build-site.js) + runtime behaviour, styles
  site/i18n-data.js  i18n-manual.js  logos.js
  uninstall-ai-folders.html  Uninstall feedback survey, one page per extension
  uninstall-gemini-folders.html   (noindex; see §9)
  site/uninstall.js  uninstall-i18n.js  uninstall-forms.js

tools/                       Maintainer tooling — NOT shipped in the extensions
  build-site.js              Pre-renders the site (`npm run site`), see §13
  site-diagnostics/          Detects when a site's editor/title selectors break.
                             build.py refreshes its site-config.js and the
                             host_permissions of both its manifests from AF's
  stats-collector/           CWS stats reader (native messaging). Maintainer-only.
  (The store-listing publisher moved to its own repo — see §12.)

store-publisher.config.json  This project's half of that tool's config (§12)

build.py                     Build pipeline (see §3)
build_images.py              Regenerates marketing screenshots (release-time only)
.github/workflows/test.yml   CI: npm ci + npm test on push/PR to main
```

---

## 3. Build, test, run

**Tests** (fast, run these constantly):
```bash
npx jest                 # full suite
```
`jest.config.js` caps the pool at `maxWorkers: '50%'` with a 512 MB
`workerIdleMemoryLimit`. Every suite boots a jsdom, so the default worker count
(cores - 1) scales the peak heap with the machine: on a 16-core box that is 15
jsdom heaps at once and V8 starts refusing allocations. What you see then is
**"A jest worker process was terminated by another process: signal=SIGTERM" with
zero failing tests** — a suite that could not be run, which the build gate just
below correctly refuses to build on. Don't reach for `--force` on that signature and
don't raise the cap; `--runInBand` is the way to confirm the suite is actually
green.

**Build** (runs Jest first and **aborts** if it fails):
```bash
python build.py          # interactive
python build.py --yes    # non-interactive (also -y); use this in automation
python build.py --force  # build anyway on a red suite — deliberate use only
```
`--yes` only suppresses prompts; it does **not** wave through a test gate that
did not pass (it used to, which meant a green `🎉 Build finished` proved nothing).
That covers **both** a red suite and a suite that could not be executed at all —
the second case tells you even less than the first. Only `--force` continues.

**Validate what was built:**
```bash
python tools/validate_build.py   # after build.py; exits 1 and lists every problem
```
Checks the six built manifests (version, **permission drift**, no `"tabs"`,
Firefox gecko id), 43 locales with parseable `messages.json`, no unresolved
`__PLACEHOLDER__`, and that each ZIP has a root manifest, `_locales`, and no
`tools/`/`Marketing/`/`tests/` files. Run by CI's `build` job.
The build copies `src/` then overlays `extensions/<name>/` into
`dist/<name>/{chrome,edge,firefox}`, patches the manifest + locales per target, and
emits versioned `.zip` files. `dist/` is gitignored.

**Manual load (dev mode):**
- Chrome: `chrome://extensions` → Developer mode → Load unpacked →
  `dist/ai-folders/chrome/` or `dist/gemini-folders/chrome/`.
- Firefox: `about:debugging` → This Firefox → Load Temporary Add-on →
  `manifest.json` inside `dist/<name>/firefox/`.
- Edge: `edge://extensions` → Developer mode → Load unpacked → `dist/<name>/edge/`.

**Adding a store target is a row in `TARGETS` (build.py), not a fourth build
function.** `build_chrome` and `build_firefox` used to be two ~90 %-identical
functions; everything that differs is now data — destination directory, zip
suffix, files to drop, text swaps, and an optional manifest patcher. Three things
follow from that and are easy to get wrong:

- **Edge keeps `Ctrl+Shift+S`** (it shares Chrome's `commands` API) and gets no
  gecko id. Its only swap is `Chrome` → `Microsoft Edge`, which is what
  Microsoft's certification requires: *"If Chrome is used in either the name or
  the description of your extension, rebrand the extension using Microsoft
  Edge."* A brand swap is language-independent, exactly like the Firefox one.
- **`review_url_<target>` and `af_download_url_<target>` may be empty**, because
  a store URL only exists once the listing is published. `inject_popup_urls`
  then *removes* the block that would link nowhere (`strip_block`) rather than
  ship a dead link or an unsubstituted `__REVIEW_URL__`; `build_marketing` drops
  the **whole cross-promotion section** carrying an unresolved `__AF_STORE_URL__`
  (`drop_cross_promo`) for the same reason. Whole, not just the link line: that is
  what it used to do, and it left the heading and the pitch behind. It went
  unnoticed while the version history followed them; once the history was removed
  (§6) the Edge listing simply ended on "AI Folders is the natural next step" with
  nothing to click. `validate_build.py` fails a promo text whose last emoji
  heading has no link under it, so the orphan cannot come back quietly.
  Filling the URL in brings both back on the next build — nothing to remember.
- **`validate_build.py` now also walks `marketing_<target>/`.** It never did, and
  that was survivable only while every promo placeholder was always substituted.
  A promo file is store copy: a placeholder left in one is read by users.
- **A target can cut Chromium-only code out of its package** (`strip_js_tag`).
  Firefox uses it for `chrome.sidePanel.open`: the call sits behind feature
  detection and Firefox never reaches it (`sidebarAction` answers first), but
  AMO's linter warns "This API has not been implemented by Firefox" on every
  occurrence. Wrap such a branch in `// chromium-only:start` /
  `// chromium-only:end` lines; `strip_js_blocks` removes the region (markers
  included) and aborts the build on an unbalanced marker.
  `validate_build.py` fails a Firefox package that still calls
  `.sidePanel.open` or carries a marker, and a Chrome/Edge package that lost it.
- **A target can swap in a whole alternative string, not just substitute words**
  (`message_aliases`). Edge uses it for one thing: `chrome.bookmarks` manipulates
  *Favorites* on Edge, so `syncBookmarksTooltip` was wrong twice over there —
  wrong brand *and* wrong noun. The brand is language-independent; the noun is
  not, so it lives as a second translated key, `syncFavoritesTooltip`, in all 43
  locales of both extensions.
  Two rules make it work. The stored variant **keeps "Chrome"**, so the brand
  swap that runs after it does the branding and the two keys differ in exactly
  one noun — which is what makes a translation reviewable at a glance. And the
  key is listed in `BUILD_ONLY_MESSAGES`, so **every** target deletes it: a
  string with two homes in 43 files is how translations drift apart.
  The terms come from Microsoft's own Terminology Collection (the "A list of
  shortcuts to frequently-accessed items" sense) — the Edge equivalent of §10
  quoting Firefox's label out of `mozilla-l10n`. The **inflection is not
  sourced**: 22 locales needed the surrounding case, article or noun class to
  move with the noun, and 3 more (bg, th, uk) follow Edge's shipping UI where it
  disagrees with the terminology export. Those are the ones to re-check if a
  native speaker ever reports the tooltip reading oddly.

---

## 4. Git & CI procedure — DO NOT push to `main` directly

`main` is protected: every change must go through a **pull request** that passes
**5 required status checks** — `test`, `build`, `Analyze (javascript-typescript)`,
`Analyze (actions)`, `Analyze (python)` (the three `Analyze` checks come from
CodeQL *default setup*, configured on GitHub with no workflow file; `python` was
added to the required list on 09/08/2026, CodeQL having started scanning
`build.py` and the `tools/` scripts). Branch protection also requires **1
approving review**, which a solo maintainer cannot self-provide.

The **`build`** job in `.github/workflows/test.yml` packages both extensions for
both browsers, runs `tools/validate_build.py`, then fails if the build dirtied a
tracked file. It was added to the required list on 15/08/2026, so a packaging
regression — a dropped file, a drifted permission, a generated artifact left
uncommitted — now blocks the merge instead of surfacing at release time.

Standard flow (the `--admin` on merge overrides *only* the impossible self-review;
the 5 checks still gate the change):
```bash
git checkout -b <branch>
# ... commit work ...
git push -u origin <branch>
gh pr create --base main --fill
gh pr checks --watch                       # wait for the 5 checks to go green
gh pr merge --squash --admin --delete-branch
git checkout main && git pull --ff-only
```
- End commit messages with: `Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>`
- End PR bodies with the Claude Code footer.
- The repo is `dlamarre-dev/AI-Gemini-Folders`; `gh` is authenticated.

---

## 5. Verification after a change

1. `npx jest` — all green.
2. `python build.py --yes` — completes without error.
3. Load `dist/ai-folders/chrome/` and `dist/gemini-folders/chrome/` and manually
   verify the touched area, in **both** Folder and Prompt modes and **both** light
   and dark themes.
4. **If you touched prompt injection** (`injectPromptIntoEditor` /
   `insertSuggestionsInEditor` / `background.js` / `site-config.js`): re-test the
   `#` trigger and the ▶ insert button on the affected sites + a local LLM. This is
   the most fragile area and cannot be covered by unit tests.

---

## 6. Decided constraints — don't re-litigate these

- **`background.js` is NOT shared** between GF and AF (deliberate). Fix bugs in
  both copies.
- **`site-config.js` is NOT merged** between the two extensions.
- **New i18n key** → add it to all 43 `_locales/*/messages.json` of **both**
  extensions. Prefer **reusing existing keys** wherever possible.
- **Store text (`Marketing/`)** must never contain comma-separated brand lists
  (Chrome Web Store keyword-spam rejection, hit 3× historically). Prose such as
  "platforms such as Claude, ChatGPT and Gemini" is fine; bare keyword lists are not.
- **No version history and no rival browser in the promo texts** (removed 22/08/2026,
  all 43 × 2). The history sat at the tail, nobody read that far, and on Edge it was
  the first thing the 10,000-character cap ate anyway — the texts are now 5,600–7,500
  chars, well clear of it. The sentence naming Mozilla's review process went for a
  different reason: Microsoft's store does not want a competing browser named in a
  listing, and the Manifest V3 guarantee before it is the substantive claim on its
  own. `HISTORY_LINE` and `trim_description` (build.py) stay — they are the guard
  that a future text cannot silently lose a feature paragraph to the cap.
- **~2px transparent gap on the right of the popup** at fractional Windows DPI
  (125/150%): a device-pixel rounding artifact, **outside the document → not
  fixable in CSS**. Disappears at 100% scaling. Accepted as-is. **Never** retry
  scrollbar/overflow CSS variants for it; don't touch `overflow-y` /
  `scrollbar-gutter` in `popup.css` without a separate reason.
  Two more Chrome-only triggers were observed on 26/09/2026, same family:
  - **the popup being repositioned** — when a toolbar icon to the right of the
    extensions button appears (e.g. Downloads), the popup shifts, and from then
    on a 1–2 px transparent vertical strip sits at its right edge until the
    browser is restarted;
  - **a window on a shorter second monitor** showed a **second scrollbar** in the
    popup. That one was *not* a rounding artifact and is fixed. Measured on both
    screens (same `devicePixelRatio`, 1.5): Chrome caps a popup at the room
    below the toolbar, which was 503 px there, while `body`'s fixed
    `max-height: 576px` made the document 600 px. Chrome widened the window by
    a scrollbar (`innerWidth` 430 vs `clientWidth` 424) and `html`'s
    `overflow-y: hidden` cut off the bottom. `fitPopupToWindow`
    (`popup-core.js`) lowers `body`'s cap to the window Chrome actually gave,
    in JS because a `vh`-based cap can keep a popup collapsed while Chrome is
    still sizing it. It touches neither `overflow-y` nor `scrollbar-gutter`.
    **It must never lift the cap just to measure**: a first version did, on
    every `resize`, and the popup shook for seconds (overflow → Chrome widens
    for a scrollbar → resize → cap → Chrome narrows → resize → …), settling on
    the wide width. The cap only goes down on overflow and up on a taller
    window without overflow, so a width-only resize changes nothing.
    **"Overflow" means by more than one pixel** (`POPUP_ROUNDING_SLACK`). At a
    fractional scale a popup sized to its content can hold 308.67 px of
    document in a 308 px window; `scrollHeight` rounds to 309 and that pixel
    read as a Chrome cap. It fired whenever a search shortened the list: body
    was capped at the search-result height, a capped body scrolls inside
    itself, so the document never grew again and the popup stayed small after
    the search was cleared, until it was reopened. Measured at 150 % (stuck at
    `max-height: 284px`); 100 % never showed it. A real cap is short by tens
    of pixels, never by one.
    The lesson for this family: measure first (`devicePixelRatio`,
    `innerWidth`/`innerHeight`, `documentElement` scroll vs client sizes) —
    the diagnosis without numbers had blamed the scale factor.
- **Data is keyed by folder name and conversation URL** (no stable IDs). Renames,
  pins and migrations are awkward by design (see TODO §8). **Prompts are the one
  exception since 4.9.0 / 1.10.0**: each carries a stable `id`, because its title
  syncs everywhere while its text may live in one browser only, and keying the
  text by a title would orphan it on every rename made elsewhere (§7). Prompt
  *folders* are still keyed by name, like conversation folders. Because those keys are
  user-typed names on ordinary objects, **every existence check must go through
  `hasEntry(container, name)`** (`src/utils.js`), never plain truthiness — including
  the import merge, where a truthy inherited name silently created orphan pins and
  renamed incoming prompts to `<name> (Imported)` against a collision that did not
  exist.
  `folders[name]` is truthy for *every* member of `Object.prototype`, so a folder
  called `toString` or `valueOf` skipped its "create if missing" guard and then
  threw on `.some()` — a blacklist can never be complete, which is why the old
  three-name `isUnsafeKey` was the wrong shape of fix. With an ownership test
  those names simply work as ordinary titles. `isUnsafeKey` now rejects exactly
  one name, `__proto__`: assigning it invokes the prototype setter instead of
  creating a property, so the entry is never stored and `JSON.stringify` emits
  `{}`. Rejection is surfaced as `reservedNameError`.
- **Marketing screenshots** are regenerated only at release time
  (`python build_images.py`), not on every change.

---

## 7. Architecture notes (so you don't rediscover them)

- **Storage:** `loadData`/`saveData` (utils.js) transparently compress (LZString)
  and chunk content across `storage.sync` (quota ~100 KB total, 8 KB per item;
  `makeChunks`/`assembleChunks`).
  **Write first, delete second — never the reverse.** The chunks and their
  `fdcN`/`pdcN` pointer go out in a *single* `sync.set`, whose quota Chrome
  evaluates as a unit, so that call is the commit point. Every superseded key is
  removed in `runCleanup()`, only after that set confirms. Doing the removes first
  (as the code did until 2026-08) loses data on a failed write: the shrink case
  deletes the tail chunks, the set fails, the surviving pointer references keys
  that are gone, `assembleChunks` returns garbage, and `loadData` silently falls
  back to `{}` — every folder appears empty. `runCleanup` also **re-reads
  `fdcN`/`pdcN` before removing numbered chunks** and skips a range whose pointer
  no longer holds the value this save left: another writer (popup + service
  worker, or another device) may have committed a larger set in between, and
  deleting "our" stale range would then eat its live chunks. Skipping costs only
  an invisible stale chunk. **Do not "fix" this with generation-
  prefixed chunks:** two generations coexisting doubles peak usage against a
  *shared* 100 KB ceiling, so anyone above ~50 % would stop being able to save at
  all — a worse regression than the bug, for a guarantee the single set already
  gives. Errors must reach the caller: `saveData` passes a message for both sync
  *and* local failures, `mergeImportData` rejects, and both `background.js` use
  `saveDataAsync`/`saveOrReportError` so a failed quick-save shows
  `storageFullError` instead of "✅ Saved!" (a service worker has no `window`, so
  the modal fallback never fires there).
  **Prompt library (since 4.9.0 / 1.10.0): structure always synced, text per
  browser.** Two blobs, chunked exactly like `fdc`:
  - `promptTree` (`ptc` chunks, **always** `storage.sync`) —
    `{ folders: { name: [{ id, title, timestamp }] }, parents: { child: parent },
    pinned: [names] }`, the same shapes as `folders` / `folderParents` /
    `pinnedFolders`, so every folder helper in `utils.js` works on it unchanged
    and `folders.js` renders both trees from one `renderFolderTree(store, …)`
    (the `CONVERSATIONS` and `PROMPTS` stores).
  - `promptBodies` — `{ id: { text, updatedAt } }`, in `pbc` chunks when this
    browser's **`syncPromptBodies`** (`storage.local`, a per-browser setting —
    deliberately not synced) is on, else in `storage.local`
    `promptBodiesCompressed`. The setting is written only **after** the sync
    commit, so a failed switch leaves it off. A title whose text is on another
    browser renders with `promptBodyElsewhere`; the `#` trigger skips it
    (`findPromptsByPrefix` ignores entries without text).
  Titles stay unique across the whole library (the `#` trigger looks them up).
  `loadData` returns `promptTree`, `promptBodies`, a flat `prompts` view
  (`flattenPromptLibrary`, what both `background.js` read) and
  **`promptLibraryOk`**: when the tree or the bodies could not be decoded,
  **nothing may write prompts** — orphan-body pruning (`withoutOrphanBodies`)
  against a tree that fell back to `{}` would wipe the library. Pruning also
  runs only against a non-empty tree.
  **Switching text sync on** diffs cloud and local bodies (`diffPromptBodies`);
  on a conflict a `type: 'choice'` modal asks Cloud / This browser / Cancel,
  showing each side's latest `updatedAt`, and one answer covers every
  conflicting prompt (`mergePromptBodies`). Switching off copies the cloud text
  locally and leaves `pbc` in place for the browsers still syncing it.
  **Migration** from the flat `prompts` table (`pdc*` / `promptsDataCompressed`)
  is `migrateLegacyPrompts`, run from both `background.js` (`onInstalled`,
  `onStartup`) and never from `loadData` (a read must not write). Root prompts
  go to `defaultFolder` (General), pinned ones to `promptFolderImportant`
  (pinned folder). **Ids are derived from the title** (`legacyPromptId`, cyrb53)
  so two browsers migrating the same library concurrently agree instead of
  duplicating it; the legacy keys are removed only after the new ones commit, and
  the old handoff (below) is honoured one last time. **Accepted limit:** a device
  still on 4.8.x / 1.9.x reads no prompts at all until it auto-updates.
  Since a save can no longer create a folder, **"+ Folder" accepts a path**
  (`createFolderFromPrompt(store)`, `Parent/New`), prefilled with the last
  clicked folder: it is the only way left to make a sub-folder. An empty folder
  field saves into General, created if missing (`resolveExistingFolder`).

  *Before 4.9.0 / 1.10.0 (kept for reading old data and old backups):*
  **`syncPromptsEnabled` was itself a sync key**, so turning it on elsewhere
  flipped it here while this device's library was still in `storage.local`:
  `loadData` merges that local copy into the synced set (`mergePromptEntry`:
  synced entry wins, a clash arrives as `(Imported)`, `(Imported 2)`…) until a
  prompt save has carried it into sync and removed it. **Switching it off** is
  the mirror case — every other device would read a `storage.local` its last
  synced save had emptied — so the switch-off leaves the `pdc` chunks in sync as
  a **handoff** (`promptsHandoffAt`, sync) for `PROMPTS_HANDOFF_TTL` (30 days).
  A device merges it into its local library (handoff wins, local clash
  suffixed) until a prompt save marks it taken (`promptsHandoffAdopted`, local),
  and only when that save's data really came from the merging load
  (`mergedPromptsHandoff`); after that a deleted prompt stays deleted. The
  handoff ends on expiry, on switching sync back on, or at once if a sync write
  hits the quota (dropped and the write retried) — a full storage may be why the
  user switched sync off, so the courtesy copy must never cost them a save.
  Only a storage-full error drops it (`isStorageFullError`): Chrome words its
  write-*rate* limits as quotas too, and those clear within a minute.
  **Known limit, accepted:** both merges are unions, so a device's lingering
  local copy can undo a deletion made elsewhere. If C still holds prompt S
  locally when B deletes S from sync, C's next open merges S back and C's next
  prompt save re-publishes it. C cannot tell "deleted on B" from "only ever on
  C" — prompts carry no per-item history, the name-keyed design again (§6).
  The window is short (until C's first prompt save after the switch), and
  writing on load to shrink it would break the "a read must not write" rule
  used elsewhere. Stable IDs with tombstones (§8) are the real fix.
  `usageStats.saves` counts
  **conversation saves only**: callers opt in with `saveData(..., { countSave:
  true })` (popup Save, both context menus, both quick-saves), and both counters
  go through `bumpUsageStat`, which serializes the read-modify-write.
  UI open-state (`openFolders`/`openPrompts`) lives
  in `storage.local` — device-local, to avoid burning the sync write quota.
  `finishSave(..., affectsBookmarks)` only rebuilds the bookmark mirror when
  folders/pins/sort actually change.
  **Opening the popup does not rebuild the mirror.** It used to, every time —
  one sequential `bookmarks.create` per folder and conversation — which kept the
  browser busy for seconds on a large library. `resyncBookmarksIfStale` rebuilds
  only when `bookmarkMirrorStamp` (storage.local, `{ data, masterId }`, written at
  the end of a complete rebuild and removed at its start, so a rebuild cut short
  by the popup closing never vouches for a partial tree) no longer matches the
  data, or when the one master folder is not the one it names. `masterId` is what
  catches another device's rebuild: Chrome syncs the bookmark tree, so it arrives
  here as a folder with a new id. No stamp is written when a `bookmarks.create`
  failed or when the tree left is another builder's. Accepted limit: a bookmark
  edited by hand *inside* the tree is repaired by the next save, not the next
  open. Name and matching live in `masterFolderName` / `findMasterFolders` only.
  **Popup first render:** only the list of the mode it reopens in is built
  (`lastMode`); the other waits for its first visit. Non-critical work — storage
  bar, review banner, AF promo, the mirror check — goes through
  `afterFirstRender` (`src/ui.js`), released by `markPopupRendered` once that list
  is in the DOM. The `opens` counter is **not** deferred: a popup closed before
  its first render is still an open, and `o` feeds §9/§11. `loadData` memoizes LZString per slot keyed by the payload
  itself (`decompressCached`), so the repeated loads at open and per search
  keystroke skip decompression while still returning fresh objects.
  **A closed folder's conversation rows are built on its first opening**
  (`fillContent` in `buildFolderElement`, `src/folders.js`), into a fragment
  prepended before the sub-folders. Sub-folder cards are still built at once —
  they are drop targets and carry their own state. The chevron count of a closed
  folder comes from the data, which is exact because a closed folder implies no
  search term. Anything new that needs a `.chat-item` of a closed folder must open
  it (or call the fill) first.
  Default sort is `dateDesc` (newest-first) for
  both folders and prompts.
- **Prompt trigger:** `prompt-trigger.js` runs as a content script (isolated world)
  and only *detects* `#name`; the actual injection is delegated to `background.js`
  via `chrome.scripting.executeScript({ world: 'MAIN', func: ... })`. The injected
  prompt text comes from the user's own storage, gated by `getSiteByUrl(sender.url)`
  — a page cannot drive it (no `externally_connectable`).
  **Every listener starts with `isRealUserEvent(e)` (`e.isTrusted === true`) and that
  is load-bearing security, not hygiene.** The content script shares the DOM with the
  page, so script on a supported site could otherwise forge `#` + Space, get the whole
  prompt list back (an empty prefix matches everything), read the titles out of the
  composer, then request each body — the entire library, no user interaction. The
  site check cannot help: the attacker *is* the supported site. `dispatchEvent` can
  never set `isTrusted`, so the gate is complete. jsdom cannot make a trusted event
  either, which is why the four handlers (`onSpaceKeydown` etc.) are exported and
  tested directly while `tests/prompt-trigger-events.test.js` dispatches real
  synthetic events to prove the gate holds. Behind it, both `background.js` add
  `isTrustedSender` (own extension id, main frame only) and resolve the target tab
  via `resolveTriggerTabId` — AF's active-tab fallback for Firefox's dynamically
  registered local-LLM script only fires when the active tab is the **same origin**
  that spoke, so a background tab can never drive an injection into another one.
  **A composer's text is not what the user typed.** Some editors pad their
  content with zero-width characters on every keystroke — Microsoft 365
  Copilot's Fluent composer (`span#m365-chat-editor-target-element`) appends
  U+200B U+200C — and `String.prototype.trim()` does **not** remove them: they
  are `Cf` format characters, not whitespace. They therefore rode straight into
  the lookup prefix, `findPromptsByPrefix` searched for a prompt literally named
  `test\u200B\u200C`, nothing matched, and the trigger did **nothing at all**
  while the popup's ▶ button — which never reads the field — kept working. That
  asymmetry is the tell, and it is worth remembering: **"the popup works but `#`
  does not" means the fault is in reading the field, never in the injection**,
  because both paths call the same `injectPromptIntoEditor` on the same target.
  `trimInvisible` (`prompt-trigger.js`) now strips that padding at the **edges
  only**, together with whitespace: an emoji ZWJ sequence (U+200D) inside a
  prompt name and a Persian/Hindi ZWNJ between letters are letter-level content,
  and stripping them would rename the prompt the user is reaching for.
- **Title extraction:** `extractTitleLogic` + per-site strategies in
  `site-config.js`, run via `executeScript`. Falls back to a heuristic (lowest
  sizeable text field) and logs `console.warn("[Folders extension] …")` when a
  selector stops matching.
- **Icons:** every interface glyph comes from `src/icons.js` — monochrome 24×24
  paths filled with `currentColor` (`icon(name, size)`, `setIcon`,
  `setIconLabel`), the style the prompt list's insert and copy buttons always
  had. They replaced emoji, which the OS draws and which therefore differed in
  shape, size and baseline from one platform to the next and ignored the theme.
  **Do not add an emoji as an icon**, in code or in a translation
  (`tests/icons.test.js` guards both). Static markup declares its glyph with
  `data-ic="name"` (+ `data-ic-size`), filled by `hydrateIcons` from
  `applyCommonI18n`, so path data is not pasted into the two `popup.html`.
  State is carried by shape, not by a second picture: pin outline / solid pin,
  folder outline (empty) / solid folder. Tests find a button by
  `[data-icon="…"]`, never by its character. The search magnifier is a CSS mask
  on `.search-wrap::before`, since an `<input>` cannot hold a child.
  **Status messages** carry the only two coloured glyphs, `checkCircle`
  (`--ok-color`) and `warning` (`--warn-color`), coloured in `popup.css` by
  `data-icon` whatever the text colour around them. They replaced the `✅` / `⚠️`
  that opened `toastSaved`, `toastAlreadySaved`, `storageFullError` and
  `alertNoConversationUrl` in every locale: the popup's status lines get theirs
  from `setIconLabel`, and **`showCustomModal` gives every `type: 'alert'` the
  warning glyph by default** — an alert is an error unless it says otherwise
  (`icon: 'checkCircle'` for the import success, `icon: ''` for none). The
  default is the point: the first pass tagged only the storage-full alerts and
  every other error ("not a Gemini page", "folder already exists"…) shipped
  bare. Every glyph in the registry is filled; the one stroked outline, `gem`,
  left with Gemini Folders' custom-Gem button when Google retired Gems.
  **The in-page toast is the exception to "one registry"**: `showToast` is a
  function injected into the site's page, so it cannot load `icons.js` and each
  `background.js` carries its own copy of those two paths (a test keeps them
  equal to the registry). It takes a third argument, `"ok"` or `"warning"`,
  builds the SVG node by node — Gemini enforces Trusted Types, so no
  `innerHTML` — and draws it in the toast's **text** colour: the toast is
  already the coloured surface (site colour, or red), and a green check would
  vanish on a green one.
  Three things stay emoji on purpose: an emoji **the user typed** in front of a
  folder name (`EMOJI_PREFIX_REGEX` — their data); the right-click menu and the
  bookmark mirror (`📁 name` in `utils.js` — browser surfaces that take text
  only); and **`quickSaveFolder`** ("⚡ Quick Saves"), which is a storage key, so
  cleaning it would split every user's quick-save folder in two.
- **Keyboard access:** custom dropdowns go through `makeMenuAccessible`
  (`src/ui.js`) — the sort menus in `popup-core.js`/`prompts.js` and the
  bulk-move list in `bulk-actions.js`. It adds the WAI menu-button roles, roving
  arrow-key focus, Enter/Space to choose and Escape to close, **without owning
  the open/close state**: each caller keeps its own show/hide code. It supports
  the two conventions in use — a `.show` class or the `hidden` attribute —
  detected once at wiring time (`usesHidden`); testing `!menu.hidden` on a plain
  `<div>` is always true and would make the menu look permanently open. Pass
  `{ radio: true }` for a single-choice menu (both sort menus): items become
  `menuitemradio` and `aria-checked` tracks the `.active` class via a
  MutationObserver, because that class is applied asynchronously by `loadData`.
  `aria-expanded` is re-synced from a **capture** listener on the menu — the
  bulk-move `<li>` stops propagation, so a bubble listener never sees the click.
  Keyboard-opened menus move focus to the first item, detected with
  `e.detail === 0`; `preventDefault` is not usable there since it would suppress
  the very click that opens the menu.
  `showCustomModal` carries `role="dialog"`/`aria-modal`/`aria-labelledby`, traps
  Tab and restores focus to the opener. Its focusable scan filters on inline
  `style.display`, **not `offsetParent`**, which is always null under jsdom.
  Folder and prompt headers already had `tabindex="0"` + `keydown` — that is the
  pattern to copy for anything new.
- **Prompt autosave:** inline edits go through one module-level slot committed by
  `flushPendingEdit` (`src/prompts.js`), called on blur, on `pagehide`, before
  rename/delete/pin and at the top of `displayPrompts`. **Its callback must not
  run until every queued commit has finished writing** — commits are serialized on
  a promise chain, because clearing the slot is synchronous while the load/save
  that follows is not: blur then Pin used to let Pin read the pre-edit text and
  save it back over the edit. Callers with nothing pending still get a synchronous
  callback, so re-renders are unaffected. Tests must use genuinely async storage
  mocks to see this; the synchronous ones hide every ordering bug.
- **Sub-folders (up to `MAX_FOLDER_DEPTH` = 4 levels, top level included; one
  level until 1.9.0 / 4.8.0, #117):** nesting lives in a **sibling sync key**,
  `folderParents: { child: parent }`, never on the folder itself — `folders[name]`
  is a bare array and every consumer relies on `Array.isArray` holding, so moving
  it into an object would need the migration this codebase has no mechanism for.
  An absent key defaults to `{}` through `loadData` exactly like `pinnedFolders`,
  so old installs and old backups need no conversion, and an old build ignores
  the key instead of dropping it. Child→parent rather than parent→children: a
  parent→children map can express "this folder has two parents", this cannot.
  Child *order* is never stored — it is derived by `sortFolderNames`, same as at
  root. **All the invariants live in `getFolderParent` / `canNestFolder` /
  `pruneFolderParents` (`src/utils.js`)**; nothing else should re-derive them.
  Going from one level to four needed **no migration**: the same map already
  described a tree, only the code assumed depth 1. Depth is capped twice over:
  by `canNestFolder` on write (`depth(parent) + height(child's subtree)` must
  fit, and a drop into one's own descendant is a `cycle`), and on read by
  `getFolderParent`, which walks the chain **iteratively, with a seen-set and
  at most `MAX_FOLDER_DEPTH` steps**: a cycle, or a chain deeper than this
  version allows (a future version with a higher cap), sends the folder to the
  top level in one piece rather than looping or half-rendering.
  `buildFolderElement(name, ctx, depth)` stops asking for children at the cap,
  so the render recursion is bounded by construction; `folderSubtreeNames`,
  `flattenFolderChats`, `folderSearchState`, `buildContextMenuModel` and the
  bookmark mirror all walk the whole subtree. ⤴ moves a folder **one level up**
  (`liftFolder`); a drop outside every folder still sends it to the top level.
  Typing several `/` is optional: clicking a folder's header fills the box with
  its full path (`folderDisplayPath`), and a typed path may start at any
  existing folder (`Clients/New` creates New inside Clients wherever Clients
  is). The import nests entries **top-down** (by depth in the backup), or a
  level the cap must refuse would be attached first and block a valid one.
  **Cross-version caveat, accepted:** a device still on 1.8.0 / 4.7.0 reads a
  folder below level 2 as a root folder (harmless), but its
  `pruneFolderParents` **deletes** those entries the next time it writes
  `folderParents` (delete, rename, nest, save-to-path, import — not a plain
  save). Structure only, never conversations, and only before that device
  auto-updates. An **orphan** (parent deleted on another device) reads as a root
  folder without being deleted: a read must not write, and the parent may come
  back on the next sync; `pruneFolderParents` cleans up on the write side.
  **Nesting never touches `pinnedFolders`** — that is what makes a pin dormant
  while nested and live again at the top level, and it holds by doing nothing:
  the pin button is not rendered on a child, and children are sorted with an
  empty pin list so a dormant pin cannot reorder siblings.
  Consequences to know: `affectsBookmarks` (`saveData`) must fire on
  `folderParents` and both `background.js` must rebuild their menu on it, because
  nesting writes **no** `folders` at all; and folder names stay globally unique,
  so two parents cannot both hold a sub-folder called "Notes" — a direct
  consequence of the name-as-key design (§6) and the strongest argument yet for
  the stable-IDs item in §8.
  **Drag & drop:** the drag source is the `.folder-header`, and folder drags use
  `body.is-dragging-folder`, **not** `is-dragging` — the latter neutralizes
  pointer events on every descendant of a `.folder`, which includes the header
  being dragged, so the source stopped being hit-testable the instant the drag
  began and folders could not be dragged at all. (`body.is-dragging .dragging`
  exists for exactly the same reason on chat items.) `body.is-dragging .folder
  .folder--child` restores pointer events so a **conversation** can still be
  dropped into a sub-folder. Un-nesting is handled on the **document**: anywhere
  outside a folder card, since cards stop propagation. Indentation is a
  `margin-inline-start` on the nested card — never padding, which would have to
  out-`!important` the fragile compact block (§8).
  **Drop feedback is an `outline` (negative offset) over the 1 px border, never
  a thicker border**: a border that grows on hover resizes the card under the
  pointer and shifts everything below it, a jitter that nesting multiplies.
  **Row actions (with a mouse) appear only once the pointer rests on a row**
  (`@media (hover: hover)` in popup.css: a delayed fade-in on `:hover`, an
  immediate fade-out, `visibility` following so an invisible button cannot be
  clicked), never during a drag, and at once on keyboard focus — matched with
  `:focus-visible`, not `:focus-within`, or a clicked button would keep its
  row lit. A pinned pin hides too (pinned items already sort first). Touch
  screens keep the always-dimmed version.
- **Security posture:** folder/conversation titles render via `textContent` (no
  XSS); `link.href` is gated by `isSafeUrl` (falls back to `about:blank`); import
  is validated (`isSafeUrl` + shape checks + chunked writes); the local-LLM
  permission is requested **scoped to the entered origin only** (the broad
  `optional_host_permissions http(s)://*/*` is just the manifest pattern needed to
  request a dynamic origin at runtime — nothing is granted by default).
- **Side panel (#106).** The same `popup.html` is also the browser's side panel:
  `side_panel.default_path` on Chrome/Edge (+ the `sidePanel` permission, which
  carries no install warning) and, via `patch_manifest_firefox`, a
  `sidebar_action` on Firefox with **`open_at_install: false`** (Firefox's default
  would open the sidebar on top of the welcome tab). Both point at
  `popup.html?panel=1`; `isPanelMode()` (`src/ui.js`) reads that and adds
  `html.panel`. Everything that assumed a short-lived popup asks it, and nothing
  else changes:
  - sizing: `html.panel` makes body fluid; `fitPopupToWindow` returns at once.
    The popup rules are untouched (§6). Since 1.9.0 / 4.8.0 (#119) the body is
    a window-tall flex column in which **only `#folderList` / `#promptList`
    scroll**: everything from the title to the add buttons stays at the top,
    and the footer follows the list until the window is full, then stays at
    the bottom. The mode containers are `display: contents` there, so the list
    is the one item that shrinks (a shrinking container let the footer ride
    over the list); below the list's 96 px floor the document scrolls as
    before. That is why `setMode` shows a container with `display = ''`,
    never `'block'` — an inline value would override the panel layout.
    The list's scrollbar sits in the body's right padding (negative
    `margin-inline-end`): Firefox draws an overlay bar that no gutter can
    reserve, so the list gives the width back as padding there; Chromium
    reserves its 10 px thin bar with a stable gutter. Since Chrome 121 the
    inherited standard `scrollbar-width`/`scrollbar-color` override the
    `::-webkit-scrollbar` rules, so don't size anything off those 6 px.
  - `openConversation` does not `window.close()` in a panel.
  - the title prefill reruns on `tabs.onActivated` / `onUpdated` of the panel's
    window (`watchActiveTab`), but never over a title the user typed
    (`createTitlePrefill`) — otherwise Save would pair the active tab's URL with
    the title of the tab the panel was opened on.
  - the lists re-render on `storage.onChanged` for library keys only
    (`touchesLibrary` — never `openFolders`/`openPrompts`, which the panel writes
    itself on every chevron click), debounced, and **never under the user**:
    `panelIsBusy` holds the render while a modal is open, a field inside a list
    has focus, a bulk selection exists or a prompt edit is unwritten, and the
    next click / focus change applies it.
  - the popup's header button (`openSidePanelBtn`) calls `sidePanel.open` or
    `sidebarAction.open` synchronously (both need the user gesture), so the
    window id is resolved at load. Hidden inside the panel and where neither API
    exists. The validator allows exactly one manifest difference for this:
    `sidePanel` absent on Firefox.
  - an installed web app (PWA) window has no toolbar, so neither popup nor panel
    exists there; the `#` trigger still works since content scripts run.
  - a panel load counts as one `opens` (§9/§11), like a popup open.
- **Saving: the title must describe the URL saved, and a link can be dropped**
  (5.1.0 / 1.11.0, from a GF 4.9.0 uninstall comment: "I have to remember to
  force refresh before clicking add convo. Plus I can't drag and drop").
  - Save reads `tab.url` at the click but the title was prefilled earlier (at
    open, or in the side panel 300 ms after a tab/URL change). Gemini changes the
    address before it redraws, so a prefill read in between named the previous
    conversation, and Gemini's `document.title` never changes to trigger a
    re-read. `createTitlePrefill` now remembers the URL its title was read for
    (`compute` resolves to `{ title, url }`) and `refreshIfStale(url)` re-reads,
    **awaited before the write**, when the tab is elsewhere — never over a title
    the user typed. Opening the add form also re-reads.
  - Gemini's title strategies (GF `extractGeminiTitleLogic`, AF's `gemini`
    branch) try **the sidebar link whose `href` is `location.pathname` first**:
    keyed on the URL, it cannot name another conversation. The
    `conversation-title` element is the fallback. That also fixes Ctrl+Shift+S
    and the right-click save, which run the same function.
  - **Drop**: a link dragged from the page onto a conversation folder saves it
    there; onto the empty part of `#folderList`, into the default folder (a fresh
    install has no folder to aim at). Side panel in practice: a popup closes as
    soon as the page is clicked. `readDroppedLink` (utils.js) reads
    `text/x-moz-url` (Firefox), `text/uri-list` (Chromium) or a lone URL in
    `text/plain`; the title is the first line of the anchor's text in
    `text/html`, block starts marked with line breaks because a parsed fragment
    is never rendered and `textContent` runs "Name" and "Pinned" together.
    **Our own rows are `<a>` and carry `text/uri-list` too**: `isExternalLinkDrag`
    tells them apart by `dragState`, set on our dragstart — never by the types.
    folders.js hands the link to `window.saveDroppedLink` (popup-core.js), which
    runs the **same** site checks and the **same** write as Save
    (`saveConversationEntry`: duplicates, `tagSite`, `countSave`, quota error).
    A link to the site's home or new-chat page is ignored (`isConversationLink`
    opt; GF requires `/app/<id>`). Prompt folders never take a link. Outside the
    list the browser keeps its default, so a URL dropped on an input is pasted.
  - **ChatGPT and Claude cannot be dragged from, by their choice** (measured
    12/2026): their sidebar links carry `draggable="false"` and
    `-webkit-user-drag: none`, and Claude also cancels `mousedown`, so no native
    drag ever starts and nothing reaches any drop target. **Do not re-enable it
    from a content script**: it would fight each site's own drag (moving chats
    into projects) and break on their next redesign. Grok, Perplexity, Qwen and
    Open WebUI do start a drag, but their own: Grok's source is a `<button>`
    and the event is stopped, Perplexity carries only an empty
    `application/vnd.pdnd` (Atlassian's pragmatic drag-and-drop), Qwen an
    `application/json` holding `[object Object]`, Open WebUI nothing readable.
    No URL leaves any of them, so there is nothing to accept. **Dragging a
    sidebar link works** on Gemini, Mistral, Meta AI, DeepSeek and Copilot
    (tested 12/2026 in the Chrome side panel; the Firefox sidebar was checked too). Gemini's search
    results do carry the link, with a Material icon in front of the name: the
    title reader drops icon elements and skips a lone snake_case line
    (`chat_bubble`), a ligature name rather than a title. The universal path is the
    **address bar's site icon**, which drags on every site but carries no title:
    when the dropped URL is the active tab's, `saveDroppedLink` takes the title
    from `prefill.titleFor(url)` — the same read as Save, without touching the
    field — and keeps the link's own title only if that read fell back to
    `defaultTitle`.
- **Opening a saved conversation** (`openConversation` / `pickReusableTab`,
  folders.js): a plain click activates the tab already showing that URL instead of
  spawning a duplicate; **Ctrl/Cmd-click reuses the last tab the extension opened**
  (`reuseTabId`, `storage.local`); middle-click and Shift-click are left 100% native,
  which is why the `<a href target="_blank">` must stay. The modifier *is* the
  consent for overwriting a tab — that is why there is deliberately no setting, and
  why its only discoverability is the second line of the link's tooltip
  (`chatLinkReuseHint`). That string carries a **`{k}` placeholder** filled by
  `currentModifierKeyLabel()` with `Cmd` on macOS and `Ctrl` elsewhere — never
  hardcode a key name into a translation, it would be wrong on half the machines
  (a test asserts all 43 × 2 keep `{k}` and spell out neither key).
  A remembered tab id is never trusted on its own: it is only
  a tiebreaker inside a candidate set recomputed per click (readable URL, not
  pinned, current window, `window.isSupportedTabUrl` — supplied per extension in
  `popup.js`, so folders.js stays site-agnostic). **Never add the `"tabs"` permission
  for this** — it triggers the "read your browsing history" warning and re-prompts
  every installed user. Without it `chrome.tabs.query({})` still lists every tab but
  populates `tab.url` only for hosts in `host_permissions`, so a tab we cannot read
  is by construction not ours and is never touched; `isSafeUrl` then excludes
  `chrome-extension:` (the popup's own page, `import.html`, `welcome.html`). The
  `url:` filter of `tabs.query` is off-limits for the same reason — filter in JS.
  Consequence to accept, not fix: a local-LLM conversation (AF) and everything on
  Firefox before the user grants host permissions degrade silently to "new tab".

---

## 8. Remaining improvement TODOs

The P1–P5 improvement plan is essentially complete. What's left:

- **`popup.css` cleanup:** flatten the stacked `!important` rules on
  `.action-btn` / `.folder-header` / `.chat-item` (around lines ~470–540) into
  single clean definitions. Purely cosmetic (code-side), delicate (1px-shift risk)
  — verify pixel-perfect against current rendering if done.
- **(Deferred)** Extract the inline styles out of `popup.html`. High churn, low
  value, no functional gain.
- **(P5 — discuss with David first)** Differential bookmark sync.
  `syncToBookmarksTree` deletes and recreates the whole bookmark tree on every
  content save; a diff (create/delete/move only what changed) would cut mobile-sync
  churn. Non-trivial (partial-state handling) — only worth it if users complain.
- **Site watch list** (checked 15/08/2026 with `tools/site-diagnostics`):
  - **You.com — RETIRED 09/2026, and `retired: true` is the mechanism.** It was
    tracked here for a year waiting for an end-of-support date that was never
    announced: the unlimited free plan became a 25-query Pro trial on
    **03/04/2026** (support.you.com, "Changes to You.com's Free plan"),
    `you.com/pricing` went API-only, and the consumer chat was closed to new
    subscribers, so its selectors could never be validated live again. Retiring
    it on a judgement call beat waiting for an announcement that was not coming.
    **A retirement is not a deletion**, because the data is keyed by URL (§6) and
    someone's saved You.com conversations must keep working: the `you` entry
    stays in `site-config.js` with its `color` and `logo` — `getChatSiteInfo`
    reads it, so those folder rows keep their mark and their link still opens —
    and loses `newConvUrl` and `editorSelectors`, which have no caller once the
    flag is set. `retired: true` then switches off everything forward-looking,
    and each consumer had to be told separately because each asks a different
    question:
    - `getSiteByUrl` skips retired entries — **one skip that stops both new
      saves and prompt injection**, since both are gated on it. It is also what
      drops the host from `window.isSupportedTabUrl`, so a You.com tab is no
      longer a tab-reuse candidate.
    - `popup.js` filters on `!site.retired` for the "new conversation" row —
      **not** on the absence of a `domain`, because `local` has no domain either
      and does get a button.
    - `welcome.js` adds `&& !s.retired` to its existing `domain && logo` filter.
    - `tools/site-diagnostics` needed nothing: it already filters on
      `newConvUrl`, which is gone.
    - the host permissions, the content-script match and the
      `SUPPORTED_URL_PATTERNS` entry are removed. That is a permission
      *reduction*, so it costs installed users no re-prompt — the opposite of
      adding one (§1, Copilot).
    - the registry test excludes retired entries from the
      host-permission-coverage check, or it would demand back the permissions
      this removed.
    Also updated: `alertNotSupported` and the deleted `newConv_you` key in all
    43 locales, the platform count and lists in the README / `docs/llms.txt` /
    `docs/site/app.js` / `i18n-manual.js`. **The store text did need a change**,
    contrary to what the §6 keyword-spam rule suggests: the promo texts name no
    individual service, but all 43 AI Folders listings carry a
    `🌐 <n> SUPPORTED AI SERVICES` heading, and **that count includes the local
    LLM** — so it read 19 for 18 sites and now reads 18 for 17. Grepping for the
    platform count is exactly how it gets missed. Bengali writes the number in
    Bengali digits, and every file also contains `192.168.x.x`, so the edit has
    to be scoped to the 🌐 line rather than done by substituting a number.
    `tests/marketing-listings.test.js` now ties that heading to
    `Object.values(SITES).filter(s => !s.retired).length`, which is the only
    reason the next add or retirement cannot repeat this, and asserts Gemini
    Folders carries no such heading at all. `icons/you.png` and
    `docs/site/logos.js`'s `You` mark **stay**: the first still renders in the
    popup, and the second is a keyed logo library, not a claim of support.
    **One consequence to accept, not fix:** without the host permission,
    `chrome.tabs.query` no longer populates `tab.url` for a You.com tab, so
    `findTabShowingUrl` cannot see it and clicking a saved You.com
    conversation always opens a new tab instead of focusing the one already
    showing it. That is the same degradation §7 records for a local-LLM
    conversation and for Firefox before permissions are granted — the link
    still works, it just stops being deduplicated.
  - **Baidu — re-checked 18/09/2026, tested 20/09/2026, KEPT as a full site.**
    Verified: `wenxin.baidu.com` answers 200 and is canonical, and **both**
    `chat.baidu.com` and `yiyan.baidu.com` 302 to it, so the two hosts the
    manifest declares are still the right two (`yiyan` was never supported and
    redirects, so it needs nothing). The product was renamed 文心一言 →
    文心助手, which is why the generic-title ignore set keys on 百度文心助手.
    The open question was whether an **anonymous** conversation URL survives,
    since Baidu rebuilt conversation history as a signed-in feature in 08/2026 —
    if those URLs died with the cookie, Baidu would have been the Duck.ai case
    (`noSave`) rather than a retirement, because signed-in users still get real
    per-conversation URLs. **It was tested and the URL holds**, so nothing
    changes: Baidu stays a full site, saveable like any other. That was one
    manual check rather than a matrix, so treat it as "no reason to act" and not
    as a guarantee — re-run it if a user reports a saved Baidu link going dead.
    Context worth keeping for the next re-evaluation: registering a Baidu account
    from outside China is possible — the overseas form accepts around 156
    dialling codes — but SMS delivery and the platform's security checks are
    unreliable, so it is a coin flip abroad and routine only inside China. Since
    the extension ships in 43 languages including zh_CN and zh_TW, **Chinese
    users with an account remain a real constituency**, which is the argument
    against retiring the site over our own difficulty reading the UI. Still
    outstanding: `editorSelectors` and the sidebar title strategy have never been
    re-run live on the new domain.
  - **Duck.ai — saveable again since 1.10.2 (12/2026, #131).** Each
    conversation has its own address again, `https://duck.ai/?chatID=<uuid>`.
    The id sits in the **query**, and `normalizeUrl` (utils.js) used to keep
    only origin + path: every Duck.ai conversation compared equal, so the
    second save of any folder read "Already saved" and a click focused
    whichever Duck.ai tab was open. It now keeps the parameters listed in
    `CONVERSATION_QUERY_PARAMS` and drops every other one; a site whose id
    lives in the query declares it as `conversationParam`, and a test ties the
    two together. **Add a site's id parameter there, never a blanket "keep the
    query"**: tracking parameters would split one conversation into several
    entries. The site entry lost `noSave` and its three patterns came back to
    `SUPPORTED_URL_PATTERNS`; links saved during the gap point at the chat
    home and are left alone.
    **The `noSave` mechanism stays, unused**, for the next site that loses its
    per-chat URLs. What follows is how it worked for Duck.ai in 09-12/2026,
    and that flag is narrower than `retired` on purpose. Duck.ai stopped giving each conversation its own address:
    every chat lives at one URL. Since this extension stores by URL (§6), a
    saved entry would point at the chat home and a second save would collide
    with the first on the same key. But the site is perfectly alive, so the
    composer is there — prompt injection, the `#` trigger and the
    new-conversation button all stay, and only the save path goes. That is the
    whole reason `noSave` exists instead of reusing `retired`, which would have
    switched off three working features to fix one broken one.
    `canSaveSite(siteKey)` (site-config.js) is the single predicate; it is asked
    at the save entry points rather than inside `getSiteByUrl`, because
    `getSiteByUrl` also gates injection. The three entry points each answer
    differently:
    - **popup Save button** — `initSaveConversation` takes optional
      `canSave` + `noSaveMessageKey` opts (Gemini Folders passes neither), and
      shows `alertNoConversationUrl` rather than `alertNotSupported`. Telling
      someone on a site the extension *does* support to "use a supported AI
      site" is how a non-bug becomes a bug report.
    - **Ctrl+Shift+S quick-save** — a toast, not silence. An unsupported tab is
      ignored quietly because the shortcut was not meant for it; here it fired
      on a site the extension works on, so saying nothing reads as a failure.
    - **right-click menu** — simply not offered: duck.ai's patterns leave
      `SUPPORTED_URL_PATTERNS`, which feeds nothing but that menu's
      `documentUrlPatterns`. The `onClicked` handler checks anyway, since a tab
      can navigate between the menu opening and the click.
    Host permissions and the content-script match **stay** — injection needs the
    first, the `#` trigger the second — so the registry test had to be split:
    those two lists cover every live site, `SUPPORTED_URL_PATTERNS` only the
    saveable ones, and Duck.ai's absence from it is asserted as the feature it
    is. `alertNoConversationUrl` lives in AI Folders' 43 locales **only** (§10b
    precedent: Gemini has real per-conversation URLs and could never show it)
    and is worded generically, naming no site, so the next site to lose its
    per-chat URLs reuses it. **Links users already saved are left alone**: they
    resolve to the chat home, which is not much use, but deleting someone's
    folder contents for them would be worse.
  - **Kimi is two domains since 09/2026.** Moonshot split it: `kimi.ai` serves
    the international site (`html lang="en-US"`) and `kimi.com` the Chinese one
    (`lang="zh-CN"`), with `kimi.moonshot.cn` folding into `kimi.com`. An
    `altDomains` entry, because both must resolve to one key or a conversation
    saved before the split stops being recognized — the Baidu lesson again.
    **`kimi.ai` is the primary and the `newConvUrl`, and the reason is the
    audience, not the redirect chain:** this extension ships in 43 locales with
    very few users in China, so defaulting them to the Chinese site and relying
    on a redirect would be wrong for the majority. An earlier pass had it the
    other way round on the grounds that only the kimi.com → kimi.ai redirect was
    confirmed to fire — true, but it answered the wrong question: which redirect
    exists does not settle where users should be sent. A test pins the choice so
    it is not "corrected" by the next person to read the redirect chain.
    Both domains were manually verified for save and for the `#` trigger.
- **(P5 — discuss with David first)** Stable IDs for folders/conversations instead
  of name/URL keys. (Prompts got theirs in 4.9.0 / 1.10.0 — §7 — without a
  general mechanism: the migration there is a one-off, not a framework.) Would simplify renames/pins and enable the differential sync
  above, but requires a data migration — outside the "same features" scope; don't
  start without an explicit decision.

---

## 9. Uninstall feedback survey

When the user removes an extension, the browser opens a short survey page on the
website. Both halves are deliberately dumb: the extension only builds a URL, and
the page only posts to a Google Form. **There is no database and no backend.**

- **Extension side:** `buildUninstallUrl` (`src/utils.js`, unit-tested) + a
  `refreshUninstallUrl` / `recordInstallDate` pair in **both** `background.js`
  (not shared — fix bugs in both, §6). The URL carries `l` language, `v` version,
  `b` browser, `i` install date (`YYYY-MM-DD`), `ie=1` when that date was only
  inferred at update time, `o` popup opens and `s` conversations saved (both from
  `usageStats`, `storage.local`), **all in the URL fragment (`#`), never the query
  string**. The browser opens this page unprompted, so anything in the query would
  already be in the request line — in the host's logs and leaked onward via
  `Referer` — before the user consented. Fragments are never sent to a server,
  which is exactly what makes `privacyBody`'s "Nothing leaves your device until you
  press Send" literally true, and keeps `s1UninstallBody`'s "its address carries
  six non-identifying details" true as well. **Never move these back to `?`.**
  `docs/site/uninstall.js` reads the fragment and falls back to the query, because
  `setUninstallURL` captured its value long before the page opens and an extension
  that has not run since the switch still holds a `?` URL; drop the fallback once
  that has aged out. The *date* is sent, never a day count —
  `setUninstallURL` is called long before the page opens, so a count would be
  stale; the page derives the tenure. The URL is re-signed on install/startup
  **and on every `usageStats` change**, so both counters stay current.
  `s` is the one that makes `o` interpretable: opens alone cannot separate "opened
  the popup four times and saved nothing" from "actually used it".
- **Both privacy strings enumerate the params exhaustively** — `privacyBody` in
  `docs/site/uninstall-i18n.js` and `s1UninstallBody` in `docs/site/privacy-i18n.js`
  ("six non-identifying details"). Adding a param means updating both, in all 43
  languages, or the disclosure becomes false.
- **Page side:** `docs/uninstall-{ai,gemini}-folders.html` → `site/uninstall.js`
  (+ `uninstall-i18n.js`, 43 languages, and `styles.css`'s `.uf-*` block). It
  reuses `AF_LANGS` / `AF_RTL` / `AF_SCRIPT_FONT` from `i18n-manual.js` and the
  `LOGOS.geminiFolders` mark; `app.js` and `i18n-data.js` are **not** loaded.
- **`docs/site/uninstall-forms.js` is the only file to touch when the Forms are
  (re)created** — form ids + one `entry.<N>` per question, obtained from the
  Form's "Get pre-filled link". While the ids are still `PASTE_…`, the page warns
  in the console and shows the user a normal thank-you.
- **The Form is the schema.** Its checkbox options must be exactly
  `not-what-expected`, `dont-understand-how`, `wanted-in-page-ui`, `found-bugs`,
  `no-longer-needed`, `found-alternative`, `other` — the English keys, never the
  translated labels. Google silently drops a
  response carrying an unknown option, and translated values would make the
  response sheet unreadable. No question may be *required*, and "Collect email
  addresses" must be OFF.
  **Order of operations when adding a reason or a field: update both Forms FIRST,
  then ship the page.** `no-longer-needed` / `found-alternative` were added because
  26% of the first 43 GF responses arrived with nothing checked and 5 of the 6
  `other` boxes were left empty — the list was missing their reason.
- **The GF Form carries an eighth option, `switched-to-ai-folders`**, shown first on
  the Gemini Folders page only (leaving for AI Folders is an upgrade, not a
  grievance, and mixing it into the complaints would misread the numbers). Its
  label names the *other* product — `SWITCH_REASON.afName` in `uninstall.js`
  resolves `{p}` to the AF name even on the GF page. The AF page never sends this
  value, so the AF Form must not offer it.
- **Nothing is transmitted on page load** — the browser opens that URL without the
  user asking, so only an explicit Send posts anything. Disclosed in the privacy
  policy (`s1UninstallTitle` / `s1UninstallBody`, 43 languages) and in a note on
  the page itself. Don't add anything that fires on load.
- **Both pages are `noindex`, absent from `sitemap.xml`, and linked from nowhere.**
  Do **not** add a `Disallow` to `robots.txt`: a disallowed URL can still be
  indexed URL-only, whereas a crawlable `noindex` is honoured (GitHub Pages cannot
  send `X-Robots-Tag`).

---

## 10. First-run welcome page

Opened in a tab **once, on fresh install only**, by `openWelcomeTab(details.reason)`
in **both** `background.js` (not shared, §6 — `reason === 'install'`, never `update`
or `onStartup`).

**Why it exists — don't remove it without new data.** The first 43 Gemini Folders
uninstall responses (27/07 → 07/08/2026, a 44% response rate against 97 CWS
uninstalls, so representative) said the churn is in the first minute, not in the
features: 77% uninstalled the same day, median 2 popup opens, and **23% had `o=0` —
they never opened the popup at all**. Chrome hides a new extension behind the puzzle
icon, so after installing, nothing on screen changes. Hence step 1 is "pin it", not
a feature tour. Baselines to measure against are in §11.

**Firefox needs step 1 too — do not remove it there.** Since Firefox 109 (Jan 2023)
Firefox has its own unified Extensions panel and a newly installed extension lands
*in the panel*, not on the toolbar, exactly like Chrome; the extensions that don't
appear in that panel are precisely the pinned ones. Only the gesture differs, so
`welcome.js` swaps `welcomePinBody` for `welcomePinBodyFirefox` on a `/Firefox/`
user-agent (same test as `background.js`). That string quotes Firefox's **own**
"Pin to Toolbar" label, taken from `mozilla-l10n/firefox-l10n`
(`browser/browser/unifiedExtensions.ftl`, key
`unified-extensions-context-menu-pin-to-toolbar`) so the page names the menu entry
the user actually sees. Five locales (et, hi, lt, ms, sw) have that file without the
key, so Firefox falls back to en-US there — quoting the English label is correct for
them, not a gap. Serbian is the Latin transliteration of Firefox's Cyrillic label
(§6 / `tests/serbian-latin.test.js`). The step-1 artwork stays puzzle → pin in both
browsers — the pin is the *outcome*, which is what the step title promises — but the
**puzzle glyph itself is per-browser**: `.ico-chrome` (Material Symbols `extension`,
filled) and `.ico-firefox` (Firefox's outline puzzle, stroked) both ship in the HTML
and `pickExtensionsGlyph()` removes the one that does not apply. Exactly one must
survive or they stack inside the same 38px tile. The outline needs `fill: none` **and**
its `stroke-width` declared in `welcome.css`: presentation attributes on the markup
lose to any CSS rule, so `.glyph svg { fill }` would otherwise flood the shape.

- **`src/welcome.html` + `welcome.js` + `welcome.css` are shared** by both
  extensions. Every string comes from `chrome.i18n`, so the Gemini-vs-18-sites
  wording lives in each extension's own `_locales`. Seven of the eight keys are
  deliberately **product-neutral and byte-identical** between AF and GF; only
  `welcomeOpenBody` differs. `tests/welcome.test.js` enforces both halves of that.
  The product name is not a new key — the page reuses `appTitle`.
- **It is styled after aifolders.xyz, not after the popup** (brand row → big `h1` →
  translucent cards → violet accent → `.btn-primary`), so the extension's own tab
  reads like the privacy and uninstall pages the same user may see later.
  `welcome.css` copies the tokens from `docs/site/styles.css`; keep them in step.
  Two deliberate departures:
  - **Dark only.** The site has no light theme, so matching it means not having one.
    Don't "fix" this by adding a light palette — that would stop matching the site.
  - **No web font.** The site pulls Schibsted Grotesk + a dozen Noto subsets from
    Google Fonts. This page must stay inert, so it keeps the site's stack minus the
    hosted font and falls back to `system-ui`. Vendoring the woff2 would cost
    ~80 KB × 2 extensions (latin + latin-ext, both needed for the 43 locales) — a
    deliberate open question, not an oversight.
  It does **not** import `popup.css`: that pins `body { width: 392px;
  max-height: 576px }` and `html { overflow-y: hidden }`, which a full tab must not
  inherit, and the block is explicitly fragile (§6).
- **The three illustrations are real UI, not schematics.** Step 1 shows Chrome's own
  toolbar glyphs — Material `extension` (the puzzle button) then Material `push_pin`
  — because those two icons *are* the instruction. Step 2 shows the supported sites'
  logos, built by `welcome.js` from each extension's `site-config.js`: `SITES`
  entries that have a `domain` (AF), or Gemini alone when there is no registry (GF,
  which therefore also ships `icons/gemini.png`). Entries without a domain — the
  user-configured local LLM — are left out of a row that says "open a conversation
  on one of these". Step 3 is a CSS replica of the popup's own add-conversation
  button, localized, so it is recognizable once the popup opens.
- **The replica copies the popup button's *computed* values, not its source.**
  `popup.css` declares a `.main-btn` block inside its `prefers-color-scheme: dark`
  media query (translucent blue, 1px border, blue glow) that the plain `.main-btn`
  rule further down overrides at equal specificity — so **none of that dark block
  ever applies**, and transcribing it would have produced a button no user sees.
  Read the values out of the browser if you touch this. (The dead block is a real
  popup.css wart; cleaning it belongs with the §8 CSS cleanup, not here.)
  A test pins the replica to the popup's dark `--accent-color` / `--shadow-sm` so a
  restyle of the popup fails loudly instead of drifting.
- **Step 3's text quotes the popup's Save button through a `{b}` placeholder**, which
  `welcome.js` fills with this locale's `saveBtn`. Never hardcode the button name
  into a translation: the substitution is what stops the instruction from naming a
  button the popup does not have. A test asserts all 43 × 2 keep the placeholder.
- **The page is inert**: no network, no storage writes, no "welcome seen" flag. It
  opens unprompted, so anything that fired on load would look like a phone-home —
  the same rule as the uninstall page (§9). A test asserts this.
- No `manifest.json` entry is needed: the build copies the whole `src/` tree, and an
  extension page opened via `chrome.runtime.getURL` needs no
  `web_accessible_resources`.

### 10b. What's-new page (`src/whats-new.html` + `whats-new.js`)

Same shell, same stylesheet (`welcome.css`), same rules as §10 — shared by both
extensions, every string from `chrome.i18n`, dark-only, inert. It reuses `appTitle`
and `welcomeCta` rather than adding keys, and shows the installed version from
`chrome.runtime.getManifest()` so the chip can never disagree with reality.

- **Opened on update, gated on a constant**: `WHATS_NEW_VERSION` in *each*
  `background.js` (not shared, §6). The page opens only when
  `reason === 'update'` **and** the update *crosses* that constant:
  `previousVersion < WHATS_NEW_VERSION <= installed` (`compareVersions`). Until
  1.10.1 / 4.9.1 it was an equality, which a patch on top of a notes release
  broke: the stores serve only the latest version, so 1.9.1 → 1.10.1 never
  passes through 1.10.0 and its users would have missed the notes. A minor
  release with nothing to explain simply leaves the constant alone —
  4.6.3 / 1.7.3, 4.6.4 / 1.7.4, 4.6.5 / 1.7.5, 1.7.6 and 4.8.1 / 1.9.1
  (the icon glyphs) were exactly that. 4.7.0 / 1.8.0
  (the side panel), 4.8.0 / 1.9.0 (sub-folders four levels deep) and
  4.9.0 / 1.10.0 (prompt folders) moved both constants to the release itself.
  The test asserts the constant is **not ahead of** the manifest version, which is
  the direction that breaks: a constant ahead fires on the release *after* this
  one, carrying notes for a version already installed. It used to demand equality,
  which forbade the very case this paragraph describes and made a patch release
  reopen the previous release's notes. `tests/install-update-tabs.test.js` states
  the shipped pair's outcome without hardcoding it — an update from an old
  version opens the notes, one from the notes version does not — so a release can be checked by reading one test.
- **`whatsNewSeenFor` (storage.local) is not redundant** with that check: reloading
  an unpacked extension also fires `onInstalled` with `reason === 'update'`, which
  would reopen the tab on every dev cycle, and so would reinstalling over the same
  version. This is the one deliberate difference from the welcome page, which needs
  no flag because a fresh install happens once.
- **5.1.0 / 1.11.0 release cards (`#cardsRelease`, both extensions)**: drop a
  conversation onto a folder (`whatsNewDrop*`) and the address bar's site icon
  (`whatsNewAddressBar*`). `whatsNewDropBody` is per product — GF names
  Gemini's sidebar and search results, AF the sites whose links can be dragged
  (§7) — the other three keys are byte-identical. The default folder's name is
  written into the translation, as `whatsNewSaveFormBody` did.
- **GF also keeps the 5.0.0 rename (`#identitySection`)**, after the release
  cards under `whatsNewIdentityHeading` ("Since version 5.0.0"): the rename
  (`whatsNewRename*`), the new icon shown as itself (`whatsNewIcon*` — someone
  who no longer recognizes the toolbar button may think the extension is gone)
  and why (`whatsNewWhy*`). Kept on the maintainer's request: someone updating
  from 4.x straight to 5.1.0 never saw 5.0.0's page. Its keys live in GF's 43
  locales **only**, with **no English fallback**, because their presence is
  what selects the section: `whats-new.js` removes `#identitySection` when
  `whatsNewRenameTitle` does not resolve. Drop it from GF's next notes once
  4.x has aged out.
- **One release's cards at a time, and the old cards go.** 5.1.0 / 1.11.0's
  two replaced 4.9.0 / 1.10.0's three: prompt folders (`whatsNewPromptFolders*`),
  the folder picker in the save forms (`whatsNewSaveForm*`) and what syncs now
  (`whatsNewPromptSync*`). Those replaced 4.8.0 /
  1.9.0's three (`whatsNewNest*`, `whatsNewScroll*`, `whatsNewHover*`), which
  replaced 4.7.0 / 1.8.0's side-panel card; every retired key left all 86
  locale files, as the 1.7.0 cards
  (sub-folders, tab reuse, Baidu) and their six keys had before; a test asserts
  they all stay gone. Their markup and the data-driven Baidu
  card are in git history if a per-product card is ever needed again.
- **The cards are features, not steps**: `.cards` switches off `welcome.css`'s
  counter markers. Numbering them would read as instructions to follow.

---

## 11. Baselines for the 2026-08 anti-churn work

Frozen 06/08/2026 over 30 days (08/07 → 06/08), so the welcome page and the survey
changes can be judged on a comparable window. Re-measure ~30 days after release.

| Metric | Source | GF | AF |
|---|---|---|---|
| Installs | CWS | 674 (22.5/day) | 113 (3.8/day) |
| Uninstalls | CWS | 318 (10.6/day) | 40 (1.3/day) |
| **Churn** | CWS | **47%** | 35% |
| Net | CWS | +356 | +73 |
| Share with `opens=0` | survey | **23%** | 1/7 |
| `dont-understand-how` | survey | 12% | 1/7 |
| Uninstalled same day | survey | 77% | 7/7 |

Reading cautions:

- GF churn was **already** falling before any change (52% → 42% between the two
  fortnights). Don't claim that slope: compare GF's movement against AF's over the
  same window, AF being a rough control (same code, same release, different audience).
- AF is too small (40 uninstalls/month) for a change there to mean anything. Conclude
  on GF; on AF only check for the absence of a regression.
- **2026-07-30 reads 0 installs / 0 uninstalls on both extensions** — a CWS reporting
  gap, not a real day. Exclude it from any daily average.
- **`s` is discontinuous from the tab-reuse release onward.** Until then, saving a
  conversation that was already in the folder still wrote and still incremented
  the counter, so older `s` values are inflated by re-saves. The number is now
  right, but **do not compare averages across that boundary**.
  **A second break comes with 4.6.4 / 1.7.4:** until then every
  folders/prompts write counted (deletes, renames, moves, prompt autosaves, the
  prompt-sync toggle); from then on only an actual conversation save does, so
  `s` drops again. The review banner's `saves >= 15` threshold is reached later
  for the same reason.
- Once `s` (§9) has data, the decisive question becomes readable: among those who
  leave with `saves > 0` (they did use it), what share ask for `wanted-in-page-ui`?
  That number — not today's n=4 — decides whether the in-page UI is worth building
  (§8's deferred item).

---

## 12. Publishing the store listings (external tool)

The tool that fills the store listings — 43 localized descriptions and
screenshots, per extension, per store — used to live in `tools/store-publisher/`.
It is now its own public repo, because it was useful beyond this project once the
project-specific parts became configuration:

**https://github.com/dlamarre-dev/store-listing-publisher**

What stayed here is `store-publisher.config.json`: this project's items, path
templates and locale table. It is **committed on purpose**. The tool's own
`config.json` (gitignored, in its own checkout) points at it with `"extends"` and
adds only the three things that cannot live in a shared repo — the CWS publisher
id, the AMO API secret, and `assets.root`, the path to this checkout.

- **`tests/store-publisher-config.test.js` is the reason it is committed.** A
  standalone publisher knows nothing about `extensions/*/_locales`, so nothing
  over there can notice a 44th language added to the extensions but not to the
  listing config — the publisher would just skip it, and that locale's store page
  would silently keep the old text. That test is the only place that check can
  live. **Adding a locale means adding it to `store-publisher.config.json` too.**
- **The templates read `dist/`, not `Marketing/`.** `python build.py` is a hard
  prerequisite of a publish run, not merely a build step: `dist/` is what carries
  the Firefox wording patches (`Chrome`→`Firefox`, `Ctrl+Shift+S`→`Alt+Shift+Q`, see `FIREFOX_QUICK_SAVE_KEY`)
  and the `__AF_STORE_URL__` substitution. `build_images.py` regenerates the
  screenshots it reads.
- **`{LANG}` and the `fileCode` on `zh_CN`** are what make `PromoCN.txt`
  reachable — the one filename in `dist/` that is not the uppercased internal
  code. Don't add a second exception; add a `fileCode` to that locale's row.
- **The native host is not shared any more.** `tools/stats-collector/native/`
  serves stats only: its `binary` (chunked base64) and `cmd: repo_root` features
  existed for the publisher and were removed with it, and its manifest no longer
  allowlists that add-on's id. The publisher ships its own host, confined to
  directories its installer records.

### 12b. Release order

The Chrome Web Store **does** have an API (v2), and the publisher uses it for
the package and the publication lifecycle. It has **none** for the listing, so
step 3 is not a step waiting to be automated — see below.

```
1. python build.py                                           # dist/ is the input to everything
2. python cws/cws_publish.py --item <slug> --upload --apply   # uploads the zip → CWS draft
3. the add-on fills the localized listing draft; Save draft by hand
4. python cws/cws_publish.py --item <slug> --publish --apply  # submit for review
5. python cws/cws_publish.py --item <slug> --status           # watch the review
```

Firefox is symmetric and entirely API-driven:

```
python amo/amo_publish.py --item <slug> --upload-version --apply
python amo/amo_publish.py --item <slug> --texts --images --apply
```

- **`python build.py` is a hard prerequisite, not a build step.** Every path the
  publisher reads is under `dist/`: the promo texts with their Firefox wording
  patches, the screenshots, the `_locales` the AMO summary and name come from,
  and the zips themselves.
- **The CWS API cannot touch the listing.** Its discovery document defines five
  methods (`media.upload`, `publish`, `fetchStatus`, `cancelSubmission`,
  `setPublishedDeployPercentage`) and no field for a description, a screenshot
  or a category; the official guide says the Store listing tab must be filled in
  the dashboard. Step 3 will not disappear by automating harder. Don't go
  looking for that API again — it is not in v1 either, and v1 sunsets
  15/10/2026.
- **Everything is dry-run by default**; `--apply` writes. Run without it first:
  a dry-run of a CWS write makes no API call and needs no credentials, so it is
  a free check that the package path resolved to the zip you just built.
- **The AMO side has no draft stage** — listing edits go live the moment
  `--apply` lands. The CWS side never saves at all; **Save draft** stays manual.
- `--staged` holds a CWS release after approval so GF and AF can go out
  together; `--rollout N` raises the percentage afterwards without a re-review.
- **`store-publisher.config.json` carries the package templates**
  (`dist/{slug}-chrome-v{version}.zip`) and a `versionSource` pointing at the
  built manifest, so the version in the filename cannot disagree with the bytes.
  Credentials and `assets.root` live in the tool's own gitignored config.

### 12c. The Edge listings are live

Both cleared certification on 31/08/2026:

- Gemini Folders — <https://microsoftedge.microsoft.com/addons/detail/ggippfdnnpodobohgekkjlfdgnkbccge>
- AI Folders — <https://microsoftedge.microsoft.com/addons/detail/ikjbhgikmlcghjnbhaemgfhlbeaiddan>

Everything that had been built and left gated on those URLs turned on by pasting
them in, which was the point of gating rather than branching:

1. `build.py` → `review_url_edge` (both) and `af_download_url_edge` (GF). The
   review banner and the AI Folders promo banner come back into the Edge popup,
   and the whole `__AF_STORE_URL__` cross-promotion section returns to the Edge
   promo texts, in all 43 languages. **Edge has no separate reviews page** — they
   sit at the bottom of the listing — so `review_url_edge` is the listing itself,
   unlike Chrome's and Firefox's `/reviews` paths.
2. `docs/site/app.js` → `LINKS.edge` and `LINKS.gemEdge`, which lit the button in
   all five places at once because `stores()` is the only thing that decides.
3. `README.md` badges and install links, and `docs/llms.txt` — static files that
   could not be gated, which is why they had been left out.

The logo was already the real one (`docs/site/assets/edge.svg`, Microsoft's 2019
mark). It carries six gradients whose ids are single letters — `a` to `f` — which
is precisely why `logos.js` references it through an `<img>` like Firefox's
rather than inlining it like Chrome's: as its own document, those ids cannot
reach anything else on the page. **Do not inline it.**

**`promo_swaps` is Edge-only and marketing-only.** The listing exists in 42
languages, not 43, because Partner Center does not offer Filipino — a fact about
the *listing*, while the extension still ships 43 locales on Edge exactly as
elsewhere. That is why the count is swapped through `promo_swaps` rather than
`text_swaps`: a swap that reached `_locales` would make the product understate
itself in its own UI. Bengali writes the number in Bengali digits, so it needs its
own pair — and writing it that way is how nobody noticed the source text had been
claiming 27 languages.

---

## 13. The website is pre-rendered (SEO)

`docs/site/app.js` holds the page builders; `tools/build-site.js` runs them in a
`vm` sandbox and writes **one home page and one privacy page per language** —
`/` and `/privacy.html` in English (also the `x-default`), `/<code>/` and
`/<code>/privacy.html` for the 42 others (lower-case BCP 47: `pt-br`, `zh-cn`) —
plus `sitemap.xml`. Each page carries its full text in the HTML, its own title,
description, canonical, 44 `hreflang` alternates, localized Open Graph image and
JSON-LD. It used to ship an empty `<main id="app">` filled from
`navigator.language`, so crawlers saw English at best and 42 languages had no URL.

- **After editing `app.js`, an i18n file or the generator: `npm run site` and
  commit `docs/`.** `tests/site-pages.test.js` fails on any stale page — that is
  what stops the live site from silently keeping old text.
- In the browser, `app.js` only wires behaviour (menu, reveal, trigger demo).
  Pages load `i18n-manual.js` + `app.js` only; `i18n-data.js`, `logos.js` and
  `privacy-i18n.js` (~550 KB) are generator inputs. Fonts are requested per
  script, not all eleven Noto families on every page.
- **Changing language is a navigation** (real `<a href>` links, which is also how
  crawlers find the language pages). The choice goes to `localStorage.af_lang`.
  Only the English root pages redirect, and only a visitor whose saved choice or
  browser language differs; a language URL is always honoured. Crawlers have
  neither, so they are never redirected — keep it that way.
- Asset paths are root-relative (`/site/...`) because pages live one directory
  down. The uninstall pages still use relative paths and stay at the root.
- **Visit counts: GoatCounter** (`aifolders.goatcounter.com`), added by the generator to every
  generated page with a pinned SRI hash on the versioned `count.v4.js`, and allowed in the CSP
  (`script-src`, `connect-src`, `img-src`). The privacy policy's `s1NoTrack*` says so in all
  43 languages; it used to deny any analytics, so **anything the site starts collecting must be
  added there too**. The uninstall pages are hand-written and **never** get the tag (§9: nothing
  on load); a test guards both halves. The extensions themselves still collect nothing.
- The `/privacy.html` and `/` URLs are referenced by the stores and the
  extensions: they must stay English and stay where they are.

