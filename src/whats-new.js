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

// The release cards (5.1.0 / 1.11.0), in both extensions' _locales.
// whatsNewDropBody differs per product (Gemini's sidebar and search results;
// the sites where AI Folders can take a dragged link); the others are identical.
const RELEASE_TEXT = {
  nDropTitle: 'whatsNewDropTitle',
  nDropBody: 'whatsNewDropBody',
  nAddressTitle: 'whatsNewAddressBarTitle',
  nAddressBody: 'whatsNewAddressBarBody',
};

// Gemini Folders' identity cards (5.0.0): the rename to "AI Folders for Gemini"
// after a GEMINI trademark complaint. These keys exist in Gemini Folders' _locales
// only, and deliberately have NO English fallback: the presence of
// whatsNewRenameTitle is what selects this set, so a fallback would make AI Folders
// announce a rename that never happened to it.
const IDENTITY_TEXT = {
  nIdentityHeading: 'whatsNewIdentityHeading',
  nRenameTitle: 'whatsNewRenameTitle',
  nRenameBody: 'whatsNewRenameBody',
  nIconTitle: 'whatsNewIconTitle',
  nIconBody: 'whatsNewIconBody',
  nWhyTitle: 'whatsNewWhyTitle',
  nWhyBody: 'whatsNewWhyBody',
};

const FALLBACK = {
  whatsNewHeading: "What's new",
  whatsNewDropTitle: 'Drag a conversation onto a folder',
  whatsNewDropBody: 'In the side panel, drag a conversation from the site onto a folder to save '
    + 'it there with its title. Drop it on an empty part of the list to save it to General.',
  whatsNewAddressBarTitle: 'Or from the address bar',
  whatsNewAddressBarBody: 'Drag the icon at the left end of the address bar onto a folder: the '
    + 'conversation open in that tab is saved, with its title. This also works where the '
    + "page's own links cannot be dragged.",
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

  // The release cards always; Gemini Folders' rename section after them. Removed
  // rather than hidden, so nothing empty is left for a screen reader to announce.
  const identity = !!chrome.i18n.getMessage('whatsNewRenameTitle');
  if (!identity) document.getElementById('identitySection')?.remove();
  const text = { ...TEXT, ...RELEASE_TEXT, ...(identity ? IDENTITY_TEXT : {}) };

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
