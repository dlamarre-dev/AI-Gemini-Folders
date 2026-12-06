// popup-core.js shared wiring: the i18n/RTL pass, the cross-browser clearable
// utils.js is a classic script in the popup, so its helpers are globals there.
global.isUnsafeKey = require('../src/utils').isUnsafeKey;
global.hasEntry = require('../src/utils').hasEntry;
// search control (recent feature), and the "save current conversation" flow.

require('../src/popup-core'); // defines window.applyCommonI18n / setupClearableSearch / initSaveConversation

const flush = () => new Promise((r) => setTimeout(r, 0));

// ---------------------------------------------------------------------------
// setupClearableSearch  (the Firefox-compatible ✕ clear button)
// ---------------------------------------------------------------------------

describe('setupClearableSearch', () => {
  let input;
  beforeEach(() => {
    document.body.innerHTML = `<div id="host"><input id="s" type="search" /></div>`;
    input = document.getElementById('s');
  });

  test('wraps the input and appends a clear button', () => {
    window.setupClearableSearch(input);
    expect(input.parentElement.classList.contains('search-wrap')).toBe(true);
    const clear = input.parentElement.querySelector('.search-clear');
    expect(clear).not.toBeNull();
    expect(clear.getAttribute('aria-hidden')).toBe('true');
  });

  test('toggles the has-text class with the input content', () => {
    window.setupClearableSearch(input);
    const wrap = input.parentElement;
    expect(wrap.classList.contains('has-text')).toBe(false);

    input.value = 'abc';
    input.dispatchEvent(new Event('input'));
    expect(wrap.classList.contains('has-text')).toBe(true);
  });

  test('the clear button empties the field and fires an input event', () => {
    window.setupClearableSearch(input);
    const wrap = input.parentElement;
    input.value = 'abc';
    input.dispatchEvent(new Event('input'));

    const onInput = jest.fn();
    input.addEventListener('input', onInput);
    wrap.querySelector('.search-clear').click();

    expect(input.value).toBe('');
    expect(wrap.classList.contains('has-text')).toBe(false);
    expect(onInput).toHaveBeenCalled(); // re-render hook for the debounced search
  });

  test('is idempotent — a second call does not double-wrap', () => {
    window.setupClearableSearch(input);
    window.setupClearableSearch(input);
    expect(document.querySelectorAll('.search-wrap')).toHaveLength(1);
    expect(document.querySelectorAll('.search-clear')).toHaveLength(1);
  });

  test('tolerates a missing input', () => {
    expect(() => window.setupClearableSearch(null)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// applyCommonI18n  (language attribute + RTL direction)
// ---------------------------------------------------------------------------

describe('applyCommonI18n', () => {
  const I18N_IDS = [
    'appTitle', 'searchInput', 'folderName', 'chatTitle', 'saveBtn', 'status',
    'noResults', 'exportBtn', 'importBtn', 'toggleAddPanelBtn', 'sortNewest',
    'sortOldest', 'sortAlpha', 'promptSearchInput', 'promptSortNewest',
    'promptSortOldest', 'promptSortAlpha', 'modeFolderBtn', 'modePromptBtn',
    'toggleAddPromptPanelBtn', 'savePromptBtn', 'promptTitle', 'promptText',
    'newFolderBtn', 'sortToggleBtn', 'promptSortToggleBtn',
  ];

  beforeEach(() => {
    document.documentElement.removeAttribute('lang');
    document.body.removeAttribute('dir');
    document.body.innerHTML = I18N_IDS.map((id) => `<div id="${id}"></div>`).join('');
  });

  test('sets dir="rtl" for Arabic and reflects the UI language', () => {
    chrome.i18n.getUILanguage = jest.fn(() => 'ar');
    window.applyCommonI18n();
    expect(document.documentElement.lang).toBe('ar');
    expect(document.body.getAttribute('dir')).toBe('rtl');
  });

  test('leaves the document LTR for English', () => {
    chrome.i18n.getUILanguage = jest.fn(() => 'en');
    window.applyCommonI18n();
    expect(document.documentElement.lang).toBe('en');
    expect(document.body.getAttribute('dir')).toBeNull();
    // sanity: a localized label was applied (mock returns the key)
    expect(document.getElementById('appTitle').textContent).toBe('appTitle');
  });

  // The search-miss message carries a second line explaining that search only
  // covers already-saved conversations (uninstall survey, 2026-08).
  test('renders the no-results hint as a second line', () => {
    chrome.i18n.getUILanguage = jest.fn(() => 'en');
    window.applyCommonI18n();
    const el = document.getElementById('noResults');
    const hint = el.querySelector('.nr-hint');
    expect(hint).not.toBeNull();
    expect(hint.textContent).toBe('noResultsHint');
    // The headline stays a direct text node, so the hint is not part of it.
    expect(el.firstChild.nodeType).toBe(Node.TEXT_NODE);
    expect(el.firstChild.textContent).toBe('noResults');
  });
});

// ---------------------------------------------------------------------------
// initSaveConversation
// ---------------------------------------------------------------------------

describe('initSaveConversation', () => {
  let savedFolders;
  let savedParents;
  beforeEach(() => {
    document.body.innerHTML = `
      <button id="saveBtn"></button>
      <input id="folderName" value="" />
      <input id="chatTitle" value="" />
      <input id="searchInput" value="" />
      <div id="status"></div>
      <button id="toggleAddPanelBtn"></button>
      <div id="addConversationPanel"></div>`;
    global.normalizeUrl = jest.fn((u) => u.split('?')[0].split('#')[0]);
    global.window.showCustomModal = jest.fn().mockResolvedValue(true);
    global.window.displayFolders = jest.fn();
    global.saveData = jest.fn((data, cb) => { savedFolders = data.folders; savedParents = data.folderParents; cb && cb(); });
    // Nesting helpers are globals from utils.js in the browser.
    const utils = require('../src/utils');
    for (const name of ['resolveFolderPath', 'resolveExistingFolder', 'folderDisplayPath', 'withFolderParent', 'pruneFolderParents', 'folderOpenPath', 'getFolderParent', 'getFolderAncestors', 'MAX_FOLDER_DEPTH', 'compareNames']) {
      global[name] = utils[name];
    }
  });

  function wire(getSiteKey, tagSite = false) {
    window.initSaveConversation({ getSiteKey, unsupportedMessageKey: 'wrongSite', tagSite });
  }

  test('saves the active tab into the default folder, tagging the site when asked', async () => {
    chrome.tabs.query = jest.fn().mockResolvedValue([{ url: 'https://claude.ai/chat/1' }]);
    global.loadData = jest.fn((defaults, cb) => cb({ folders: {} }));
    wire(() => 'claude', true);

    document.getElementById('saveBtn').click();
    await flush();

    const entries = savedFolders['defaultFolder']; // i18n mock returns the key
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ url: 'https://claude.ai/chat/1', site: 'claude' });
    expect(window.displayFolders).toHaveBeenCalledWith(['defaultFolder']);
  });

  // The folder box is pre-filled with "Parent/Child" when a sub-folder is
  // clicked, so the save has to read it back the same way — otherwise it
  // silently creates a top-level folder literally called "Parent/Child".
  test('saves into an existing sub-folder written as Parent/Child', async () => {
    chrome.tabs.query = jest.fn().mockResolvedValue([{ url: 'https://claude.ai/chat/1' }]);
    global.loadData = jest.fn((defaults, cb) =>
      cb({ folders: { Work: [], Clients: [] }, folderParents: { Clients: 'Work' } }));
    wire(() => 'claude');

    document.getElementById('folderName').value = 'Work/Clients';
    document.getElementById('saveBtn').click();
    await flush();

    expect(savedFolders.Clients).toHaveLength(1);
    expect(savedFolders['Work/Clients']).toBeUndefined();
    // The parent is expanded too, or the conversation lands out of sight.
    expect(window.displayFolders).toHaveBeenCalledWith(['Work', 'Clients']);
  });

  // A save no longer creates folders: a path that does not exist is refused,
  // and the user is pointed at the folder button.
  test('refuses a path that does not exist instead of creating it', async () => {
    chrome.tabs.query = jest.fn().mockResolvedValue([{ url: 'https://claude.ai/chat/1' }]);
    global.loadData = jest.fn((defaults, cb) => cb({ folders: {}, folderParents: {} }));
    wire(() => 'claude');

    document.getElementById('folderName').value = 'Studies/Math';
    document.getElementById('saveBtn').click();
    await flush();

    expect(global.saveData).not.toHaveBeenCalled();
    expect(document.getElementById('status').textContent).toBe('errorFolderNotFound');
  });

  test('a new top-level name is refused too', async () => {
    chrome.tabs.query = jest.fn().mockResolvedValue([{ url: 'https://claude.ai/chat/1' }]);
    global.loadData = jest.fn((defaults, cb) => cb({ folders: { Work: [] }, folderParents: {} }));
    wire(() => 'claude');

    document.getElementById('folderName').value = 'Wrok';
    document.getElementById('saveBtn').click();
    await flush();

    expect(global.saveData).not.toHaveBeenCalled();
  });

  test('a nested folder can be named alone, without its path', async () => {
    chrome.tabs.query = jest.fn().mockResolvedValue([{ url: 'https://claude.ai/chat/1' }]);
    global.loadData = jest.fn((defaults, cb) =>
      cb({ folders: { Work: [], Clients: [] }, folderParents: { Clients: 'Work' } }));
    wire(() => 'claude');

    document.getElementById('folderName').value = 'Clients';
    document.getElementById('saveBtn').click();
    await flush();

    expect(savedFolders.Clients).toHaveLength(1);
    expect(savedParents).toBeUndefined();
  });

  test('a folder literally named a/b still wins over the path reading', async () => {
    chrome.tabs.query = jest.fn().mockResolvedValue([{ url: 'https://claude.ai/chat/1' }]);
    global.loadData = jest.fn((defaults, cb) =>
      cb({ folders: { 'a/b': [], a: [], b: [] }, folderParents: {} }));
    wire(() => 'claude');

    document.getElementById('folderName').value = 'a/b';
    document.getElementById('saveBtn').click();
    await flush();

    expect(savedFolders['a/b']).toHaveLength(1);
    expect(savedFolders.b).toHaveLength(0);
    expect(savedParents).toBeUndefined();   // a plain save must not rewrite the nesting
  });

  test('alerts and does not save on an unsupported site', async () => {
    chrome.tabs.query = jest.fn().mockResolvedValue([{ url: 'https://example.com' }]);
    global.loadData = jest.fn((defaults, cb) => cb({ folders: {} }));
    wire(() => null);

    document.getElementById('saveBtn').click();
    await flush();

    expect(window.showCustomModal).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'alert' })
    );
    expect(global.saveData).not.toHaveBeenCalled();
  });

  test('does not write at all for a conversation already in the folder', async () => {
    // Re-saving a duplicate used to still call saveData with unchanged data,
    // which counts as a content save: it bumped usageStats.saves (the 's' the
    // uninstall survey reports and the anti-churn baselines read) and rebuilt
    // the whole bookmark tree for nothing.
    chrome.tabs.query = jest.fn().mockResolvedValue([{ url: 'https://claude.ai/chat/1' }]);
    global.loadData = jest.fn((defaults, cb) =>
      cb({ folders: { defaultFolder: [{ title: 'x', url: 'https://claude.ai/chat/1' }] } })
    );
    wire(() => 'claude');

    document.getElementById('saveBtn').click();
    await flush();

    expect(global.saveData).not.toHaveBeenCalled();
    expect(document.getElementById('status').textContent).toBe('toastAlreadySaved');
  });

  test('a second click still works after a duplicate', async () => {
    // The duplicate path must release the isSaving latch, or the Save button
    // stays dead for the rest of the popup session.
    chrome.tabs.query = jest.fn().mockResolvedValue([{ url: 'https://claude.ai/chat/1' }]);
    global.loadData = jest.fn((defaults, cb) =>
      cb({ folders: { defaultFolder: [{ title: 'x', url: 'https://claude.ai/chat/1' }] } })
    );
    wire(() => 'claude');

    document.getElementById('saveBtn').click();
    await flush();
    global.loadData = jest.fn((defaults, cb) => cb({ folders: {} }));
    document.getElementById('saveBtn').click();
    await flush();

    expect(global.saveData).toHaveBeenCalled();
  });

  test.each(['toString', 'valueOf', 'hasOwnProperty', 'constructor'])(
    'saves into a folder named %s like any other', async (name) => {
      // folders[name] is inherited and truthy for every Object.prototype member,
      // so the "create it if missing" guard was skipped and the .some() after it
      // threw. Blacklisting three names could never cover this; the guard is an
      // ownership test now, which also makes these usable folder titles.
      chrome.tabs.query = jest.fn().mockResolvedValue([{ url: 'https://claude.ai/chat/1' }]);
      global.loadData = jest.fn((defaults, cb) => cb({ folders: { [name]: [] } }));
      wire(() => 'claude');

      document.getElementById('folderName').value = name;
      document.getElementById('saveBtn').click();
      await flush();

      expect(global.saveData).toHaveBeenCalled();
      expect(savedFolders[name]).toHaveLength(1);
      expect(savedFolders[name][0].url).toBe('https://claude.ai/chat/1');
    });

  test('a reserved folder name is refused without wedging the Save button', async () => {
    chrome.tabs.query = jest.fn().mockResolvedValue([{ url: 'https://claude.ai/chat/1' }]);
    global.loadData = jest.fn((defaults, cb) => cb({ folders: { Work: [] } }));
    wire(() => 'claude');

    document.getElementById('folderName').value = '__proto__';
    document.getElementById('saveBtn').click();
    await flush();

    expect(global.saveData).not.toHaveBeenCalled();

    // And the button still works afterwards.
    document.getElementById('folderName').value = 'Work';
    document.getElementById('saveBtn').click();
    await flush();
    expect(global.saveData).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// New folder button
// ---------------------------------------------------------------------------

// Creating a folder whose name was taken used to do nothing at all — the modal
// closed as if it had worked. What is worth locking down is that the refusal is
// now visible AND that nothing is written, since silence was the whole bug.
describe('new folder button', () => {
  // Every id initPopupCommon dereferences; same fixture style as applyCommonI18n.
  const IDS = [
    'newFolderBtn', 'searchInput', 'sortToggleBtn', 'sortMenu', 'modeFolderBtn',
    'modePromptBtn', 'folderModeContainer', 'promptModeContainer', 'promptSearchInput',
    'toggleAddPanelBtn', 'addConversationPanel', 'exportBtn', 'importBtn', 'importFile',
    'syncBookmarksToggle', 'syncBookmarksLabel', 'syncPromptsLabel', 'githubLink', 'kofiBtn',
    'folderList', 'noResults',
  ];

  let modals;
  let typed = '';

  beforeAll(() => {
    // The button hands over to folders.js, which owns folder creation for both
    // trees (createFolderFromPrompt).
    const utils = require('../src/utils');
    for (const name of ['loadData', 'saveData']) delete global[name];
    Object.assign(global, { resolveFolderPath: utils.resolveFolderPath, folderDisplayPath: utils.folderDisplayPath, compareNames: utils.compareNames });
    require('../src/folders');
  });

  function wire(folders, parents = {}) {
    modals = [];
    window.lastClickedFolder = {};
    document.body.innerHTML = IDS.map((id) => `<div id="${id}"></div>`).join('');
    const store = { folders: JSON.parse(JSON.stringify(folders)), folderParents: { ...parents } };
    global.loadData = jest.fn((defaults, cb) => cb({ ...defaults, ...JSON.parse(JSON.stringify(store)) }));
    global.saveData = jest.fn((data, cb) => cb && cb());
    global.window.displayPrompts = jest.fn();
    // The prompt returns whatever the test typed; alerts are recorded.
    global.window.showCustomModal = jest.fn((opts) => {
      modals.push(opts);
      return Promise.resolve(opts.type === 'prompt' ? typed : true);
    });
    chrome.storage.sync.get = jest.fn((_keys, cb) => cb && cb({}));
    chrome.storage.sync.set = jest.fn((_v, cb) => cb && cb());
    window.initPopupCommon({});
  }

  const alerts = () => modals.filter((m) => m.type === 'alert').map((m) => m.title);
  const settle = async () => { for (let i = 0; i < 5; i++) await flush(); };

  async function typeName(name, folders, parents) {
    typed = name;
    wire(folders, parents);
    global.saveData.mockClear();
    modals = [];
    document.getElementById('newFolderBtn').click();
    await settle();
  }

  test('a free name creates the folder', async () => {
    await typeName('Ideas', { Dev: [] });

    expect(global.saveData).toHaveBeenCalled();
    expect(Object.keys(global.saveData.mock.calls[0][0].folders)).toEqual(['Dev', 'Ideas']);
    expect(alerts()).toEqual([]);
  });

  // The one way left to make a sub-folder, since a save no longer creates any.
  test('a path creates the sub-folder inside an existing folder', async () => {
    await typeName('Dev/Bugs', { Dev: [] });

    const saved = global.saveData.mock.calls[0][0];
    expect(saved.folders.Bugs).toEqual([]);
    expect(saved.folderParents).toEqual({ Bugs: 'Dev' });
    expect(saved.openFolders).toContain('Dev');
  });

  test('a path deeper than the cap is refused, naming the limit', async () => {
    await typeName('A/B/C/D/E', {});
    expect(global.saveData).not.toHaveBeenCalled();
    expect(alerts()).toEqual(['errorNestTooDeep']);
  });

  test('the field starts with the last clicked folder, ready for a sub-folder', async () => {
    typed = null;
    wire({ Work: [], Clients: [] }, { Clients: 'Work' });
    window.lastClickedFolder = { conversations: 'Clients' };
    document.getElementById('newFolderBtn').click();
    await settle();
    expect(modals[0].defaultValue).toBe('Work/Clients/');
  });

  test('a name already taken is refused, and nothing is written', async () => {
    await typeName('Dev', { Dev: [] });

    expect(alerts()).toEqual(['errorFolderExists']);
    // The bug was silence, so the absence of a write is the thing to assert.
    expect(global.saveData).not.toHaveBeenCalled();
  });

  test('a name taken by a SUB-folder is refused the same way', async () => {
    // Folder names are one flat namespace, so the collision is real even though
    // the other folder is nested out of sight under its parent.
    await typeName('Bugs', { Dev: [], Bugs: [] }, { Bugs: 'Dev' });

    expect(alerts()).toEqual(['errorFolderExists']);
    expect(global.saveData).not.toHaveBeenCalled();
  });

  test('an inherited name is a usable folder title, not a collision', async () => {
    // folders['toString'] is truthy on every object; hasEntry is what makes this
    // an ordinary name rather than a permanent "already exists".
    await typeName('toString', { Dev: [] });

    expect(alerts()).toEqual([]);
    expect(global.saveData.mock.calls[0][0].folders.toString).toEqual([]);
  });

  test('__proto__ still gets the reserved-name message, not the collision one', async () => {
    await typeName('__proto__', { Dev: [] });

    expect(alerts()).toEqual(['reservedNameError']);
    expect(global.saveData).not.toHaveBeenCalled();
  });

  test.each([['a cancelled prompt', null], ['a whitespace-only name', '   ']])(
    '%s does nothing, silently', async (_label, value) => {
      await typeName(value, { Dev: [] });

      expect(alerts()).toEqual([]);
      expect(global.saveData).not.toHaveBeenCalled();
    });
});

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

// loadData copies every stored key, and the backup used to be that object as-is:
// the raw fdc*/pdc* chunks (the whole library again, compressed) plus device
// state like localLlmUrl, usageStats, installedAt and reuseTabId.
describe('export button', () => {
  const IDS = [
    'newFolderBtn', 'searchInput', 'sortToggleBtn', 'sortMenu', 'modeFolderBtn',
    'modePromptBtn', 'folderModeContainer', 'promptModeContainer', 'promptSearchInput',
    'toggleAddPanelBtn', 'addConversationPanel', 'exportBtn', 'importBtn', 'importFile',
    'syncBookmarksToggle', 'syncBookmarksLabel', 'syncPromptsLabel', 'githubLink', 'kofiBtn',
  ];

  test('writes the user content and sort preferences only', async () => {
    global.exportPromptLibrary = require('../src/utils').exportPromptLibrary;
    global.flattenPromptLibrary = require('../src/utils').flattenPromptLibrary;
    document.body.innerHTML = IDS.map((id) => `<div id="${id}"></div>`).join('');
    const stored = {
      folders: { Dev: [{ title: 't', url: 'https://a/1', timestamp: 1 }] },
      pinnedFolders: ['Dev'],
      promptTree: { folders: { General: [{ id: 'p', title: 'P', timestamp: 1 }] }, parents: {}, pinned: [] },
      promptBodies: { p: { text: 'x', updatedAt: 1 } },
      folderParents: {},
      sortPref: 'alphaAsc',
      promptSortPref: 'dateDesc',
      fdcN: 1, fdc0: 'C:{...}', ptcN: 1, ptc0: 'C:{...}', pbcN: 1, pbc0: 'C:{...}',
      localLlmUrl: 'http://localhost:3000',
      usageStats: { saves: 3, opens: 9 },
      installedAt: '2026-01-01',
      reuseTabId: 42,
      syncBookmarksEnabled: true,
    };
    global.loadData = jest.fn((defaults, cb) => cb({ ...defaults, ...JSON.parse(JSON.stringify(stored)) }));
    global.saveData = jest.fn((data, cb) => cb && cb());
    global.window.displayFolders = jest.fn();
    global.window.displayPrompts = jest.fn();
    global.window.showCustomModal = jest.fn(() => Promise.resolve(true));
    chrome.storage.sync.get = jest.fn((_keys, cb) => cb && cb({}));
    chrome.storage.sync.set = jest.fn((_v, cb) => cb && cb());

    let written = null;
    const RealBlob = global.Blob;
    global.Blob = class { constructor(parts) { written = parts.join(''); } };
    global.URL.createObjectURL = jest.fn(() => 'blob:x');
    global.URL.revokeObjectURL = jest.fn();
    // The download link: jsdom would try to navigate to it.
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      window.initPopupCommon({ exportFilename: 'backup.json' });
      document.getElementById('exportBtn').click();
      await flush();
    } finally {
      global.Blob = RealBlob;
      clickSpy.mockRestore();
    }

    const backup = JSON.parse(written);
    expect(Object.keys(backup).sort()).toEqual(
      ['folderParents', 'folders', 'pinnedFolders', 'pinnedPromptFolders', 'promptFolderParents',
        'promptFolders', 'promptSortPref', 'prompts', 'sortPref']);
    // Readable and id-free: each prompt names its folder.
    expect(backup.prompts).toEqual({ P: { text: 'x', timestamp: 1, folder: 'General' } });
  });
});

// ---------------------------------------------------------------------------
// fitPopupToWindow
// ---------------------------------------------------------------------------

// Chrome caps the popup at the room below the toolbar. Measured on a shorter
// monitor: window 503px high for a 600px document, so Chrome added a scrollbar
// beside body's own and the bottom of the list was out of reach.
describe('fitPopupToWindow', () => {
  beforeEach(() => {
    document.body.style.padding = '8px 16px 16px 16px';
    document.body.style.maxHeight = '';
  });
  function layout({ windowHeight, documentHeight }) {
    Object.defineProperty(window, 'innerHeight', { value: windowHeight, configurable: true });
    Object.defineProperty(document.documentElement, 'scrollHeight', { value: documentHeight, configurable: true });
  }

  test('a window shorter than the document shrinks body to fit it', () => {
    layout({ windowHeight: 503, documentHeight: 600 });
    window.fitPopupToWindow();
    expect(document.body.style.maxHeight).toBe('479px'); // 503 − 24px padding
  });

  test('the full 600px window leaves popup.css in charge', () => {
    layout({ windowHeight: 600, documentHeight: 600 });
    window.fitPopupToWindow();
    expect(document.body.style.maxHeight).toBe('');
  });

  // The first version lifted the cap to measure on every resize, and the popup
  // shook between two widths. Once fitted, a resize that changes only the width
  // (Chrome dropping the scrollbar allowance) must change nothing.
  test('once fitted, a width-only resize leaves the cap alone', () => {
    layout({ windowHeight: 503, documentHeight: 600 });
    window.fitPopupToWindow();
    layout({ windowHeight: 503, documentHeight: 503 });
    const writes = [];
    for (let i = 0; i < 5; i++) { window.fitPopupToWindow(); writes.push(document.body.style.maxHeight); }
    expect(writes).toEqual(Array(5).fill('479px'));
  });

  test('a window that grows without overflow lifts the cap, up to popup.css', () => {
    layout({ windowHeight: 503, documentHeight: 600 });
    window.fitPopupToWindow();
    layout({ windowHeight: 550, documentHeight: 503 });
    window.fitPopupToWindow();
    expect(document.body.style.maxHeight).toBe('526px');
    layout({ windowHeight: 600, documentHeight: 550 });
    window.fitPopupToWindow();
    expect(document.body.style.maxHeight).toBe('');
  });

  // Measured at 150% scale: a search shortened the list to 308.67px of
  // document in a 308px window. That rounding pixel capped body at the
  // search-result height, and the popup could not grow back when the search
  // was cleared.
  test('a one-pixel rounding overflow on a content-sized popup is not a cap', () => {
    layout({ windowHeight: 308, documentHeight: 309 });
    window.fitPopupToWindow();
    expect(document.body.style.maxHeight).toBe('');
  });

  // While Chrome is still sizing the popup the window can be tiny. Capping from
  // that size would keep the popup collapsed for good.
  test('a transient tiny window is ignored', () => {
    layout({ windowHeight: 40, documentHeight: 600 });
    window.fitPopupToWindow();
    expect(document.body.style.maxHeight).toBe('');
  });
});

// ---------------------------------------------------------------------------
// First render
// ---------------------------------------------------------------------------

// The popup builds only the list of the mode it reopens in, then releases the
// work it held back (afterFirstRender, ui.js) — and no longer rebuilds the
// bookmark mirror on its own at open.
describe('initPopupCommon first render', () => {
  const IDS = [
    'newFolderBtn', 'searchInput', 'sortToggleBtn', 'sortMenu', 'modeFolderBtn',
    'modePromptBtn', 'folderModeContainer', 'promptModeContainer', 'promptSearchInput',
    'toggleAddPanelBtn', 'addConversationPanel', 'exportBtn', 'importBtn', 'importFile',
    'syncBookmarksToggle', 'syncBookmarksLabel', 'syncPromptsLabel', 'githubLink', 'kofiBtn',
  ];

  function boot(lastMode) {
    document.body.innerHTML = IDS.map((id) => `<div id="${id}"></div>`).join('')
      + '<div class="mode-toggle-pill"></div>';
    global.loadData = jest.fn((defaults, cb) => cb({ ...defaults }));
    global.saveData = jest.fn((data, cb) => cb && cb());
    global.resyncBookmarksIfStale = jest.fn();
    global.displayPrompts = jest.fn((cb) => cb && cb());
    window.displayFolders = jest.fn((_open, _term, cb) => cb && cb());
    window.markPopupRendered = jest.fn();
    window.afterFirstRender = jest.fn();
    delete window.foldersRendered;
    chrome.storage.local.get = jest.fn((_k, cb) => cb(lastMode ? { lastMode } : {}));
    chrome.storage.sync.get = jest.fn((_k, cb) => cb({ syncBookmarksEnabled: true }));
    window.initPopupCommon({ exportFilename: 'b.json' });
  }
  afterEach(() => {
    delete global.resyncBookmarksIfStale;
    delete global.displayPrompts;
    delete window.afterFirstRender;
    delete window.markPopupRendered;
  });

  test('Folder mode renders the folders only, then reports the first render', () => {
    boot('folder');
    expect(window.displayFolders).toHaveBeenCalledTimes(1);
    expect(global.displayPrompts).not.toHaveBeenCalled();
    expect(window.markPopupRendered).toHaveBeenCalledTimes(1);
  });

  test('Prompt mode renders the prompts only; the folders wait for Folder mode', () => {
    boot('prompt');
    expect(global.displayPrompts).toHaveBeenCalledTimes(1);
    expect(window.displayFolders).not.toHaveBeenCalled();
    expect(window.markPopupRendered).toHaveBeenCalledTimes(1);

    document.getElementById('modeFolderBtn').click();
    expect(window.displayFolders).toHaveBeenCalledTimes(1);
    document.getElementById('modePromptBtn').click();
    document.getElementById('modeFolderBtn').click();
    expect(window.displayFolders).toHaveBeenCalledTimes(1);
  });

  // The side panel lays the shown container out from popup.css (#119); an
  // inline 'block' would override that, so showing one only clears 'none'.
  test('switching modes hides with an inline none and shows with no inline display', () => {
    boot('folder');
    const folder = document.getElementById('folderModeContainer');
    const prompt = document.getElementById('promptModeContainer');
    document.getElementById('modePromptBtn').click();
    expect([folder.style.display, prompt.style.display]).toEqual(['none', '']);
    document.getElementById('modeFolderBtn').click();
    expect([folder.style.display, prompt.style.display]).toEqual(['', 'none']);
  });

  // An import or a save made while Prompt mode shows renders the folders
  // already (displayFolders sets window.foldersRendered); the first visit to
  // Folder mode must not build them a second time.
  test('a render made by another path while in Prompt mode counts', () => {
    boot('prompt');
    window.foldersRendered = true;   // what the real displayFolders sets
    document.getElementById('modeFolderBtn').click();
    expect(window.displayFolders).not.toHaveBeenCalled();
  });

  test('the bookmark mirror is only checked, and only after the first render', () => {
    boot('folder');
    expect(global.resyncBookmarksIfStale).not.toHaveBeenCalled();
    expect(window.afterFirstRender).toHaveBeenCalledWith(global.resyncBookmarksIfStale);
    expect(chrome.bookmarks.create).not.toHaveBeenCalled();
  });

  test('the sort menu reads sortPref alone, without a full loadData', () => {
    chrome.storage.sync.get = jest.fn((_k, cb) => cb({ sortPref: 'alphaAsc' }));
    document.body.innerHTML = '';
    boot('folder');
    const sortReads = chrome.storage.sync.get.mock.calls.filter((c) => Array.isArray(c[0]) && c[0].includes('sortPref'));
    expect(sortReads).toHaveLength(1);
    expect(global.loadData).not.toHaveBeenCalled();
  });
});
