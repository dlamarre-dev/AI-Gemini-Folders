# 📁 AI Folders & AI Folders for Gemini - Browser Extensions

![AI Folders Hero Image](Marketing/ai-folders/screenshots/Promo_1_en.png)

A family of lightweight, multilingual browser extensions to **organize your AI conversations into folders** and **build a personal prompt library**. Stop losing your best ideas in an endless chat history: build a structured workspace accessible from any device.

---

## 🤖 AI Folders *(New)*

**AI Folders** is the multi-platform evolution: it works across **17 AI services** — ChatGPT, Claude, Perplexity, Copilot, DeepSeek, Grok, Gemini, Mistral, Meta AI, Qwen, Z.ai, Kimi, Poe, Duck.ai, Pi, Character.AI and Baidu — plus local LLMs, all from a single extension. Save any AI conversation with a right-click or keyboard shortcut, inject saved prompts directly into any supported AI, and keep everything organized across your devices.

[![Available in the Chrome Web Store](https://img.shields.io/badge/Chrome_Web_Store-Available-blue?logo=googlechrome)](https://chromewebstore.google.com/detail/ai-folders/kjmgfajofolnfeaahchpmkpecfimcppf)
[![Available on Firefox Add-ons](https://img.shields.io/badge/Firefox_Add--ons-Available-orange?logo=firefox)](https://addons.mozilla.org/firefox/addon/ai_folders/)
[![Available on Microsoft Edge Add-ons](https://img.shields.io/badge/Edge_Add--ons-Available-0078D7?logo=microsoftedge)](https://microsoftedge.microsoft.com/addons/detail/ikjbhgikmlcghjnbhaemgfhlbeaiddan)

### Supported platforms
| Platform                       | Folders | Quick Save | Prompt Injection |
|--------------------------------|---|---|---|
| ChatGPT                        | ✅ | ✅ | ✅ |
| Claude                         | ✅ | ✅ | ✅ |
| Perplexity                     | ✅ | ✅ | ✅ *(exact-match trigger)* |
| Microsoft Copilot              | ✅ | ✅ | ✅ *(exact-match trigger)* |
| DeepSeek                       | ✅ | ✅ | ✅ |
| Grok                           | ✅ | ✅ | ✅ |
| Google Gemini                  | ✅ | ✅ | ✅ |
| Mistral (Vibe)                 | ✅ | ✅ | ✅ |
| Meta AI                        | ✅ | ✅ | ✅ *(exact-match trigger)* |
| Qwen                           | ✅ | ✅ | ✅ |
| Z.ai                           | ✅ | ✅ | ✅ |
| Kimi                           | ✅ | ✅ | ✅ *(exact-match trigger)* |
| Poe                            | ✅ | ✅ | ✅ |
| Duck.ai                        | ✅¹ | ✅¹ | ✅ |
| Pi                             | ✅ | ✅ | ✅ |
| Character.AI                   | ✅ | ✅ | ✅ |
| Baidu Chat                     | ✅ | ✅ | ✅ *(exact-match trigger)* |
| Local LLM *(configurable URL)* | ✅ | ✅ | ✅ *(Open WebUI & others)* |

*(exact-match trigger)*: these composers turn `#word` into token chips or mangle multi-line suggestions, so the `#` trigger skips inline suggestions there — type the exact prompt name and press Space to inject.

¹ **Duck.ai can be saved again since AI Folders 1.10.2.** From 09/2026 every Duck.ai chat lived at the same URL, so saving was switched off there; each conversation now has its own address again (`duck.ai/?chatID=…`), and the popup, the keyboard shortcut and the right-click menu all save it. Links saved during the gap point at the chat home and are left untouched.

---

## 📁 AI Folders for Gemini *(Original, formerly "Gemini Folders")*

**AI Folders for Gemini** is the original extension, purpose-built for **Google Gemini**. Lighter footprint, same core experience. It was called *Gemini Folders* until version 5.0.0, when it was renamed to comply with Google's trademark rules; same extension, same data.

*AI Folders and AI Folders for Gemini are independent projects, not affiliated with, endorsed or sponsored by Google. Gemini is a trademark of Google LLC; other product names are trademarks of their respective owners.*

[![Available in the Chrome Web Store](https://img.shields.io/badge/Chrome_Web_Store-Available-blue?logo=googlechrome)](https://chromewebstore.google.com/detail/gemini-folders/jffchdehoapigpmifkmleglfimjiilik)
[![Available on Firefox Add-ons](https://img.shields.io/badge/Firefox_Add--ons-Available-orange?logo=firefox)](https://addons.mozilla.org/firefox/addon/gemini_folders/)
[![Available on Microsoft Edge Add-ons](https://img.shields.io/badge/Edge_Add--ons-Available-0078D7?logo=microsoftedge)](https://microsoftedge.microsoft.com/addons/detail/ggippfdnnpodobohgekkjlfdgnkbccge)
   
---

## ✨ Features (both extensions)

### 📁 Folder Manager

* 📱 **Mobile Sync (Bookmarks Bridge):** Access your conversations on the go! Toggle mobile sync to create a smart, one-way synced folder in your browser bookmarks — Favorites, on Edge — mirroring your layout and **custom sort order** on your phone.
* ⌨️ **Panel Shortcut:** Open the extension panel instantly from any tab with `Ctrl+Shift+1` on PC / `Cmd+Shift+1` on Mac (every supported browser).
* 🪟 **Side Panel:** Dock the extension in the browser's side panel so it stays open while you switch tabs — your folders and prompts always at hand, refreshed live as you save. Open it with the sidebar button at the top of the popup, or right-click the toolbar icon → **Open side panel** (Chrome, Edge). On Firefox it opens in the sidebar. Which side it docks on is a browser setting.
* ⚡ **Quick Save (Context Menu & Shortcuts):** Save the current conversation to any folder via right-click, or use the global keyboard shortcut (`Ctrl+Shift+S` on Chrome and Edge, `Alt+Shift+Q` on Firefox) to send it instantly to a “⚡ Quick Saves” folder. Visual toast alerts confirm saves and flag duplicates.
* 🛡️ **Bulletproof Database & Smart Deduplication:** Secure fallback architecture guards against corruption. Smart URL normalization prevents false duplicates even when AI platforms change their URL parameters.
* ☑️ **Bulk Actions (Multi-Select):** Select multiple conversations at once via checkboxes to move or delete them in batches.
* 🔁 **No Tab Pile-Up:** Clicking a saved conversation switches to the tab already showing it instead of opening a duplicate, and `Ctrl+click` (`Cmd+click` on Mac) reuses the last tab the extension opened rather than adding another. Middle-click and Shift-click keep their native behavior, and no extra permission is required.
* 📑 **Tab Groups Integration:** Open an entire folder in one click — conversations open in native, color-coded browser Tab Groups (where supported).
* 😃 **Custom Folder Emojis:** Start a folder name with an emoji (e.g., “💻 Code”) and it becomes the folder icon automatically.
* ⇅ **Custom Sorting:** Sort folders and conversations — or prompt folders and prompts — by Newest, Oldest, or A-Z on the fly, with changes reflected instantly in mobile sync.
* 🖱️ **Drag & Drop:** Move conversations (or prompts) between folders intuitively.
* 🔗 **Save by dropping a link** *(AI Folders for Gemini 5.1.0 / AI Folders 1.11.0)*: in the side panel, drag a conversation from the site's sidebar onto a folder to save it there, with its title — or onto an empty part of the list to save it to **General**. This works on Gemini (sidebar and search results), Mistral, Meta AI, DeepSeek and Copilot. On every site, including those that do not let their links be dragged (ChatGPT, Claude, Grok, Perplexity…), drag the **icon at the left end of the address bar** instead: the conversation open in that tab is saved with its title.
* 🗂️ **Sub-Folders:** Drag a folder onto another to nest it, up to 4 levels deep. Sub-folders collapse, sort and search like any other folder; opening a folder as a Tab Group opens its whole subtree, and deleting it takes everything below it. Press ⤴ in a sub-folder's header to move it up one level, or drag it anywhere outside a folder to bring it back to the top level. Folder names stay unique across the whole library, so two parents cannot both hold a sub-folder called “Notes”.
* 🗜️ **Ultra-Efficient Compression:** LZString compression maximizes browser sync storage so you can save hundreds of conversations securely.
* 📊 **Storage Tracker:** A visual progress bar shows available cloud storage in real-time with detailed tooltips.
* 🎨 **Modern Material UI:** Custom Material 3 modal dialogs (with Enter / Escape / backdrop-click support), switch-style footer toggles, ultra-compact footer, collapsible Add panel, and clean hover effects.
* ♿ **Keyboard Accessible:** Folder and prompt headers are focusable and toggle with Enter/Space, with visible focus rings and WCAG AA contrast in dark mode.
* 📌 **Pin Favorites:** Pin important folders to the top for instant access.
* 🤖 **Smart Title Detection:** Automatically reads the AI interface to extract the exact conversation title in the background.
* 🔍 **Instant Search:** Real-time (debounced) search bar across all saved conversations, with a one-tap clear button.
* ☁️ **Cloud Sync:** `storage.sync` keeps your folders, conversations, prompt folders and prompt titles synchronized across all devices on your browser profile; the text of your prompts follows a per-browser switch (see Prompt Sync below). Folder/prompt open-state stays local to each device, so collapsing a folder on one machine doesn’t ripple to the others.
* 💾 **Import / Export:** Backup and restore your folders, sub-folders, pins and prompts (with their prompt folders) via JSON. Backups made before prompt folders still import: their prompts land in General, the pinned ones in Important.
* 🌍 **Multilingual & Adaptive:** Supports **43 languages** and automatically matches your system’s Dark/Light mode.
* 🤝 **Open Source & Modular:** Clean, modular architecture (separated UI, data logic, styling) for easy community contributions.

### 📝 Prompt Manager

* 📝 **Prompt Library:** Switch to Prompt Mode via the pill toggle. Save reusable prompts with a title, a folder and the full text, find them instantly with search (titles and text) and sort.
* ▶ **One-Click Injection:** Hit the play button on any saved prompt to inject it directly into the active AI tab’s input field — works across all supported platforms in AI Folders.
* ⌨️ **Prompt Trigger with Live Suggestions:** Type `#` in any AI chat field to instantly see all your saved prompts, filtered in real time as you type. The extension name appears as a label above the suggestions. Use **↓ / ↑** to cycle through suggestions, press **Space** on a unique match to autocomplete, or on an exact match to inject. Matching is case-insensitive and strips leading emojis. *(AI Folders: all supported sites including local LLMs; Gemini Folders: Gemini only.)*
* ✏️ **Inline Editing:** Click a prompt to expand and edit it directly. Changes auto-save after a short pause. Prompts and prompt folders can be renamed; deleting a folder that still holds prompts or sub-folders asks first.
* 📂 **Prompt Folders:** Organize prompts into folders and sub-folders (up to 4 levels), exactly like conversations. Pin a folder to keep it above a visual divider. *(Since Gemini Folders 4.9.0 / AI Folders 1.10.0: existing prompts were moved into **General**, and the ones that were pinned into a pinned **Important** folder — prompts themselves are no longer pinned.)*
* ☁️ **Prompt Sync:** Prompt folders and titles always sync; whether the text of your prompts syncs too is set on each browser, with the footer switch. A prompt whose text is kept on another browser shows its title with a greyed note, and typing in it gives it a text on this one. When you turn text sync on and some prompts differ between the cloud and this browser, you choose which version to keep — each side shows when it was last modified — or cancel.

---

## 🚀 Installation

### Option 1: Official Stores (Recommended)

**AI Folders:**
👉 **[Install for Google Chrome](https://chromewebstore.google.com/detail/ai-folders/kjmgfajofolnfeaahchpmkpecfimcppf)**
👉 **[Install for Mozilla Firefox](https://addons.mozilla.org/firefox/addon/ai_folders/)**
👉 **[Install for Microsoft Edge](https://microsoftedge.microsoft.com/addons/detail/ikjbhgikmlcghjnbhaemgfhlbeaiddan)**

**AI Folders for Gemini:**
👉 **[Install for Google Chrome](https://chromewebstore.google.com/detail/gemini-folders/jffchdehoapigpmifkmleglfimjiilik)**
👉 **[Install for Mozilla Firefox](https://addons.mozilla.org/firefox/addon/gemini_folders/)**
👉 **[Install for Microsoft Edge](https://microsoftedge.microsoft.com/addons/detail/ggippfdnnpodobohgekkjlfdgnkbccge)**

### Option 2: Developer Mode (Manual Installation)

This project uses a Python build pipeline to generate browser-specific versions — Chrome, Microsoft Edge and Firefox — from one shared source tree.

**Prerequisites:** [Python 3](https://www.python.org/) and [Node.js](https://nodejs.org/).

1. Clone or download this repository.
2. Run the build script:
   ```bash
   python build.py
   ```
   npm dependencies are installed automatically on first run. The test suite runs before every build.
3. **For Chrome:** Go to `chrome://extensions/`, enable **Developer mode**, click **Load unpacked** and select:
   - AI Folders → `dist/ai-folders/chrome/`
   - AI Folders for Gemini → `dist/gemini-folders/chrome/`
4. **For Microsoft Edge:** Go to `edge://extensions/`, enable **Developer mode**, click **Load unpacked** and select:
   - AI Folders → `dist/ai-folders/edge/`
   - AI Folders for Gemini → `dist/gemini-folders/edge/`
5. **For Firefox:** Go to `about:debugging` → **This Firefox** → **Load Temporary Add-on...** and select the `manifest.json` inside:
   - AI Folders → `dist/ai-folders/firefox/`
   - AI Folders for Gemini → `dist/gemini-folders/firefox/`

---

## 🛠️ Usage

### Conversation Mode
1. Open a conversation on any supported AI platform.
2. **Quick save:** `Ctrl+Shift+S` (Chrome, Edge) / `Alt+Shift+Q` (Firefox) to save to Quick Saves, or right-click → hover over the save menu.
3. **Via the extension:** Click the toolbar icon or press `Ctrl+Shift+1` (`Cmd+Shift+1` on Mac) to open the panel — or keep it docked in the side panel, where the title follows the active tab. The title is auto-detected. Expand the add panel (➕), pick a folder from the suggestions (empty = General), and hit **Save**. Or, in the side panel, drag the conversation (from the site's sidebar, or the icon at the left of the address bar) onto a folder.
4. **Mobile sync:** Click `📱` in the footer to mirror your folders in browser bookmarks.
5. **Reopen a conversation:** Click it to switch to the tab already showing it. `Ctrl+click` (`Cmd+click` on Mac) reuses the last tab instead of opening a new one; middle-click still opens a background tab.
6. **Sub-folders:** Drag a folder onto another to nest it (up to 4 levels). To save straight into a sub-folder, click it first (the folder box fills with its path, e.g. `Work/Clients/Acme`), pick it from the suggestions, or from the right-click menu. Saving never creates a folder: use the folder button, which accepts a path (`Work/Clients`) to create a sub-folder. Press ⤴ to move a sub-folder up one level, or drag it anywhere outside a folder to bring it back to the top level.
7. Drag & drop items, use checkboxes for bulk actions, open folders as Tab Groups, or pin favorites with 📌.

### Prompt Mode
1. Click the **📝** side of the pill toggle to switch to Prompt Mode.
2. **Save a prompt:** Click **➕ Add Prompt**, enter a title, choose a folder (empty = General), type the text, hit **Save**.
3. **Quick inject via trigger:** Type `#` to instantly see all your saved prompts, or keep typing to filter in real time. Use **↓ / ↑** to cycle through suggestions. Press **Space** on a unique match to autocomplete (suggestion panel stays stable), or on an exact match to inject. *(Perplexity, Meta AI, Baidu: suggestions disabled, type the exact prompt name and press Space.)*
4. **Use a prompt via panel:** Click any saved prompt to expand it, then hit **▶** to inject it into the active AI tab.
5. **New conversation:** *(AI Folders)* Use the per-service shortcut buttons in Prompt Mode (right-click the local-LLM button to set its URL). *(AI Folders for Gemini)* Click 💬 to open a new Gemini conversation.
6. Create prompt folders with the folder button next to **➕ Add Prompt**, drag prompts between them, pin folders with 📍, search and sort freely.

---

## 🔒 Privacy & Security

Both extensions are built with privacy in mind.

* **AI Folders for Gemini** only requests access to `gemini.google.com`.
* **AI Folders** requests access to the supported AI domains — and nothing else. The full host list, exactly as it stands in `manifest.json`:

| Host permission | Service |
|---|---|
| `gemini.google.com` | Google Gemini |
| `claude.ai` | Claude |
| `chatgpt.com` | ChatGPT |
| `copilot.com`, `*.copilot.com` | Microsoft Copilot (unified app) |
| `copilot.microsoft.com` | Microsoft Copilot (former consumer address) |
| `copilot.cloud.microsoft`, `m365.cloud.microsoft` | Microsoft 365 Copilot (work / school account) |
| `chat.deepseek.com` | DeepSeek |
| `grok.com`, `*.grok.com` | Grok |
| `perplexity.ai`, `*.perplexity.ai` | Perplexity |
| `chat.z.ai` | Z.ai |
| `kimi.ai`, `*.kimi.ai`, `kimi.com`, `*.kimi.com` | Kimi (international / China) |
| `chat.qwen.ai` | Qwen |
| `meta.ai`, `*.meta.ai` | Meta AI |
| `chat.mistral.ai` | Mistral (Vibe) |
| `poe.com`, `*.poe.com` | Poe |
| `duck.ai`, `*.duck.ai`, `duckduckgo.com` | Duck.ai |
| `pi.ai`, `*.pi.ai` | Pi |
| `character.ai`, `*.character.ai` | Character.AI |
| `wenxin.baidu.com`, `chat.baidu.com` | Baidu |

  Four of those rows are one service on several hosts rather than extra reach.
  **Copilot:** Microsoft merged its consumer and commercial apps, so a new conversation
  now opens at `copilot.com` whichever account you sign in with, while the two older
  addresses keep serving and the commercial one is being redirected from
  `m365.cloud.microsoft` to `copilot.cloud.microsoft`. All four are the same product and
  the same code path; without them the extension does nothing at all on the address a
  given user happens to land on. **Baidu:** the chat moved to `wenxin.baidu.com`, and
  `chat.baidu.com` now redirects there — a redirect a manifest match pattern cannot
  follow, so both are declared.
* **API permissions — the same six in both extensions:** `activeTab`, `storage`,
  `scripting`, `contextMenus`, `tabGroups`, `bookmarks`. There is deliberately **no
  `tabs` permission**, which is what would add the "read your browsing history" warning:
  tab reuse works off the host permissions above, so a tab the extension cannot read is
  by construction never touched.
* **Optional host permission (local LLM):** AI Folders declares a broad `optional_host_permissions` (`http://*/*`, `https://*/*`) because the local-LLM URL is user-defined and can't be known ahead of time. **Nothing is granted by default.** When you set a local LLM URL, the extension requests access to *only that single origin* via the browser's permission prompt, and revokes the previous origin if you change it. The broad declaration is the manifest pattern required to request a dynamic origin at runtime — it is not standing access to all sites.
* The `bookmarks` permission is used strictly to manage the mobile sync folder when you enable that feature (that tree is called *Favorites* on Microsoft Edge).
* Tab content is read **only** when you explicitly save a conversation, solely to extract its title.
* **What is stored, and where:** your folder structure, the titles and links of saved conversations, your prompt folders and prompt titles are kept in your browser’s own sync (Chrome Sync on Chrome, Firefox Sync on Firefox) and synced across your signed-in devices. The text of your prompts joins them only on the browsers where you switch prompt sync on; elsewhere it stays in that browser’s local storage. The extensions **never** store the *content* of a conversation — only its title and link. With mobile sync enabled, that structure is also mirrored into your browser bookmarks (the only data written outside the extension’s own storage). **No third-party servers, no analytics, no tracking.**
**Verifiable guarantees:**
* **Manifest V3 (platform-enforced):** Both extensions use MV3. The browser itself enforces that no remote code can be loaded and no dynamic script execution can occur in extension pages — regardless of any future update. You can verify this by checking `"manifest_version": 3` in the `manifest.json` of any installed extension.
* **Mozilla AMO:** The Firefox versions are published through Mozilla's official add-on review process. Listed on [addons.mozilla.org](https://addons.mozilla.org).
* **CodeQL scanning:** Every pull request is automatically scanned by GitHub CodeQL before it can merge.
* **Auditable build:** Clone the repository, run `python build.py`, and compare the resulting files against your installed extension. No minification of business logic, no build-time substitutions.

* Full policy: **[aifolders.xyz/privacy.html](https://aifolders.xyz/privacy.html)**

---

## ⚠️ Known Limitations

These follow from the extension reading each AI platform’s live page (no servers involved):

* **Prompt trigger while editing a *previous* message:** Typing `#name` inside the box used to edit an earlier message injects in place on **DeepSeek, Grok, Perplexity and local LLMs**, but is a deliberate **no-op on ChatGPT, Gemini and Claude** (their composer selectors are specific, so an edit box isn’t recognized as the main input). It never affects the main composer. The trigger is designed for the main chat box. *(Copilot doesn’t allow editing a sent message, so it isn’t affected.)*
* **Prompts on a device not yet updated:** prompt folders change how prompts are stored. A device still on Gemini Folders 4.8.x / AI Folders 1.9.x shows no prompts until the browser updates the extension (usually within a few hours); nothing is lost meanwhile.
* **Unique names:** prompt titles are unique across the whole library (the `#` trigger finds a prompt by its title), and so are folder names.
* **Platform DOM changes:** Title detection, prompt injection and the `#` trigger depend on each site’s page structure. If a platform ships a redesign they can degrade. As a safety net the extension targets the main chat box **heuristically** (the lowest sizeable text field) when its specific selectors stop matching, and logs a `console.warn` (`[Folders extension] …`) when it has to. If you notice a site misbehaving, please open an issue — the fix is usually a one-line selector update in `site-config.js`.

---

## 🧪 Development & Contributing

The two extensions share one codebase in `src/`, with a thin per-extension overlay in `extensions/<ai-folders|gemini-folders>/` (manifest, popup, background, `site-config.js`, `_locales/`). `python build.py` merges them into `dist/<name>/{chrome,edge,firefox}`.

```bash
npx jest            # run the test suite (~1,800 tests, jsdom)
python build.py     # run tests, then build both extensions for Chrome, Edge and Firefox
```

Site logos are pre-rasterized PNGs (`extensions/ai-folders/icons/`), generated by `node tools/generate-site-icons.js` (needs Chrome) from the vector sources in `assets/site-logos/` — which are also the marks used by the website.

`main` is protected: changes go through a pull request that must pass five CI checks — `test`, `build` (packages both extensions for all three browsers and runs `tools/validate_build.py`), and CodeQL's `Analyze (javascript-typescript)`, `Analyze (actions)` and `Analyze (python)`. Please branch, open a PR, and let the checks run rather than pushing to `main` directly.

> Adding a new UI string means adding the key to all 43 `_locales/*/messages.json` files of **both** extensions — reuse an existing key when you can.

---

## 💻 Built With

* HTML5 / CSS3
* Vanilla JavaScript (Modular Architecture: UI, Logic, Bulk Actions, Site Config)
* WebExtensions API (Manifest V3)
* Service Workers / Event Pages (Background Scripts)
* LZ-String (Data Compression)
* Jest (Unit Tests) · GitHub Actions + CodeQL (CI)
* Python (Cross-browser Build Automation)
