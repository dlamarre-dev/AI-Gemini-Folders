const {
  isSafeUrl,
  normalizeUrl,
  loadData,
  saveData,
  mergeImportData,
  flattenPromptLibrary,
} = require('../src/utils');

// extractGeminiTitleLogic now lives in the GF extension overlay
const { extractGeminiTitleLogic } = require('../extensions/gemini-folders/site-config');

// ---------------------------------------------------------------------------
// isSafeUrl
// ---------------------------------------------------------------------------

describe('isSafeUrl', () => {
  test('accepts http URLs', () => {
    expect(isSafeUrl('http://example.com')).toBe(true);
  });

  test('accepts https URLs', () => {
    expect(isSafeUrl('https://gemini.google.com/app/abc')).toBe(true);
  });

  test('rejects javascript: protocol', () => {
    expect(isSafeUrl('javascript:alert(1)')).toBe(false);
  });

  test('rejects data: protocol', () => {
    expect(isSafeUrl('data:text/html,<h1>XSS</h1>')).toBe(false);
  });

  test('rejects ftp: protocol', () => {
    expect(isSafeUrl('ftp://files.example.com')).toBe(false);
  });

  test('rejects plain strings that are not URLs', () => {
    expect(isSafeUrl('not a url')).toBe(false);
  });

  test('rejects empty string', () => {
    expect(isSafeUrl('')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// normalizeUrl
// ---------------------------------------------------------------------------

describe('normalizeUrl', () => {
  test('strips query string', () => {
    expect(normalizeUrl('https://gemini.google.com/app/abc?param=1'))
      .toBe('https://gemini.google.com/app/abc');
  });

  test('strips hash fragment', () => {
    expect(normalizeUrl('https://gemini.google.com/app/abc#section'))
      .toBe('https://gemini.google.com/app/abc');
  });

  test('strips both query string and hash', () => {
    expect(normalizeUrl('https://gemini.google.com/app/abc?a=1&b=2#section'))
      .toBe('https://gemini.google.com/app/abc');
  });

  test('preserves origin and pathname when no params', () => {
    expect(normalizeUrl('https://example.com/path/page'))
      .toBe('https://example.com/path/page');
  });

  test('handles malformed URLs gracefully via fallback', () => {
    expect(normalizeUrl('not-a-url?query#hash')).toBe('not-a-url');
  });

  // Duck.ai (#131): every chat on one path, told apart only by ?chatID=.
  test('keeps a conversation id carried in the query (Duck.ai chatID)', () => {
    const a = 'https://duck.ai/?chatID=5ff1690f-87f5-4fc1-8fc7-7284f3174779';
    const b = 'https://duck.ai/?chatID=0b7c2e4a-1111-4c2d-9e3f-aaaaaaaaaaaa';
    expect(normalizeUrl(a)).toBe(a);
    expect(normalizeUrl(a)).not.toBe(normalizeUrl(b));
  });

  test('drops the other parameters around a kept id, in any order', () => {
    expect(normalizeUrl('https://duck.ai/?utm_source=x&chatID=abc&q=1#top'))
      .toBe('https://duck.ai/?chatID=abc');
    expect(normalizeUrl('https://duck.ai/?chatID=abc&utm_source=x'))
      .toBe(normalizeUrl('https://duck.ai/?utm_source=y&chatID=abc'));
  });

  test('the chat home and a conversation are different entries', () => {
    expect(normalizeUrl('https://duck.ai/')).not.toBe(normalizeUrl('https://duck.ai/?chatID=abc'));
  });

  test('the kept parameter name is case-sensitive, as the site sends it', () => {
    expect(normalizeUrl('https://duck.ai/?chatid=abc')).toBe('https://duck.ai/');
  });
});

// ---------------------------------------------------------------------------
// extractGeminiTitleLogic — runs injected into the page DOM
// ---------------------------------------------------------------------------

describe('extractGeminiTitleLogic', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    document.title = '';
  });

  test('Plan A: returns the official conversation title element', () => {
    document.body.innerHTML =
      '<div data-test-id="conversation-title">My Chat Title</div>';
    expect(extractGeminiTitleLogic('fallback')).toBe('My Chat Title');
  });

  test('Plan B: returns sidebar link text matching current path', () => {
    Object.defineProperty(window, 'location', {
      value: { pathname: '/app/abc123' },
      configurable: true,
    });
    document.body.innerHTML = '<a href="/app/abc123">Sidebar Chat</a>';
    expect(extractGeminiTitleLogic('fallback')).toBe('Sidebar Chat');
  });

  test('Plan C: uses document.title when not in the ignore list', () => {
    Object.defineProperty(window, 'location', {
      value: { pathname: '/app' },
      configurable: true,
    });
    Object.defineProperty(document, 'title', {
      value: 'Refactor API - Gemini',
      configurable: true,
    });
    expect(extractGeminiTitleLogic('fallback')).toBe('Refactor API');
  });

  test('Plan C: skips ignored titles like "Gemini"', () => {
    Object.defineProperty(document, 'title', {
      value: 'Gemini',
      configurable: true,
    });
    // No DOM title element, no sidebar link, no user message — should fall back
    expect(extractGeminiTitleLogic('my fallback')).toBe('my fallback');
  });

  test('Plan D: returns excerpt from first user message', () => {
    Object.defineProperty(document, 'title', {
      value: 'Gemini',
      configurable: true,
    });
    document.body.innerHTML =
      '<div data-message-author-role="user">Help me refactor this function</div>';
    expect(extractGeminiTitleLogic('fallback')).toBe('Help me refactor this function');
  });

  test('Plan D: truncates long user messages at 40 characters', () => {
    Object.defineProperty(document, 'title', {
      value: 'Gemini',
      configurable: true,
    });
    const longMsg = 'This is a very long message that definitely exceeds forty characters';
    document.body.innerHTML =
      `<div data-message-author-role="user">${longMsg}</div>`;
    const result = extractGeminiTitleLogic('fallback');
    expect(result).toBe(longMsg.substring(0, 40) + '...');
  });

  test('returns fallback when no strategy yields a title', () => {
    expect(extractGeminiTitleLogic('my fallback')).toBe('my fallback');
  });
});

// ---------------------------------------------------------------------------
// loadData
// ---------------------------------------------------------------------------

describe('loadData', () => {
  function mockStorage({ sync = {}, local = {} } = {}) {
    chrome.storage.sync.get.mockImplementation((_, cb) => cb(sync));
    chrome.storage.local.get.mockImplementation((_, cb) => cb(local));
  }

  test('returns defaults when storage is empty', (done) => {
    mockStorage();
    loadData({ folders: {}, prompts: {} }, (data) => {
      expect(data.folders).toEqual({});
      expect(data.prompts).toEqual({});
      done();
    });
  });

  test('decompresses folder data from sync storage (legacy single key)', (done) => {
    const folders = { Dev: [{ title: 'Chat', url: 'https://gemini.google.com/app/a', timestamp: 1000 }] };
    mockStorage({ sync: { foldersDataCompressed: `C:${JSON.stringify(folders)}` } });

    loadData({ folders: {} }, (data) => {
      expect(data.folders).toEqual(folders);
      done();
    });
  });

  test('assembles folder data from chunked sync keys', (done) => {
    const folders = { Dev: [{ title: 'Chat', url: 'https://gemini.google.com/app/a', timestamp: 1000 }] };
    const compressed = `C:${JSON.stringify(folders)}`;
    const mid = Math.floor(compressed.length / 2);
    mockStorage({ sync: { fdcN: 2, fdc0: compressed.slice(0, mid), fdc1: compressed.slice(mid) } });

    loadData({ folders: {} }, (data) => {
      expect(data.folders).toEqual(folders);
      done();
    });
  });

  test('falls back to default folders when decompression returns null', (done) => {
    // 'bad data' does not start with 'C:' so the mock returns null, intentionally
    // triggering the catch branch. Silence the expected console.error for this test.
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockStorage({ sync: { foldersDataCompressed: 'bad data' } });

    loadData({ folders: { placeholder: [] } }, (data) => {
      expect(data.folders).toEqual({ placeholder: [] });
      spy.mockRestore();
      done();
    });
  });

  test('reads the prompt tree from sync and the bodies from local when body sync is off', (done) => {
    const tree = { folders: { General: [{ id: 'a', title: 'My Prompt', timestamp: 1000 }] }, parents: {}, pinned: [] };
    const bodies = { a: { text: 'Hello', updatedAt: 1500 } };
    mockStorage({
      sync:  { ptcN: 1, ptc0: `C:${JSON.stringify(tree)}` },
      local: { promptBodiesCompressed: `C:${JSON.stringify(bodies)}` },
    });

    loadData({ prompts: {} }, (data) => {
      expect(data.promptTree).toEqual(tree);
      expect(data.promptBodies).toEqual(bodies);
      expect(data.promptLibraryOk).toBe(true);
      expect(data.syncPromptBodies).toBe(false);
      expect(data.prompts).toEqual({
        'My Prompt': { id: 'a', folder: 'General', timestamp: 1000, text: 'Hello', updatedAt: 1500 },
      });
      done();
    });
  });

  test('reads the bodies from the pbc chunks when THIS browser syncs them', (done) => {
    const tree = { folders: { General: [{ id: 'a', title: 'Synced', timestamp: 1 }] }, parents: {}, pinned: [] };
    mockStorage({
      sync: { ptcN: 1, ptc0: `C:${JSON.stringify(tree)}`, pbcN: 1, pbc0: `C:${JSON.stringify({ a: { text: 'cloud', updatedAt: 2 } })}` },
      local: { syncPromptBodies: true, promptBodiesCompressed: `C:${JSON.stringify({ a: { text: 'stale local', updatedAt: 1 } })}` },
    });

    loadData({ prompts: {} }, (data) => {
      expect(data.prompts.Synced.text).toBe('cloud');
      done();
    });
  });

  test('a title whose body lives on another browser reads with text null', (done) => {
    const tree = { folders: { General: [{ id: 'a', title: 'Elsewhere', timestamp: 1 }] }, parents: {}, pinned: [] };
    mockStorage({ sync: { ptcN: 1, ptc0: `C:${JSON.stringify(tree)}` } });

    loadData({ prompts: {} }, (data) => {
      expect(data.prompts.Elsewhere.text).toBeNull();
      done();
    });
  });

  test('the legacy prompt keys are no longer read by loadData (the migration owns them)', (done) => {
    mockStorage({
      sync: { syncPromptsEnabled: true, promptsDataCompressed: `C:${JSON.stringify({ Old: { text: 'x' } })}` },
      local: { promptsDataCompressed: `C:${JSON.stringify({ Older: { text: 'y' } })}` },
    });
    loadData({ prompts: {} }, (data) => {
      expect(data.prompts).toEqual({});
      expect(data.promptLibraryOk).toBe(true);
      done();
    });
  });

  test('reads openFolders from local storage', (done) => {
    mockStorage({ local: { openFolders: ['Dev'] } });
    loadData({ openFolders: [] }, (data) => {
      expect(data.openFolders).toEqual(['Dev']);
      done();
    });
  });

  test('local openFolders wins over a stale synced copy', (done) => {
    mockStorage({ sync: { openFolders: ['Old'] }, local: { openFolders: ['New'] } });
    loadData({ openFolders: [] }, (data) => {
      expect(data.openFolders).toEqual(['New']);
      done();
    });
  });

  test('an unreadable prompt tree is reported, not passed off as an empty library', (done) => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockStorage({ sync: { ptcN: 1, ptc0: 'corrupt' } });

    loadData({ prompts: {} }, (data) => {
      expect(data.promptLibraryOk).toBe(false);
      expect(data.promptTree).toEqual({ folders: {}, parents: {}, pinned: [] });
      spy.mockRestore();
      done();
    });
  });

});

// ---------------------------------------------------------------------------
// saveData
// ---------------------------------------------------------------------------

describe('saveData', () => {
  beforeEach(() => {
    // finishSave reads syncBookmarksEnabled and usageStats
    chrome.storage.sync.get.mockImplementation((_, cb) =>
      cb({ syncBookmarksEnabled: false })
    );
    chrome.storage.local.get.mockImplementation((_, cb) =>
      cb({ usageStats: { saves: 0, opens: 0 } })
    );
    chrome.storage.sync.remove.mockImplementation(() => {});
    chrome.storage.local.remove.mockImplementation(() => {});
  });

  function getSyncSetArg() {
    // saveData calls sync.set once for the compressed folder data
    const calls = chrome.storage.sync.set.mock.calls;
    return calls[calls.length - 1]?.[0] ?? {};
  }

  test('compresses folders into sync chunks', (done) => {
    const folders = { Dev: [{ title: 'Chat', url: 'https://gemini.google.com/app/a', timestamp: 1 }] };
    saveData({ folders }, () => {
      const saved = getSyncSetArg();
      expect(saved.fdcN).toBeDefined();
      expect(saved.fdc0).toBeDefined();
      expect(saved.foldersDataCompressed).toBeUndefined(); // legacy key must not be written
      expect(saved.folders).toBeUndefined();
      let assembled = '';
      for (let i = 0; i < saved.fdcN; i++) assembled += (saved['fdc' + i] || '');
      const decompressed = JSON.parse(LZString.decompressFromUTF16(assembled));
      expect(decompressed).toEqual(folders);
      done();
    });
  });

  test('the prompt tree always goes to sync, the bodies to local when body sync is off', (done) => {
    const promptTree = { folders: { General: [{ id: 'a', title: 'P1', timestamp: 1 }] }, parents: {}, pinned: [] };
    const promptBodies = { a: { text: 'text', updatedAt: 1 } };

    saveData({ promptTree, promptBodies }, () => {
      const syncArg = getSyncSetArg();
      expect(JSON.parse(LZString.decompressFromUTF16(syncArg.ptc0))).toEqual(promptTree);
      expect(syncArg.pbcN).toBeUndefined();
      const localSaved = chrome.storage.local.set.mock.calls.find((c) => c[0].promptBodiesCompressed)?.[0];
      expect(JSON.parse(LZString.decompressFromUTF16(localSaved.promptBodiesCompressed))).toEqual(promptBodies);
      done();
    });
  });

  test('the bodies go to the pbc chunks when this browser syncs them', (done) => {
    const promptBodies = { a: { text: 'text', updatedAt: 1 } };
    chrome.storage.local.get.mockImplementation((_, cb) => cb({ syncPromptBodies: true, usageStats: { saves: 0, opens: 0 } }));

    saveData({ promptBodies }, () => {
      const syncArg = getSyncSetArg();
      expect(JSON.parse(LZString.decompressFromUTF16(syncArg.pbc0))).toEqual(promptBodies);
      expect(chrome.storage.local.set.mock.calls.some((c) => c[0].promptBodiesCompressed)).toBe(false);
      expect(chrome.storage.local.remove).toHaveBeenCalledWith(['promptBodiesCompressed']);
      done();
    });
  });

  test('switching body sync on records the setting only after the cloud write lands', (done) => {
    chrome.storage.sync.set.mockImplementationOnce((_, cb) => {
      chrome.runtime.lastError = { message: 'QUOTA_BYTES quota exceeded' };
      cb();
      chrome.runtime.lastError = null;
    });

    saveData({ promptBodies: { a: { text: 't', updatedAt: 1 } }, syncPromptBodies: true }, (err) => {
      expect(err).toBeTruthy();
      expect(chrome.storage.local.set.mock.calls.some((c) => 'syncPromptBodies' in c[0])).toBe(false);
      expect(chrome.storage.local.remove).not.toHaveBeenCalled();
      // The mock calls back before it resets lastError: retry on a later tick.
      setTimeout(() => saveData({ promptBodies: { a: { text: 't', updatedAt: 1 } }, syncPromptBodies: true }, (err2) => {
        expect(err2).toBeNull();
        expect(chrome.storage.local.set).toHaveBeenCalledWith({ syncPromptBodies: true }, expect.any(Function));
        expect(chrome.storage.sync.set.mock.calls.some((c) => 'syncPromptBodies' in c[0])).toBe(false);
        done();
      }), 0);
    });
  });

  test('calls callback with null on success', (done) => {
    saveData({ folders: {} }, (err) => {
      expect(err).toBeNull();
      done();
    });
  });

  test('calls callback with error message on sync write failure', (done) => {
    chrome.storage.sync.set.mockImplementationOnce((_, cb) => {
      chrome.runtime.lastError = { message: 'QUOTA_BYTES quota exceeded' };
      cb();
      chrome.runtime.lastError = null;
    });

    saveData({ folders: {} }, (err) => {
      expect(err).toBe('QUOTA_BYTES quota exceeded');
      done();
    });
  });

  // -------------------------------------------------------------------------
  // Write-before-delete: nothing is removed until the replacement has landed
  // -------------------------------------------------------------------------

  test("removes the superseded keys only AFTER the write is confirmed", (done) => {
    const order = [];
    chrome.storage.sync.remove.mockImplementation(() => order.push("remove"));
    chrome.storage.sync.set.mockImplementationOnce((_, cb) => { order.push("set"); cb(); });

    saveData({ folders: { Dev: [] } }, () => {
      expect(order).toEqual(["set", "remove"]);
      done();
    });
  });

  test("deletes nothing when the write fails, so the old data stays readable", (done) => {
    // The failure that used to destroy data: the shrink case removed the tail
    // chunks first, the set then failed, and the surviving fdcN pointed at keys
    // that no longer existed -> assembleChunks returned garbage -> loadData fell
    // back to {} and every folder looked empty.
    chrome.storage.sync.get.mockImplementation((keys, cb) =>
      cb({ syncBookmarksEnabled: false, fdcN: 5 }));
    chrome.storage.sync.set.mockImplementationOnce((_, cb) => {
      chrome.runtime.lastError = { message: "QUOTA_BYTES quota exceeded" };
      cb();
      chrome.runtime.lastError = null;
    });

    saveData({ folders: { Dev: [] } }, (err) => {
      expect(err).toBe("QUOTA_BYTES quota exceeded");
      expect(chrome.storage.sync.remove).not.toHaveBeenCalled();
      expect(chrome.storage.local.remove).not.toHaveBeenCalled();
      done();
    });
  });

  test("reports a local write failure instead of calling back empty", (done) => {
    // callback() with no argument made every caller take its success branch.
    // The console spies are not decoration: this path is the only place a
    // service-worker save reports a failure at all (there is no window there, so
    // the modal fallback never fires), so the log IS the user-visible signal —
    // and capturing it keeps a deliberately simulated quota error from printing
    // a scary "QUOTA_BYTES quota exceeded" block in every build.
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    chrome.storage.local.set.mockImplementationOnce((_, cb) => {
      chrome.runtime.lastError = { message: "QUOTA_BYTES quota exceeded" };
      cb();
      chrome.runtime.lastError = null;
    });

    saveData({ openFolders: ["Dev"] }, (err) => {
      expect(err).toBeTruthy();
      expect(String(err)).toContain("QUOTA_BYTES");
      expect(errSpy).toHaveBeenCalledWith(
        "Local storage write failed:",
        expect.objectContaining({ message: "QUOTA_BYTES quota exceeded" })
      );
      // No window in a service worker, so the warn is the whole report there.
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining("QUOTA_BYTES quota exceeded")
      );
      errSpy.mockRestore();
      warnSpy.mockRestore();
      done();
    });
  });

  test("keeps the local prompt bodies when the sync write fails", (done) => {
    // Bodies moving to sync: the local copy is the only remaining backup until
    // sync confirms, so a failed sync must not take it with it.
    chrome.storage.local.get.mockImplementation((_, cb) => cb({ syncPromptBodies: true, usageStats: { saves: 0, opens: 0 } }));
    chrome.storage.sync.set.mockImplementationOnce((_, cb) => {
      chrome.runtime.lastError = { message: "QUOTA_BYTES quota exceeded" };
      cb();
      chrome.runtime.lastError = null;
    });

    saveData({ promptBodies: { a: { text: "t", updatedAt: 1 } } }, (err) => {
      expect(err).toBeTruthy();
      expect(chrome.storage.local.remove).not.toHaveBeenCalled();
      done();
    });
  });

  // finishSave only reads the bookmark settings (the gate before a full-tree
  // rebuild) when the write can actually change the mirrored tree. We assert on
  // that read instead of on syncToBookmarksTree so the test stays free of the
  // bookmark API and its module-level in-flight flag.
  function bookmarkSettingsChecked() {
    return chrome.storage.sync.get.mock.calls.some(
      (c) => Array.isArray(c[0]) && c[0].includes('syncBookmarksEnabled')
    );
  }

  test('does not re-sync bookmarks for a UI-only write (openFolders)', (done) => {
    saveData({ openFolders: ['Dev'] }, () => {
      expect(bookmarkSettingsChecked()).toBe(false);
      done();
    });
  });

  test('re-syncs bookmarks when pins change', (done) => {
    saveData({ pinnedFolders: ['Dev'] }, () => {
      expect(bookmarkSettingsChecked()).toBe(true);
      done();
    });
  });

  test('re-syncs bookmarks when folders change', (done) => {
    saveData({ folders: { Dev: [] } }, () => {
      expect(bookmarkSettingsChecked()).toBe(true);
      done();
    });
  });

  test('re-syncs bookmarks when sort order changes', (done) => {
    saveData({ sortPref: 'alphaAsc' }, () => {
      expect(bookmarkSettingsChecked()).toBe(true);
      done();
    });
  });

  test('routes openFolders to local storage and never to sync', (done) => {
    saveData({ openFolders: ['Dev'] }, () => {
      const wroteLocal = chrome.storage.local.set.mock.calls.some(
        (c) => c[0] && Array.isArray(c[0].openFolders)
      );
      const wroteSync = chrome.storage.sync.set.mock.calls.some(
        (c) => c[0] && 'openFolders' in c[0]
      );
      expect(wroteLocal).toBe(true);
      expect(wroteSync).toBe(false);
      done();
    });
  });
});

// ---------------------------------------------------------------------------
// mergeImportData
// ---------------------------------------------------------------------------

describe('mergeImportData', () => {
  beforeEach(() => {
    // Default: empty storage, sync disabled, no bookmarks sync
    chrome.storage.sync.get.mockImplementation((_, cb) =>
      cb({ syncPromptsEnabled: false, syncBookmarksEnabled: false })
    );
    chrome.storage.local.get.mockImplementation((_, cb) =>
      cb({ usageStats: { saves: 0, opens: 0 } })
    );
    chrome.storage.sync.remove.mockImplementation(() => {});
    chrome.storage.local.remove.mockImplementation(() => {});
  });

  function savedFolders() {
    const calls = chrome.storage.sync.set.mock.calls;
    const arg = calls[calls.length - 1]?.[0];
    if (!arg?.fdcN) return null;
    let assembled = '';
    for (let i = 0; i < arg.fdcN; i++) assembled += (arg['fdc' + i] || '');
    return JSON.parse(LZString.decompressFromUTF16(assembled));
  }

  // pinnedFolders is a plain pass-through key, not chunked content.
  function savedPins() {
    const calls = chrome.storage.sync.set.mock.calls;
    const arg = calls.map((c) => c[0]).reverse().find((a) => a && a.pinnedFolders);
    return arg ? arg.pinnedFolders : null;
  }

  // The imported prompts as loadData's flat view: the tree from the sync set
  // (ptc chunks), the bodies from the local set (body sync off).
  function savedPrompts() {
    const syncArg = chrome.storage.sync.set.mock.calls.map((c) => c[0]).find((a) => a.ptcN !== undefined);
    const localArg = chrome.storage.local.set.mock.calls.map((c) => c[0]).find((a) => a.promptBodiesCompressed);
    if (!syncArg || !localArg) return null;
    let raw = '';
    for (let i = 0; i < syncArg.ptcN; i++) raw += syncArg['ptc' + i];
    const tree = JSON.parse(LZString.decompressFromUTF16(raw));
    const bodies = JSON.parse(LZString.decompressFromUTF16(localArg.promptBodiesCompressed));
    return flattenPromptLibrary(tree, bodies);
  }
  function savedPromptTree() {
    const syncArg = chrome.storage.sync.set.mock.calls.map((c) => c[0]).find((a) => a.ptcN !== undefined);
    let raw = '';
    for (let i = 0; i < syncArg.ptcN; i++) raw += syncArg['ptc' + i];
    return JSON.parse(LZString.decompressFromUTF16(raw));
  }

  test('rejects null input', async () => {
    await expect(mergeImportData(null)).rejects.toThrow('Invalid Format');
  });

  test('rejects non-object input', async () => {
    await expect(mergeImportData('invalid')).rejects.toThrow('Invalid Format');
  });

  test('rejects chats with javascript: URLs', async () => {
    const importedData = {
      folders: {
        Dev: [{ title: 'XSS', url: 'javascript:alert(1)', timestamp: 1 }],
      },
    };
    await mergeImportData(importedData);
    const folders = savedFolders();
    expect(folders.Dev).toHaveLength(0);
  });

  test('merges new chats into existing folder without duplicating', async () => {
    const existing = { Dev: [{ title: 'Chat 1', url: 'https://gemini.google.com/app/aaa', timestamp: 1 }] };
    chrome.storage.sync.get
      .mockImplementationOnce((_, cb) => cb({ foldersDataCompressed: `C:${JSON.stringify(existing)}` }))
      .mockImplementation((_, cb) => cb({ syncPromptsEnabled: false, syncBookmarksEnabled: false }));

    const importedData = {
      folders: {
        Dev: [
          { title: 'Chat 1', url: 'https://gemini.google.com/app/aaa', timestamp: 1 }, // duplicate
          { title: 'Chat 2', url: 'https://gemini.google.com/app/bbb', timestamp: 2 }, // new
        ],
      },
    };
    await mergeImportData(importedData);
    expect(savedFolders().Dev).toHaveLength(2);
  });

  test('handles legacy format (flat folders object without wrapper)', async () => {
    const legacyData = {
      Dev: [{ title: 'Chat', url: 'https://gemini.google.com/app/abc', timestamp: 1 }],
    };
    await mergeImportData(legacyData);
    expect(savedFolders().Dev).toHaveLength(1);
  });

  // The nesting map is merged after the folders, so both ends can be checked
  // against the merged result. A backup must never be able to create a second
  // level, a cycle, or a pointer to a folder that isn't there.
  function savedParents() {
    const calls = chrome.storage.sync.set.mock.calls;
    const arg = calls.map((c) => c[0]).reverse().find((a) => a && a.folderParents);
    return arg ? arg.folderParents : null;
  }

  test('imports the folder nesting from a backup', async () => {
    const chat = (u) => [{ title: 'c', url: `https://gemini.google.com/app/${u}`, timestamp: 1 }];
    await mergeImportData({
      folders: { Work: chat('a'), Clients: chat('b') },
      folderParents: { Clients: 'Work' },
    });
    expect(savedParents()).toEqual({ Clients: 'Work' });
  });

  test('drops nesting entries that point at a folder the backup does not carry', async () => {
    const chat = (u) => [{ title: 'c', url: `https://gemini.google.com/app/${u}`, timestamp: 1 }];
    await mergeImportData({
      folders: { Clients: chat('b') },
      folderParents: { Clients: 'Ghost' },
    });
    expect(savedParents()).toEqual({});
  });

  test('imports a deep chain in any order, and refuses a fifth level or a cycle', async () => {
    const chat = (u) => [{ title: 'c', url: `https://gemini.google.com/app/${u}`, timestamp: 1 }];
    await mergeImportData({
      folders: { A: chat('a'), B: chat('b'), C: chat('c'), D: chat('d'), E: chat('e'), S: chat('s'), X: chat('x'), Y: chat('y') },
      // Children listed before their parents on purpose; E would be level 5.
      folderParents: { E: 'D', D: 'C', C: 'B', B: 'A', S: 'S', X: 'Y', Y: 'X' },
    });
    const parents = savedParents();
    expect(parents).toMatchObject({ B: 'A', C: 'B', D: 'C' });
    expect(parents.E).toBeUndefined();
    expect(parents.S).toBeUndefined();
    // One half of the X/Y pair may land; never both.
    expect(parents.X && parents.Y).toBeFalsy();
  });

  test('a local placement wins over the backup', async () => {
    const existing = { Work: [], Personal: [], Clients: [] };
    chrome.storage.sync.get
      .mockImplementationOnce((_, cb) => cb({
        foldersDataCompressed: `C:${JSON.stringify(existing)}`,
        folderParents: { Clients: 'Personal' },
      }))
      .mockImplementation((_, cb) => cb({ syncPromptsEnabled: false, syncBookmarksEnabled: false }));

    await mergeImportData({ folders: existing, folderParents: { Clients: 'Work' } });
    expect(savedParents()).toEqual({ Clients: 'Personal' });
  });

  test('an old backup with no nesting map imports everything at the top level', async () => {
    await mergeImportData({
      folders: { Dev: [{ title: 'Chat', url: 'https://gemini.google.com/app/abc', timestamp: 1 }] },
    });
    expect(savedParents()).toEqual({});
  });

  test('imports pins from backup', async () => {
    const importedData = {
      folders: { Dev: [{ title: 'Chat', url: 'https://gemini.google.com/app/abc', timestamp: 1 }] },
      pinnedFolders: ['Dev'],
    };
    await mergeImportData(importedData);
    const calls = chrome.storage.sync.set.mock.calls;
    const syncArg = calls[calls.length - 1]?.[0];
    // pinnedFolders is stored uncompressed in sync
    expect(syncArg?.pinnedFolders ?? []).toContain('Dev');
  });

  test('rejects when the merged data cannot actually be saved', async () => {
    // An import that hit the quota used to resolve, so both callers announced
    // "Import successful!" while nothing had been written — the worst possible
    // moment to be wrong, since the user is usually restoring a lost backup.
    chrome.storage.sync.set.mockImplementationOnce((_, cb) => {
      chrome.runtime.lastError = { message: 'QUOTA_BYTES quota exceeded' };
      cb();
      chrome.runtime.lastError = null;
    });
    const importedData = {
      folders: { Dev: [{ title: 'Chat', url: 'https://gemini.google.com/app/x', timestamp: 1 }] },
    };
    await expect(mergeImportData(importedData)).rejects.toThrow(/QUOTA_BYTES/);
  });

  test('rejects array input', async () => {
    await expect(mergeImportData([])).rejects.toThrow('Invalid Format');
  });

  test('skips a folder whose value is not an array without throwing', async () => {
    const importedData = {
      folders: {
        Bad: 'not-an-array',
        Good: [{ title: 'Chat', url: 'https://gemini.google.com/app/x', timestamp: 1 }],
      },
    };
    await expect(mergeImportData(importedData)).resolves.toBeUndefined();
    const folders = savedFolders();
    expect(folders.Bad).toBeUndefined();
    expect(folders.Good).toHaveLength(1);
  });

  // JSON.parse creates OWN "__proto__"/"constructor" properties (unlike a JS object
  // literal, which would set the prototype). This mirrors what the real import does
  // when reading a hand-crafted/corrupt backup file. Without the isUnsafeKey guard,
  // currentFolders["__proto__"] resolves to Object.prototype and `.some` throws,
  // aborting the entire import.
  test('skips a __proto__ folder key without throwing, keeping valid folders', async () => {
    const importedData = JSON.parse(
      '{"folders":{"__proto__":[{"title":"X","url":"https://gemini.google.com/app/x","timestamp":1}],' +
      '"Good":[{"title":"C","url":"https://gemini.google.com/app/g","timestamp":2}]}}'
    );
    await expect(mergeImportData(importedData)).resolves.toBeUndefined();
    const folders = savedFolders();
    expect(folders.Good).toHaveLength(1);
    expect(Object.prototype.hasOwnProperty.call(folders, '__proto__')).toBe(false);
    // Prototype chain must be untouched (no pollution).
    expect(({}).some).toBeUndefined();
  });

  test.each(['constructor', 'toString', 'valueOf', 'hasOwnProperty'])(
    'imports a folder named %s like any other', async (name) => {
      // These are inherited-but-truthy names, not unusable ones: only __proto__
      // genuinely cannot be stored. The old tests asserted the other folders
      // survived but never what became of this one.
      const importedData = JSON.parse(
        '{"folders":{"' + name + '":[{"title":"X","url":"https://gemini.google.com/app/x","timestamp":1}],' +
        '"Good":[{"title":"C","url":"https://gemini.google.com/app/g","timestamp":2}]}}'
      );
      await expect(mergeImportData(importedData)).resolves.toBeUndefined();
      const folders = savedFolders();
      expect(folders.Good).toHaveLength(1);
      expect(Object.prototype.hasOwnProperty.call(folders, name)).toBe(true);
      expect(folders[name]).toHaveLength(1);
      expect(folders[name][0].url).toBe('https://gemini.google.com/app/x');
    });

  test('skips a __proto__ prompt key but imports the rest', async () => {
    const importedData = JSON.parse(
      '{"folders":{},"prompts":{"__proto__":{"text":"bad","timestamp":1},' +
      '"constructor":{"text":"ok2","timestamp":1},"Good":{"text":"ok","timestamp":2}}}'
    );
    await expect(mergeImportData(importedData)).resolves.toBeUndefined();
    const prompts = savedPrompts();
    expect(prompts.Good.text).toBe('ok');
    expect(Object.prototype.hasOwnProperty.call(prompts, '__proto__')).toBe(false);
    // constructor is storable, so it must arrive under its own name.
    expect(prompts.constructor.text).toBe('ok2');
  });

  test.each(['toString', 'constructor', 'valueOf'])(
    'imports a prompt named %s under its own name, not suffixed', async (name) => {
      // currentPrompts[name] is inherited and truthy, so the merge read it as a
      // title collision and renamed the incoming prompt to "<name> (Imported)"
      // with nothing to collide with.
      const importedData = JSON.parse(
        '{"folders":{},"prompts":{"' + name + '":{"text":"body","timestamp":1}}}'
      );
      await expect(mergeImportData(importedData)).resolves.toBeUndefined();
      const prompts = savedPrompts();
      expect(Object.prototype.hasOwnProperty.call(prompts, name)).toBe(true);
      expect(prompts[name].text).toBe('body');
      expect(Object.prototype.hasOwnProperty.call(prompts, name + ' (Imported)')).toBe(false);
    });

  test('a pin for a folder that does not exist is not imported', async () => {
    // currentFolders["toString"] is inherited and truthy, so the pin passed the
    // "does that folder exist?" test and landed in the pin list as an orphan.
    const importedData = JSON.parse(
      '{"folders":{"Good":[]},"pinnedFolders":["toString","valueOf","Good"]}'
    );
    await expect(mergeImportData(importedData)).resolves.toBeUndefined();
    expect(savedPins()).toEqual(['Good']);
  });

  test('a pin for a folder named toString IS imported when that folder exists', async () => {
    const importedData = JSON.parse(
      '{"folders":{"toString":[{"title":"X","url":"https://gemini.google.com/app/x","timestamp":1}]},' +
      '"pinnedFolders":["toString"]}'
    );
    await expect(mergeImportData(importedData)).resolves.toBeUndefined();
    expect(savedPins()).toEqual(['toString']);
  });

  test('skips malformed prompt entries, keeping valid ones', async () => {
    const importedData = {
      folders: {},
      prompts: {
        Valid: { text: 'hello', timestamp: 1 },
        Legacy: 'plain string prompt',
        BadNumber: 42,
        BadNoText: { timestamp: 1 },
      },
    };
    await mergeImportData(importedData);
    const prompts = savedPrompts();
    expect(prompts.Valid.text).toBe('hello');
    expect(prompts.Legacy.text).toBe('plain string prompt');
    expect(prompts.BadNumber).toBeUndefined();
    expect(prompts.BadNoText).toBeUndefined();
  });

  test('suffixes conflicting prompt title instead of silently overwriting', async () => {
    const tree = { folders: { General: [{ id: 'a', title: 'My Prompt', timestamp: 1 }] }, parents: {}, pinned: [] };
    chrome.storage.sync.get
      .mockImplementationOnce((_, cb) => cb({ ptcN: 1, ptc0: `C:${JSON.stringify(tree)}` }));
    chrome.storage.local.get
      .mockImplementationOnce((_, cb) =>
        cb({ promptBodiesCompressed: `C:${JSON.stringify({ a: { text: 'Original', updatedAt: 1 } })}` })
      )
      .mockImplementation((_, cb) => cb({ usageStats: { saves: 0, opens: 0 } }));

    const importedData = {
      folders: {},
      prompts: { 'My Prompt': { text: 'Different text', timestamp: 2 } },
    };
    await mergeImportData(importedData);

    const prompts = savedPrompts();
    expect(prompts['My Prompt'].text).toBe('Original');
    expect(prompts['My Prompt (Imported)'].text).toBe('Different text');
  });

  test('an old backup files pinned prompts under Important (pinned) and the rest under General', async () => {
    await mergeImportData({
      folders: {},
      prompts: { Pinned: { text: 'p', timestamp: 1, pinned: true }, Plain: { text: 'q', timestamp: 2 } },
    });
    const prompts = savedPrompts();
    expect(prompts.Pinned.folder).toBe('promptFolderImportant');
    expect(prompts.Plain.folder).toBe('defaultFolder');
    expect(savedPromptTree().pinned).toEqual(['promptFolderImportant']);
  });

  test('a new backup restores prompt folders, their nesting, pins and empty folders', async () => {
    await mergeImportData({
      folders: {},
      prompts: { Deep: { text: 'd', timestamp: 1, folder: 'Child' } },
      promptFolders: ['Parent', 'Child', 'Empty'],
      promptFolderParents: { Child: 'Parent' },
      pinnedPromptFolders: ['Parent'],
    });
    const tree = savedPromptTree();
    expect(Object.keys(tree.folders).sort()).toEqual(['Child', 'Empty', 'Parent']);
    expect(tree.parents).toEqual({ Child: 'Parent' });
    expect(tree.pinned).toEqual(['Parent']);
    expect(savedPrompts().Deep.folder).toBe('Child');
  });

  test('refuses to import prompts over a prompt library it could not read', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    chrome.storage.sync.get.mockImplementationOnce((_, cb) => cb({ ptcN: 1, ptc0: 'corrupt' }));
    await expect(mergeImportData({ folders: {}, prompts: { A: { text: 'a' } } }))
      .rejects.toThrow('Prompt library unreadable');
    expect(chrome.storage.sync.set).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

// ---------------------------------------------------------------------------
// loadData decompression memo
// ---------------------------------------------------------------------------

// The popup runs loadData several times while it opens and on every search
// keystroke, nearly always on the same bytes. LZString is the slow part, so an
// unchanged payload must skip it — while still handing out a fresh object.
describe('loadData decompression memo', () => {
  function mockStorage(sync) {
    chrome.storage.sync.get.mockImplementation((_, cb) => cb(sync));
    chrome.storage.local.get.mockImplementation((_, cb) => cb({}));
  }
  const load = () => new Promise((r) => loadData({ folders: {} }, r));

  test('an unchanged payload is decompressed once, and each caller gets its own object', async () => {
    const folders = { Memo: [{ title: 'a', url: 'https://a/memo', timestamp: 1 }] };
    mockStorage({ fdcN: 1, fdc0: `C:${JSON.stringify(folders)}` });
    LZString.decompressFromUTF16.mockClear();

    const first = await load();
    first.folders.Memo.push({ title: 'mutated', url: 'https://a/x', timestamp: 2 });
    const second = await load();

    expect(LZString.decompressFromUTF16).toHaveBeenCalledTimes(1);
    expect(second.folders).toEqual(folders);
    expect(second.folders).not.toBe(first.folders);
  });

  test('a changed payload is decompressed again', async () => {
    mockStorage({ fdcN: 1, fdc0: 'C:{"One":[]}' });
    await load();
    mockStorage({ fdcN: 1, fdc0: 'C:{"Two":[]}' });
    LZString.decompressFromUTF16.mockClear();

    const data = await load();
    expect(LZString.decompressFromUTF16).toHaveBeenCalledTimes(1);
    expect(data.folders).toEqual({ Two: [] });
  });
});
