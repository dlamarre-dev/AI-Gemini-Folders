// Saving a conversation by dropping a link from the page, and the title that
// must describe the address actually saved (GF 5.0.1 / AF 1.10.4).
//
// Both came from one uninstall comment against GF 4.9.0: "I have to remember to
// force refresh before clicking add convo. Plus I can't drag and drop,
// especially from search in Gemini."

const utils = require('../src/utils');
const { readDroppedLink, isConversationLink } = utils;

// utils.js is a classic script in the popup: its helpers are globals there.
for (const name of ['hasEntry', 'isSafeUrl', 'normalizeUrl', 'resolveFolderPath', 'resolveExistingFolder',
  'folderDisplayPath', 'folderOpenPath', 'getFolderParent', 'getFolderAncestors', 'MAX_FOLDER_DEPTH',
  'compareNames', 'readDroppedLink', 'isUnsafeKey']) {
  global[name] = utils[name];
}

require('../src/popup-core');
const { displayFolders } = require('../src/folders');

const flush = async (turns = 30) => { for (let i = 0; i < turns; i++) await Promise.resolve(); };

// jsdom has no DataTransfer: a stand-in that answers getData per type, with
// `types` listing what it holds, as the browser's does.
function transfer(data) {
  return { types: Object.keys(data), getData: (t) => data[t] || '' };
}

// ---------------------------------------------------------------------------
// readDroppedLink
// ---------------------------------------------------------------------------

describe('readDroppedLink', () => {
  test('Chromium: the URL from text/uri-list, the title from the anchor in text/html', () => {
    const link = readDroppedLink(transfer({
      'text/uri-list': 'https://gemini.google.com/app/abc123',
      'text/html': '<meta charset="utf-8"><a href="https://gemini.google.com/app/abc123"><div>Refactor Node.js API</div><div>Pinned</div></a>',
      'text/plain': 'https://gemini.google.com/app/abc123',
    }));
    expect(link).toEqual({ url: 'https://gemini.google.com/app/abc123', title: 'Refactor Node.js API' });
  });

  test('Firefox: text/x-moz-url carries the URL and the title on two lines', () => {
    const link = readDroppedLink(transfer({
      'text/x-moz-url': 'https://gemini.google.com/app/abc123\nDebug React hook',
    }));
    expect(link).toEqual({ url: 'https://gemini.google.com/app/abc123', title: 'Debug React hook' });
  });

  test('uri-list comment lines are skipped', () => {
    const link = readDroppedLink(transfer({ 'text/uri-list': '# from the page\r\nhttps://claude.ai/chat/1' }));
    expect(link.url).toBe('https://claude.ai/chat/1');
  });

  test('a bare URL as text/plain is accepted, with no title', () => {
    expect(readDroppedLink(transfer({ 'text/plain': '  https://chatgpt.com/c/42  ' })))
      .toEqual({ url: 'https://chatgpt.com/c/42', title: '' });
  });

  test('plain text that is not a lone URL is not a link', () => {
    expect(readDroppedLink(transfer({ 'text/plain': 'see https://chatgpt.com/c/42 later' }))).toBeNull();
  });

  test('a non-web scheme is refused', () => {
    expect(readDroppedLink(transfer({ 'text/uri-list': 'javascript:alert(1)' }))).toBeNull();
    expect(readDroppedLink(transfer({ 'text/x-moz-url': 'file:///etc/passwd\nx' }))).toBeNull();
  });

  test('nothing usable, or no transfer at all', () => {
    expect(readDroppedLink(transfer({}))).toBeNull();
    expect(readDroppedLink(null)).toBeNull();
  });
});

describe('readDroppedLink: icon fonts are not titles', () => {
  const dt = (data) => ({ getData: (t) => data[t] || '' });
  const url = 'https://gemini.google.com/app/abc';

  // Gemini's search results: the row starts with a Material icon whose
  // ligature name is its text content.
  test('an icon element in the link is skipped', () => {
    const html = `<a href="${url}"><mat-icon class="mat-icon google-symbols">chat_bubble</mat-icon><span>Trip to Lisbon</span></a>`;
    expect(readDroppedLink(dt({ 'text/uri-list': url, 'text/html': html })).title).toBe('Trip to Lisbon');
  });

  test('a bare ligature name on its own line is skipped too', () => {
    const html = `<a href="${url}"><div>chat_bubble</div><div>Trip to Lisbon</div></a>`;
    expect(readDroppedLink(dt({ 'text/uri-list': url, 'text/html': html })).title).toBe('Trip to Lisbon');
    expect(readDroppedLink(dt({ 'text/x-moz-url': `${url}\nchat_bubble\nTrip to Lisbon` })).title).toBe('Trip to Lisbon');
  });

  test('an ordinary one-word title is kept', () => {
    expect(readDroppedLink(dt({ 'text/x-moz-url': `${url}\nbudget` })).title).toBe('budget');
  });
});

describe('isConversationLink', () => {
  test('the home page and the new-chat page are not conversations', () => {
    expect(isConversationLink('https://claude.ai/', ['https://claude.ai/new'])).toBe(false);
    expect(isConversationLink('https://claude.ai/new?ref=x', ['https://claude.ai/new'])).toBe(false);
    expect(isConversationLink('https://claude.ai/chat/1', ['https://claude.ai/new'])).toBe(true);
  });

  // Duck.ai serves every chat on "/" and tells them apart by ?chatID= (#131):
  // the kept parameter is what makes it a conversation, not the path.
  test('a conversation identified by its query is still a conversation', () => {
    expect(isConversationLink('https://duck.ai/?chatID=abc', ['https://duck.ai/'])).toBe(true);
    expect(isConversationLink('https://duck.ai/', ['https://duck.ai/'])).toBe(false);
  });

  test('garbage is not a conversation', () => {
    expect(isConversationLink('not a url', [])).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// The title follows the URL
// ---------------------------------------------------------------------------

describe('createTitlePrefill.refreshIfStale', () => {
  let input;
  beforeEach(() => {
    document.body.innerHTML = '<input id="chatTitle" />';
    input = document.getElementById('chatTitle');
  });

  test('re-reads when the tab moved to another address since the prefill', async () => {
    let page = { title: 'Conversation A', url: 'https://gemini.google.com/app/a' };
    const compute = jest.fn(async () => ({ ...page }));
    const run = window.createTitlePrefill(input, compute);
    await run(false);
    expect(input.value).toBe('Conversation A');

    page = { title: 'Conversation B', url: 'https://gemini.google.com/app/b' };
    await run.refreshIfStale('https://gemini.google.com/app/b');
    expect(input.value).toBe('Conversation B');
    expect(compute).toHaveBeenCalledTimes(2);
  });

  test('does not re-read for the same address (tracking parameters aside)', async () => {
    const compute = jest.fn(async () => ({ title: 'A', url: 'https://gemini.google.com/app/a' }));
    const run = window.createTitlePrefill(input, compute);
    await run(false);
    await run.refreshIfStale('https://gemini.google.com/app/a?hl=fr');
    expect(compute).toHaveBeenCalledTimes(1);
  });

  test('never replaces a title the user typed', async () => {
    const compute = jest.fn(async () => ({ title: 'A', url: 'https://gemini.google.com/app/a' }));
    const run = window.createTitlePrefill(input, compute);
    await run(false);
    input.value = 'My own name';
    input.dispatchEvent(new Event('input'));
    await run.refreshIfStale('https://gemini.google.com/app/b');
    expect(input.value).toBe('My own name');
    expect(compute).toHaveBeenCalledTimes(1);
  });

  test('a plain-string compute still works (no address known: always re-read)', async () => {
    const compute = jest.fn(async () => 'Title');
    const run = window.createTitlePrefill(input, compute);
    await run(false);
    await run.refreshIfStale('https://x.test/a');
    expect(input.value).toBe('Title');
    expect(compute).toHaveBeenCalledTimes(2);
  });
});

// ---------------------------------------------------------------------------
// Save button and drop share one write path
// ---------------------------------------------------------------------------

describe('initSaveConversation: Save re-reads a stale title, a drop saves', () => {
  let stored;
  let parents;

  beforeEach(() => {
    document.body.innerHTML = `
      <button id="saveBtn"></button>
      <input id="folderName" value="" />
      <input id="chatTitle" value="" />
      <input id="searchInput" value="" />
      <div id="status"></div>
      <button id="toggleAddPanelBtn"></button>
      <div id="addConversationPanel" style="display:none"></div>`;
    stored = { Work: [], Clients: [] };
    parents = { Clients: 'Work' };
    global.loadData = jest.fn((defaults, cb) =>
      cb({ folders: JSON.parse(JSON.stringify(stored)), folderParents: { ...parents } }));
    global.saveData = jest.fn((data, cb) => { stored = data.folders; cb && cb(); });
    window.showCustomModal = jest.fn().mockResolvedValue(true);
    window.displayFolders = jest.fn();
  });

  const geminiOnly = (tab) => {
    try { return new URL(tab?.url).hostname === 'gemini.google.com' ? 'gemini' : null; } catch { return null; }
  };

  function wire(extra = {}) {
    window.initSaveConversation({
      getSiteKey: geminiOnly,
      unsupportedMessageKey: 'alertNotGemini',
      isConversationLink: (url) => /\/app\/[^/]+/.test(new URL(url).pathname),
      tagSite: false,
      ...extra,
    });
  }

  // The reported bug: the side panel prefilled conversation A's title, the
  // user moved to B in the same tab, and Save paired B's address with A's name.
  test('Save re-reads the title when the tab is now on another conversation', async () => {
    let page = { title: 'Conversation A', url: 'https://gemini.google.com/app/a' };
    const run = window.createTitlePrefill(document.getElementById('chatTitle'), async () => ({ ...page }));
    await run(false);
    wire({ titlePrefill: run });

    page = { title: 'Conversation B', url: 'https://gemini.google.com/app/b' };
    chrome.tabs.query = jest.fn().mockResolvedValue([{ url: page.url }]);
    document.getElementById('saveBtn').click();
    await flush();

    expect(stored.defaultFolder).toEqual([
      expect.objectContaining({ title: 'Conversation B', url: 'https://gemini.google.com/app/b' }),
    ]);
  });

  test('opening the add form refreshes the prefill', async () => {
    const compute = jest.fn(async () => ({ title: 'T', url: 'https://gemini.google.com/app/a' }));
    const run = window.createTitlePrefill(document.getElementById('chatTitle'), compute);
    wire({ titlePrefill: run });
    // initPopupCommon's own toggle listener is not wired here: open it by hand.
    document.getElementById('addConversationPanel').style.display = 'block';
    document.getElementById('toggleAddPanelBtn').click();
    await flush();
    expect(compute).toHaveBeenCalledTimes(1);
  });

  test('a drop on a folder saves the link there, by its exact name', async () => {
    wire();
    await window.saveDroppedLink({ url: 'https://gemini.google.com/app/x', title: 'Dropped' }, 'Clients');
    await flush();
    expect(stored.Clients).toEqual([expect.objectContaining({ title: 'Dropped', url: 'https://gemini.google.com/app/x' })]);
    expect(saveData).toHaveBeenCalledWith(expect.anything(), expect.any(Function), { countSave: true });
    expect(window.displayFolders).toHaveBeenCalledWith(['Work', 'Clients']);
  });

  test('a drop outside every folder goes to the default folder, untitled links get the default title', async () => {
    wire();
    await window.saveDroppedLink({ url: 'https://gemini.google.com/app/x', title: '' }, null);
    await flush();
    expect(stored.defaultFolder).toEqual([expect.objectContaining({ title: 'defaultTitle' })]);
  });

  // ChatGPT and Claude make their sidebar links undraggable; the address bar's
  // site icon still drags, but carries no title. The active tab supplies it.
  test('a drop of the active tab\'s address takes the title Save would use', async () => {
    const compute = jest.fn(async () => ({ title: 'Read from page', url: 'https://gemini.google.com/app/x' }));
    const input = document.getElementById('chatTitle');
    input.value = 'typed by user';
    const run = window.createTitlePrefill(input, compute);
    wire({ titlePrefill: run });
    await window.saveDroppedLink({ url: 'https://gemini.google.com/app/x?hl=fr', title: '' }, 'Work');
    await flush();
    expect(stored.Work).toEqual([expect.objectContaining({ title: 'Read from page' })]);
    expect(input.value).toBe('typed by user');
  });

  test('a drop of another conversation keeps the link\'s own title', async () => {
    const run = window.createTitlePrefill(document.getElementById('chatTitle'),
      async () => ({ title: 'Active tab', url: 'https://gemini.google.com/app/other' }));
    wire({ titlePrefill: run });
    await window.saveDroppedLink({ url: 'https://gemini.google.com/app/x', title: 'Dropped' }, 'Work');
    await flush();
    expect(stored.Work).toEqual([expect.objectContaining({ title: 'Dropped' })]);
  });

  test('a page read that fell back to the generic title does not replace a real link title', async () => {
    const run = window.createTitlePrefill(document.getElementById('chatTitle'),
      async () => ({ title: 'defaultTitle', url: 'https://gemini.google.com/app/x' }));
    wire({ titlePrefill: run });
    await window.saveDroppedLink({ url: 'https://gemini.google.com/app/x', title: 'Dropped' }, 'Work');
    await flush();
    expect(stored.Work).toEqual([expect.objectContaining({ title: 'Dropped' })]);
  });

  test('a link already in the folder is not written again', async () => {
    stored.Work = [{ title: 'Old', url: 'https://gemini.google.com/app/x', timestamp: 1 }];
    wire();
    await window.saveDroppedLink({ url: 'https://gemini.google.com/app/x?hl=en', title: 'New' }, 'Work');
    await flush();
    expect(saveData).not.toHaveBeenCalled();
    expect(document.getElementById('status').textContent).toContain('toastAlreadySaved');
  });

  test('a link to an unsupported site is refused with the usual message', async () => {
    wire();
    await window.saveDroppedLink({ url: 'https://example.com/a', title: 'x' }, 'Work');
    await flush();
    expect(saveData).not.toHaveBeenCalled();
    expect(window.showCustomModal).toHaveBeenCalledWith(expect.objectContaining({ title: 'alertNotGemini' }));
  });

  test('a link to the home or new-chat page is ignored', async () => {
    wire();
    await window.saveDroppedLink({ url: 'https://gemini.google.com/app', title: 'Gemini' }, 'Work');
    await flush();
    expect(saveData).not.toHaveBeenCalled();
    expect(window.showCustomModal).not.toHaveBeenCalled();
  });

  test('a noSave site is refused with its own message', async () => {
    wire({ canSave: () => false, noSaveMessageKey: 'alertNoConversationUrl' });
    await window.saveDroppedLink({ url: 'https://gemini.google.com/app/x', title: 'x' }, 'Work');
    await flush();
    expect(saveData).not.toHaveBeenCalled();
    expect(window.showCustomModal).toHaveBeenCalledWith(expect.objectContaining({ title: 'alertNoConversationUrl' }));
  });
});

// ---------------------------------------------------------------------------
// folders.js: where a link from the page may land
// ---------------------------------------------------------------------------

describe('folders.js: dropping a link from the page', () => {
  beforeEach(() => {
    document.dispatchEvent(new Event('dragend'));   // no drag of ours in flight
    document.body.innerHTML = `
      <input id="searchInput" value="" />
      <div id="folderList"></div>
      <div id="noResults" style="display:none"></div>
      <input id="folderName" value="" />
      <input id="elsewhere" />`;
    global.loadData = jest.fn((defaults, cb) => cb({
      folders: { Work: [{ title: 'W', url: 'https://gemini.google.com/app/w', timestamp: 1 }], Clients: [] },
      pinnedFolders: [], openFolders: ['Work'], folderParents: {},
    }));
    global.saveData = jest.fn((data, cb) => cb && cb());
    window.saveDroppedLink = jest.fn();
    displayFolders(['Work']);
  });

  const linkData = { 'text/uri-list': 'https://gemini.google.com/app/new1', 'text/html': '<a href="https://gemini.google.com/app/new1">New one</a>' };
  const fire = (el, type, data = linkData) => {
    const e = new Event(type, { bubbles: true, cancelable: true });
    e.dataTransfer = { ...transfer(data), dropEffect: '' };
    el.dispatchEvent(e);
    return e;
  };
  const folderEl = (name) => document.querySelector(`.folder[data-folder-name="${name}"]`);

  test('over a conversation folder: highlighted, and the drop hands the link to the save flow', () => {
    const over = fire(folderEl('Clients'), 'dragover');
    expect(over.defaultPrevented).toBe(true);
    expect(folderEl('Clients').classList.contains('drag-over')).toBe(true);

    fire(folderEl('Clients'), 'drop');
    expect(window.saveDroppedLink).toHaveBeenCalledWith(
      { url: 'https://gemini.google.com/app/new1', title: 'New one' }, 'Clients');
  });

  test('in the empty part of the list: the default folder (null)', () => {
    const list = document.getElementById('folderList');
    expect(fire(list, 'dragover').defaultPrevented).toBe(true);
    fire(list, 'drop');
    expect(window.saveDroppedLink).toHaveBeenCalledWith(expect.objectContaining({ url: 'https://gemini.google.com/app/new1' }), null);
  });

  // Outside the list the browser keeps its own behaviour: a URL dropped on an
  // input is pasted into it, as a user would expect.
  test('outside the conversation list nothing is intercepted', () => {
    const e = fire(document.getElementById('elsewhere'), 'dragover');
    expect(e.defaultPrevented).toBe(false);
    fire(document.getElementById('elsewhere'), 'drop');
    expect(window.saveDroppedLink).not.toHaveBeenCalled();
  });

  // Perplexity and Qwen start their own sidebar drag with no URL in it
  // (application/vnd.pdnd, application/json): the panel must not react.
  test('a drag from the page that carries no link is not offered a drop', () => {
    for (const data of [{ 'application/vnd.pdnd': '' }, { 'application/json': '{}' }, { 'text/plain': 'some text' }]) {
      for (const target of [folderEl('Clients'), document.getElementById('folderList')]) {
        const over = fire(target, 'dragover', data);
        expect(over.defaultPrevented).toBe(false);
      }
      expect(folderEl('Clients').classList.contains('drag-over')).toBe(false);
    }
  });

  // Our own rows are <a> elements, so they carry text/uri-list too: the drag
  // state set on dragstart is what keeps a move from becoming a second save.
  test('a drag of our own row is a move, not a link from the page', () => {
    const row = folderEl('Work').querySelector('.chat-item');
    const start = new Event('dragstart', { bubbles: true, cancelable: true });
    start.dataTransfer = { setData: () => {}, getData: () => '', types: [] };
    row.dispatchEvent(start);

    fire(folderEl('Clients'), 'drop', {
      'text/uri-list': 'https://gemini.google.com/app/w',
      'text/plain': JSON.stringify({ kind: 'chat', sourceFolder: 'Work', chatUrl: 'https://gemini.google.com/app/w' }),
    });
    expect(window.saveDroppedLink).not.toHaveBeenCalled();
    expect(saveData).toHaveBeenCalled();   // the move itself
  });
});
