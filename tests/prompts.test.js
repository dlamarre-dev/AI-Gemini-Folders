// The prompt library as a folder tree (4.9.0 / 1.10.0): rendering through the
// shared folder tree (folders.js) with the PROMPTS store, the prompt rows and
// their actions, inline autosave keyed by id, the save form with its folder
// picker rules, and switching body sync on with its conflict question.

const utils = require('../src/utils');

// In the popup, utils.js is a classic script loaded first, so its helpers are
// globals. Jest has no such loader — provide them, except the storage pair,
// which every test replaces with its own in-memory store.
for (const [name, value] of Object.entries(utils)) {
  if (name !== 'loadData' && name !== 'saveData') global[name] = value;
}
require('../src/folders');
const { resetAutosaveState, PROMPTS, enablePromptBodySync } = require('../src/prompts');

// Library spec → { promptTree, promptBodies }.
//   lib({ General: { A: { text: 'a', timestamp: 1 } } }, { pinned: ['General'] })
// A prompt with text: null has its body on another browser.
function lib(folders, { parents = {}, pinned = [] } = {}) {
  const tree = { folders: {}, parents, pinned };
  const bodies = {};
  for (const [folder, prompts] of Object.entries(folders)) {
    tree.folders[folder] = [];
    for (const [title, p] of Object.entries(prompts)) {
      const id = 'id-' + title;
      tree.folders[folder].push({ id, title, timestamp: p.timestamp || 0 });
      if (p.text !== null) bodies[id] = { text: p.text, updatedAt: p.updatedAt || 0 };
    }
  }
  return { promptTree: tree, promptBodies: bodies };
}

// Stateful storage, like the real thing. async: callbacks land on a later
// tick, which is what exposes ordering bugs (CLAUDE.md §7).
function setupStorage(library, { async = false, openPromptFolders, openPrompts = [], promptSortPref = 'dateDesc', ok = true } = {}) {
  const store = {
    ...JSON.parse(JSON.stringify(library)),
    openPromptFolders: openPromptFolders || Object.keys(library.promptTree.folders),
    openPrompts: [...openPrompts],
    promptSortPref,
  };
  const later = (fn) => (async ? setTimeout(fn, 0) : fn());
  global.loadData = jest.fn((defaults, cb) => later(() => {
    const snap = JSON.parse(JSON.stringify(store));
    cb({
      ...defaults,
      ...snap,
      promptLibraryOk: ok,
      prompts: utils.flattenPromptLibrary(snap.promptTree, snap.promptBodies),
    });
  }));
  global.saveData = jest.fn((data, cb) => later(() => {
    Object.assign(store, JSON.parse(JSON.stringify(data)));
    if (cb) cb(null);
  }));
  return store;
}

const listEl = () => document.getElementById('promptList');
const titles = () => [...listEl().querySelectorAll('.prompt-title')].map((el) => el.textContent);
const folderNames = () => [...listEl().querySelectorAll(':scope > .folder')].map((el) => el.dataset.folderName);
const itemByTitle = (title) =>
  [...listEl().querySelectorAll('.prompt-item')].find((it) => it.querySelector('.prompt-title').textContent === title);
const firstItem = () => listEl().querySelector('.prompt-item');
const flush = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 12; i++) await flush(); };
const bodyOf = (store, title) => store.promptBodies['id-' + title];
const entryTitles = (store, folder) => store.promptTree.folders[folder].map((e) => e.title);

function render(searchValue = '') {
  document.getElementById('promptSearchInput').value = searchValue;
  window.displayPrompts();
}

afterEach(() => { jest.useRealTimers(); });

beforeEach(() => {
  resetAutosaveState();
  window.lastClickedFolder = {};
  global.window.showCustomModal = jest.fn();
  document.body.innerHTML = `
    <input id="promptSearchInput" value="" />
    <input id="promptFolder" value="" />
    <div id="promptList"></div>`;
});

// ---------------------------------------------------------------------------

describe('prompt folders — rendering', () => {
  test('prompts render inside their folder, newest first', () => {
    setupStorage(lib({ General: {
      A: { text: '', timestamp: 100 }, B: { text: '', timestamp: 300 }, C: { text: '', timestamp: 200 },
    } }));
    render();
    expect(folderNames()).toEqual(['General']);
    expect(titles()).toEqual(['B', 'C', 'A']);
  });

  test('an edit counts as recent for "newest first"', () => {
    setupStorage(lib({ General: {
      Old: { text: '', timestamp: 100, updatedAt: 900 }, New: { text: '', timestamp: 300 },
    } }));
    render();
    expect(titles()).toEqual(['Old', 'New']);
  });

  test('alphaAsc lists by title', () => {
    setupStorage(lib({ General: { B: { text: '' }, A: { text: '' }, C: { text: '' } } }), { promptSortPref: 'alphaAsc' });
    render();
    expect(titles()).toEqual(['A', 'B', 'C']);
  });

  test('pinned FOLDERS float to the top, before a dotted divider', () => {
    setupStorage(lib({
      General: { Recent: { text: '', timestamp: 500 } },
      Important: { Daily: { text: '', timestamp: 1 } },
    }, { pinned: ['Important'] }));
    render();
    expect(folderNames()).toEqual(['Important', 'General']);
    const children = [...listEl().children];
    const divider = children.findIndex((c) => c.classList.contains('pin-divider'));
    expect(divider).toBe(1);
  });

  test('prompt rows carry no pin of their own any more', () => {
    setupStorage(lib({ General: { A: { text: 't' } } }));
    render();
    expect(firstItem().querySelector('.pin-btn')).toBeNull();
    expect(firstItem().classList.contains('prompt-item--pinned')).toBe(false);
  });

  test('sub-folders nest, and prompt folders offer no tab group', () => {
    setupStorage(lib({ Work: { W: { text: 'w' } }, Mail: { M: { text: 'm' } } }, { parents: { Mail: 'Work' } }));
    render();
    expect(folderNames()).toEqual(['Work']);
    expect(listEl().querySelector('.folder--child').dataset.folderName).toBe('Mail');
    expect(listEl().querySelector('.open-group-btn')).toBeNull();
  });

  test('a closed folder builds its rows on first opening', () => {
    setupStorage(lib({ General: { A: { text: 'a' } } }), { openPromptFolders: [] });
    render();
    expect(titles()).toEqual([]);
    listEl().querySelector('.folder-header').click();
    expect(titles()).toEqual(['A']);
  });

  test('clicking a folder names it in the save form', () => {
    setupStorage(lib({ Work: {}, Mail: {} }, { parents: { Mail: 'Work' } }));
    render();
    listEl().querySelector('.folder--child .folder-header').click();
    expect(document.getElementById('promptFolder').value).toBe('Work/Mail');
  });

  test('renders the empty-state hint for an empty library', () => {
    setupStorage(lib({}));
    render();
    expect(listEl().textContent).toContain('promptNoSavedYet');
  });
});

describe('prompt folders — search', () => {
  beforeEach(() => {
    setupStorage(lib({
      General: { Welcome: { text: 'hello world', timestamp: 2 }, Other: { text: 'nothing here', timestamp: 1 } },
      Recipes: { Pasta: { text: 'boil water' } },
    }, { pinned: ['Recipes'] }), { openPromptFolders: [] });
  });

  test('matches on the title, opening the folder', () => {
    render('welc');
    expect(titles()).toEqual(['Welcome']);
  });

  test('matches on the prompt body', () => {
    render('world');
    expect(titles()).toEqual(['Welcome']);
  });

  test('a folder name match shows all of its prompts', () => {
    render('recip');
    expect(titles()).toEqual(['Pasta']);
  });

  test('a miss says so, without claiming the library is empty', () => {
    render('zzz');
    expect(listEl().querySelectorAll('.prompt-item')).toHaveLength(0);
    expect(listEl().textContent).toContain('noResults');
    expect(listEl().textContent).not.toContain('promptNoSavedYet');
  });

  test('suppresses the pinned divider while searching', () => {
    render('o');
    expect(listEl().querySelector('.pin-divider')).toBeNull();
  });
});

// ---------------------------------------------------------------------------

describe('prompt rows — actions', () => {
  test('delete removes the entry and its body after confirmation', async () => {
    window.showCustomModal.mockResolvedValue(true);
    const store = setupStorage(lib({ General: { MyPrompt: { text: 't' }, Keep: { text: 'k' } } }));
    render();
    itemByTitle('MyPrompt').querySelector('.delete-btn').click();
    await settle();
    expect(entryTitles(store, 'General')).toEqual(['Keep']);
    expect(bodyOf(store, 'MyPrompt')).toBeUndefined();
    expect(bodyOf(store, 'Keep')).toBeDefined();
  });

  test('delete is a no-op when cancelled', async () => {
    window.showCustomModal.mockResolvedValue(false);
    setupStorage(lib({ General: { MyPrompt: { text: 't' } } }));
    render();
    firstItem().querySelector('.delete-btn').click();
    await settle();
    expect(global.saveData).not.toHaveBeenCalled();
  });

  // The reason prompts got ids: a rename touches the synced tree only, so a
  // body held on another browser stays attached.
  test('rename changes the title only — same id, bodies untouched', async () => {
    window.showCustomModal.mockResolvedValue('Renamed');
    const store = setupStorage(lib({ General: { MyPrompt: { text: 't' } } }));
    render();
    firstItem().querySelector('.edit-btn').click();
    await settle();
    expect(store.promptTree.folders.General).toEqual([{ id: 'id-MyPrompt', title: 'Renamed', timestamp: 0 }]);
    expect(global.saveData.mock.calls.at(-1)[0].promptBodies).toBeUndefined();
    expect(bodyOf(store, 'MyPrompt').text).toBe('t');
  });

  test('renaming onto an existing title replaces that prompt only after confirmation', async () => {
    window.showCustomModal.mockResolvedValueOnce('Other').mockResolvedValueOnce(true);
    const store = setupStorage(lib({ General: { MyPrompt: { text: 'fresh', timestamp: 2 }, Other: { text: 'stale', timestamp: 1 } } }));
    render();
    itemByTitle('MyPrompt').querySelector('.edit-btn').click();
    await settle();
    expect(entryTitles(store, 'General')).toEqual(['Other']);
    expect(store.promptTree.folders.General[0].id).toBe('id-MyPrompt');
    expect(bodyOf(store, 'Other')).toBeUndefined();
  });

  test('editing the textarea auto-saves the body after the debounce', async () => {
    jest.useFakeTimers();
    const store = setupStorage(lib({ General: { MyPrompt: { text: 'old' } } }));
    render();
    const ta = firstItem().querySelector('.prompt-text-edit');
    ta.value = 'new body';
    ta.dispatchEvent(new Event('input'));
    jest.advanceTimersByTime(600); // PROMPT_DELAY.AUTOSAVE
    for (let i = 0; i < 4; i++) await Promise.resolve();
    expect(bodyOf(store, 'MyPrompt').text).toBe('new body');
    expect(bodyOf(store, 'MyPrompt').updatedAt).toBeGreaterThan(0);
    // A body edit never rewrites the synced tree.
    expect(global.saveData.mock.calls.at(-1)[0].promptTree).toBeUndefined();
  });

  test('an unsaved edit is committed when the textarea loses focus', async () => {
    const store = setupStorage(lib({ General: { MyPrompt: { text: 'old' } } }));
    render();
    const ta = firstItem().querySelector('.prompt-text-edit');
    ta.value = 'typed but not yet debounced';
    ta.dispatchEvent(new Event('input'));
    ta.dispatchEvent(new Event('blur'));
    await settle();
    expect(bodyOf(store, 'MyPrompt').text).toBe('typed but not yet debounced');
  });

  test('an unsaved edit is committed when the popup is dismissed', async () => {
    const store = setupStorage(lib({ General: { MyPrompt: { text: 'old' } } }));
    render();
    const ta = firstItem().querySelector('.prompt-text-edit');
    ta.value = 'unsaved on close';
    ta.dispatchEvent(new Event('input'));
    window.dispatchEvent(new Event('pagehide'));
    await settle();
    expect(bodyOf(store, 'MyPrompt').text).toBe('unsaved on close');
  });

  test('an unsaved edit survives a rename', async () => {
    const store = setupStorage(lib({ General: { MyPrompt: { text: 'old' } } }));
    window.showCustomModal.mockResolvedValue('Renamed');
    render();
    const ta = firstItem().querySelector('.prompt-text-edit');
    ta.value = 'edited then renamed';
    ta.dispatchEvent(new Event('input'));
    firstItem().querySelector('.edit-btn').click();
    await settle();
    expect(entryTitles(store, 'General')).toEqual(['Renamed']);
    expect(bodyOf(store, 'MyPrompt').text).toBe('edited then renamed');
  });

  test('an unsaved edit survives a re-render (search, mode switch)', async () => {
    const store = setupStorage(lib({ General: { MyPrompt: { text: 'old' } } }));
    render();
    const ta = firstItem().querySelector('.prompt-text-edit');
    ta.value = 'edited then re-rendered';
    ta.dispatchEvent(new Event('input'));
    render('my');
    await settle();
    expect(bodyOf(store, 'MyPrompt').text).toBe('edited then re-rendered');
  });

  test('toggling the header persists the open state by id', () => {
    setupStorage(lib({ General: { MyPrompt: { text: 't' } } }));
    render();
    firstItem().querySelector('.prompt-header').click();
    expect(global.saveData.mock.calls.at(-1)[0].openPrompts).toEqual(['id-MyPrompt']);
  });

  test('a prompt dropped on another folder moves there, and that folder opens', async () => {
    const store = setupStorage(lib({ General: { MyPrompt: { text: 't' } }, Work: {} }), { openPromptFolders: ['General'] });
    render();
    PROMPTS.dropEntry({ kind: 'prompt', sourceFolder: 'General', id: 'id-MyPrompt' }, 'Work');
    await settle();
    expect(entryTitles(store, 'General')).toEqual([]);
    expect(entryTitles(store, 'Work')).toEqual(['MyPrompt']);
    expect(store.openPromptFolders).toContain('Work');
  });
});

describe('a prompt whose text is on another browser', () => {
  test('shows its title with a hint, and nothing to insert or copy', () => {
    setupStorage(lib({ General: { Elsewhere: { text: null } } }));
    render();
    const item = firstItem();
    expect(item.classList.contains('prompt-item--elsewhere')).toBe(true);
    expect(item.querySelector('.prompt-text-edit').placeholder).toBe('promptBodyElsewhere');
    expect(item.querySelector('.prompt-insert-btn').disabled).toBe(true);
    expect(item.querySelector('.prompt-copy-btn').disabled).toBe(true);
  });

  test('typing gives it a body in this browser', async () => {
    const store = setupStorage(lib({ General: { Elsewhere: { text: null } } }));
    render();
    const ta = firstItem().querySelector('.prompt-text-edit');
    ta.value = 'local text';
    ta.dispatchEvent(new Event('input'));
    expect(firstItem().querySelector('.prompt-insert-btn').disabled).toBe(false);
    ta.dispatchEvent(new Event('blur'));
    await settle();
    expect(bodyOf(store, 'Elsewhere').text).toBe('local text');
  });
});

describe('deleting a prompt folder', () => {
  test('a folder holding prompts asks first, then drops their bodies too', async () => {
    window.showCustomModal.mockResolvedValue(true);
    const store = setupStorage(lib({ General: { Keep: { text: 'k' } }, Old: { Gone: { text: 'g' } } }));
    render();
    [...listEl().querySelectorAll(':scope > .folder')].find((f) => f.dataset.folderName === 'Old')
      .querySelector('.folder-header .delete-btn').click();
    await settle();
    expect(window.showCustomModal.mock.calls[0][0].title).toBe('confirmDeletePromptFolder');
    expect(Object.keys(store.promptTree.folders)).toEqual(['General']);
    expect(bodyOf(store, 'Gone')).toBeUndefined();
    expect(bodyOf(store, 'Keep')).toBeDefined();
  });
});

// ---------------------------------------------------------------------------

describe('the add-prompt form', () => {
  function wireForm(library, opts) {
    document.body.innerHTML += `
      <input id="promptTitle" value="" />
      <textarea id="promptText"></textarea>
      <button id="savePromptBtn"></button>
      <input type="checkbox" id="syncPromptsToggle" />
      <div id="promptStatus"></div>
      <button id="toggleAddPromptPanelBtn"></button>
      <div id="addPromptPanel"></div>
      <button id="newPromptFolderBtn"></button>
      <button id="promptSortToggleBtn"></button>
      <div id="promptSortMenu"></div>`;
    chrome.storage.local.get.mockImplementation((_k, cb) => cb({}));
    chrome.storage.sync.get.mockImplementation((_k, cb) => cb({}));
    const store = setupStorage(library, opts);
    window.initPromptsUI();
    return store;
  }
  const fill = (title, folder, text) => {
    document.getElementById('promptTitle').value = title;
    document.getElementById('promptFolder').value = folder;
    document.getElementById('promptText').value = text;
    document.getElementById('savePromptBtn').click();
  };

  test('saves into the folder named by its path', async () => {
    const store = wireForm(lib({ Work: {}, Mail: {} }, { parents: { Mail: 'Work' } }));
    fill('Reply', 'Work/Mail', 'Dear…');
    await settle();
    expect(entryTitles(store, 'Mail')).toEqual(['Reply']);
    const id = store.promptTree.folders.Mail[0].id;
    expect(store.promptBodies[id].text).toBe('Dear…');
    expect(store.openPromptFolders).toEqual(expect.arrayContaining(['Work', 'Mail']));
  });

  test('an empty folder field saves into General, created if missing', async () => {
    const store = wireForm(lib({}));
    fill('First', '', 'body');
    await settle();
    expect(entryTitles(store, 'defaultFolder')).toEqual(['First']);
  });

  test('a folder that does not exist is refused, not created', async () => {
    const store = wireForm(lib({ Work: {} }));
    fill('X', 'Nope', 'body');
    await settle();
    expect(global.saveData).not.toHaveBeenCalled();
    expect(Object.keys(store.promptTree.folders)).toEqual(['Work']);
    expect(document.getElementById('promptStatus').textContent).toBe('errorFolderNotFound');
  });

  test('a reserved prompt title is refused instead of silently vanishing', async () => {
    wireForm(lib({}));
    fill('__proto__', '', 'body');
    await settle();
    expect(global.saveData).not.toHaveBeenCalled();
    expect(document.getElementById('promptStatus').textContent).toBe('reservedNameError');
  });

  test('an untitled prompt gets the localized default title', async () => {
    const store = wireForm(lib({ General: {} }));
    fill('', 'General', 'body');
    await settle();
    expect(entryTitles(store, 'General')).toEqual(['untitledPrompt']);
  });

  test('nothing is written over a library that could not be read', async () => {
    wireForm(lib({ General: {} }), { ok: false });
    fill('X', 'General', 'body');
    await settle();
    expect(global.saveData).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------

describe('autosave ordering with asynchronous storage', () => {
  test('an edit is not resurrected by a delete of another prompt', async () => {
    const store = setupStorage(lib({ General: { MyPrompt: { text: 'old', timestamp: 1 }, Other: { text: 'o', timestamp: 2 } } }), { async: true });
    window.showCustomModal.mockResolvedValue(true);
    render();
    await settle();
    const ta = itemByTitle('MyPrompt').querySelector('.prompt-text-edit');
    ta.value = 'edited';
    ta.dispatchEvent(new Event('input'));
    ta.dispatchEvent(new Event('blur'));
    itemByTitle('Other').querySelector('.delete-btn').click();
    await settle();

    expect(bodyOf(store, 'MyPrompt').text).toBe('edited');
    expect(bodyOf(store, 'Other')).toBeUndefined();
  });

  test('an edit is not lost to a rename that runs right after the blur', async () => {
    const store = setupStorage(lib({ General: { MyPrompt: { text: 'old' } } }), { async: true });
    window.showCustomModal.mockResolvedValue('Renamed');
    render();
    await settle();
    const ta = firstItem().querySelector('.prompt-text-edit');
    ta.value = 'edited';
    ta.dispatchEvent(new Event('input'));
    ta.dispatchEvent(new Event('blur'));
    firstItem().querySelector('.edit-btn').click();
    await settle();

    expect(bodyOf(store, 'MyPrompt').text).toBe('edited');
    expect(entryTitles(store, 'General')).toEqual(['Renamed']);
  });

  test('two flushes in a row do not race each other', async () => {
    const store = setupStorage(lib({ General: { MyPrompt: { text: 'old' } } }), { async: true });
    render();
    await settle();
    const ta = firstItem().querySelector('.prompt-text-edit');
    ta.value = 'first';
    ta.dispatchEvent(new Event('input'));
    ta.dispatchEvent(new Event('blur'));
    ta.value = 'second';
    ta.dispatchEvent(new Event('input'));
    ta.dispatchEvent(new Event('blur'));
    await settle();

    expect(bodyOf(store, 'MyPrompt').text).toBe('second');
  });
});

describe('prompt titles that collide with Object.prototype', () => {
  test.each(['toString', 'valueOf', 'hasOwnProperty', 'constructor'])(
    'a prompt named %s round-trips like any other', async (name) => {
      const store = setupStorage(lib({ General: { [name]: { text: 'body' } } }), { async: true });
      window.showCustomModal.mockResolvedValue('Renamed');
      render();
      await settle();
      expect(titles()).toContain(name);
      firstItem().querySelector('.edit-btn').click();
      await settle();
      expect(entryTitles(store, 'General')).toEqual(['Renamed']);
    });
});

// ---------------------------------------------------------------------------

describe('switching body sync on', () => {
  const cloud = (bodies) => {
    chrome.storage.sync.get.mockImplementation((_k, cb) => cb({ pbcN: 1, pbc0: `C:${JSON.stringify(bodies)}` }));
  };

  test('with no conflict, both sides are merged into the cloud without asking', async () => {
    setupStorage(lib({ General: { A: { text: 'a' }, B: { text: 'b' } } }));
    cloud({ 'id-B': { text: 'b', updatedAt: 1 } });
    await expect(enablePromptBodySync()).resolves.toBe(true);
    expect(window.showCustomModal).not.toHaveBeenCalled();
    const saved = global.saveData.mock.calls.at(-1)[0];
    expect(saved.syncPromptBodies).toBe(true);
    expect(Object.keys(saved.promptBodies).sort()).toEqual(['id-A', 'id-B']);
  });

  test('a conflict asks which side to keep, showing both dates', async () => {
    setupStorage(lib({ General: { A: { text: 'local', updatedAt: Date.UTC(2026, 10, 2) } } }));
    cloud({ 'id-A': { text: 'cloud', updatedAt: Date.UTC(2026, 10, 1) } });
    window.showCustomModal.mockResolvedValue('local');

    await expect(enablePromptBodySync()).resolves.toBe(true);

    const modal = window.showCustomModal.mock.calls[0][0];
    expect(modal.type).toBe('choice');
    expect(modal.choices.map((c) => c.value)).toEqual(['cloud', 'local']);
    expect(modal.choices[0].label).toContain('syncConflictUseCloud');
    expect(global.saveData.mock.calls.at(-1)[0].promptBodies['id-A'].text).toBe('local');
  });

  test('cancelling the question writes nothing and leaves sync off', async () => {
    setupStorage(lib({ General: { A: { text: 'local' } } }));
    cloud({ 'id-A': { text: 'cloud' } });
    window.showCustomModal.mockResolvedValue(null);

    await expect(enablePromptBodySync()).resolves.toBe(false);
    expect(global.saveData).not.toHaveBeenCalled();
  });
});
