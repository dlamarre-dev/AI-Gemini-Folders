// Storage behaviour that only shows up when callbacks are genuinely async.
//
// The synchronous chrome.storage mocks in setup.js call back inline, which
// hides every ordering bug (CLAUDE.md §7). Here each area is a small in-memory
// store whose callbacks land on a later tick, like the real API, so a second
// writer — the service worker, or another device through sync — can be slipped
// in between a read and the write that depends on it.

const {
  loadData,
  saveData,
  mergeImportData,
  bumpUsageStat,
  makeChunks,
  migrateLegacyPrompts,
  adoptLegacyPrompts,
  withoutOrphanBodies,
  diffPromptBodies,
  mergePromptBodies,
} = require('../src/utils');

function makeArea(initial = {}) {
  const data = JSON.parse(JSON.stringify(initial));
  const later = (fn) => setTimeout(fn, 0);
  const clone = (v) => JSON.parse(JSON.stringify(v));
  return {
    data,
    get: jest.fn((keys, cb) => later(() => {
      const wanted = keys === null ? Object.keys(data)
        : Array.isArray(keys) ? keys
        : typeof keys === 'string' ? [keys] : Object.keys(keys);
      const out = {};
      for (const k of wanted) if (k in data) out[k] = clone(data[k]);
      cb(out);
    })),
    set: jest.fn((obj, cb) => later(() => {
      Object.assign(data, clone(obj));
      if (cb) cb();
    })),
    remove: jest.fn((keys, cb) => later(() => {
      for (const k of [].concat(keys)) delete data[k];
      if (cb) cb();
    })),
  };
}

let sync;
let local;
function useStorage({ syncData = {}, localData = {} } = {}) {
  sync = makeArea(syncData);
  local = makeArea(localData);
  chrome.storage.sync.get = sync.get;
  chrome.storage.sync.set = sync.set;
  chrome.storage.sync.remove = sync.remove;
  chrome.storage.local.get = local.get;
  chrome.storage.local.set = local.set;
  chrome.storage.local.remove = local.remove;
}

const load = (defaults = { folders: {}, prompts: {} }) => new Promise((r) => loadData(defaults, r));
const save = (data, opts) => new Promise((r) => saveData(data, r, opts));
// Lets fire-and-forget cleanups (runCleanup, the stats bump) finish.
const settle = () => new Promise((r) => setTimeout(r, 30));
const compressed = (obj) => `C:${JSON.stringify(obj)}`;

// A folder set big enough to need several 2,500-char chunks.
function bigFolders(tag, n = 60) {
  const chats = [];
  for (let i = 0; i < n; i++) {
    chats.push({ title: `${tag} conversation number ${i}`, url: `https://gemini.google.com/app/${tag}${i}`, timestamp: i });
  }
  return { [tag]: chats };
}

// ---------------------------------------------------------------------------
// 1. Migrating the pre-4.9.0 prompt library into folders
// ---------------------------------------------------------------------------

const migrate = () => new Promise((r) => migrateLegacyPrompts((err, migrated) => r({ err, migrated })));

describe('prompt library migration', () => {
  test('a local library lands in General, pinned prompts in a pinned Important', async () => {
    useStorage({
      syncData: { syncPromptsEnabled: false },
      localData: { promptsDataCompressed: compressed({
        Email: { text: 'mail', timestamp: 5 },
        Daily: { text: 'standup', timestamp: 7, pinned: true },
      }) },
    });

    expect(await migrate()).toEqual({ err: null, migrated: true });
    await settle();

    const { prompts, promptTree, syncPromptBodies } = await load();
    expect(prompts.Email).toMatchObject({ folder: 'defaultFolder', text: 'mail', timestamp: 5 });
    expect(prompts.Daily).toMatchObject({ folder: 'promptFolderImportant', text: 'standup' });
    expect(promptTree.pinned).toEqual(['promptFolderImportant']);
    expect(syncPromptBodies).toBe(false);
    // The legacy copy is gone once the new one has landed.
    expect(local.data.promptsDataCompressed).toBeUndefined();
    // The structure is in sync even though bodies stay local.
    expect(sync.data.ptcN).toBeDefined();
    expect(sync.data.pbcN).toBeUndefined();
  });

  test('a synced library moves to the pbc chunks and the old switch becomes this browser\'s', async () => {
    useStorage({
      syncData: { syncPromptsEnabled: true, ...makeChunks(compressed({ Shared: { text: 's', timestamp: 1 } }), 'pdc') },
    });

    await migrate();
    await settle();

    expect(local.data.syncPromptBodies).toBe(true);
    expect(sync.data.pdcN).toBeUndefined();
    expect(sync.data.pdc0).toBeUndefined();
    expect(sync.data.pbcN).toBeDefined();
    const { prompts } = await load();
    expect(prompts.Shared.text).toBe('s');
  });

  test('a second browser joins the first one\'s tree instead of duplicating it', async () => {
    // Browser A migrated already; its tree is in sync, its bodies stayed local.
    useStorage({
      syncData: { syncPromptsEnabled: false },
      localData: { promptsDataCompressed: compressed({ Email: { text: 'from A' }, OnlyA: { text: 'a' } }) },
    });
    await migrate();
    await settle();
    const treeChunks = Object.fromEntries(Object.entries(sync.data).filter(([k]) => k.startsWith('ptc')));

    // Browser B: same account (same sync), its own local library.
    useStorage({
      syncData: { syncPromptsEnabled: false, ...treeChunks },
      localData: { promptsDataCompressed: compressed({ Email: { text: 'from A' }, OnlyA: { text: 'b version' }, OnlyB: { text: 'b' } }) },
    });
    await migrate();
    await settle();

    const { prompts } = await load();
    // Same title, no body here yet → B's body joins A's entry.
    expect(prompts.Email.text).toBe('from A');
    expect(prompts.OnlyA.text).toBe('b version');
    expect(prompts.OnlyB.text).toBe('b');
    expect(Object.keys(prompts).sort()).toEqual(['Email', 'OnlyA', 'OnlyB']);
  });

  test('two runs in one page are queued: the second finds nothing left to do', async () => {
    useStorage({
      localData: { promptsDataCompressed: compressed({ One: { text: '1' }, Two: { text: '2' } }) },
    });
    const [first, second] = await Promise.all([migrate(), migrate()]);
    await settle();

    expect(first.migrated).toBe(true);
    expect(second.migrated).toBe(false);
    const { prompts } = await load();
    expect(prompts.One.text).toBe('1');
    expect(prompts.Two.text).toBe('2');
  });

  test('two contexts adopting the same library derive the same ids', () => {
    // The worker and a popup have separate queues; if both adopt at once, one
    // may write the tree and the other the bodies. Derived ids keep them paired.
    const legacy = { One: { text: '1' }, 'Two': { text: '2', pinned: true } };
    const names = { general: 'G', important: 'I' };
    const a = { tree: { folders: {}, parents: {}, pinned: [] }, bodies: {} };
    const b = { tree: { folders: {}, parents: {}, pinned: [] }, bodies: {} };
    adoptLegacyPrompts(a.tree, a.bodies, legacy, names, 1);
    adoptLegacyPrompts(b.tree, b.bodies, legacy, names, 2);
    expect(Object.keys(a.bodies).sort()).toEqual(Object.keys(b.bodies).sort());
    expect(withoutOrphanBodies(a.tree, b.bodies)).toEqual(b.bodies);
  });

  test('an adopted handoff is stale: removed, not brought back', async () => {
    useStorage({
      syncData: { syncPromptsEnabled: false, promptsHandoffAt: 100, ...makeChunks(compressed({ Deleted: { text: 'x' } }), 'pdc') },
      localData: { promptsHandoffAdopted: 100, promptsDataCompressed: compressed({ Kept: { text: 'k' } }) },
    });

    await migrate();
    await settle();

    const { prompts } = await load();
    expect(Object.keys(prompts)).toEqual(['Kept']);
    expect(sync.data.pdcN).toBeUndefined();
    expect(sync.data.promptsHandoffAt).toBeUndefined();
    expect(local.data.promptsHandoffAdopted).toBeUndefined();
  });

  test('a tree it cannot read is never written over, and the legacy copy stays', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    useStorage({
      syncData: { ptcN: 1, ptc0: 'corrupt' },
      localData: { promptsDataCompressed: compressed({ Email: { text: 'mail' } }) },
    });

    const { err } = await migrate();
    await settle();

    expect(err).toBeTruthy();
    expect(sync.data.ptc0).toBe('corrupt');
    expect(local.data.promptsDataCompressed).toBeDefined();
    spy.mockRestore();
  });

  test('with nothing to migrate it only records the body-sync setting', async () => {
    useStorage({ syncData: { syncPromptsEnabled: true } });
    expect(await migrate()).toEqual({ err: null, migrated: false });
    expect(local.data.syncPromptBodies).toBe(true);
    expect(sync.data.ptcN).toBeUndefined();
  });

  test('a library written later by a browser still on the old version is adopted too', async () => {
    useStorage({ localData: { syncPromptBodies: false } });
    await migrate();
    Object.assign(sync.data, { syncPromptsEnabled: true, ...makeChunks(compressed({ Late: { text: 'l' } }), 'pdc') });

    await migrate();
    await settle();

    const { prompts } = await load();
    expect(prompts.Late.text).toBe('l');
    expect(sync.data.pdcN).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// 2. Bodies keyed by id: two browsers, one synced tree
// ---------------------------------------------------------------------------

describe('prompt bodies across browsers', () => {
  const tree = (title) => ({ folders: { General: [{ id: 'p1', title, timestamp: 1 }] }, parents: {}, pinned: [] });

  test('a rename on one browser keeps the body another browser holds locally', async () => {
    useStorage({
      syncData: { ...makeChunks(compressed(tree('Old name')), 'ptc') },
      localData: { promptBodiesCompressed: compressed({ p1: { text: 'kept here', updatedAt: 1 } }) },
    });
    // The other browser renames: only the tree changes, the id stays.
    await save({ promptTree: tree('New name') });
    await settle();

    const { prompts } = await load();
    expect(prompts['New name'].text).toBe('kept here');
  });

  test('orphan bodies are pruned only against a tree that holds prompts', () => {
    const bodies = { p1: { text: 'a' }, gone: { text: 'b' } };
    expect(withoutOrphanBodies(tree('X'), bodies)).toEqual({ p1: { text: 'a' } });
    // An empty tree is far more likely one that did not arrive: keep everything.
    expect(withoutOrphanBodies({ folders: {}, parents: {}, pinned: [] }, bodies)).toEqual(bodies);
  });

  test('switching body sync on: conflicts are found and either side can win', () => {
    const cloud = { a: { text: 'cloud', updatedAt: 50 }, c: { text: 'only cloud', updatedAt: 10 } };
    const here = { a: { text: 'local', updatedAt: 80 }, b: { text: 'only here', updatedAt: 20 } };
    expect(diffPromptBodies(cloud, here)).toEqual({ conflicts: ['a'], cloudLatest: 50, localLatest: 80 });
    expect(mergePromptBodies(cloud, here, 'cloud')).toEqual({
      a: { text: 'cloud', updatedAt: 50 }, b: { text: 'only here', updatedAt: 20 }, c: { text: 'only cloud', updatedAt: 10 },
    });
    expect(mergePromptBodies(cloud, here, 'local').a.text).toBe('local');
  });

  test('a browser that does not sync bodies leaves the cloud copy for those that do', async () => {
    useStorage({ syncData: { ...makeChunks(compressed({ p1: { text: 'cloud' } }), 'pbc') } });
    await save({ promptBodies: { p1: { text: 'local edit', updatedAt: 2 } } });
    await settle();
    expect(sync.data.pbcN).toBe(1);
    expect(JSON.parse(sync.data.pbc0.slice(2))).toEqual({ p1: { text: 'cloud' } });
  });
});

// ---------------------------------------------------------------------------
// 2. Stale-chunk cleanup vs. a concurrent writer
// ---------------------------------------------------------------------------

describe('chunk cleanup with a concurrent writer', () => {
  test('a shrinking save does not delete chunks a later writer now owns', async () => {
    const large = bigFolders('Big');
    const largeChunks = makeChunks(compressed(large), 'fdc');
    expect(largeChunks.fdcN).toBeGreaterThan(2);
    useStorage({ syncData: { ...largeChunks } });

    // Writer A shrinks the set to one chunk. Right after its set lands, writer B
    // (the service worker, another device) commits a large set again — before
    // A's cleanup of "its" stale range fdc1..fdcN-1 has run.
    const realSet = sync.set.getMockImplementation();
    sync.set.mockImplementation((obj, cb) => realSet(obj, () => {
      if (obj.fdcN === 1) Object.assign(sync.data, JSON.parse(JSON.stringify(largeChunks)));
      if (cb) cb();
    }));

    expect(await save({ folders: { Small: [] } })).toBeNull();
    await settle();

    // B's pointer still counts every chunk it wrote, and they are all there.
    const { folders } = await load();
    expect(folders).toEqual(large);
  });

  test('without interference, a shrinking save still removes its stale tail', async () => {
    const largeChunks = makeChunks(compressed(bigFolders('Big')), 'fdc');
    useStorage({ syncData: { ...largeChunks } });

    await save({ folders: { Small: [] } });
    await settle();

    expect(sync.data.fdcN).toBe(1);
    for (let i = 1; i < largeChunks.fdcN; i++) expect(sync.data['fdc' + i]).toBeUndefined();
  });

  test('a shrinking prompt-tree save spares a larger tree another browser just wrote', async () => {
    const bigTree = { folders: { General: Array.from({ length: 200 }, (_, i) => ({ id: 'id' + i, title: 'Prompt number ' + i, timestamp: i })) }, parents: {}, pinned: [] };
    const largeChunks = makeChunks(compressed(bigTree), 'ptc');
    expect(largeChunks.ptcN).toBeGreaterThan(2);
    useStorage({ syncData: { ...largeChunks } });

    const realSet = sync.set.getMockImplementation();
    sync.set.mockImplementation((obj, cb) => realSet(obj, () => {
      if (obj.ptcN === 1) Object.assign(sync.data, JSON.parse(JSON.stringify(largeChunks)));
      if (cb) cb();
    }));

    expect(await save({ promptTree: { folders: { Small: [] }, parents: {}, pinned: [] } })).toBeNull();
    await settle();

    const { promptTree } = await load();
    expect(promptTree).toEqual(bigTree);
  });

});

// ---------------------------------------------------------------------------
// 4. usageStats.saves counts conversation saves only
// ---------------------------------------------------------------------------

describe('usageStats.saves', () => {
  const stats = () => local.data.usageStats || { saves: 0, opens: 0 };

  test('a folders write that is not a conversation save does not count', async () => {
    useStorage();
    await save({ folders: { Dev: [] } }); // a rename, a delete, a move…
    await save({ promptBodies: { p: { text: 'autosaved', updatedAt: 1 } } });
    await settle();
    expect(stats().saves).toBe(0);
  });

  test('a conversation save counts once', async () => {
    useStorage();
    await save({ folders: { Dev: [{ title: 't', url: 'https://a/1' }] } }, { countSave: true });
    await settle();
    expect(stats().saves).toBe(1);
  });

  // Both counters share one object; two independent read-modify-writes could
  // each write back a copy missing the other's increment.
  test('an open and a save counted together both survive', async () => {
    useStorage({ localData: { usageStats: { saves: 4, opens: 10 } } });
    await Promise.all([bumpUsageStat('opens'), bumpUsageStat('saves'), bumpUsageStat('opens')]);
    expect(stats()).toEqual({ saves: 5, opens: 12 });
  });
});

// ---------------------------------------------------------------------------
// 6. Import name clashes
// ---------------------------------------------------------------------------

describe('importing a clashing prompt twice', () => {
  const importPrompt = (text) => mergeImportData({ folders: {}, prompts: { Email: { text } } });

  const mine = () => ({
    syncData: { ...makeChunks(compressed({ folders: { General: [{ id: 'm', title: 'Email', timestamp: 1 }] }, parents: {}, pinned: [] }), 'ptc') },
    localData: { promptBodiesCompressed: compressed({ m: { text: 'mine', updatedAt: 1 } }) },
  });

  test('a second clash gets its own name instead of overwriting the first', async () => {
    useStorage(mine());

    await importPrompt('backup one');
    await settle();
    // The user edits the first imported copy…
    const data = await load();
    const id = data.prompts['Email (Imported)'].id;
    data.promptBodies[id] = { text: 'backup one, edited', updatedAt: 2 };
    await save({ promptBodies: data.promptBodies });
    await settle();
    // …then imports another backup that clashes on the same title.
    await importPrompt('backup two');
    await settle();

    const { prompts } = await load();
    expect(prompts.Email.text).toBe('mine');
    expect(prompts['Email (Imported)'].text).toBe('backup one, edited');
    expect(prompts['Email (Imported 2)'].text).toBe('backup two');
  });

  test('importing the same backup again adds nothing', async () => {
    useStorage(mine());

    await importPrompt('backup one');
    await settle();
    await importPrompt('backup one');
    await settle();

    const { prompts } = await load();
    expect(Object.keys(prompts).sort()).toEqual(['Email', 'Email (Imported)']);
  });
});
