// Which tab opens on install, and which on update.
//
// Both background.js call openWelcomeTab and openWhatsNewTab from the same
// onInstalled listener, one line apart, and only their `reason` guards keep them
// apart. That is a property no other test covers: the existing ones check each
// guard's source text, so a refactor that made both fire — or neither — would go
// unnoticed. This one runs the real listener and counts the tabs.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const manifestVersion = (ext) => JSON.parse(fs.readFileSync(
  path.join(ROOT, 'extensions', ext, 'manifest.json'), 'utf8')).version;

// Loads a service worker the way the browser does — top level only registers
// listeners — and hands back the onInstalled one.
const notesVersion = (ext) => fs.readFileSync(
  path.join(ROOT, 'extensions', ext, 'background.js'), 'utf8')
  .match(/const WHATS_NEW_VERSION = '([^']+)'/)[1];

function loadBackground(ext, { version = manifestVersion(ext) } = {}) {
  jest.resetModules();

  const local = {};   // in-memory storage.local, so whatsNewSeenFor survives
  let onInstalled = null;
  const noop = { addListener: () => {} };

  chrome.runtime.onInstalled = { addListener: (fn) => { onInstalled = fn; } };
  chrome.runtime.onStartup = noop;
  chrome.runtime.onMessage = noop;
  chrome.runtime.getManifest = jest.fn(() => ({ version }));
  chrome.runtime.setUninstallURL = jest.fn(async () => {});
  chrome.storage.onChanged = noop;
  chrome.storage.local.get = jest.fn(async (keys) =>
    Object.fromEntries([].concat(keys).filter(k => k in local).map(k => [k, local[k]])));
  chrome.storage.local.set = jest.fn(async (obj) => { Object.assign(local, obj); });
  chrome.storage.sync.get = jest.fn(async () => ({}));
  chrome.contextMenus = { removeAll: jest.fn(), create: jest.fn(), onClicked: noop };
  chrome.commands = { onCommand: noop };
  chrome.permissions = { onAdded: noop, contains: jest.fn((_p, cb) => cb && cb(false)) };
  chrome.scripting = {
    registerContentScripts: jest.fn(async () => {}),
    unregisterContentScripts: jest.fn(async () => {}),
  };
  chrome.tabs.create = jest.fn();
  // utils.js is an importScripts global in the real service worker; without it
  // every onInstalled logs a caught ReferenceError. Migration itself is tested
  // in storage-races.test.js, so here it simply has nothing to move.
  global.migrateLegacyPrompts = (cb) => cb(null, false);

  require(`../extensions/${ext}/background.js`);
  expect(onInstalled).not.toBeNull();
  return onInstalled;
}

const openedPages = () => chrome.tabs.create.mock.calls
  .map(([arg]) => String(arg.url).split('/').pop());

describe.each(['ai-folders', 'gemini-folders'])('%s: install vs update', (ext) => {
  test('a fresh install opens the welcome page, and only that', async () => {
    const onInstalled = loadBackground(ext);

    await onInstalled({ reason: 'install' });

    // A new user has nothing to catch up on: release notes for versions they
    // never had would be noise, and the thing they DO need is to pin the button.
    expect(openedPages()).toEqual(['welcome.html']);
  });

  // Anchored on WHATS_NEW_VERSION rather than on the manifest, because these two
  // are about the MECHANISM: an update to the version the notes were written for
  // opens them. Anchoring them on the manifest quietly made them assert something
  // else as well — that every release has notes — so a patch release with nothing
  // to say broke them.
  test('an update to the version the notes describe opens them, and only them',
    async () => {
      const onInstalled = loadBackground(ext, { version: notesVersion(ext) });

      await onInstalled({ reason: 'update', previousVersion: '1.0.0' });

      expect(openedPages()).toEqual(['whats-new.html']);
    });

  test('a second update event does not reopen it, the seen marker holds', async () => {
    // Reloading an unpacked extension fires onInstalled with reason 'update' too.
    const onInstalled = loadBackground(ext, { version: notesVersion(ext) });

    await onInstalled({ reason: 'update', previousVersion: '1.0.0' });
    await onInstalled({ reason: 'update', previousVersion: '1.0.0' });

    expect(openedPages()).toEqual(['whats-new.html']);
  });

  // And this one says what the CURRENTLY SHIPPED pair does, without hardcoding
  // which release we are on: an update from an old version reaches the notes
  // whenever the shipped version is at or past them, and an update from the
  // notes version itself never does. It is the line to read when a release goes
  // out and nobody can remember whether the page was meant to appear.
  test('what the shipped version and the notes version add up to', async () => {
    const onInstalled = loadBackground(ext);
    await onInstalled({ reason: 'update', previousVersion: '1.0.0' });
    expect(openedPages()).toEqual(['whats-new.html']);

    const again = loadBackground(ext);
    chrome.tabs.create.mockClear();
    await again({ reason: 'update', previousVersion: notesVersion(ext) });
    expect(openedPages()).toEqual([]);
  });

  // A patch release on top of the notes version: the stores serve only the
  // latest, so someone on the release before skips straight to the patch and
  // must still get the notes; someone who had the notes version gets nothing.
  test('a patch on top of the notes version still shows them to a skipper', async () => {
    const [maj, min, pat = 0] = notesVersion(ext).split('.').map(Number);
    const patch = `${maj}.${min}.${pat + 1}`;
    const before = `${maj}.${min - 1}.9`;

    const skipper = loadBackground(ext, { version: patch });
    await skipper({ reason: 'update', previousVersion: before });
    expect(openedPages()).toEqual(['whats-new.html']);

    const upToDate = loadBackground(ext, { version: patch });
    chrome.tabs.create.mockClear();
    await upToDate({ reason: 'update', previousVersion: notesVersion(ext) });
    expect(openedPages()).toEqual([]);
  });

  test('an update below the notes version, or a reload without previousVersion, opens nothing', async () => {
    const [maj, min] = notesVersion(ext).split('.').map(Number);
    const below = loadBackground(ext, { version: `${maj}.${min - 1}.9` });
    await below({ reason: 'update', previousVersion: `${maj}.${min - 1}.0` });
    expect(openedPages()).toEqual([]);

    const bare = loadBackground(ext, { version: notesVersion(ext) });
    await bare({ reason: 'update' });
    expect(openedPages()).toEqual([]);
  });


  test('an update to a version with no release notes opens nothing', async () => {
    // WHATS_NEW_VERSION is left alone for a minor release; someone who already
    // had the notes version has nothing new to read.
    const onInstalled = loadBackground(ext, { version: '99.0.0' });

    await onInstalled({ reason: 'update', previousVersion: '98.0.0' });

    expect(openedPages()).toEqual([]);
  });

  test.each(['chrome_update', 'shared_module_update'])(
    'a %s event opens nothing', async (reason) => {
      const onInstalled = loadBackground(ext);

      await onInstalled({ reason });

      expect(openedPages()).toEqual([]);
    });

  test('neither page can open without a reason at all', async () => {
    const onInstalled = loadBackground(ext);

    await onInstalled({});

    expect(openedPages()).toEqual([]);
  });
});

// The custom-Gem button left Gemini Folders with Google's retirement of Gems.
// Its two storage.sync keys would otherwise sit in the shared 100 KB quota
// forever, so an update drops them — and only an update: a fresh install has
// none to drop.
describe('gemini-folders: retired Gem keys', () => {
  const GEM_KEYS = ['gemLink', 'useGemEnabled'];

  test('an update removes them from storage.sync', async () => {
    const onInstalled = loadBackground('gemini-folders');
    chrome.storage.sync.remove = jest.fn();

    await onInstalled({ reason: 'update' });

    expect(chrome.storage.sync.remove).toHaveBeenCalledWith(GEM_KEYS);
  });

  test('a fresh install leaves storage.sync alone', async () => {
    const onInstalled = loadBackground('gemini-folders');
    chrome.storage.sync.remove = jest.fn();

    await onInstalled({ reason: 'install' });

    expect(chrome.storage.sync.remove).not.toHaveBeenCalledWith(GEM_KEYS);
  });
});
