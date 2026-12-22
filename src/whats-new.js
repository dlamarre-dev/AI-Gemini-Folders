// whats-new.js — release-notes page wiring (src/whats-new.html).
//
// Same shape and the same rules as welcome.js: fill in the localized strings,
// mirror RTL, let the CTA close the tab.
// No storage writes, no network, no analytics — the tab is opened for the user
// rather than asked for, so anything that fired here would read as a phone-home
// (the reasoning that governs welcome.html and the uninstall page, CLAUDE.md §9).

// id -> message key. The page shell is shared by both extensions.
const TEXT = {
  nTitle: 'appTitle',            // reused: no new key for the product name
  nHeading: 'whatsNewHeading',
  nCta: 'welcomeCta',            // reused: the same "Got it" button
};

// AI Folders' release cards (1.10.0), in AI Folders' _locales.
const RELEASE_TEXT = {
  nFoldersTitle: 'whatsNewPromptFoldersTitle',
  nFoldersBody: 'whatsNewPromptFoldersBody',
  nSaveTitle: 'whatsNewSaveFormTitle',
  nSaveBody: 'whatsNewSaveFormBody',
  nSyncTitle: 'whatsNewPromptSyncTitle',
  nSyncBody: 'whatsNewPromptSyncBody',
};

// Gemini Folders' identity cards (5.0.0): the rename to "AI Folders for Gemini"
// after a GEMINI trademark complaint. These keys exist in Gemini Folders' _locales
// only, and deliberately have NO English fallback: the presence of
// whatsNewRenameTitle is what selects this set, so a fallback would make AI Folders
// announce a rename that never happened to it.
const IDENTITY_TEXT = {
  nRenameTitle: 'whatsNewRenameTitle',
  nRenameBody: 'whatsNewRenameBody',
  nIconTitle: 'whatsNewIconTitle',
  nIconBody: 'whatsNewIconBody',
  nWhyTitle: 'whatsNewWhyTitle',
  nWhyBody: 'whatsNewWhyBody',
};

const FALLBACK = {
  whatsNewHeading: "What's new",
  whatsNewPromptFoldersTitle: 'Folders for your prompts',
  whatsNewPromptFoldersBody: 'Your prompts now live in folders and sub-folders, just like your '
    + 'conversations. You will find them in General, and the ones you had pinned in Important. '
    + 'Pin a folder to keep it on top.',
  whatsNewSaveFormTitle: 'Choose a folder as you save',
  whatsNewSaveFormBody: 'Give a title, then pick an existing folder from the suggestions, or leave '
    + 'the field empty to save to General. The folder button next to the add button creates '
    + 'folders and sub-folders.',
  whatsNewPromptSyncTitle: 'Your folders and titles, everywhere',
  whatsNewPromptSyncBody: 'Folders and prompt titles now always sync. The text of your prompts '
    + 'syncs only on the browsers where you turn it on, from the footer.',
  welcomeCta: 'Got it',
};

function msg(key) {
  return chrome.i18n.getMessage(key) || FALLBACK[key] || '';
}

function applyI18n() {
  const uiLang = chrome.i18n.getUILanguage();
  document.documentElement.lang = uiLang;
  // Same list and same target element as welcome.js / applyCommonI18n: dir goes on
  // body, not html, to avoid scroll-origin issues.
  if (['ar', 'he', 'ur', 'fa'].some(l => uiLang.startsWith(l))) {
    document.body.setAttribute('dir', 'rtl');
  }

  // Exactly one set of cards survives. Removed rather than hidden, so nothing
  // empty is left for a screen reader to announce.
  const identity = !!chrome.i18n.getMessage('whatsNewRenameTitle');
  document.getElementById(identity ? 'cardsRelease' : 'cardsIdentity')?.remove();
  const text = { ...TEXT, ...(identity ? IDENTITY_TEXT : RELEASE_TEXT) };

  for (const [id, key] of Object.entries(text)) {
    const el = document.getElementById(id);
    if (el) el.textContent = msg(key);
  }

  // "{k}" is the modifier key this platform actually has — Cmd on a Mac, the
  // locale's own name for Ctrl anywhere else. Substituted at runtime rather than
  // written into 43 translations, half of which would then be wrong: the same
  // mechanism the popup's chatLinkReuseHint tooltip uses.
  document.title = msg('appTitle') || document.title;
}

function showVersion() {
  const el = document.getElementById('nVersion');
  if (!el) return;
  // From the manifest, so the chip can never disagree with what is installed.
  const version = chrome.runtime.getManifest?.().version;
  if (version) el.textContent = 'v' + version;
  else el.remove();
}

document.addEventListener('DOMContentLoaded', () => {
  applyI18n();
  showVersion();
  document.getElementById('nCta').addEventListener('click', () => {
    // Close this tab and leave the user where they were — same two-step as
    // welcome.js: window.close() works for a tab the extension opened, and
    // tabs.remove on the current tab is the fallback (needs no "tabs" permission).
    window.close();
    if (chrome.tabs && chrome.tabs.getCurrent) {
      chrome.tabs.getCurrent((tab) => {
        if (tab && tab.id != null) chrome.tabs.remove(tab.id);
      });
    }
  });
});
