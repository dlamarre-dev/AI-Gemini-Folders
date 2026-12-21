# 🔒 Security Policy

Two extensions live in this repository — **AI Folders** and **AI Folders for Gemini**
(called Gemini Folders before 5.0.0) —
and they are versioned separately.

## Supported versions

Security fixes go to the **latest release in this repository** and to whatever is
**currently published on the stores**. Anything older is not patched: browsers
update extensions automatically, so an older version is one a user has taken
deliberate steps to keep.

The three stores are not always on the same version, because each reviews
independently and a release reaches them at its own pace.

A snapshot, accurate on **12/12/2026** — the rule above is what holds, and the
numbers move:

| | AI Folders | AI Folders for Gemini | |
|---|---|---|---|
| Latest release here | 1.10.3 | 5.0.0 | ✅ supported |
| Chrome Web Store | 1.10.0 | 4.9.0 | ✅ supported |
| Firefox Add-ons (AMO) | 1.10.1 | 4.9.1 | ✅ supported |
| Microsoft Edge Add-ons | 1.10.0 | 4.9.0 | ✅ supported |
| Anything earlier | | | ❌ not supported |

1.10.1 / 4.9.1 is a Firefox-only build of 1.10.0 / 4.9.0 (it drops a
Chromium-only call AMO's linter flagged); Chrome and Edge serve 1.10.0 / 4.9.0,
which is the same code. All three stores have published, so 1.9.1 / 4.8.1 is no
longer supported. AI Folders 1.10.2 (Duck.ai conversations can be saved again)
and 1.10.3 (locale fixes), and AI Folders for Gemini 5.0.0 (the rename from
Gemini Folders, see CLAUDE.md §1), are on their way through store review; until each store publishes, the version it
serves stays supported too.

## Reporting a vulnerability

**Report it privately:**
<https://github.com/dlamarre-dev/AI-Gemini-Folders/security/advisories/new>

That form is GitHub's private vulnerability reporting. The report is visible only
to you and to the maintainer until an advisory is published, so the details do not
reach anyone who could use them before there is a fix. Use it for anything that
could be exploited against users.

Please include the extension and version, the browser and its version, and the
steps to reproduce. A proof of concept helps more than a description of one.

For everything that is **not** a vulnerability — a bug, a broken selector on a
site, a feature — use the
[issues](https://github.com/dlamarre-dev/AI-Gemini-Folders/issues) as usual. If you
are unsure which of the two something is, the private form is the safe choice: a
report can always be moved into the open, and an open one cannot be taken back.

Expect a first reply within a few days. This is a solo project, not a company
with an on-call rotation.

## What is in scope

Anything that lets a page, another extension, or a network attacker do something
the user did not ask for. Concretely, the parts worth looking at:

- **Prompt injection into the page** (`src/prompt-trigger.js`, `background.js`).
  The trigger runs as a content script in the same DOM as the site, so every
  listener gates on `event.isTrusted`. Without that, script on a supported site
  could forge the trigger and read back the whole prompt library with no user
  interaction. If you can drive an injection from the page, that is the bug to
  report.
- **Stored data reaching a page it should not** — folder names, conversation URLs,
  or prompt bodies leaking into a site's DOM or to a third party.
- **Import** (`src/utils.js`, `src/import.js`). Backup files are attacker-supplied
  by nature: URLs are validated, but a way through that check, or a crafted file
  that corrupts or overwrites unrelated data, is in scope.
- **Rendered content.** Titles and prompt text render through `textContent` and
  links through an `isSafeUrl` gate. Anything that produces script execution or a
  `javascript:` / `data:` link is a bug.
- **Permissions.** The manifests request specific hosts, and the local-LLM origin
  is requested at runtime and scoped to the address the user typed. An escalation
  beyond that is in scope.

## What is not

- Reports that a browser shows a permission warning. The host list is the feature:
  the extension cannot read a conversation title on a site it has no access to.
- Anything requiring physical access to an unlocked machine, or a browser profile
  the attacker already controls.
- Findings from an automated scan with no working path to exploitation.
- The websites the extensions run on. Report those to the site.
- Missing hardening headers on <https://aifolders.xyz>. It is a static GitHub Pages
  site that stores nothing and has no backend.

## What these extensions do with your data

The short version, because it bounds what a vulnerability could reach:

- Everything is stored in your browser's own extension storage and synced by the
  browser if you have sync on. **There is no server and no account.**
- Bookmarks permission is used only if you turn on mobile sync, and only to mirror
  your folders.
- The uninstall survey opens a page with a handful of non-identifying values in the
  **URL fragment**, which browsers never send to a server. Nothing is transmitted
  unless you press Send.
- Built on Manifest V3: the browser itself enforces that no remote code can be
  loaded. That is a platform guarantee, not a promise from us.

Full detail: <https://aifolders.xyz/privacy.html>

## Verifying a build

Every release is built from this repository by `python build.py`, and the packages
attached to each [release](https://github.com/dlamarre-dev/AI-Gemini-Folders/releases)
are the same archives submitted to the stores. Clone the tag, build, and compare —
no trust required.
