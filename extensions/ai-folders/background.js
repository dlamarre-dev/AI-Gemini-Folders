// background.js — Service worker: multi-site context menu, keyboard shortcut (quick-save), bookmark sync triggers.

if (typeof importScripts === 'function') {
  importScripts('lz-string.min.js', 'utils.js', 'site-config.js');
}

const SUPPORTED_URL_PATTERNS = [
  "*://gemini.google.com/*",
  "*://claude.ai/*",
  "*://chatgpt.com/*",
  "*://copilot.com/*",
  "*://*.copilot.com/*",
  "*://copilot.microsoft.com/*",
  "*://copilot.cloud.microsoft/*",
  "*://m365.cloud.microsoft/*",
  "*://chat.deepseek.com/*",
  "*://grok.com/*",
  "*://*.grok.com/*",
  "*://perplexity.ai/*",
  "*://*.perplexity.ai/*",
  "*://chat.z.ai/*",
  "*://kimi.com/*",
  "*://*.kimi.com/*",
  "*://kimi.ai/*",
  "*://*.kimi.ai/*",
  "*://chat.qwen.ai/*",
  "*://meta.ai/*",
  "*://*.meta.ai/*",
  "*://chat.mistral.ai/*",
  "*://poe.com/*",
  "*://*.poe.com/*",
  // Duck.ai is absent on purpose: it is `noSave` (no per-conversation URL),
  // and this constant feeds nothing but the save menu's documentUrlPatterns,
  // so leaving it out is exactly how the menu stops being offered there. Its
  // host permissions and content-script match stay -- injection needs them.
  "*://pi.ai/*",
  "*://*.pi.ai/*",
  "*://character.ai/*",
  "*://*.character.ai/*",
  "*://chat.baidu.com/*",
  "*://wenxin.baidu.com/*",
];

// --- PROMPT TRIGGER: dynamic content script for local LLM ---

const PROMPT_TRIGGER_SCRIPT_ID = 'prompt-trigger-local';

async function updateLocalLlmContentScript() {
  try {
    await chrome.scripting.unregisterContentScripts({ ids: [PROMPT_TRIGGER_SCRIPT_ID] });
  } catch (_) { /* not registered — fine */ }

  const { localLlmUrl } = await chrome.storage.sync.get(['localLlmUrl']);
  if (!localLlmUrl) return;

  try {
    const { protocol, hostname, port } = new URL(localLlmUrl);
    const portPart = port ? `:${port}` : '';
    const origin = `${protocol}//${hostname}${portPart}/*`;

    // Only register if the optional host permission was granted by the user
    const hasPermission = await new Promise(resolve => chrome.permissions.contains({ origins: [origin] }, resolve));
    if (!hasPermission) return;

    const scriptBase = {
      id: PROMPT_TRIGGER_SCRIPT_ID,
      matches: [origin],
      js: ['lz-string.min.js', 'prompt-trigger.js'],
      runAt: 'document_idle',
    };
    try {
      // persistAcrossSessions survives service-worker restarts in Chrome.
      // Firefox added support in v128; older versions throw — caught below.
      await chrome.scripting.registerContentScripts([{ ...scriptBase, persistAcrossSessions: true }]);
    } catch (_) {
      // Fallback for Firefox < 128: register without persistAcrossSessions.
      await chrome.scripting.registerContentScripts([scriptBase]);
    }
  } catch (err) {
    console.error('Failed to register local LLM prompt-trigger script:', err);
  }
}

// --- CONTEXT MENU ---

// Returns SUPPORTED_URL_PATTERNS plus a pattern for the user's configured local LLM URL if any.
async function getUrlPatterns() {
  const { localLlmUrl } = await chrome.storage.sync.get(['localLlmUrl']);
  if (!localLlmUrl) return SUPPORTED_URL_PATTERNS;
  try {
    const { protocol, hostname } = new URL(localLlmUrl);
    // Match patterns must NOT include a port: Firefox rejects a port-bearing
    // pattern outright, which silently drops the entire context menu (the local
    // LLM runs on e.g. :3000). The port is ignored when matching anyway, so we
    // match the host on any port. Chrome accepts this form too.
    return [...SUPPORTED_URL_PATTERNS, `${protocol}//${hostname}/*`];
  } catch (_) {
    return SUPPORTED_URL_PATTERNS;
  }
}

// Serialize rebuilds: removeAll + create runs across async callbacks, so two
// overlapping calls (onInstalled + onStartup, or several storage-change events
// from one save) would each recreate the same ids and throw "duplicate id".
// While a rebuild is in flight, extra requests are coalesced into a single
// follow-up run once the current one finishes.
let isUpdatingMenu = false;
let menuUpdateQueued = false;

async function updateContextMenu() {
  if (isUpdatingMenu) { menuUpdateQueued = true; return; }
  isUpdatingMenu = true;

  const patterns = await getUrlPatterns();
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "ai-folders-parent",
      title: chrome.i18n.getMessage("ctxMenuSave"),
      contexts: ["page"],
      documentUrlPatterns: patterns
    });

    loadData({ folders: {}, folderParents: {} }, (data) => {
      const folderNames = Object.keys(data.folders);

      if (folderNames.length === 0) {
        chrome.contextMenus.create({
          id: "no-folder",
          parentId: "ai-folders-parent",
          title: chrome.i18n.getMessage("ctxMenuNoFolder"),
          contexts: ["page"],
          enabled: false
        });
      } else {
        // Two levels: a root folder with sub-folders becomes a submenu that
        // still lets you save into the parent itself. The model is built in
        // utils.js so this file and its Gemini Folders twin cannot drift.
        buildContextMenuModel(data.folders, data.folderParents || {}, {
          rootId: "ai-folders-parent",
          saveHereTitle: chrome.i18n.getMessage("ctxMenuSave"),
        }).forEach(item => {
          chrome.contextMenus.create({ ...item, contexts: ["page"] });
        });
      }

      // Done — run one more time if requests arrived during this rebuild.
      isUpdatingMenu = false;
      if (menuUpdateQueued) { menuUpdateQueued = false; updateContextMenu(); }
    });
  });
}

// --- UNINSTALL FEEDBACK SURVEY ---
// The browser opens this page when the user removes the extension. It carries
// non-identifying context (tenure, version, browser, UI language, popup opens)
// in the URL *fragment* — never the query, so opening the page transmits nothing;
// only an explicit submit on the page sends anything. See buildUninstallUrl.
// Page: docs/uninstall-ai-folders.html. Helper: buildUninstallUrl (utils.js).
const UNINSTALL_SURVEY_URL = 'https://aifolders.xyz/uninstall-ai-folders.html';

// Which browser this copy is running in, for the uninstall survey's `b=` param.
//
// Edge's user agent carries BOTH "Edg/" and "Chrome/", so Edge has to be tested
// first — otherwise every Edge uninstall reports as Chrome, which is exactly the
// distinction this field exists to make. Matching "Edg" rather than "Edge"
// covers EdgA/ on Android and EdgiOS/ as well.
//
// Adding a value here is only half the job: the survey posts it to a Google
// Form, and a Form field that is multiple-choice silently drops an option it
// does not know (see CLAUDE.md §9 — the Form is the schema).
function detectBrowser() {
  const ua = navigator.userAgent;
  if (/Firefox/.test(ua)) return 'firefox';
  if (/Edg/.test(ua)) return 'edge';
  return 'chrome';
}

// setUninstallURL captures the value at call time and the page may be opened
// months later, so the URL is re-signed whenever the numbers it carries move.
async function refreshUninstallUrl() {
  try {
    const { installedAt, installedAtEstimated, usageStats } =
      await chrome.storage.local.get(['installedAt', 'installedAtEstimated', 'usageStats']);
    await chrome.runtime.setUninstallURL(buildUninstallUrl(UNINSTALL_SURVEY_URL, {
      installedAt,
      estimated: installedAtEstimated,
      opens: (usageStats || {}).opens,
      saves: (usageStats || {}).saves,
      version: chrome.runtime.getManifest().version,
      lang: chrome.i18n.getUILanguage(),
      browser: detectBrowser(),
    }));
  } catch (_) { /* best-effort: never break the worker over the survey */ }
}

// reason === 'install' is the only case where the date is real. Anything else
// means the extension was already installed when the survey shipped: stamp the
// update date and flag it as estimated rather than report a wrong tenure.
async function recordInstallDate(reason) {
  try {
    const { installedAt } = await chrome.storage.local.get(['installedAt']);
    if (installedAt) return;
    await chrome.storage.local.set({
      installedAt: Date.now(),
      installedAtEstimated: reason !== 'install',
    });
  } catch (_) {}
}

// --- FIRST-RUN PAGE ---
// Chrome hides a freshly installed extension behind the puzzle icon, so nothing on
// screen changes after installing. The uninstall survey (2026-08) found 23% of
// people who removed Gemini Folders had never opened the popup once — they never
// found it. This tab is that missing first step; its own step 1 is "pin it".
// Fresh installs only: never on an update or a browser restart.
function openWelcomeTab(reason) {
  if (reason !== 'install') return;
  try {
    chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
  } catch (_) { /* best-effort: a failed tab must not break the install */ }
}

// --- WHAT'S NEW PAGE ---
// Opened once on update, and only for a release that has something to explain.
// The gate is this constant: leave it alone for a minor version and no tab opens
// for anyone who already had it.
//
// It exists because 1.6.4 / 4.5.6 were finished but never published, so their tab-
// reuse gesture has never been seen by anyone — a feature nobody knows about is a
// feature nobody uses.
//
// The seen-marker is not redundant with the version check: reloading an unpacked
// extension also fires onInstalled with reason 'update', which would reopen the tab
// on every dev cycle, and a reinstall over the same version would too.
//
// The gate is a crossing, not an equality: the page opens when an update goes from
// below WHATS_NEW_VERSION to at or above it. A patch release on top of the notes
// version must still show them to someone who skipped straight to it — AMO and the
// stores serve only the latest version, so 1.9.1 -> 1.10.1 never passes through
// 1.10.0 — while someone who already had the notes version sees nothing new.
const WHATS_NEW_VERSION = '1.10.0';

// -1 / 0 / 1 on dotted numeric versions ('1.10.0' > '1.9.1'); missing parts are 0.
function compareVersions(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

async function openWhatsNewTab(reason, previousVersion) {
  if (reason !== 'update') return;
  try {
    if (!previousVersion || compareVersions(previousVersion, WHATS_NEW_VERSION) >= 0) return;
    if (compareVersions(chrome.runtime.getManifest().version, WHATS_NEW_VERSION) < 0) return;
    const { whatsNewSeenFor } = await chrome.storage.local.get(['whatsNewSeenFor']);
    if (whatsNewSeenFor === WHATS_NEW_VERSION) return;
    await chrome.storage.local.set({ whatsNewSeenFor: WHATS_NEW_VERSION });
    chrome.tabs.create({ url: chrome.runtime.getURL('whats-new.html') });
  } catch (_) { /* best-effort: a failed tab must not break the update */ }
}

// Move a pre-4.9.0 prompt library into the folder model (utils.js). Before
// the what's-new tab, whose first card talks about the folders it creates.
function migratePrompts() {
  return new Promise((resolve) => {
    try {
      migrateLegacyPrompts((err) => {
        if (err) console.warn('[Folders extension] prompt migration:', err);
        resolve();
      });
    } catch (e) {
      console.warn('[Folders extension] prompt migration:', e);
      resolve();
    }
  });
}

chrome.runtime.onInstalled.addListener(async (details) => {
  updateContextMenu();
  updateLocalLlmContentScript();
  await migratePrompts();
  await recordInstallDate(details && details.reason);
  refreshUninstallUrl();
  openWelcomeTab(details && details.reason);
  // Awaited: the worker may be shut down once this listener resolves, and this
  // one reads storage before it can open its tab.
  await openWhatsNewTab(details && details.reason, details && details.previousVersion);
});
chrome.runtime.onStartup.addListener(() => {
  updateContextMenu();
  updateLocalLlmContentScript();
  refreshUninstallUrl();
  migratePrompts();
});

// The popup closes when Chrome shows its permission dialog, so the permissions.request()
// callback may never fire there. We activate the pending URL here instead.
chrome.permissions.onAdded.addListener(async (permissions) => {
  const { pendingLocalLlmUrl, pendingLocalLlmPrev } = await chrome.storage.local.get(['pendingLocalLlmUrl', 'pendingLocalLlmPrev']);
  if (!pendingLocalLlmUrl) return;

  try {
    const origin = new URL(pendingLocalLlmUrl).origin + '/*';
    if (!permissions.origins || !permissions.origins.includes(origin)) return;

    // Revoke the previous origin's permission if it was different
    if (pendingLocalLlmPrev) {
      try { chrome.permissions.remove({ origins: [new URL(pendingLocalLlmPrev).origin + '/*'] }); } catch (_) {}
    }
    await chrome.storage.sync.set({ localLlmUrl: pendingLocalLlmUrl });
    await chrome.storage.local.remove(['pendingLocalLlmUrl', 'pendingLocalLlmPrev']);
    // updateLocalLlmContentScript will be triggered by the storage change above
  } catch (_) {}
});
chrome.storage.onChanged.addListener((changes, namespace) => {
  // folderParents belongs here: nesting a folder rewrites the submenus of
  // this menu while writing no `folders` at all, so the menu would otherwise
  // stay stale until the next conversation was saved.
  if (namespace === 'sync' && (changes.folders || changes.foldersDataCompressed
      || changes.folderParents || changes.localLlmUrl
      || Object.keys(changes).some(k => k.startsWith('fdc')))) {
    updateContextMenu();
  }
  if (namespace === 'sync' && changes.localLlmUrl) {
    updateLocalLlmContentScript();
  }
  // usageStats.opens is bumped on every popup open (src/ui.js) — keep the
  // uninstall URL's counter in step with it.
  if (namespace === 'local' && changes.usageStats) {
    refreshUninstallUrl();
  }
});

// --- PROMPT TRIGGER (#prefix + Space → bash-like autocomplete/injection) ---

// Defence in depth behind prompt-trigger.js's isTrusted gate. These handlers read
// the user's prompt library and write it into the page's MAIN world, so they must
// only ever answer our own content script running in a top-level document.
// Not a substitute for the isTrusted check: the origin is the attacker's own in
// that threat model. This only narrows who can reach the handler at all.
function isTrustedSender(sender) {
  if (!sender || sender.id !== chrome.runtime.id) return false;
  // frameId is 0 for the main frame. Reject only when we positively know it is a
  // subframe — some Firefox paths omit it, and none of these flows target iframes.
  if (sender.frameId != null && sender.frameId !== 0) return false;
  return true;
}

// The tab to inject into. sender.tab may be absent for dynamically-registered
// content scripts in Firefox (the local-LLM path), hence the active-tab fallback —
// but only when the active tab is the same origin that spoke, so a background tab
// can never drive an injection into an unrelated one.
async function resolveTriggerTabId(sender) {
  if (sender.tab?.id != null) return sender.tab.id;
  if (!sender.url) return null;
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!active?.url) return null;
  try {
    if (new URL(active.url).origin !== new URL(sender.url).origin) return null;
  } catch (_) {
    return null;
  }
  return active.id;
}

async function handlePromptTriggerLookup(message, sender) {
  const { localLlmUrl } = await chrome.storage.sync.get(['localLlmUrl']);
  // sender.tab may be absent for dynamically-registered content scripts in Firefox;
  // sender.url (the document URL) is always present and is equivalent for main-frame scripts.
  const tabUrl = sender.tab?.url ?? sender.url;
  const siteKey = getSiteByUrl(tabUrl, localLlmUrl);
  const selectors = siteKey ? SITES[siteKey]?.editorSelectors : null;
  if (!selectors) return { status: 'no_match' };

  const data = await new Promise(resolve => loadData({ prompts: {} }, resolve));
  const matches = findPromptsByPrefix(data.prompts || {}, message.prefix);
  if (matches.length === 0) return { status: 'no_match' };

  const exact = matches.find(m => m.name.toLowerCase() === message.prefix.toLowerCase());

  // Some composers (Perplexity, Baidu) convert #word into non-selectable token
  // chips; forceClear wipes those before injection. Also skip multi-match
  // suggestions (corrupts content). Driven by the SITES registry.
  const forceClear = !!SITES[siteKey]?.forceClear;
  // Composers that mangle the multi-line suggestion block (Lexical: newlines
  // collapsed, caret misplaced on the next keystroke) opt out of the inline
  // suggestions only — injection itself still goes through unchanged.
  const noSuggestions = forceClear || !!SITES[siteKey]?.noSuggestions;

  const tabId = await resolveTriggerTabId(sender);
  if (!tabId) return { status: 'no_match' };

  try {
    if (exact) {
      const r = await chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        args: [exact.text, selectors, forceClear],
        func: injectPromptIntoEditor,
      });
      // injectPromptIntoEditor returns false when the focused field isn't a
      // known editor (e.g. editing a previous message) — let the space through.
      return { status: r?.[0]?.result === true ? 'injected' : 'no_match' };
    }

    if (matches.length === 1) {
      // Single match: autocomplete by updating line 1 to #fullName while keeping
      // the suggestion structure stable (no flash). newFirstLine overrides line 1
      // inside insertSuggestionsInEditor without clearing the suggestion lines.
      if (!noSuggestions) {
        const r = await chrome.scripting.executeScript({
          target: { tabId },
          world: 'MAIN',
          args: [[matches[0].name], selectors, chrome.i18n.getMessage('appTitle'), '#' + matches[0].name],
          func: insertSuggestionsInEditor,
        });
        return { status: r?.[0]?.result === true ? 'autocompleted' : 'no_match' };
      }
      // Sites without inline suggestions — inject directly.
      const r = await chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        args: [matches[0].text, selectors, forceClear],
        func: injectPromptIntoEditor,
      });
      return { status: r?.[0]?.result === true ? 'injected' : 'no_match' };
    }

    if (noSuggestions) return { status: 'no_match' };

    const suggResults = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      args: [matches.map(m => m.name), selectors, chrome.i18n.getMessage('appTitle')],
      func: insertSuggestionsInEditor,
    });
    return { status: suggResults?.[0]?.result === true ? 'suggestions' : 'no_match' };
  } catch (err) {
    console.error('Prompt trigger lookup failed:', err);
    return { status: 'no_match' };
  }
}

async function handleSuggestUpdate(message, sender) {
  const { localLlmUrl } = await chrome.storage.sync.get(['localLlmUrl']);
  const tabUrl = sender.tab?.url ?? sender.url;
  const siteKey = getSiteByUrl(tabUrl, localLlmUrl);
  const selectors = siteKey ? SITES[siteKey]?.editorSelectors : null;
  // Sites opted out of inline suggestions must never be written to while typing:
  // rewriting the field on every keystroke is what misplaces the caret there.
  if (!selectors || SITES[siteKey]?.forceClear || SITES[siteKey]?.noSuggestions) {
    return { status: 'cleared' };
  }

  const data = await new Promise(resolve => loadData({ prompts: {} }, resolve));
  const names = message.prefix != null
    ? findPromptsByPrefix(data.prompts || {}, message.prefix).map(m => m.name)
    : [];
  const tabId = await resolveTriggerTabId(sender);
  if (!tabId) return { status: 'cleared' };
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      args: [names, selectors, chrome.i18n.getMessage('appTitle')],
      func: insertSuggestionsInEditor,
    });
  } catch (err) {
    console.error('Suggest update failed:', err);
  }
  return { status: names.length > 0 ? 'updated' : 'cleared' };
}

async function handleCycleTab(message, sender) {
  const { localLlmUrl } = await chrome.storage.sync.get(['localLlmUrl']);
  const tabUrl = sender.tab?.url ?? sender.url;
  const siteKey = getSiteByUrl(tabUrl, localLlmUrl);
  const selectors = siteKey ? SITES[siteKey]?.editorSelectors : null;
  if (!selectors) return { status: 'error' };
  // No suggestion block is ever shown on these sites, so there is nothing to cycle.
  if (SITES[siteKey]?.forceClear || SITES[siteKey]?.noSuggestions) return { status: 'error' };
  const tabId = await resolveTriggerTabId(sender);
  if (!tabId) return { status: 'error' };
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      args: [message.allNames, selectors, chrome.i18n.getMessage('appTitle'), '#' + message.name],
      func: insertSuggestionsInEditor,
    });
  } catch (err) {
    console.error('Cycle tab failed:', err);
  }
  return { status: 'cycled' };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!isTrustedSender(sender)) return false;
  if (message.action === 'promptTriggerLookup') {
    handlePromptTriggerLookup(message, sender)
      .then(sendResponse)
      .catch(() => sendResponse({ status: 'no_match' }));
    return true;
  }
  if (message.action === 'promptTriggerSuggestUpdate') {
    handleSuggestUpdate(message, sender)
      .then(sendResponse)
      .catch(() => sendResponse({ status: 'cleared' }));
    return true;
  }
  if (message.action === 'promptTriggerCycleTab') {
    handleCycleTab(message, sender)
      .then(sendResponse)
      .catch(() => sendResponse({ status: 'error' }));
    return true;
  }
  return false;
});

// Saves and returns the error instead of throwing, so a failed write shows a
// failure toast rather than "Saved!". The old `new Promise(r => saveData(d, r))`
// resolved *with* the error and dropped it; there is no window in a service
// worker either, so utils.js's modal fallback never fires here.
async function saveOrReportError(dataToSave, opts) {
  try {
    await saveDataAsync(dataToSave, opts);
    return null;
  } catch (err) {
    console.error("Save failed:", err);
    return err;
  }
}

// --- TOAST ---

const showToast = (msg, bgColor, kind) => {
  const r = parseInt(bgColor.slice(1,3), 16) || 0;
  const g = parseInt(bgColor.slice(3,5), 16) || 0;
  const b = parseInt(bgColor.slice(5,7), 16) || 0;
  const textColor = (0.299*r + 0.587*g + 0.114*b) / 255 > 0.6 ? '#000000' : '#ffffff';
  // The status glyph the message used to open with as an emoji. This function
  // runs in the site's page, so it cannot reach src/icons.js and carries its
  // own copy of the two paths; built node by node — a page that enforces
  // Trusted Types (Gemini does) rejects innerHTML. Drawn in the toast's text
  // colour: the toast itself is the coloured surface, and the mark is cut out
  // of the shape, so it shows the toast's colour through.
  const glyph = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  glyph.setAttribute('viewBox', '0 0 24 24');
  glyph.setAttribute('width', '18');
  glyph.setAttribute('height', '18');
  glyph.setAttribute('fill', textColor);
  glyph.setAttribute('aria-hidden', 'true');
  glyph.style.cssText = 'flex-shrink:0;';
  const glyphPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  glyphPath.setAttribute('d', kind === 'warning'
    ? 'M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z'
    : 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z');
  glyph.appendChild(glyphPath);
  const toast = document.createElement('div');
  toast.append(glyph, document.createTextNode(msg));
  toast.style.cssText = `position:fixed; bottom:30px; right:30px; display:flex; align-items:center; gap:8px; background:${bgColor}; color:${textColor}; padding:12px 24px; border-radius:8px; z-index:99999; font-family:sans-serif; font-size:14px; font-weight:bold; box-shadow:0 4px 12px rgba(0,0,0,0.15); transition:opacity 0.5s ease-in-out;`;
  document.body.appendChild(toast);
  setTimeout(() => { toast.style.opacity = '0'; setTimeout(() => toast.remove(), 500); }, 2500);
};

// --- CONTEXT MENU ---

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  // Not a parentMenuItemId check any more: a sub-folder's parent is the
  // `sub_<name>` container, not the root item. The id carries the target, which
  // is what survives a service-worker restart; `sub_` ids are never save targets.
  if (typeof info.menuItemId !== 'string' || !info.menuItemId.startsWith('folder_')) return;
  try {
    const { localLlmUrl } = await chrome.storage.sync.get(['localLlmUrl']);
    const siteKey = getSiteByUrl(tab.url, localLlmUrl);
    // The menu is not offered on a `noSave` site (its patterns are absent from
    // SUPPORTED_URL_PATTERNS), but a tab can navigate between the menu opening
    // and the click, so the handler checks too rather than trusting the filter.
    if (siteKey && !canSaveSite(siteKey)) return;
    const targetFolder = info.menuItemId.slice('folder_'.length);
    const defaultTitle = chrome.i18n.getMessage("defaultTitle") || "New conversation";
    const siteColor = SITES[siteKey]?.color || "#1a73e8";

    // Pass tab.title as the extractor's fallback candidate: it cleans it and
    // returns '' when it's a known-generic site name, in which case we use
    // the localized default instead of saving the site's own name as title.
    let finalTitle = tab.title || defaultTitle;
    if (siteKey && siteKey !== 'local') {
      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        args: [siteKey, tab.title || null],
        func: extractAITitleLogic
      });
      finalTitle = results?.[0]?.result || defaultTitle;
    }

    const data = await new Promise(resolve => loadData({ folders: {} }, resolve));
    let folders = data.folders || {};
    if (!hasEntry(folders, targetFolder)) folders[targetFolder] = [];

    const cleanTargetUrl = normalizeUrl(tab.url);
    const isDuplicate = folders[targetFolder].some(chat => normalizeUrl(chat.url) === cleanTargetUrl);

    if (!isDuplicate) {
      const chatEntry = { title: finalTitle, url: tab.url, timestamp: Date.now() };
      if (siteKey) chatEntry.site = siteKey;
      folders[targetFolder].push(chatEntry);
      const saveError = await saveOrReportError({ folders }, { countSave: true });
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        args: saveError
          ? [chrome.i18n.getMessage("storageFullError") || "Storage full — not saved.", "#d93025", "warning"]
          : [chrome.i18n.getMessage("toastSaved") || "Saved!", siteColor, "ok"],
        func: showToast
      });
    } else {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        args: [chrome.i18n.getMessage("toastAlreadySaved") || "Already saved!", "#d93025", "warning"],
        func: showToast
      });
    }
  } catch (error) {
    console.error("Error during context menu save:", error);
  }
});

// --- QUICK SAVE (keyboard shortcut) ---

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "quick-save") return;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const { localLlmUrl } = await chrome.storage.sync.get(['localLlmUrl']);
    const siteKey = getSiteByUrl(tab?.url, localLlmUrl);
    if (!siteKey) return;
    // Supported but unsaveable (Duck.ai: one address for every chat). Unlike an
    // unsupported tab this gets a toast rather than silence -- the shortcut did
    // fire on a site the extension works on, so saying nothing reads as a bug.
    if (!canSaveSite(siteKey)) {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        args: [chrome.i18n.getMessage("alertNoConversationUrl")
          || "This site has no per-conversation address — nothing to save.", "#d93025", "warning"],
        func: showToast,
      });
      return;
    }

    const targetFolder = chrome.i18n.getMessage("quickSaveFolder") || "⚡ Quick Saves";
    const defaultTitle = chrome.i18n.getMessage("defaultTitle") || "New conversation";
    const toastMsg = chrome.i18n.getMessage("toastSaved") || "Saved!";
    const siteColor = SITES[siteKey]?.color || "#1a73e8";

    // For local LLM: use the browser tab title directly.
    // Otherwise extract via executeScript; tab.title is only a candidate the
    // extractor cleans/filters ('' → known-generic → use the localized default).
    let finalTitle = tab?.title || defaultTitle;
    if (siteKey !== 'local') {
      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        args: [siteKey, tab?.title || null],
        func: extractAITitleLogic
      });
      finalTitle = results?.[0]?.result || defaultTitle;
    }

    const data = await new Promise(resolve => loadData({ folders: {} }, resolve));
    let folders = data.folders || {};
    if (!hasEntry(folders, targetFolder)) folders[targetFolder] = [];

    const cleanTargetUrl = normalizeUrl(tab.url);
    const isDuplicate = folders[targetFolder].some(chat => normalizeUrl(chat.url) === cleanTargetUrl);

    if (!isDuplicate) {
      const chatEntry = { title: finalTitle, url: tab.url, timestamp: Date.now() };
      if (siteKey) chatEntry.site = siteKey;
      folders[targetFolder].push(chatEntry);
      const saveError = await saveOrReportError({ folders }, { countSave: true });

      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        args: saveError
          ? [chrome.i18n.getMessage("storageFullError") || "Storage full — not saved.", "#d93025", "warning"]
          : [toastMsg, siteColor, "ok"],
        func: showToast
      });
    } else {
      const alreadySavedMsg = chrome.i18n.getMessage("toastAlreadySaved") || "Already saved!";
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        args: [alreadySavedMsg, "#d93025", "warning"],
        func: showToast
      });
    }
  } catch (error) {
    console.error("Error during Quick Save:", error);
  }
});
