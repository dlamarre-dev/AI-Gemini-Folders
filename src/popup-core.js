// popup-core.js — Shared popup wiring common to both extensions:
// mode toggle (Folder/Prompt), add-conversation panel, new folder, folder sort
// menu, mobile (bookmarks) sync, GitHub link, export, import, search, and the
// initial folder render.
//
// Site-specific behaviour stays in each extension's popup.js: the
// new-conversation buttons, the "save current conversation" button, and the
// active-tab title pre-fill all depend on per-extension site detection.
//
// Loaded as a classic script before popup.js; popup.js calls
// initPopupCommon({ exportFilename }) from its DOMContentLoaded handler.

// Applies the document language, RTL direction, and all the i18n text/title/
// placeholder assignments that are identical in both extensions' popups.
// Extension-specific labels (GF's new-conversation button, etc.)
// stay in each popup.js. Call once at the start of DOMContentLoaded.
function applyCommonI18n() {
  // Reflect the UI language on the root element for a11y / hyphenation.
  document.documentElement.lang = chrome.i18n.getUILanguage();

  // RTL support — set dir="rtl" on body (not html) to avoid scroll-origin issues.
  const uiLang = chrome.i18n.getUILanguage();
  if (['ar', 'he', 'ur', 'fa'].some(l => uiLang.startsWith(l))) {
    document.body.setAttribute('dir', 'rtl');
  }

  document.getElementById('appTitle').textContent = chrome.i18n.getMessage("appTitle");
  document.getElementById('searchInput').placeholder = chrome.i18n.getMessage("searchPlaceholder");
  document.getElementById('folderName').placeholder = chrome.i18n.getMessage("folderPlaceholder");
  document.getElementById('chatTitle').placeholder = chrome.i18n.getMessage("chatPlaceholder");
  document.getElementById('saveBtn').textContent = chrome.i18n.getMessage("saveBtn");
  setIconLabel(document.getElementById('status'), 'checkCircle', chrome.i18n.getMessage("statusSaved"));
  // Two lines: the headline, plus a hint that search only covers what was already
  // saved. Users kept searching here for conversations from the site's own sidebar
  // and concluded the extension was broken (uninstall survey, 2026-08).
  const noResultsEl = document.getElementById('noResults');
  const noResultsHint = Object.assign(document.createElement('div'), {
    className: 'nr-hint',
    textContent: chrome.i18n.getMessage("noResultsHint")
      || "Search only covers conversations you already saved — save one with + first.",
  });
  noResultsEl.replaceChildren(
    document.createTextNode(chrome.i18n.getMessage("noResults")),
    noResultsHint,
  );
  setIconLabel(document.getElementById('exportBtn'), 'download', chrome.i18n.getMessage("exportBtn"));
  setIconLabel(document.getElementById('importBtn'), 'upload', chrome.i18n.getMessage("importBtn"));
  setIconLabel(document.getElementById('toggleAddPanelBtn'), 'add', chrome.i18n.getMessage("btnToggleAdd"));
  // Icon-only controls declared in popup.html (data-ic="…").
  hydrateIcons(document);
  document.getElementById('sortNewest').textContent = chrome.i18n.getMessage("sortNewest");
  document.getElementById('sortOldest').textContent = chrome.i18n.getMessage("sortOldest");
  document.getElementById('sortAlpha').textContent = chrome.i18n.getMessage("sortAlpha");
  document.getElementById('promptSearchInput').placeholder = chrome.i18n.getMessage("promptSearchPlaceholder") || "Search a prompt...";
  document.getElementById('promptSortNewest').textContent = chrome.i18n.getMessage("sortNewest");
  document.getElementById('promptSortOldest').textContent = chrome.i18n.getMessage("sortOldest");
  document.getElementById('promptSortAlpha').textContent = chrome.i18n.getMessage("sortAlpha");
  document.getElementById('modeFolderBtn').title = chrome.i18n.getMessage("folderModeTitle") || "Conversation Mode";
  document.getElementById('modePromptBtn').title = chrome.i18n.getMessage("promptModeTitle") || "Prompt Mode";
  setIconLabel(document.getElementById('toggleAddPromptPanelBtn'), 'add', chrome.i18n.getMessage("promptAddBtn") || "Add Prompt");
  document.getElementById('savePromptBtn').textContent = chrome.i18n.getMessage("saveBtn") || "Save";
  document.getElementById('promptTitle').placeholder = chrome.i18n.getMessage("promptTitlePlaceholder") || "Prompt Title";
  document.getElementById('promptText').placeholder = chrome.i18n.getMessage("promptTextPlaceholder") || "Write your prompt here...";
  document.getElementById('newFolderBtn').title = chrome.i18n.getMessage("btnNewFolder");
  const promptFolderInput = document.getElementById('promptFolder');
  if (promptFolderInput) {
    promptFolderInput.placeholder = chrome.i18n.getMessage("folderPlaceholder")
      || "Choose a folder…";
  }
  const newPromptFolderBtn = document.getElementById('newPromptFolderBtn');
  if (newPromptFolderBtn) newPromptFolderBtn.title = chrome.i18n.getMessage("btnNewFolder");
  // Was set by Gemini Folders' popup.js only, so AI Folders showed no tooltip.
  const syncPromptsLabel = document.getElementById('syncPromptsLabel');
  if (syncPromptsLabel) {
    syncPromptsLabel.title = chrome.i18n.getMessage("syncPromptsTooltip")
      || "Also sync the text of your prompts. Folders and titles are always synced.";
  }
  const sortTip = chrome.i18n.getMessage("sortTooltip") || "Sort";
  document.getElementById('sortToggleBtn').title = sortTip;
  document.getElementById('promptSortToggleBtn').title = sortTip;
}
window.applyCommonI18n = applyCommonI18n;

// Adds a uniform clear (✕) button to a search input. Wraps the input in a
// .search-wrap span and appends a .search-clear button that shows only when the
// field holds text. Replaces the Chromium-only ::-webkit-search-cancel-button so
// the control behaves identically on Firefox. Safe to call once per input.
function setupClearableSearch(input) {
  if (!input || input.parentElement.classList.contains('search-wrap')) return;
  const wrap = document.createElement('span');
  wrap.className = 'search-wrap';
  input.parentNode.insertBefore(wrap, input);
  wrap.appendChild(input);

  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'search-clear';
  clearBtn.tabIndex = -1;            // mouse convenience only, like the native control
  clearBtn.setAttribute('aria-hidden', 'true');
  wrap.appendChild(clearBtn);

  const sync = () => wrap.classList.toggle('has-text', input.value !== '');
  input.addEventListener('input', sync);
  clearBtn.addEventListener('click', () => {
    input.value = '';
    // Notify the existing (debounced) search listeners so the list re-renders.
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
  });
  sync();
}
window.setupClearableSearch = setupClearableSearch;

// Wires the "Save current conversation" button and the drop of a link onto the
// list. The per-extension differences are injected via opts:
//   opts.getSiteKey(tab)       -> a site key string, or null when unsupported
//                                 (called with { url } for a dropped link)
//   opts.unsupportedMessageKey -> i18n key for the "wrong site" alert
//   opts.canSave(siteKey)      -> optional: false for a `noSave` site
//   opts.noSaveMessageKey      -> its message
//   opts.isConversationLink(url, siteKey) -> optional: false for a dropped link
//                                 that is the site's home, not a conversation
//   opts.titlePrefill          -> the createTitlePrefill runner of this popup
//   opts.tagSite               -> when true, stamps the entry with `site: siteKey`
//                                 (AF tags per-service; GF stores no tag)
function initSaveConversation(opts) {
  const saveBtn = document.getElementById('saveBtn');
  const folderNameInput = document.getElementById('folderName');
  const chatTitleInput = document.getElementById('chatTitle');
  const searchInput = document.getElementById('searchInput');
  const statusDiv = document.getElementById('status');
  const toggleAddPanelBtn = document.getElementById('toggleAddPanelBtn');
  const addConversationPanel = document.getElementById('addConversationPanel');
  const prefill = opts.titlePrefill;

  if (window.attachFolderPicker) {
    window.attachFolderPicker(folderNameInput, () => new Promise((resolve) => {
      loadData({ folders: {}, folderParents: {} }, (data) => {
        const parents = data.folderParents || {};
        resolve(Object.keys(data.folders).map(n => folderDisplayPath(data.folders, parents, n))
          .sort(compareNames));
      });
    }));
  }

  // Opening the form is the moment its title is read, so it is recomputed
  // then: in the side panel the last prefill may date from before Gemini drew
  // the conversation the user is now looking at. initPopupCommon's toggle
  // listener runs first, so the panel's new state is already applied here.
  if (prefill && toggleAddPanelBtn) {
    toggleAddPanelBtn.addEventListener('click', () => {
      if (addConversationPanel.style.display !== 'none') prefill(false);
    });
  }

  const flashStatus = (messageKey, fallback, ms = 4000) => {
    setIconLabel(statusDiv, 'warning', chrome.i18n.getMessage(messageKey) || fallback);
    statusDiv.style.color = 'red';
    statusDiv.style.display = "block";
    setTimeout(() => { statusDiv.style.display = "none"; statusDiv.style.color = ''; setIconLabel(statusDiv, 'checkCircle', chrome.i18n.getMessage("statusSaved")); }, ms);
  };

  // The site checks shared by the button and a drop. Resolves to the site key,
  // or to null once the user has been told why not.
  const checkSite = async (url) => {
    const siteKey = opts.getSiteKey({ url });
    if (!siteKey) {
      await window.showCustomModal({
        title: chrome.i18n.getMessage(opts.unsupportedMessageKey) || "Please use this extension on a supported AI site.",
        type: 'alert'
      });
      return null;
    }
    // A supported site can still be unsaveable (`noSave`, as Duck.ai was in
    // 09-12/2026): one address for every chat, so there is no conversation to
    // point at. It needs its own message -- telling someone on a site the extension does support to "use
    // a supported AI site" is how a non-bug becomes a bug report. Optional, so
    // Gemini Folders (one site, real per-chat URLs) passes neither.
    if (opts.canSave && !opts.canSave(siteKey)) {
      await window.showCustomModal({
        title: chrome.i18n.getMessage(opts.noSaveMessageKey)
          || "This site no longer gives each conversation its own address, so there is nothing to save.",
        type: 'alert',
        icon: 'warning'
      });
      return null;
    }
    return siteKey;
  };

  // The one write path for a conversation, from the Save button or from a drop.
  // `typedFolder` names an EXISTING folder -- by name, or by path
  // ("Clients/Acme") as the picker offers it; empty means the default folder,
  // created if missing, so a first save never stops at "pick a folder" on a
  // fresh install. A drop names its folder by its exact key instead
  // (`exactFolder`), which no path parsing may reinterpret. Calls done(true)
  // once written, done(false) otherwise.
  const saveConversationEntry = ({ typedFolder, exactFolder, url, title, siteKey }, done) => {
    loadData({ folders: {}, folderParents: {} }, (data) => {
      const folders = data.folders;
      const folderParents = data.folderParents || {};
      const target = exactFolder && hasEntry(folders, exactFolder)
        ? { name: exactFolder }
        : resolveExistingFolder(folders, folderParents, typedFolder || '');
      if (target.notFound) {
        flashStatus("errorFolderNotFound", 'No folder by that name. Pick one from the list, or create it with the folder button.');
        return done(false);
      }
      const folderName = target.empty ? chrome.i18n.getMessage("defaultFolder") : target.name;
      if (!hasEntry(folders, folderName)) folders[folderName] = [];

      const cleanTargetUrl = normalizeUrl(url);
      if (folders[folderName].some(chat => normalizeUrl(chat.url) === cleanTargetUrl)) {
        // Writing unchanged data back counted as a content save: it bumped
        // usageStats.saves — the 's' the uninstall survey reports and the
        // anti-churn baselines read — and rebuilt the whole bookmark tree for
        // nothing. The background quick-save handlers already skip the write here.
        flashStatus("toastAlreadySaved", 'Already saved!', 2000);
        return done(false);
      }

      const chatEntry = { title: title || chrome.i18n.getMessage("defaultTitle"), url, timestamp: Date.now() };
      if (opts.tagSite) chatEntry.site = siteKey;
      folders[folderName].push(chatEntry);

      saveData({ folders }, (err) => {
        if (err) {
          flashStatus("storageFullError", 'Storage full — not saved.');
          return done(false);
        }
        setIconLabel(statusDiv, 'checkCircle', chrome.i18n.getMessage("statusSaved"));
        statusDiv.style.display = "block";
        setTimeout(() => { statusDiv.style.display = "none"; }, 2000);
        // Expand the parent too, or a conversation saved into a sub-folder
        // lands inside a collapsed folder and looks lost.
        if (window.displayFolders) window.displayFolders(folderOpenPath(folders, folderParents, folderName));
        done(true);
      }, { countSave: true });
    });
  };

  let isSaving = false;
  saveBtn.addEventListener('click', async () => {
    if (isSaving) return;
    isSaving = true;

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const siteKey = await checkSite(tab?.url);
    if (!siteKey) { isSaving = false; return; }

    // The URL is read now; the title was read earlier. If the tab has moved to
    // another conversation since (a single-page site changes its address
    // before it redraws), read the title again for this URL before writing,
    // or one conversation's address is saved under another's name.
    if (prefill && prefill.refreshIfStale) await prefill.refreshIfStale(tab.url);

    saveConversationEntry({
      typedFolder: folderNameInput.value.trim(),
      url: tab.url,
      title: chatTitleInput.value.trim(),
      siteKey,
    }, (saved) => {
      isSaving = false;
      if (!saved) return;
      folderNameInput.value = "";
      addConversationPanel.style.display = 'none';
      setIconLabel(toggleAddPanelBtn, 'add', chrome.i18n.getMessage("btnToggleAdd"));
      searchInput.value = "";
    });
  });

  // A conversation link dragged from the page (side panel: the site's sidebar
  // or its search results) and dropped on a folder, or anywhere else in the
  // list for the default folder. folders.js stays site-agnostic and hands the
  // link over here, where the same checks and the same write as Save apply.
  window.saveDroppedLink = async (link, folderName) => {
    if (!link || !link.url) return;
    const siteKey = await checkSite(link.url);
    if (!siteKey) return;
    // A link to the site's home or new-chat page (the logo, "New chat") has no
    // conversation behind it. Ignored: no existing message describes it, and
    // "use a supported site" would be wrong on the very site being used.
    if (opts.isConversationLink && !opts.isConversationLink(link.url, siteKey)) return;
    // The address bar's site icon is the one drag every site allows (ChatGPT
    // and Claude switch it off on their own links), and it carries no title.
    // When the link is the active tab, read the title the way Save does.
    let title = link.title;
    if (prefill && prefill.titleFor) {
      const own = await prefill.titleFor(link.url);
      const generic = chrome.i18n.getMessage('defaultTitle');
      if (own && (own !== generic || !title)) title = own;
    }
    saveConversationEntry({ exactFolder: folderName || null, url: link.url, title, siteKey }, () => {});
  };
}
window.initSaveConversation = initSaveConversation;

// popup.css caps body at 576px: Chrome's 600px popup maximum minus body's
// 24px of vertical padding. But Chrome also caps the popup at the room left
// between the toolbar and the bottom of the screen. On a shorter monitor that
// is less than 600px (measured: 503), so the 600px document overflowed the
// window. Chrome then widened the popup by a scrollbar (430px instead of 424),
// which showed as a second scrollbar next to body's own, and html's
// overflow-y: hidden left the bottom of the list unreachable.
// Shrink body to the window it actually got instead. Done in JS rather than
// with calc(100vh - 24px): in a popup, vh is the window's current size, which
// starts tiny while Chrome is still sizing it to the content, so a vh-based
// cap could keep the popup collapsed. Windows under POPUP_MIN_CAPPED_HEIGHT,
// which no real screen caps a popup to, are ignored for the same reason.
//
// Never lift the cap just to measure. A first version restored popup.css's cap
// on every resize: the document went back to 600px, overflowed, Chrome widened
// the window for a scrollbar, which fired resize, which capped again, Chrome
// narrowed it, resize... The popup shook for seconds and settled on the wide
// width. So the cap only moves one way per cause: DOWN when the document
// overflows the window, UP only when the window grew without any overflow. A
// resize that changes nothing but the width touches neither, which is what
// ends the loop.
//
// "Overflows" means by more than a pixel. At a fractional display scale
// (measured at 150%) a popup sized to its content can be 308.67px of document
// in a 308px window: scrollHeight rounds up to 309, innerHeight is 308, and
// that one rounding pixel used to read as "Chrome capped this window". It
// happened whenever a search shortened the list: the cap dropped to the
// search-result height (284px), and since a capped body scrolls inside itself
// the document never grew again — clearing the search left a 308px popup
// until it was closed and reopened. A window Chrome really capped is short by
// tens of pixels (503 for 600), never by one.
const POPUP_BODY_MAX_HEIGHT = 576; // popup.css
const POPUP_MIN_CAPPED_HEIGHT = 300;
const POPUP_ROUNDING_SLACK = 1;
function fitPopupToWindow() {
  // A side panel is as tall as the browser window and scrolls the document
  // (html.panel in popup.css): there is no popup cap to fit.
  if (inPanel()) return;
  const body = document.body;
  if (!body) return;
  const height = window.innerHeight;
  if (height < POPUP_MIN_CAPPED_HEIGHT) return;
  const style = getComputedStyle(body);
  const padding = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
  const fits = Math.floor(height - padding);
  const current = parseFloat(body.style.maxHeight) || POPUP_BODY_MAX_HEIGHT;

  if (document.documentElement.scrollHeight > height + POPUP_ROUNDING_SLACK) {
    if (fits < current) body.style.maxHeight = fits + 'px';
  } else if (body.style.maxHeight && fits > current) {
    body.style.maxHeight = fits >= POPUP_BODY_MAX_HEIGHT ? '' : fits + 'px';
  }
}

// isPanelMode lives in ui.js; tests may load this file without it.
const inPanel = () => !!(window.isPanelMode && window.isPanelMode());

// ---- Side panel (#106) ----
// A popup lives for seconds; a side panel for hours, while quick-saves, the
// context menu, other windows and other devices write to the same library. So
// the panel re-renders when the library changes in storage — but never under
// the user's hands: not while a modal is open, a field in a list has focus, a
// bulk selection is in progress, or a prompt edit is still being written. The
// change is then kept and applied at the next click or focus change.
const LIBRARY_KEYS = new Set([
  'folders', 'foldersDataCompressed', 'folderParents', 'pinnedFolders', 'sortPref',
  'promptSortPref', 'syncPromptBodies', 'promptBodiesCompressed',
]);
// openFolders / openPrompts / openPromptFolders are deliberately absent: the
// panel writes them itself on every chevron click, and re-rendering on them
// would be a loop. Chunk keys: fdc (folders), ptc (prompt tree), pbc (prompt
// bodies), and the legacy pdc a browser still on the old version may write.
function touchesLibrary(changes) {
  return Object.keys(changes || {}).some(k => LIBRARY_KEYS.has(k) || /^(fdc|pdc|ptc|pbc)(\d+|N)$/.test(k));
}

function panelIsBusy() {
  const modal = document.getElementById('customModal');
  if (modal && modal.style.display && modal.style.display !== 'none') return true;
  const el = document.activeElement;
  if (el && el.closest && el.closest('#folderList, #promptList')
      && (el.matches('input, textarea, select') || el.isContentEditable)) return true;
  if (window.selectedChats && window.selectedChats.length > 0) return true;
  if (window.hasPendingPromptEdit && window.hasPendingPromptEdit()) return true;
  return false;
}

function createLibraryRefresher({ render, isBusy = panelIsBusy, delay = 250 }) {
  let timer = null;
  let pending = false;
  const run = () => {
    timer = null;
    if (isBusy()) { pending = true; return; }
    pending = false;
    render();
  };
  const schedule = () => { clearTimeout(timer); timer = setTimeout(run, delay); };
  return {
    onChanged(changes) { if (touchesLibrary(changes)) schedule(); },
    // Called on interaction: applies a change that arrived while busy.
    retry() { if (pending && !timer) schedule(); },
  };
}

// A panel outlives the tab it was opened on. Calls onChange (debounced) when
// the active tab of the panel's window changes or navigates, so the title
// prefill follows the conversation actually on screen. No-op in a popup, which
// closes long before any of this can happen. tab.url / tab.title only reach us
// for hosts we have permission on — exactly the tabs a title can be read from.
function watchActiveTab(onChange) {
  if (!inPanel() || !chrome.tabs || !chrome.tabs.onActivated) return;
  let windowId = null;
  if (chrome.windows && chrome.windows.getCurrent) {
    Promise.resolve(chrome.windows.getCurrent()).then(w => { windowId = w ? w.id : null; }).catch(() => {});
  }
  let timer = null;
  const fire = () => { clearTimeout(timer); timer = setTimeout(onChange, 300); };
  chrome.tabs.onActivated.addListener((info) => {
    if (windowId == null || info.windowId === windowId) fire();
  });
  if (chrome.tabs.onUpdated) {
    chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
      if (!tab || !tab.active || (windowId != null && tab.windowId !== windowId)) return;
      if (change.url || change.title || change.status === 'complete') fire();
    });
  }
}

// Title prefill that a tab change may redo, but never over what the user typed
// for the current tab: typing marks the field, a tab change clears the mark.
// `compute` resolves to a title, or to { title, url } naming the address the
// title was read for; the runner remembers that address so refreshIfStale(url)
// can tell, at Save time, whether the field still describes the tab.
function createTitlePrefill(input, compute) {
  let userTyped = false;
  let readFor = null;
  input.addEventListener('input', () => { userTyped = true; });
  const run = async (fromTabChange) => {
    if (fromTabChange) userTyped = false;
    if (userTyped) return;
    let value;
    try { value = await compute(); } catch (e) { value = undefined; }
    if (userTyped || value === undefined) return;
    if (value && typeof value === 'object') {
      readFor = value.url || null;
      value = value.title;
    } else {
      readFor = null;
    }
    input.value = value || '';
  };
  // Waits for a fresh read when the field was filled for another address. A
  // title the user typed is theirs and is never replaced.
  run.refreshIfStale = async (url) => {
    if (userTyped || !url) return;
    if (readFor && normalizeUrl(readFor) === normalizeUrl(url)) return;
    await run(false);
  };
  // The title of the active tab if it shows `url`, else null. Leaves the field
  // alone: a dropped link is not what the user is typing a title for.
  run.titleFor = async (url) => {
    let value;
    try { value = await compute(); } catch (e) { return null; }
    if (!value || typeof value !== 'object' || !value.url || !url) return null;
    return normalizeUrl(value.url) === normalizeUrl(url) ? (value.title || null) : null;
  };
  return run;
}

// The "open in side panel" button: Chrome/Edge 116+ (sidePanel.open) and
// Firefox (sidebarAction.open). Both demand the click's user gesture, so the
// window id is resolved beforehand and the call is made synchronously.
function sidePanelOpener() {
  const ns = (typeof browser !== 'undefined' && browser) || chrome;
  if (ns.sidebarAction && typeof ns.sidebarAction.open === 'function') {
    return () => ns.sidebarAction.open();
  }
  // chromium-only:start — build.py removes this branch from the Firefox
  // package: Firefox never reaches it (sidebarAction answers first), and AMO's
  // linter flags every sidePanel.open call as an API Firefox lacks.
  if (chrome.sidePanel && typeof chrome.sidePanel.open === 'function') {
    let windowId = null;
    if (chrome.windows && chrome.windows.getCurrent) {
      Promise.resolve(chrome.windows.getCurrent()).then(w => { windowId = w && w.id; }).catch(() => {});
    }
    return () => chrome.sidePanel.open(windowId != null ? { windowId } : {});
  }
  // chromium-only:end
  return null;
}

function initSidePanelButton() {
  const btn = document.getElementById('openSidePanelBtn');
  if (!btn) return;
  const open = inPanel() ? null : sidePanelOpener();
  if (!open) { btn.style.display = 'none'; return; }
  const label = chrome.i18n.getMessage('openSidePanel') || 'Open in side panel';
  btn.title = label;
  btn.setAttribute('aria-label', label);
  btn.style.display = 'flex';
  btn.addEventListener('mouseenter', () => { btn.style.opacity = '1'; });
  btn.addEventListener('mouseleave', () => { btn.style.opacity = '0.65'; });
  btn.addEventListener('click', () => {
    let opened;
    try { opened = open(); } catch (e) { console.warn('[Folders extension] side panel:', e); return; }
    Promise.resolve(opened).then(() => window.close(), (e) => console.warn('[Folders extension] side panel:', e));
  });
}

function initPopupCommon(config) {
  const exportFilename = (config && config.exportFilename) || 'folders_backup.json';

  // --- Mode toggle (Folder / Prompt) ---
  const modeFolderBtn = document.getElementById('modeFolderBtn');
  const modePromptBtn = document.getElementById('modePromptBtn');
  const modeTogglePill = document.querySelector('.mode-toggle-pill');
  const folderModeContainer = document.getElementById('folderModeContainer');
  const promptModeContainer = document.getElementById('promptModeContainer');
  const syncBookmarksLabel = document.getElementById('syncBookmarksLabel');
  const syncPromptsLabel = document.getElementById('syncPromptsLabel');
  let currentMode = 'folder';
  // The folder list is built on the first visit to Folder mode, not at open: a
  // popup that reopens in Prompt mode used to build the whole folder list, then
  // the prompt list on top of it, before either was usable.
  // window.foldersRendered is set by displayFolders itself, so a render made
  // by any other path while Prompt mode was showing counts too.
  const renderFolders = (onRendered) => {
    window.foldersRendered = true;
    if (window.displayFolders) window.displayFolders([], '', onRendered);
    else if (onRendered) onRendered();
  };

  function setMode(mode, onRendered) {
    currentMode = mode;
    const isPrompt = mode === 'prompt';
    // '' rather than 'block' when shown: the side panel lays the visible
    // container out as a flex column (html.panel in popup.css), and an inline
    // display would override it. The popup gets a div's default, block.
    folderModeContainer.style.display = isPrompt ? 'none' : '';
    promptModeContainer.style.display = isPrompt ? '' : 'none';
    if (syncBookmarksLabel) syncBookmarksLabel.style.display = isPrompt ? 'none' : 'flex';
    if (syncPromptsLabel) syncPromptsLabel.style.display = isPrompt ? 'flex' : 'none';
    modeTogglePill.classList.toggle('is-prompt', isPrompt);
    modeFolderBtn.classList.toggle('mode-toggle-btn--active', !isPrompt);
    modePromptBtn.classList.toggle('mode-toggle-btn--active', isPrompt);
    if (isPrompt) displayPrompts(onRendered);
    else if (!window.foldersRendered) renderFolders(onRendered);
    else if (onRendered) onRendered();
    chrome.storage.local.set({ lastMode: mode });
  }

  // --- First render: only the mode the popup reopens in ---
  // Everything afterFirstRender (ui.js) queued is released once that list is in
  // the DOM.
  const firstRendered = () => { if (window.markPopupRendered) window.markPopupRendered(); };
  chrome.storage.local.get(['lastMode'], (data) => {
    if (data && data.lastMode === 'prompt') {
      const toggleEls = [modeTogglePill, modeFolderBtn, modePromptBtn];
      toggleEls.forEach(el => el.style.transition = 'none');
      setMode('prompt', firstRendered);
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          toggleEls.forEach(el => el.style.transition = '');
        });
      });
    } else if (!window.foldersRendered) {
      renderFolders(firstRendered);
    } else {
      firstRendered();
    }
  });

  // --- Side panel: live refresh of the library (see createLibraryRefresher) ---
  if (inPanel()) {
    const refresher = createLibraryRefresher({
      render: () => {
        if (currentMode === 'prompt') {
          displayPrompts();
          // The hidden folder list is rebuilt on its next visit instead.
          window.foldersRendered = false;
        } else if (window.displayFolders) {
          const term = (document.getElementById('searchInput')?.value || '').toLowerCase();
          window.displayFolders(null, term);
        }
      },
    });
    chrome.storage.onChanged.addListener((changes) => refresher.onChanged(changes));
    document.addEventListener('focusout', () => setTimeout(refresher.retry, 0));
    document.addEventListener('click', () => setTimeout(refresher.retry, 0), true);
    document.addEventListener('keyup', (e) => { if (e.key === 'Escape') setTimeout(refresher.retry, 0); });
  }
  initSidePanelButton();

  modeFolderBtn.addEventListener('click', () => { if (currentMode !== 'folder') setMode('folder'); });
  modePromptBtn.addEventListener('click', () => { if (currentMode !== 'prompt') setMode('prompt'); });

  // --- Add-conversation panel toggle ---
  const toggleAddPanelBtn = document.getElementById('toggleAddPanelBtn');
  const addConversationPanel = document.getElementById('addConversationPanel');
  toggleAddPanelBtn.addEventListener('click', () => {
    const isHidden = addConversationPanel.style.display === 'none';
    addConversationPanel.style.display = isHidden ? 'block' : 'none';
    if (isHidden) setIconLabel(toggleAddPanelBtn, 'remove', chrome.i18n.getMessage("btnCancel"));
    else setIconLabel(toggleAddPanelBtn, 'add', chrome.i18n.getMessage("btnToggleAdd"));
  });

  // --- New folder ---
  // Accepts a path ("Clients/New"): since a save no longer creates folders,
  // this is how a sub-folder is made (createFolderFromPrompt, folders.js).
  const newFolderBtn = document.getElementById('newFolderBtn');
  newFolderBtn.addEventListener('click', () => {
    if (window.createFolderFromPrompt) window.createFolderFromPrompt(window.CONVERSATIONS);
  });

  // --- Mobile sync (bookmarks) ---
  const syncBookmarksToggle = document.getElementById('syncBookmarksToggle');
  if (syncBookmarksLabel) {
    syncBookmarksLabel.title = chrome.i18n.getMessage("syncBookmarksTooltip") || "Creates a synced folder in your browser bookmarks.";
  }
  chrome.storage.sync.get(['syncBookmarksEnabled'], (data) => {
    syncBookmarksToggle.checked = !!data.syncBookmarksEnabled;
  });
  syncBookmarksToggle.addEventListener('change', (e) => {
    const isEnabled = e.target.checked;
    chrome.storage.sync.set({ syncBookmarksEnabled: isEnabled }, () => {
      if (isEnabled) {
        loadData({ folders: {}, pinnedFolders: [], sortPref: 'dateDesc', folderParents: {} }, (fullData) => {
          if (typeof syncToBookmarksTree === 'function') {
            // folderParents is not optional here in practice: without it the mirror
            // comes out flat, with every sub-folder beside its parent instead of
            // inside it — and this is the call that builds the tree the first time.
            syncToBookmarksTree(fullData.folders, fullData.pinnedFolders, fullData.sortPref, fullData.folderParents);
          }
        });
      } else {
        // findMasterFolders (utils.js) is the builder's own lookup, so the
        // untoggle finds and removes the same master bookmark folder.
        findMasterFolders().then(async (masters) => {
          for (const node of masters) {
            await new Promise(r => chrome.bookmarks.removeTree(node.id, r));
          }
        });
      }
    });
  });

  // --- GitHub link tooltip (version) ---
  const githubLink = document.getElementById('githubLink');
  if (githubLink) githubLink.title = `GitHub - v${chrome.runtime.getManifest().version}`;

  // --- Ko-fi donation link tooltip ---
  const kofiBtn = document.getElementById('kofiBtn');
  if (kofiBtn) kofiBtn.title = chrome.i18n.getMessage('kofiTooltip') || 'Support this extension by buying me a coffee!';

  // --- Folder sort menu ---
  const searchInput = document.getElementById('searchInput');
  // Give both search fields a uniform clear (✕) button (Chromium + Firefox).
  setupClearableSearch(searchInput);
  setupClearableSearch(document.getElementById('promptSearchInput'));
  const sortToggleBtn = document.getElementById('sortToggleBtn');
  const sortMenu = document.getElementById('sortMenu');
  const sortItems = document.querySelectorAll('#sortMenu .dropdown-item');

  sortToggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    sortMenu.classList.toggle('show');
  });

  // Keyboard + screen-reader access for the sort options (src/ui.js).
  if (window.makeMenuAccessible) {
    // A single-choice group: aria-checked follows the .active class.
    window.makeMenuAccessible(sortToggleBtn, sortMenu,
      () => sortMenu.querySelectorAll('.dropdown-item'), { radio: true });
  }
  document.addEventListener('click', () => {
    sortMenu.classList.remove('show');
  });
  // A plain sync key (saveData passes it through as-is), so read just that key:
  // a full loadData here decompressed the whole library for one word.
  chrome.storage.sync.get(['sortPref'], (data) => {
    const sortPref = (data && data.sortPref) || 'dateDesc';
    const activeItem = document.querySelector(`#sortMenu .dropdown-item[data-value="${sortPref}"]`);
    if (activeItem) activeItem.classList.add('active');
    // Mark the toggle when a non-default order is active (dateDesc is the default).
    sortToggleBtn.classList.toggle('has-custom-sort', sortPref !== 'dateDesc');
  });
  sortItems.forEach(item => {
    item.addEventListener('click', () => {
      const selectedSort = item.getAttribute('data-value');
      sortItems.forEach(i => i.classList.remove('active'));
      item.classList.add('active');
      sortToggleBtn.classList.toggle('has-custom-sort', selectedSort !== 'dateDesc');
      // collectOpenFolders reads `:scope > .folder-content` within the folder
      // list: a plain '.folder-content' lookup returned a sub-folder's state for
      // its parent, and the prompt tree is in the same document.
      const openFolders = window.collectOpenFolders ? window.collectOpenFolders() : [];
      saveData({ sortPref: selectedSort }, () => {
        if (window.displayFolders) window.displayFolders(openFolders, searchInput.value.toLowerCase());
      });
    });
  });

  // Catch the bookmark mirror up with changes made elsewhere (another device, a
  // hand-deleted tree) — only when it is actually behind, and after the first
  // render. See resyncBookmarksIfStale (utils.js) for why this no longer
  // rebuilds the whole tree on every open.
  if (typeof resyncBookmarksIfStale === 'function') {
    (window.afterFirstRender || ((fn) => fn()))(resyncBookmarksIfStale);
  }

  // --- Keep the popup inside the height Chrome actually gave it ---
  if (document.readyState === 'complete') requestAnimationFrame(fitPopupToWindow);
  else window.addEventListener('load', () => requestAnimationFrame(fitPopupToWindow), { once: true });
  window.addEventListener('resize', fitPopupToWindow);

  // --- Search (the initial render is driven by lastMode, above) ---
  // Debounce: each render re-reads + decompresses all storage and rebuilds the
  // list, so coalesce fast typing into one render.
  let searchDebounce;
  searchInput.addEventListener('input', (e) => {
    const searchTerm = e.target.value.toLowerCase();
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => {
      if (window.displayFolders) window.displayFolders(null, searchTerm);
    }, 150);
  });

  // --- Export ---
  const exportBtn = document.getElementById('exportBtn');
  exportBtn.addEventListener('click', async () => {
    // loadData copies every stored key, so writing `data` out as-is exported the
    // raw fdc*/pdc* chunks (the whole library a second time, compressed) and
    // device state such as localLlmUrl, usageStats, installedAt and reuseTabId.
    // A backup carries the user's content and its two sort preferences only —
    // exactly what mergeImportData and the sort menus read back.
    loadData({ folders: {}, pinnedFolders: [], folderParents: {} }, async (stored) => {
      const data = Object.assign({
        folders: stored.folders,
        pinnedFolders: stored.pinnedFolders,
        folderParents: stored.folderParents,
      }, exportPromptLibrary(stored.promptTree, stored.promptBodies));
      if (stored.sortPref !== undefined) data.sortPref = stored.sortPref;
      if (stored.promptSortPref !== undefined) data.promptSortPref = stored.promptSortPref;
      if (Object.keys(data.folders).length === 0 && Object.keys(data.prompts).length === 0
          && data.promptFolders.length === 0) {
        await window.showCustomModal({
          title: chrome.i18n.getMessage("alertEmptyExport") || "Your folders and prompts are empty, nothing to export!",
          type: 'alert'
        });
        return;
      }
      const dataString = JSON.stringify(data, null, 2);
      const blob = new Blob([dataString], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = exportFilename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    });
  });

  // --- Import ---
  const importBtn = document.getElementById('importBtn');
  const importFile = document.getElementById('importFile');
  importBtn.addEventListener('click', (e) => {
    if (navigator.userAgent.includes("Firefox")) {
      e.preventDefault();
      chrome.tabs.create({ url: chrome.runtime.getURL("import.html") });
    } else {
      importFile.click();
    }
  });
  importFile.addEventListener('change', (event) => {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const importedData = JSON.parse(e.target.result);
        await mergeImportData(importedData);
        await window.showCustomModal({
          title: chrome.i18n.getMessage("alertImportSuccess") || "Import successful! Your folders and prompts have been merged successfully.",
          type: 'alert',
          icon: 'checkCircle'
        });
        importFile.value = "";
        if (window.displayFolders) window.displayFolders();
        if (window.displayPrompts) window.displayPrompts();
      } catch (error) {
        console.error("Import error:", error);
        await window.showCustomModal({
          title: chrome.i18n.getMessage("alertImportError") || "Import error. Make sure it's a valid JSON file generated by this extension.",
          type: 'alert'
        });
        importFile.value = "";
      }
    };
    reader.readAsText(file);
  });
}
window.initPopupCommon = initPopupCommon;
window.touchesLibrary = touchesLibrary;
window.createLibraryRefresher = createLibraryRefresher;
window.panelIsBusy = panelIsBusy;
window.watchActiveTab = watchActiveTab;
window.createTitlePrefill = createTitlePrefill;
window.initSidePanelButton = initSidePanelButton;
window.fitPopupToWindow = fitPopupToWindow;
