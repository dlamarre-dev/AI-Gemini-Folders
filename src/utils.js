// utils.js

// Max characters per sync storage chunk. Chrome enforces 8,192 bytes per key-value pair
// (key UTF-8 + JSON-serialized value UTF-8). At worst-case 3 bytes/char for LZString output,
// 2,500 chars × 3 + key overhead ≈ 7,512 bytes — well under the 8,192 limit.
const SYNC_CHUNK_SIZE = 2500;

// Shared emoji-prefix regex — matches one leading emoji (with optional variation selector)
// followed by optional whitespace. Used to extract custom folder icons.
const EMOJI_PREFIX_REGEX = /^((?:\p{Emoji_Presentation}|\p{Extended_Pictographic})️?)\s*/u;

// Brief delay after removing Chrome bookmarks before rebuilding the tree, to let
// the browser propagate the deletion before new nodes are created.
const BOOKMARK_PROPAGATION_DELAY = 50;

// Storage keys that hold the actual user content (folders/prompts). They are
// handled specially (compressed + chunked) and must NOT be passed through as
// plain key/value pairs alongside settings like sortPref/openFolders.
const DATA_KEYS = ['folders', 'foldersDataCompressed', 'prompts', 'promptsDataCompressed',
  'promptTree', 'promptBodies', 'promptBodiesCompressed'];

// UI-state keys kept in storage.local instead of sync: they change on every
// folder/prompt expand/collapse, which would otherwise burn the sync write
// quota (chrome.storage.sync allows only ~1800 writes/hour, 120/min). They are
// device-local by design — open/closed state no longer follows across devices.
const LOCAL_UI_KEYS = ['openFolders', 'openPrompts', 'openPromptFolders'];

// Settings that belong to one browser, not to the account. syncPromptBodies
// decides where THIS browser keeps the prompt bodies (see promptTree below);
// it used to be the synced syncPromptsEnabled, so switching it on one browser
// switched it everywhere and the content conflict surfaced on a browser where
// nobody had touched anything.
const LOCAL_SETTING_KEYS = ['syncPromptBodies'];

// ---------------------------------------------------------------------------
// Storage chunk helpers
// ---------------------------------------------------------------------------

// Reassemble a value stored as prefix+0, prefix+1 … prefix+N chunks.
// Returns null when no chunks exist (caller falls back to legacy single-key format).
function assembleChunks(source, prefix) {
  const n = source[prefix + 'N'];
  if (n === undefined) return null;
  let result = '';
  for (let i = 0; i < n; i++) result += (source[prefix + i] || '');
  return result || null;
}

// Split a compressed string into a chunk object ready to merge into syncToSet.
function makeChunks(compressed, prefix) {
  const n = Math.ceil(compressed.length / SYNC_CHUNK_SIZE) || 1;
  const obj = { [prefix + 'N']: n };
  for (let i = 0; i < n; i++) {
    obj[prefix + i] = compressed.slice(i * SYNC_CHUNK_SIZE, (i + 1) * SYNC_CHUNK_SIZE);
  }
  return obj;
}

// ---------------------------------------------------------------------------
// Sorting helpers (shared by folders.js and syncToBookmarksTree)
// ---------------------------------------------------------------------------

// Alphabetical order reads a name from its first letter or digit: an emoji (or
// any symbol) the user put in front — "🚀 Launch", "[WIP] Notes" — must not
// decide where it lands, or every emoji-prefixed name clusters at one end.
// Digits compare as numbers ("Sprint 2" before "Sprint 10"). Equal keys fall
// back to the full name so the order stays deterministic; a name with no
// letter or digit at all keeps its full text as its key.
const SORT_LEAD_REGEX = /^[^\p{L}\p{N}]+/u;
function nameSortKey(name) {
  const s = String(name == null ? '' : name);
  return s.replace(SORT_LEAD_REGEX, '') || s;
}
function compareNames(a, b) {
  return nameSortKey(a).localeCompare(nameSortKey(b), undefined, { numeric: true })
    || String(a == null ? '' : a).localeCompare(String(b == null ? '' : b));
}

function sortFolderNames(folders, pinnedFolders, sortPref) {
  const pinned = pinnedFolders || [];
  const getFolderTime = (name) => {
    const chats = folders[name];
    if (!chats || chats.length === 0) return 0;
    if (sortPref === 'dateDesc') return Math.max(...chats.map(c => c.timestamp || 0));
    return Math.min(...chats.map(c => c.timestamp || Date.now()));
  };
  return Object.keys(folders).sort((a, b) => {
    const aPinned = pinned.includes(a);
    const bPinned = pinned.includes(b);
    if (aPinned !== bPinned) return bPinned ? 1 : -1;
    if (sortPref === 'alphaAsc') return compareNames(a, b);
    const timeA = getFolderTime(a);
    const timeB = getFolderTime(b);
    if (sortPref === 'dateDesc') return timeB - timeA;
    if (sortPref === 'dateAsc') return timeA - timeB;
    return compareNames(a, b);
  });
}

function sortChats(chats, sortPref) {
  return [...chats].sort((a, b) => {
    const tA = a.timestamp || 0;
    const tB = b.timestamp || 0;
    if (sortPref === 'dateDesc') return tB - tA;
    if (sortPref === 'dateAsc') return tA - tB;
    if (sortPref === 'alphaAsc') return compareNames(a.title || '', b.title || '');
    return 0;
  });
}

// ---------------------------------------------------------------------------
// Folder nesting — up to MAX_FOLDER_DEPTH levels, stored in `folderParents`
// ---------------------------------------------------------------------------
//
// `folderParents` is a plain sync key, sibling of `pinnedFolders`:
//     { [childFolderName]: parentFolderName }     absent entry = root folder
//
// It is deliberately NOT stored on the folder itself: `folders[name]` is a bare
// array and every consumer relies on Array.isArray() holding, so turning it into
// an object would mean a data migration — which this codebase has no mechanism
// for. A missing key simply defaults to {} through loadData, exactly like
// pinnedFolders, so old installs and old backups need no conversion.
//
// Child→parent rather than parent→children: a parent→children map can express
// "this folder has two parents", a child→parent map cannot. The same map held a
// one-level tree until 1.9.0 / 4.8.0; going deeper needed no migration at all.
//
// Nesting never touches `pinnedFolders`. A pinned folder dragged into another
// keeps its pin dormant (the pin button is not rendered on a sub-folder, and
// children are sorted with no pin list) and gets it back the moment it returns
// to the top level. That is a requirement, and it holds by doing nothing.

// Levels in total, the top level included: root + 3 levels of sub-folders. The
// popup is 392px wide and each level indents 12px, and the right-click menu
// becomes one submenu per level — four is where both stay usable. Every walk
// below is bounded by this, so a corrupt or foreign map can never loop.
const MAX_FOLDER_DEPTH = 4;

// Does this folder carry a usable parent entry? Says nothing about the parent's
// own placement — getFolderParent walks the rest.
function hasParentEntry(folders, folderParents, name) {
  if (!folderParents || !hasEntry(folderParents, name)) return false;
  const parent = folderParents[name];
  return typeof parent === 'string' && parent !== name && hasEntry(folders, parent);
}

// The raw chain above `name`, nearest parent first, or null when it cannot be
// honoured: a CYCLE (a→b, b→a — only a corrupt map or a cross-device race makes
// one) or a chain DEEPER than this version allows (written by a future version
// with a higher cap). Both cases send the folder back to the top level, which is
// visible and repairable by the user, rather than looping or rendering a level
// the UI was not built for. Iterative and capped, never recursive.
function rawAncestors(folders, folderParents, name) {
  const chain = [];
  const seen = new Set([name]);
  let current = name;
  while (hasParentEntry(folders, folderParents, current)) {
    const parent = folderParents[current];
    if (seen.has(parent)) return null;
    if (chain.length + 1 >= MAX_FOLDER_DEPTH) return null;
    seen.add(parent);
    chain.push(parent);
    current = parent;
  }
  return chain;
}

// The folder's parent, or null when it is (or must be treated as) a root folder.
// Returns null for an ORPHAN — a recorded parent that no longer exists — without
// deleting anything: a read must not write, and the parent may come back from
// another device on the next sync, which should restore the nesting.
//
// A folder is only nested if its WHOLE chain holds: if the parent itself cannot
// be placed (cycle, over-deep), neither can the child, so a broken chain drops
// to the top level in one piece instead of half-rendering.
function getFolderParent(folders, folderParents, name) {
  const chain = rawAncestors(folders, folderParents, name);
  return chain && chain.length > 0 ? chain[0] : null;
}

// Ancestors from the top level down, `name` excluded. [] for a root folder.
function getFolderAncestors(folders, folderParents, name) {
  const chain = rawAncestors(folders, folderParents, name);
  return chain ? chain.reverse() : [];
}

// 1 for a root folder, MAX_FOLDER_DEPTH at the deepest level.
function getFolderDepth(folders, folderParents, name) {
  return getFolderAncestors(folders, folderParents, name).length + 1;
}

function getChildFolders(folders, folderParents, name) {
  if (!folders) return [];
  return Object.keys(folders).filter(n => getFolderParent(folders, folderParents, n) === name);
}

function getRootFolderNames(folders, folderParents) {
  if (!folders) return [];
  return Object.keys(folders).filter(n => getFolderParent(folders, folderParents, n) === null);
}

// Every folder below `name`, parents before their children. Bounded twice: by
// getFolderParent (no cycle survives it) and by the depth cap.
function getDescendantNames(folders, folderParents, name) {
  const out = [];
  let level = [name];
  for (let d = 1; d < MAX_FOLDER_DEPTH && level.length > 0; d++) {
    const next = [];
    for (const n of level) next.push(...getChildFolders(folders, folderParents, n));
    out.push(...next);
    level = next;
  }
  return out;
}

// 1 for a folder with no sub-folders, 2 when it has children, and so on.
function getSubtreeHeight(folders, folderParents, name) {
  let height = 1;
  let level = [name];
  while (height < MAX_FOLDER_DEPTH) {
    const next = [];
    for (const n of level) next.push(...getChildFolders(folders, folderParents, n));
    if (next.length === 0) break;
    height++;
    level = next;
  }
  return height;
}

// The folder plus every folder below it — what a delete must remove, in one list.
function folderSubtreeNames(folders, folderParents, name) {
  return [name, ...getDescendantNames(folders, folderParents, name)];
}

// A shallow { name: chats } view of a subset, so the existing sortFolderNames can
// order a subset without being modified (and without its callers changing).
function pickFolders(folders, names) {
  const subset = {};
  for (const n of names) if (hasEntry(folders, n)) subset[n] = folders[n];
  return subset;
}

// Every conversation under a folder: its own first, then each child's subtree,
// in display order, each folder's set sorted by the current preference. Used by
// the tab-group button and by the sorts below.
function flattenFolderChats(folders, folderParents, name, sortPref) {
  const own = Array.isArray(folders[name]) ? sortChats(folders[name], sortPref) : [];
  const out = [...own];
  for (const child of sortedChildFolders(folders, folderParents, name, sortPref)) {
    out.push(...flattenFolderChats(folders, folderParents, child, sortPref));
  }
  return out;
}

// Children in display order, each ranked on its WHOLE subtree (like the roots),
// so a sub-folder whose only recent activity is deeper down still sorts as
// recent. The pin list is deliberately NOT passed: a dormant pin on a nested
// folder must not reorder its siblings. Recursion ends at the depth cap, because
// a folder at the last level has no children by getFolderParent's construction.
function sortedChildFolders(folders, folderParents, name, sortPref) {
  const view = {};
  for (const child of getChildFolders(folders, folderParents, name)) {
    view[child] = flattenFolderChats(folders, folderParents, child, sortPref);
  }
  return sortFolderNames(view, [], sortPref);
}

// Root folders in display order. Each root is ranked on its WHOLE subtree, so a
// parent whose only recent activity happened inside a sub-folder still sorts as
// recent under dateDesc instead of sinking to the bottom.
function sortedRootFolders(folders, folderParents, pinnedFolders, sortPref) {
  const view = {};
  for (const name of getRootFolderNames(folders, folderParents)) {
    view[name] = flattenFolderChats(folders, folderParents, name, sortPref);
  }
  return sortFolderNames(view, pinnedFolders, sortPref);
}

// May `child` be dropped into `parent`? Returns { ok: true } or a reason the
// caller turns into a message: 'missing' | 'self' | 'cycle' | 'depth' | 'already'.
function canNestFolder(folders, folderParents, child, parent) {
  if (typeof child !== 'string' || typeof parent !== 'string') return { ok: false, reason: 'missing' };
  if (child === parent) return { ok: false, reason: 'self' };
  if (isUnsafeKey(child) || isUnsafeKey(parent)) return { ok: false, reason: 'missing' };
  if (!hasEntry(folders, child) || !hasEntry(folders, parent)) return { ok: false, reason: 'missing' };
  if (getFolderParent(folders, folderParents, child) === parent) return { ok: false, reason: 'already' };
  // Into one of its own descendants: the map would hold a cycle.
  if (getFolderAncestors(folders, folderParents, parent).includes(child)) return { ok: false, reason: 'cycle' };
  // The dragged folder brings its whole subtree along, so it is the subtree's
  // height that has to fit under the target, not just the folder.
  if (getFolderDepth(folders, folderParents, parent) + getSubtreeHeight(folders, folderParents, child) > MAX_FOLDER_DEPTH) {
    return { ok: false, reason: 'depth' };
  }
  return { ok: true };
}

// New map with `child` nested under `parent`, or moved back to the top level
// when parent is null. Pure — the caller decides when to persist.
function withFolderParent(folderParents, child, parent) {
  const next = { ...(folderParents || {}) };
  if (typeof child !== 'string' || isUnsafeKey(child)) return next;
  if (parent === null || parent === undefined) delete next[child];
  else next[child] = parent;
  return next;
}

// Self-healing copy: keeps exactly the entries getFolderParent honours, so
// orphans, self-references, cycles and over-deep chains go. Run it before every
// save that carries folderParents, so a parent deleted on another device cannot
// leave the map growing forever.
function pruneFolderParents(folders, folderParents) {
  const next = {};
  for (const child of Object.keys(folderParents || {})) {
    if (!hasEntry(folders, child)) continue;
    const parent = getFolderParent(folders, folderParents, child);
    if (parent !== null) next[child] = parent;
  }
  return next;
}

// "A/B/C" for the folder-name box, or just the name at the top level. Raw names
// (emoji prefixes included) so the value round-trips through resolveFolderPath.
// This is also why typing a deep path is optional: clicking a folder's header
// fills the box with exactly this.
function folderDisplayPath(folders, folderParents, name) {
  return [...getFolderAncestors(folders, folderParents, name), name].join('/');
}

// Which folders must be expanded for `name` to be visible after a re-render.
function folderOpenPath(folders, folderParents, name) {
  return [...getFolderAncestors(folders, folderParents, name), name];
}

// What the folder-name box means. Returns
//   { name, parent, chain, created: string[], error: null | 'nestTooDeep' | 'exists' }
// with name === null when the caller should fall back to its own default.
// `chain` is every folder above `name`, top level first; `parent` is its last.
//
// Rule 1 is load-bearing: an existing folder literally named "a/b" must keep
// working, so an exact match always beats the path interpretation. Past that,
// the text is read left to right, and at each step the LONGEST existing folder
// that fits (its name may itself contain a slash) wins over a shorter cut — the
// multi-level form of "every cut point is tried".
function resolveFolderPath(folders, folderParents, typed) {
  const value = (typed || '').trim();
  const empty = { name: null, parent: null, chain: [], created: [], error: null };
  if (!value) return empty;

  if (hasEntry(folders, value)) {
    const chain = getFolderAncestors(folders, folderParents, value);
    return { name: value, parent: chain.length ? chain[chain.length - 1] : null, chain, created: [], error: null };
  }
  if (!value.includes('/')) {
    return { name: value, parent: null, chain: [], created: [value], error: null };
  }

  // Slash positions, so a segment can be any run between two of them.
  const cuts = [];
  for (let i = value.indexOf('/'); i !== -1; i = value.indexOf('/', i + 1)) cuts.push(i);
  const ends = [...cuts, value.length];

  const segments = [];
  let start = 0;
  let parent = null;
  let creating = false;   // once a segment is new, everything after it is new too
  while (start < value.length) {
    let picked = null;
    if (!creating) {
      // Longest existing folder starting here that sits under `parent`. The
      // FIRST segment may be any existing folder, wherever it is: "Notes/Ideas"
      // then means "a new Ideas inside Notes" even when Notes is itself nested,
      // so a deep save never needs the whole path typed out.
      for (let k = ends.length - 1; k >= 0; k--) {
        if (ends[k] <= start) continue;
        const candidate = value.slice(start, ends[k]).trim();
        if (candidate && !isUnsafeKey(candidate) && hasEntry(folders, candidate)
            && (segments.length === 0 || getFolderParent(folders, folderParents, candidate) === parent)) {
          picked = { name: candidate, end: ends[k] };
          break;
        }
      }
    }
    if (!picked) {
      const end = ends.find(e => e > start);
      const name = value.slice(start, end).trim();
      // "a//b", a leading or trailing slash: not a path the user meant.
      if (!name || isUnsafeKey(name)) {
        return { name: value, parent: null, chain: [], created: [value], error: null };
      }
      // The name is taken somewhere else in the tree — refuse rather than
      // silently re-parenting a folder the user did not drag.
      if (hasEntry(folders, name)) return { ...empty, error: 'exists' };
      creating = true;
      picked = { name, end };
    }
    segments.push(picked.name);
    parent = picked.name;
    start = picked.end + 1;
  }

  // Whatever sits above the first segment comes along with it.
  const above = getFolderAncestors(folders, folderParents, segments[0]);
  if (above.length + segments.length > MAX_FOLDER_DEPTH) return { ...empty, error: 'nestTooDeep' };
  if (new Set([...above, ...segments]).size !== above.length + segments.length) return { ...empty, error: 'exists' };

  const name = segments[segments.length - 1];
  const chain = [...above, ...segments.slice(0, -1)];
  const created = segments.filter(n => !hasEntry(folders, n));
  return { name, parent: chain.length ? chain[chain.length - 1] : null, chain, created, error: null };
}

// What a search term makes visible for one folder — computed without the DOM so
// it can be unit-tested. `show` false means the folder is filtered out entirely;
// `showAllChats` means the folder itself (or one above it) matched, so all of its
// conversations stay visible (the pre-existing behaviour for a name match).
//
// A folder must also surface when only something BELOW it matches: the parent is
// filtered first, so without that clause a matching sub-folder would be
// unreachable — at any depth.
// A typed destination → an existing folder. Empty means "the default folder";
// anything else must name a folder that exists, by name or by path — a save no
// longer creates folders (that is what "+ Folder" is for).
// Returns { name } | { empty: true } | { notFound: true }.
function resolveExistingFolder(folders, parents, typed) {
  const value = (typed || '').trim().replace(/\/+$/, '').trim();
  if (!value) return { empty: true };
  if (hasEntry(folders, value)) return { name: value };
  const resolved = resolveFolderPath(folders, parents, value);
  if (!resolved.error && resolved.name && resolved.created.length === 0) return { name: resolved.name };
  return { notFound: true };
}

function folderSearchState(folders, folderParents, name, term, entryMatches) {
  const needle = (term || '').toLowerCase();
  if (!needle) return { show: true, showAllChats: true };

  // entryMatches(entry, needle): how one row is searched. Conversations match
  // on their title; prompts also on their body.
  const matches = entryMatches || ((c, n) => (c.title || '').toLowerCase().includes(n));
  const nameMatches = (n) => n.toLowerCase().includes(needle);
  const chatMatches = (n) => Array.isArray(folders[n])
    && folders[n].some(c => matches(c, needle));

  const viaAncestor = getFolderAncestors(folders, folderParents, name).some(nameMatches);
  const self = nameMatches(name);
  const viaDescendant = getDescendantNames(folders, folderParents, name)
    .some(n => nameMatches(n) || chatMatches(n));
  return {
    show: viaAncestor || self || chatMatches(name) || viaDescendant,
    showAllChats: viaAncestor || self,
  };
}

// The right-click menu, as data. Both background.js build their menu from this
// so the two copies (deliberately unshared, CLAUDE.md §6) cannot drift, and so
// the shape is unit-testable — there is no test suite for background.js.
//
// It follows the tree: a folder with sub-folders becomes a submenu. A
// contextMenus item that has children is not clickable itself, hence the
// explicit "save here" entry at the top of each submenu. Ids stay
// `folder_<name>` at EVERY level: folder names are unique keys of one flat
// object, so the id already identifies the target unambiguously and survives a
// service-worker restart. Only the submenu containers take a `sub_` prefix,
// which the click handler never accepts as a save target.
function buildContextMenuModel(folders, folderParents, opts = {}) {
  const rootId = opts.rootId;
  const saveHereTitle = opts.saveHereTitle || '';
  const label = (name) => {
    const match = name.match(EMOJI_PREFIX_REGEX);
    return match ? `${match[1]} ${name.replace(EMOJI_PREFIX_REGEX, '')}` : `📁 ${name}`;
  };

  const items = [];
  const add = (name, parentId) => {
    const children = getChildFolders(folders, folderParents, name).sort(compareNames);
    if (children.length === 0) {
      items.push({ id: `folder_${name}`, parentId, title: label(name) });
      return;
    }
    const subId = `sub_${name}`;
    items.push({ id: subId, parentId, title: label(name) });
    items.push({ id: `folder_${name}`, parentId: subId, title: saveHereTitle });
    items.push({ id: `sep_${name}`, parentId: subId, type: 'separator' });
    for (const child of children) add(child, subId);
  };
  for (const root of getRootFolderNames(folders, folderParents).sort(compareNames)) add(root, rootId);
  return items;
}

// LZString decompression is pure JS and by far the slowest step of loadData,
// which the popup runs several times while it opens and again on every search
// keystroke, almost always on the same stored bytes. Remember the last payload
// decoded per slot and its JSON text: an identical payload skips straight to
// JSON.parse, which still builds a fresh object per call, so callers that mutate
// what loadData hands them cannot affect each other. Keyed by the payload itself,
// so there is nothing to invalidate — a new save simply misses.
const decompressMemo = new Map();
function decompressCached(slot, raw) {
  const hit = decompressMemo.get(slot);
  if (hit && hit.raw === raw) return hit.text;
  const text = LZString.decompressFromUTF16(raw);
  if (text !== null) decompressMemo.set(slot, { raw, text });
  return text;
}

// Decode a stored JSON payload (LZString-compressed string, or a legacy plain
// object). Returns { value, ok }: value is null when nothing is stored; ok is
// false when something IS stored but cannot be read. The distinction matters to
// every writer that would otherwise build on an empty result: a library that
// failed to decode must never be saved back over the bytes it could not read.
// slot names the memo entry (decompressCached).
function decodeStored(raw, slot) {
  if (raw === null || raw === undefined) return { value: null, ok: true };
  if (typeof raw !== 'string') return { value: raw, ok: true };
  try {
    const decompressed = decompressCached(slot, raw);
    if (decompressed === null) throw new Error("LZString returned null.");
    return { value: JSON.parse(decompressed), ok: true };
  } catch (error) {
    console.error(`🚨 ${slot} decompression error:`, error);
    return { value: null, ok: false };
  }
}

// Decode a stored LEGACY prompts payload ({ title: { text, timestamp, pinned } },
// pre-4.9.0 / 1.10.0). Returns null when there is nothing stored, and {} when
// the payload is corrupt. Only the migration still reads that format.
function decodePrompts(raw, slot = 'prompts') {
  const { value, ok } = decodeStored(raw, slot);
  if (!ok) return {};
  return value;
}

// ---------------------------------------------------------------------------
// Prompt library (4.9.0 / 1.10.0)
//
// Two halves, stored apart on purpose:
//   promptTree   = { folders: { name: [ { id, title, timestamp } ] },
//                    parents: { child: parent }, pinned: [ name ] }
//                  ALWAYS in storage.sync (chunks ptc0..N, pointer ptcN), so
//                  every browser of the account sees the same folders and titles
//                  whatever its body-sync setting.
//   promptBodies = { id: { text, updatedAt } }
//                  in storage.sync (pbc chunks) when THIS browser's
//                  syncPromptBodies (storage.local) is on, otherwise in
//                  storage.local (promptBodiesCompressed).
// Bodies are keyed by a stable id, never by title: with titles synced and
// bodies local, a rename on one browser would otherwise orphan the body every
// other browser holds under the old title. A folder entry has the same
// { title, timestamp } shape as a saved conversation, so every folder helper
// above (sortFolderNames, canNestFolder, folderSearchState …) works on
// promptTree.folders / promptTree.parents unchanged.
// ---------------------------------------------------------------------------

function emptyPromptTree() {
  return { folders: {}, parents: {}, pinned: [] };
}

const isPlainObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

function normalizePromptTree(raw) {
  const tree = emptyPromptTree();
  if (!isPlainObj(raw)) return tree;
  if (isPlainObj(raw.folders)) {
    for (const [name, entries] of Object.entries(raw.folders)) {
      if (isUnsafeKey(name) || !Array.isArray(entries)) continue;
      tree.folders[name] = entries.filter(e => isPlainObj(e)
        && typeof e.id === 'string' && typeof e.title === 'string');
    }
  }
  if (isPlainObj(raw.parents)) {
    for (const [child, parent] of Object.entries(raw.parents)) {
      if (!isUnsafeKey(child) && typeof parent === 'string') tree.parents[child] = parent;
    }
  }
  if (Array.isArray(raw.pinned)) {
    tree.pinned = raw.pinned.filter(n => typeof n === 'string' && hasEntry(tree.folders, n));
  }
  return tree;
}

function normalizePromptBodies(raw) {
  const bodies = {};
  if (!isPlainObj(raw)) return bodies;
  for (const [id, body] of Object.entries(raw)) {
    if (isUnsafeKey(id) || !isPlainObj(body) || typeof body.text !== 'string') continue;
    bodies[id] = { text: body.text, updatedAt: typeof body.updatedAt === 'number' ? body.updatedAt : 0 };
  }
  return bodies;
}

// Title → { id, folder, timestamp, text, updatedAt } — the shape the `#`
// trigger and the search need. text is null for a prompt whose body lives on
// another browser (titles are synced, bodies may not be).
function flattenPromptLibrary(tree, bodies) {
  const flat = {};
  for (const [folder, entries] of Object.entries(tree.folders)) {
    for (const e of entries) {
      if (hasEntry(flat, e.title)) continue;
      const body = hasEntry(bodies, e.id) ? bodies[e.id] : null;
      flat[e.title] = {
        id: e.id,
        folder,
        timestamp: e.timestamp || 0,
        text: body ? body.text : null,
        updatedAt: body ? body.updatedAt : 0,
      };
    }
  }
  return flat;
}

function promptTreeEntryCount(tree) {
  let n = 0;
  for (const entries of Object.values(tree.folders)) n += entries.length;
  return n;
}

// { folder, index, entry } for the prompt with this id / title, or null.
function findPromptEntry(tree, id) {
  for (const [folder, entries] of Object.entries(tree.folders)) {
    const index = entries.findIndex(e => e.id === id);
    if (index !== -1) return { folder, index, entry: entries[index] };
  }
  return null;
}

function findPromptByTitle(tree, title) {
  for (const [folder, entries] of Object.entries(tree.folders)) {
    const index = entries.findIndex(e => e.title === title);
    if (index !== -1) return { folder, index, entry: entries[index] };
  }
  return null;
}

// Prompt titles stay unique across the whole library: the `#name` trigger looks
// a prompt up by title alone.
function promptTitleTaken(tree, title, exceptId) {
  const hit = findPromptByTitle(tree, title);
  return !!hit && hit.entry.id !== exceptId;
}

function newPromptId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return 'p-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

// cyrb53 — a small, well-distributed 53-bit string hash.
function hash53(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

// The id a migrated prompt gets is derived from its title, not random. Two
// writers adopting the same legacy library (the service worker and a popup, or
// two browsers of the account) therefore produce the SAME ids, so a tree written
// by one and bodies written by the other still match instead of orphaning
// every body.
function legacyPromptId(title) {
  return 'legacy-' + hash53(title).toString(36);
}

// Drop the bodies whose id no longer appears in the tree (a prompt deleted on
// another browser). Only against a tree that holds at least one prompt: an
// empty tree is far more likely to be one that failed to arrive (sync reset,
// first sync of a new profile) than a library the user emptied, and pruning
// against it would wipe every body this browser holds.
function withoutOrphanBodies(tree, bodies) {
  if (promptTreeEntryCount(tree) === 0) return bodies;
  const live = new Set();
  for (const entries of Object.values(tree.folders)) for (const e of entries) live.add(e.id);
  const out = {};
  for (const [id, body] of Object.entries(bodies)) if (live.has(id)) out[id] = body;
  return out;
}

const latestBodyUpdate = (bodies) =>
  Object.values(bodies).reduce((max, b) => Math.max(max, b.updatedAt || 0), 0);

// Switching body sync on: which ids hold different text in the cloud and here?
function diffPromptBodies(cloud, local) {
  const conflicts = [];
  for (const [id, body] of Object.entries(local)) {
    if (hasEntry(cloud, id) && cloud[id].text !== body.text) conflicts.push(id);
  }
  return { conflicts, cloudLatest: latestBodyUpdate(cloud), localLatest: latestBodyUpdate(local) };
}

// Union of both sides; on a conflict, the side the user picked wins.
function mergePromptBodies(cloud, local, prefer = 'cloud') {
  const out = Object.assign({}, cloud);
  for (const [id, body] of Object.entries(local)) {
    if (!hasEntry(out, id) || (prefer === 'local' && out[id].text !== body.text)) out[id] = body;
  }
  return out;
}

function promptFolderDefaults() {
  const msg = (key, fallback) => {
    try { return (chrome.i18n && chrome.i18n.getMessage(key)) || fallback; } catch { return fallback; }
  };
  return {
    general: msg('defaultFolder', 'General'),
    important: msg('promptFolderImportant', 'Important'),
  };
}

// Fold a legacy { title: { text, timestamp, pinned } } library into tree +
// bodies (both mutated). A pinned prompt goes to "Important" (created pinned),
// every other one to "General". A title the tree already has (another browser
// migrated first) gets this browser's body if it has none here, is left alone
// when the text is the same, and otherwise arrives as "<title> (Imported)" —
// the same never-overwrite rule as mergePromptEntry. Returns true when anything
// changed.
function adoptLegacyPrompts(tree, bodies, legacy, names, now = Date.now()) {
  let changed = false;
  if (!isPlainObj(legacy)) return changed;
  for (const [title, data] of Object.entries(legacy)) {
    if (typeof title !== 'string' || isUnsafeKey(title) || !title.trim()) continue;
    const p = normalizePromptData(data);
    if (!p) continue;
    const ts = typeof p.timestamp === 'number' ? p.timestamp : now;
    const placed = placePromptNeverOverwrite(tree, bodies, title, p.text, ts,
      () => ensureDefaultPromptFolder(tree, p.pinned ? names.important : names.general, !!p.pinned),
      legacyPromptId);
    if (placed) changed = true;
  }
  return changed;
}

// Create one of the two default prompt folders if missing. "Important" (the
// home of formerly pinned prompts) is created pinned, since pins moved from
// prompts to folders.
function ensureDefaultPromptFolder(tree, name, pin) {
  if (!hasEntry(tree.folders, name)) {
    tree.folders[name] = [];
    if (pin && !tree.pinned.includes(name)) tree.pinned.push(name);
  }
  return name;
}

// Put a prompt into tree + bodies without ever overwriting one. A free title is
// placed in the folder folderFor() names; a title already present with no body
// on this side receives this body; the same text means it is already here;
// different text tries "<title> (Imported)", "(Imported 2)" … Returns true when
// something was written. idFor(title) supplies the id of a new entry.
function placePromptNeverOverwrite(tree, bodies, title, text, ts, folderFor, idFor) {
  for (let n = 0; ; n++) {
    const candidate = n === 0 ? title : `${title} (Imported${n === 1 ? '' : ' ' + n})`;
    const hit = findPromptByTitle(tree, candidate);
    if (!hit) {
      const folder = folderFor();
      const id = idFor(candidate);
      tree.folders[folder].push({ id, title: candidate, timestamp: ts });
      bodies[id] = { text, updatedAt: ts };
      return true;
    }
    const body = hasEntry(bodies, hit.entry.id) ? bodies[hit.entry.id] : null;
    if (!body) {
      bodies[hit.entry.id] = { text, updatedAt: ts };
      return true;
    }
    if (body.text === text) return false;
  }
}

// Merge an imported child → parent map into `parents`, top-down by each
// entry's depth in the backup: attached bottom-up, a level the cap must refuse
// would be accepted first (its pieces still short) and then block a valid
// level above it. An entry is taken only when it is safe on its own terms; a
// folder that already has a local placement keeps it.
function mergeImportedParents(folders, parents, imported) {
  const importDepth = (name) => {
    let depth = 0;
    const seen = new Set([name]);
    for (let n = name; hasEntry(imported, n) && depth <= MAX_FOLDER_DEPTH; depth++) {
      n = imported[n];
      if (typeof n !== 'string' || seen.has(n)) break;
      seen.add(n);
    }
    return depth;
  };
  const entries = Object.entries(imported).sort(([a], [b]) => importDepth(a) - importDepth(b));
  for (const [child, parent] of entries) {
    if (typeof child !== 'string' || typeof parent !== 'string') continue;
    if (hasEntry(parents, child)) continue;
    if (!canNestFolder(folders, parents, child, parent).ok) continue;
    parents[child] = parent;
  }
  return parents;
}

// The prompt half of a backup, readable and id-free:
//   prompts: { title: { text, timestamp, folder } }, promptFolders: [names],
//   promptFolderParents: { child: parent }, pinnedPromptFolders: [names]
// A prompt whose body is on another browser has no text here and is left out.
function exportPromptLibrary(tree, bodies) {
  const prompts = {};
  for (const [title, p] of Object.entries(flattenPromptLibrary(tree, bodies))) {
    if (typeof p.text !== 'string') continue;
    prompts[title] = { text: p.text, timestamp: p.timestamp, folder: p.folder };
  }
  return {
    prompts,
    promptFolders: Object.keys(tree.folders),
    promptFolderParents: Object.assign({}, tree.parents),
    pinnedPromptFolders: tree.pinned.slice(),
  };
}

const LEGACY_HANDOFF_TTL = 30 * 24 * 60 * 60 * 1000;

// One-time move of the pre-4.9.0 prompt library into promptTree/promptBodies.
// Run by each background.js (onInstalled, onStartup, and on the popup's request
// before its first render) — never by loadData, because a read must not write.
// Idempotent: with no legacy keys left it only makes sure syncPromptBodies is
// set. A legacy key reappearing later (written by a browser still on the old
// version) is adopted again the same way.
// callback(err, migrated)
// Runs are queued per context (a popup and the worker each have their own
// queue): the second run then finds no legacy key and does nothing. Across
// contexts, legacyPromptId keeps two concurrent runs writing the same ids.
let promptMigrationChain = Promise.resolve();
function migrateLegacyPrompts(callback) {
  promptMigrationChain = promptMigrationChain.then(() => new Promise((resolve) => {
    runPromptMigration((err, migrated) => {
      resolve();
      if (callback) callback(err, migrated);
    });
  }));
}

function runPromptMigration(callback) {
  const done = (err, migrated) => { if (callback) callback(err || null, !!migrated); };
  chrome.storage.sync.get(null, (sync) => {
    chrome.storage.local.get(null, (local) => {
      sync = sync || {};
      local = local || {};
      const settingMissing = local.syncPromptBodies === undefined;
      // The old switch was one synced flag; the new one is per browser and
      // starts where the old one stood.
      const syncBodies = settingMissing ? sync.syncPromptsEnabled === true : local.syncPromptBodies === true;

      const legacySyncRaw = assembleChunks(sync, 'pdc') ?? sync.promptsDataCompressed ?? sync.prompts ?? null;
      const legacyLocalRaw = local.promptsDataCompressed ?? local.prompts ?? null;

      if (legacySyncRaw === null && legacyLocalRaw === null) {
        if (settingMissing) chrome.storage.local.set({ syncPromptBodies: syncBodies }, () => done(null, false));
        else done(null, false);
        return;
      }

      // Never build on a tree or a body set that could not be read: saving the
      // result would replace the unreadable bytes for good.
      const treeRead = decodeStored(assembleChunks(sync, 'ptc'), 'promptTree');
      const bodiesRead = decodeStored(syncBodies ? assembleChunks(sync, 'pbc')
        : (local.promptBodiesCompressed ?? null), syncBodies ? 'syncBodies' : 'localBodies');
      if (!treeRead.ok || !bodiesRead.ok) { done('Prompt library unreadable'); return; }

      const tree = normalizePromptTree(treeRead.value);
      const bodies = normalizePromptBodies(bodiesRead.value);
      const names = promptFolderDefaults();

      // The old pdc chunks were the live library only while the old switch was
      // on, or as a handoff this browser had not taken in yet. An adopted or
      // expired handoff is stale: adopting it would bring back prompts the user
      // deleted since. It is removed all the same.
      const handoffAt = sync.promptsHandoffAt;
      const syncCopyLive = sync.syncPromptsEnabled === true
        || (!!handoffAt && local.promptsHandoffAdopted !== handoffAt && Date.now() - handoffAt < LEGACY_HANDOFF_TTL);
      const legacySync = decodeStored(legacySyncRaw, 'legacySyncPrompts');
      const legacyLocal = decodeStored(legacyLocalRaw, 'legacyLocalPrompts');

      // The copy this browser was actually reading goes first, so it wins a title.
      const copies = syncBodies ? [syncCopyLive && legacySync, legacyLocal] : [legacyLocal, syncCopyLive && legacySync];
      for (const copy of copies) {
        if (copy && copy.ok) adoptLegacyPrompts(tree, bodies, copy.value, names);
      }

      const toSave = { promptTree: tree, promptBodies: bodies };
      if (settingMissing) toSave.syncPromptBodies = syncBodies;
      saveData(toSave, (err) => {
        if (err) { done(err); return; }
        // A copy that could not be decoded is left where it is rather than
        // destroyed: nothing was adopted from it.
        const syncRemove = ['promptsHandoffAt'];
        if (legacySyncRaw !== null && legacySync.ok) {
          for (let i = 0; i < (sync.pdcN || 0); i++) syncRemove.push('pdc' + i);
          syncRemove.push('pdcN', 'promptsDataCompressed', 'prompts');
        }
        const localRemove = ['promptsHandoffAdopted'];
        if (legacyLocalRaw !== null && legacyLocal.ok) localRemove.push('promptsDataCompressed', 'prompts');
        chrome.storage.sync.remove(syncRemove, () => {
          chrome.storage.local.remove(localRemove, () => done(null, true));
        });
      });
    });
  });
}

// Read the body set held in the CLOUD (pbc chunks), whatever this browser's
// setting — what switching body sync on has to compare against.
// callback({ bodies, ok })
function readCloudPromptBodies(callback) {
  chrome.storage.sync.get(null, (sync) => {
    const read = decodeStored(assembleChunks(sync || {}, 'pbc'), 'syncBodies');
    callback({ bodies: normalizePromptBodies(read.value), ok: read.ok });
  });
}

function loadData(defaults, callback) {
  chrome.storage.sync.get(null, (syncResult) => {
    chrome.storage.local.get(null, (localResult) => {
      let finalData = Object.assign({}, defaults);
      syncResult = syncResult || {};
      localResult = localResult || {};
      const combinedResult = { ...localResult, ...syncResult };

      for (let key in combinedResult) {
        if (!DATA_KEYS.includes(key)) {
          finalData[key] = syncResult[key] !== undefined ? syncResult[key] : localResult[key];
        }
      }

      // open/closed UI state and the per-browser settings live in
      // storage.local; let them win over any stale synced copy.
      for (const k of LOCAL_UI_KEYS.concat(LOCAL_SETTING_KEYS)) {
        if (localResult[k] !== undefined) finalData[k] = localResult[k];
      }

      // 1. Folders — chunked format (fdcN + fdc0..N) or legacy single key
      const rawFoldersData = assembleChunks(syncResult, 'fdc')
        ?? syncResult.foldersDataCompressed
        ?? syncResult.folders
        ?? null;

      if (rawFoldersData) {
        if (typeof rawFoldersData === 'string') {
          try {
            const decompressed = decompressCached('folders', rawFoldersData);
            if (decompressed === null) throw new Error("LZString returned null.");
            finalData.folders = JSON.parse(decompressed);
          } catch (error) {
            console.error("🚨 Folders decompression error:", error);
            finalData.folders = defaults.folders || {};
          }
        } else {
          finalData.folders = rawFoldersData;
        }
      }

      // 2. Prompt library — structure always from sync, bodies from wherever
      //    this browser keeps them (see the block comment above).
      const syncBodies = localResult.syncPromptBodies === true;
      const treeRead = decodeStored(assembleChunks(syncResult, 'ptc'), 'promptTree');
      const bodiesRead = decodeStored(syncBodies ? assembleChunks(syncResult, 'pbc')
        : (localResult.promptBodiesCompressed ?? null), syncBodies ? 'syncBodies' : 'localBodies');
      const tree = normalizePromptTree(treeRead.value);
      const bodies = normalizePromptBodies(bodiesRead.value);
      finalData.promptTree = tree;
      finalData.promptBodies = bodies;
      finalData.syncPromptBodies = syncBodies;
      // false when either half failed to decode: callers must not write a
      // library they could not read (and must never prune bodies against it).
      finalData.promptLibraryOk = treeRead.ok && bodiesRead.ok;
      finalData.prompts = flattenPromptLibrary(tree, bodies);

      callback(finalData);
    });
  });
}

// True for "sync storage is full" (Chrome: QUOTA_BYTES / QUOTA_BYTES_PER_ITEM;
// Firefox words it differently but says "quota"), false for the write-RATE
// limits, which Chrome also reports as a quota ("... MAX_WRITE_OPERATIONS_PER_
// MINUTE quota"). A rate limit is gone a minute later.
function isStorageFullError(message) {
  return /quota/i.test(message) && !/MAX_WRITE_OPERATIONS|MAX_SUSTAINED_WRITE/i.test(message);
}

// opts.countSave: true only for an actual conversation save (the popup's Save
// button, the right-click menu and the quick-save shortcut). See finishSave.
function saveData(dataToSave, callback, opts = {}) {
  // Also fetch current chunk counts so we can clean up stale chunks from previous larger saves.
  chrome.storage.sync.get(['fdcN', 'ptcN', 'pbcN'], (syncState) => {
    chrome.storage.local.get(['syncPromptBodies'], (localState) => {
    syncState = syncState || {};
    localState = localState || {};
    const bodiesToSync = dataToSave.syncPromptBodies !== undefined
      ? dataToSave.syncPromptBodies === true
      : localState.syncPromptBodies === true;

    const syncToSet = {};
    const syncToRemove = [];
    const localToSet = {};
    // Keys superseded by this save. NOTHING here is deleted until every write has
    // been confirmed — see runCleanup below.
    const localToRemove = [];
    // Numbered chunks (fdc3, ptc0 ...) are only stale relative to the pointer
    // this save saw or wrote; runCleanup re-checks it. Anything else in
    // syncToRemove (legacy single keys) is unconditional.
    const chunkGuards = [];
    // Per-browser settings are written only AFTER the sync commit. Switching
    // body sync on writes the bodies to sync in this same save: had the setting
    // landed first and the sync set then failed (quota), the next load would
    // read bodies from a cloud that never received them.
    const localAfterCommit = {};

    // Pass through non-data keys (sortPref, pinnedFolders, etc.) to sync as-is,
    // except the device-local UI-state keys and per-browser settings, which go
    // to storage.local.
    for (const [k, v] of Object.entries(dataToSave)) {
      if (DATA_KEYS.includes(k)) continue;
      if (LOCAL_SETTING_KEYS.includes(k)) {
        localAfterCommit[k] = v;
      } else if (LOCAL_UI_KEYS.includes(k)) {
        localToSet[k] = v;
      } else {
        syncToSet[k] = v;
      }
    }

    // usageStats.saves is "conversations saved": the 's' the uninstall survey
    // reports (§9) and the review banner's threshold. Only the callers that
    // save a conversation say so.
    const countSave = opts.countSave === true;

    // The bookmark mirror only reflects folders, pins and sort order. Skip the
    // (expensive, full-tree) rebuild for pure UI-state writes like open/closed
    // folders, and for every prompt-library write. folderParents belongs here:
    // nesting a folder rewrites the shape of the mirrored tree while writing no
    // `folders` at all.
    const affectsBookmarks = !!(dataToSave.folders || dataToSave.pinnedFolders
      || dataToSave.sortPref || dataToSave.folderParents);

    const chunked = (value, prefix) => {
      const compressed = LZString.compressToUTF16(JSON.stringify(value));
      Object.assign(syncToSet, makeChunks(compressed, prefix));
      const newN = syncToSet[prefix + 'N'];
      const stale = [];
      for (let i = newN; i < (syncState[prefix + 'N'] || 0); i++) stale.push(prefix + i);
      chunkGuards.push({ pointer: prefix + 'N', expected: newN, keys: stale });
    };

    // --- Folders → sync, split into chunks to stay under kQuotaBytesPerItem (8 192 B) ---
    if (dataToSave.folders) {
      chunked(dataToSave.folders, 'fdc');
      syncToRemove.push('foldersDataCompressed', 'folders');
    }

    // --- Prompt structure → always sync ---
    if (dataToSave.promptTree) chunked(dataToSave.promptTree, 'ptc');

    // --- Prompt bodies → sync (chunked) if this browser syncs them, else local ---
    if (dataToSave.promptBodies) {
      if (bodiesToSync) {
        chunked(dataToSave.promptBodies, 'pbc');
        // The local copy is the only remaining backup until sync confirms.
        localToRemove.push('promptBodiesCompressed');
      } else {
        localToSet.promptBodiesCompressed = LZString.compressToUTF16(JSON.stringify(dataToSave.promptBodies));
        // The pbc chunks are left alone: other browsers that sync bodies read them.
      }
    }

    // Delete the superseded keys only once the replacement has actually landed.
    //
    // These removes used to fire before the set. If the set then FAILS (quota,
    // write-rate), the old chunks are already gone while the surviving pointer
    // still counts them: assembleChunks concatenates the missing keys as '',
    // LZString fails to decompress, and loadData falls back to an empty library.
    //
    // Safe to fire-and-forget once we are here: a failed cleanup only leaves a
    // stale chunk behind, and assembleChunks reads 0..N-1, so it is never seen.
    //
    // Which chunks are stale was computed from the pointer read at the START of
    // this save. Another writer (the popup and the service worker at once, or
    // another device through sync) can commit a larger set in between; so
    // re-read the pointers first and drop a range whose pointer no longer holds
    // the value this save left. (Generation-prefixed chunks would close the
    // remaining window too, but double peak usage against the shared 100 KB
    // quota — §7 of CLAUDE.md.)
    const runCleanup = () => {
      if (localToRemove.length > 0) chrome.storage.local.remove(localToRemove);
      const guarded = chunkGuards.filter(g => g.keys.length > 0);
      if (guarded.length === 0) {
        if (syncToRemove.length > 0) chrome.storage.sync.remove(syncToRemove);
        return;
      }
      chrome.storage.sync.get(guarded.map(g => g.pointer), (current) => {
        const keys = syncToRemove.slice();
        for (const g of guarded) {
          if ((current || {})[g.pointer] === g.expected) keys.push(...g.keys);
        }
        if (keys.length > 0) chrome.storage.sync.remove(keys);
      });
    };

    const committed = () => {
      const finish = () => {
        runCleanup();
        finishSave(callback, null, countSave, affectsBookmarks);
      };
      if (Object.keys(localAfterCommit).length === 0) { finish(); return; }
      chrome.storage.local.set(localAfterCommit, () => {
        if (chrome.runtime.lastError) {
          if (callback) callback("Storage Error (local): " + chrome.runtime.lastError.message);
          return;
        }
        finish();
      });
    };

    const doSyncSave = () => {
      // Nothing to write to sync (e.g. a local-only UI-state save like expanding
      // a folder) — skip the sync.set so it no longer counts against the quota.
      if (Object.keys(syncToSet).length === 0) {
        committed();
        return;
      }
      // The new chunks AND their pointers go out in this one set, whose quota
      // check Chrome evaluates as a unit — so this call is the commit point.
      chrome.storage.sync.set(syncToSet, () => {
        if (chrome.runtime.lastError) {
          // Nothing was deleted, so the previous state is still intact and readable.
          if (callback) callback(chrome.runtime.lastError.message || 'Storage error');
          return;
        }
        committed();
      });
    };

    if (Object.keys(localToSet).length > 0) {
      chrome.storage.local.set(localToSet, () => {
        if (chrome.runtime.lastError) {
          console.error("Local storage write failed:", chrome.runtime.lastError);
          const localErrMsg = "Storage Error (local): " + chrome.runtime.lastError.message;
          if (typeof window !== 'undefined' && window.showCustomModal) {
            window.showCustomModal({ title: localErrMsg, type: 'alert' });
          } else { console.warn(localErrMsg); }
          // Report the failure: callers check `err` to decide between a success
          // message and an error one.
          if (callback) callback(localErrMsg);
          return;
        }
        doSyncSave();
      });
    } else {
      doSyncSave();
    }
    });
  });
}

// Promise wrapper around saveData that REJECTS on a storage failure. Both
// background.js used `new Promise(resolve => saveData(data, resolve))`, which
// resolves *with* the error string and then discards it — so a quota-failed
// quick-save still showed "Saved!". There is no window in a service worker
// either, so utils.js's modal fallback never fires there: the write failed
// completely silently. Use this instead of hand-rolling the wrapper.
function saveDataAsync(dataToSave, opts = {}) {
  return new Promise((resolve, reject) => {
    saveData(dataToSave, (err) => (err ? reject(new Error(err)) : resolve()), opts);
  });
}

// Increment one usageStats counter ('opens' or 'saves') and hand the updated
// stats to `callback`. Both counters live in one object, so two independent
// read-modify-writes (the popup's open count in ui.js and a save landing just
// after) could each write back a copy missing the other's increment. Queuing
// them on one chain makes every bump in this context see the previous one.
// Different contexts (popup vs service worker) still share no chain, but they
// rarely bump within the same few milliseconds.
let usageStatsChain = Promise.resolve();
function bumpUsageStat(field, callback) {
  usageStatsChain = usageStatsChain.then(() => new Promise((resolve) => {
    chrome.storage.local.get(['usageStats'], (data) => {
      const stats = Object.assign({ saves: 0, opens: 0 }, (data && data.usageStats) || {});
      stats[field] = (stats[field] || 0) + 1;
      chrome.storage.local.set({ usageStats: stats }, () => {
        if (callback) callback(stats);
        resolve();
      });
    });
  })).catch(() => {});
  return usageStatsChain;
}

// err is null on success or an error message string on failure.
// countSave: when true (default), increment usageStats.saves ("conversations
// saved"). saveData passes it only when its caller asked (opts.countSave).
// affectsBookmarks: when true (default), re-mirror folders to bookmarks if the
// mobile-sync feature is on. Callers pass false for UI-state writes that don't
// change the bookmark tree (open/closed state) to avoid a full rebuild.
// Callers that don't pass the extra params continue to work unchanged.
function finishSave(callback, err = null, countSave = true, affectsBookmarks = true) {
  if (affectsBookmarks) resyncBookmarksFromStorage();

  if (countSave) bumpUsageStat('saves');

  if (callback) callback(err);
}

// --- BOOKMARKS SYNCHRONIZATION (MOBILE) ---
let isSyncingToBookmarks = false;
// Arguments of a request that arrived while a rebuild was running. Only the
// latest is kept: each caller loads fresh data, so it supersedes the others.
let pendingBookmarkSync = null;

const isBookmarkSyncEnabled = () => new Promise(r =>
  chrome.storage.sync.get(['syncBookmarksEnabled'], (d) => r(!!(d && d.syncBookmarksEnabled))));

// Rebuild the mirror from what is in storage now, if the feature is on.
// opts.followUp marks the one extra rebuild step 6 below may ask for.
function resyncBookmarksFromStorage(opts = {}) {
  chrome.storage.sync.get(['syncBookmarksEnabled', 'pinnedFolders', 'sortPref', 'folderParents'], (syncData) => {
    if (!syncData || !syncData.syncBookmarksEnabled) return;
    loadData({ folders: {} }, (data) => {
      syncToBookmarksTree(data.folders, syncData.pinnedFolders || [], syncData.sortPref || 'dateDesc',
        syncData.folderParents || {}, opts);
    });
  });
}

// The mirror's top-level bookmark folder. One definition for the builder, the
// open-time check and the switch-off cleanup: if they disagreed on the name or
// the match, the check would rebuild on every open or miss a duplicate.
function masterFolderName() {
  return chrome.i18n.getMessage("masterFolderName") || "Gemini Folders (Sync)";
}
function findMasterFolders() {
  const name = masterFolderName();
  return new Promise(r => chrome.bookmarks.search({ title: name }, r))
    .then(results => (results || []).filter(n => !n.url && n.title === name));
}

// A short fingerprint of everything the bookmark mirror is built from. Stored in
// storage.local as bookmarkMirrorStamp = { data, masterId } once a rebuild has
// completed, removed when one starts, so a rebuild cut short — the popup
// closing mid-way — never leaves a stamp that vouches for a partial tree.
// masterId ties the stamp to the tree THIS device built. The stamp is local but
// the tree is not: Chrome syncs bookmarks, so another device's rebuild replaces
// it, and the replacement arrives here as a folder with a different id.
function bookmarkMirrorStamp(folders, pinnedFolders = [], sortPref = 'dateDesc', folderParents = {}) {
  const text = JSON.stringify([folders, pinnedFolders, sortPref, folderParents]);
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return `${text.length}:${(h >>> 0).toString(36)}`;
}

// The popup used to rebuild the whole mirror on every open — delete the tree,
// then one sequential bookmarks.create per folder and per conversation — which
// on a large library kept the browser busy for seconds and slowed the very
// popup it ran in. Every save already rebuilds it (finishSave), so the open
// only has to catch what arrived some other way: a change synced from another
// device, a mirror removed, duplicated or replaced (by another device's
// rebuild). The stamp says whether the data changed; one search says whether
// the one tree there is still the one it describes.
// What it does NOT catch: a bookmark edited by hand inside the tree. The next
// save repairs that, which is the price of not rebuilding on every open.
function resyncBookmarksIfStale() {
  // A rebuild running in this page will leave the mirror current, and it has
  // already removed the stamp, so checking now would only queue a second one.
  if (isSyncingToBookmarks) return;
  chrome.storage.sync.get(['syncBookmarksEnabled'], (syncData) => {
    if (!syncData || !syncData.syncBookmarksEnabled) return;
    loadData({ folders: {}, pinnedFolders: [], sortPref: 'dateDesc', folderParents: {} }, (data) => {
      const stamp = bookmarkMirrorStamp(data.folders, data.pinnedFolders, data.sortPref, data.folderParents);
      chrome.storage.local.get(['bookmarkMirrorStamp'], async (local) => {
        const stored = local && local.bookmarkMirrorStamp;
        const masters = await findMasterFolders();
        const current = stored && stored.data === stamp
          && masters.length === 1 && masters[0].id === stored.masterId;
        if (current || isSyncingToBookmarks) return;
        syncToBookmarksTree(data.folders, data.pinnedFolders, data.sortPref, data.folderParents);
      });
    });
  });
}

async function syncToBookmarksTree(folders, pinnedFolders = [], sortPref = 'dateDesc', folderParents = {}, opts = {}) {
  let resolvedDuplicates = false;
  // 1. A rebuild is already running: queue this one instead of dropping it.
  //    Dropping it meant a save made while the popup's opening rebuild ran was
  //    never mirrored — the tree stayed stale until the next save. Same
  //    coalescing as updateContextMenu in background.js.
  if (isSyncingToBookmarks) {
    pendingBookmarkSync = [folders, pinnedFolders, sortPref, folderParents];
    return;
  }

  isSyncingToBookmarks = true;
  chrome.storage.local.remove('bookmarkMirrorStamp');

  // A bookmark that failed to be created (its callback gets no node) leaves the
  // tree incomplete; such a build must not stamp the mirror as current.
  let createFailed = false;
  const createBookmark = (props) => new Promise(r => chrome.bookmarks.create(props, (node) => {
    if (!node) createFailed = true;
    r(node);
  }));

  try {
    const MASTER_FOLDER_NAME = masterFolderName();

    // 2-3. Remove all existing master trees to eliminate stale duplicates
    for (const node of await findMasterFolders()) {
      await new Promise(r => chrome.bookmarks.removeTree(node.id, r));
    }

    // Brief delay to let bookmark removals propagate before rebuilding the tree
    await new Promise(r => setTimeout(r, BOOKMARK_PROPAGATION_DELAY));

    // 4. Master folder creation — unless the feature was switched off while the
    //    removals ran. The toggle's own cleanup has already happened by then, so
    //    a folder created here would never be removed.
    if (!(await isBookmarkSyncEnabled())) return;
    const masterNode = await createBookmark({ title: MASTER_FOLDER_NAME });

    // 5. Folder and bookmark creation loop (sorted).
    //
    // The mirror is nested exactly like the popup: a sub-folder becomes a real
    // bookmark folder inside its parent, after the parent's own conversations.
    // Flattening it to "Parent / Child" at the top level would both lose the
    // layout the feature exists to give and collide on names.
    const createFolderNode = async (parentId, folderName, index) => {
      const match = folderName.match(EMOJI_PREFIX_REGEX);
      const displayFolderName = match
        ? `${match[1]} ${folderName.slice(match[0].length)}`
        : folderName;

      const folderNode = await createBookmark({
        parentId,
        title: displayFolderName,
        index
      });

      const chats = sortChats(folders[folderName] || [], sortPref);
      let childIndex = 0;
      for (const chat of chats) {
        // Defence-in-depth: never mirror an unsafe URL into the bookmark tree,
        // even if legacy/corrupt storage carries one (import already gates on this).
        if (!isSafeUrl(chat.url)) continue;
        await createBookmark({
          parentId: folderNode.id,
          title: chat.title,
          url: chat.url,
          index: childIndex++
        });
      }
      return { folderNode, nextIndex: childIndex };
    };

    // Sub-folders continue the parent's index sequence, so they land after its
    // conversations rather than being interleaved with them — at every level.
    // The recursion is bounded: sortedChildFolders of a folder at the last
    // level is empty by getFolderParent's construction.
    const createSubtree = async (parentNodeId, folderName, index) => {
      const { folderNode, nextIndex } = await createFolderNode(parentNodeId, folderName, index);
      let subIndex = nextIndex;
      for (const child of sortedChildFolders(folders, folderParents, folderName, sortPref)) {
        await createSubtree(folderNode.id, child, subIndex++);
      }
    };
    const finalOrder = sortedRootFolders(folders, folderParents, pinnedFolders, sortPref);
    for (let i = 0; i < finalOrder.length; i++) {
      await createSubtree(masterNode.id, finalOrder[i], i);
    }

    // 6. Settle on exactly one master folder. The popup and the service worker
    //    each have their own isSyncingToBookmarks, so both can rebuild at once
    //    and leave two trees. Each builder keeps the same deterministic winner
    //    and removes the rest, so they cannot remove each other's and end with
    //    none. The winner is the LARGEST tree (lowest id breaks a tie), not
    //    simply the lowest id: the popup's rebuild dies whenever the popup
    //    closes, leaving a partial tree, and that must never beat a complete
    //    one. A switch-off during the build removes ours too.
    const enabled = await isBookmarkSyncEnabled();
    const masters = await findMasterFolders();
    let keep = null;
    if (enabled && masters.length === 1) {
      keep = masters[0].id;
    } else if (enabled && masters.length > 1) {
      const countNodes = (node) => 1 + (node.children || []).reduce((sum, c) => sum + countNodes(c), 0);
      const sized = [];
      for (const node of masters) {
        const tree = await new Promise(r => chrome.bookmarks.getSubTree(node.id, r));
        sized.push({ id: node.id, size: tree && tree[0] ? countNodes(tree[0]) : 0 });
      }
      sized.sort((a, b) => b.size - a.size
        || String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
      keep = sized[0].id;
      resolvedDuplicates = true;
    }
    for (const node of masters) {
      if (node.id !== keep) await new Promise(r => chrome.bookmarks.removeTree(node.id, r));
    }
    // Only for the tree this build created, complete. Not after resolving
    // duplicates (the tree kept is the largest, not necessarily this one, and
    // the follow-up rebuild below writes the stamp), and not when the one tree
    // left is another builder's — it may be a partial one whose popup closed.
    if (keep !== null && masterNode && keep === masterNode.id && !resolvedDuplicates && !createFailed) {
      chrome.storage.local.set({ bookmarkMirrorStamp: {
        data: bookmarkMirrorStamp(folders, pinnedFolders, sortPref, folderParents),
        masterId: masterNode.id,
      } });
    }
  } catch (error) {
    console.error("Critical error during sync :", error);
  } finally {
    isSyncingToBookmarks = false;
    if (pendingBookmarkSync) {
      const [nextFolders, nextPinned, nextSort, folderParents] = pendingBookmarkSync;
      pendingBookmarkSync = null;
      syncToBookmarksTree(nextFolders, nextPinned, nextSort, folderParents);
    } else if (resolvedDuplicates && !opts.followUp) {
      // The tree kept above is the largest, which is not necessarily the one
      // built from the newest data: a delete in the popup builds a SMALLER tree
      // than a quick-save that started a moment earlier from older data. Rebuild
      // once from storage so the mirror ends up current. Only once: a follow-up
      // never asks for another, so two builders cannot keep re-triggering.
      resyncBookmarksFromStorage({ followUp: true });
    }
  }
}

// Generic title extractor: runs a list of strategy functions in order, injected
// into the target page via executeScript. Each strategy returns a string or null.
// Site-specific implementations live in extensions/<name>/site-config.js.
function extractTitleLogic(strategies, defaultFallback) {
  for (const strategy of strategies) {
    const result = strategy();
    if (result && result.trim().length > 0) return result.trim();
  }
  return defaultFallback;
}

// Does this container really hold an entry called `name`?
//
// Folders and prompts are keyed by user-typed names on ordinary objects, so
// `folders[name]` is truthy for EVERY member of Object.prototype — not just the
// three that used to be blacklisted here. A folder named "toString", "valueOf"
// or "hasOwnProperty" therefore skipped its "create it if missing" guard and
// then threw on `.some()`, wedging the save button exactly like "__proto__"
// did. Blacklisting was the wrong shape of fix: the list can never be complete.
//
// An ownership test is complete, and it also makes those names simply *work* as
// ordinary folder titles instead of being refused.
function hasEntry(container, name) {
  return !!container && Object.prototype.hasOwnProperty.call(container, name);
}

// The one name an ownership check cannot rescue: assigning to "__proto__" on a
// plain object invokes the prototype setter instead of creating a property, so
// the entry is never stored and JSON.stringify emits {} — the folder or prompt
// silently disappears. Every other inherited name is fine once lookups go
// through hasEntry, so this is now a list of exactly one.
function isUnsafeKey(k) {
  return k === '__proto__';
}

// Add a prompt to `target` without ever overwriting one: the existing entry
// wins, and an incoming prompt whose text differs arrives as "<title> (Imported)",
// then "(Imported 2)", ... — the first free name. The suffix used to be fixed,
// so a second conflicting import silently replaced an earlier "(Imported)"
// prompt the user may since have edited. A candidate already holding the same
// text means this prompt is already here, which makes re-importing the same
// backup (or re-merging the same local library, see loadData) a no-op.
function mergePromptEntry(target, title, normalized) {
  const textOf = (v) => (typeof v === 'string' ? v : v && v.text);
  const sameText = (name) => textOf(target[name]) === normalized.text;
  if (!hasEntry(target, title)) { target[title] = normalized; return title; }
  if (sameText(title)) return title;
  for (let n = 1; ; n++) {
    const candidate = `${title} (Imported${n === 1 ? '' : ' ' + n})`;
    if (!hasEntry(target, candidate)) { target[candidate] = normalized; return candidate; }
    if (sameText(candidate)) return candidate;
  }
}

function isSafeUrl(url) {
  try {
    return /^https?:$/.test(new URL(url).protocol);
  } catch {
    return false;
  }
}

// Names the modifier key this platform actually has, for the {k} placeholder in
// chatLinkReuseHint (folders.js) and in the what's-new page: Cmd on macOS, Ctrl on
// Windows/Linux. Naming both would make the user work out which one is theirs, and
// hardcoding either into the 43 translations would be wrong on half the machines —
// hence the substitution. The control key's *name* is localized (German keyboards
// are labelled "Strg"), so it comes from the keyCtrl message; Command is called
// Cmd in every locale.
//
// Lives here rather than in folders.js because whats-new.js needs it too and must
// not load the whole folder renderer to get it. Pure in its inputs so both
// platforms are testable.
function modifierKeyLabel(platformHint, ctrlLabel) {
  return /Mac|iPhone|iPad/i.test(platformHint || '') ? 'Cmd' : (ctrlLabel || 'Ctrl');
}

function currentModifierKeyLabel() {
  const nav = typeof navigator !== 'undefined' ? navigator : {};
  // userAgentData.platform is the modern signal; platform/userAgent are the
  // fallbacks (same user-agent sniffing style as welcome.js's Firefox check).
  return modifierKeyLabel(
    nav.userAgentData?.platform || nav.platform || nav.userAgent,
    chrome.i18n.getMessage("keyCtrl"));
}

// A link dragged in from a web page onto the list (side panel): the site's own
// sidebar or search results. Returns { url, title } or null. The browser puts a
// dragged <a> on the data transfer in several shapes and each engine favours a
// different one: Firefox's text/x-moz-url is "url\ntitle", Chromium gives
// text/uri-list (comment lines start with #) plus a text/html fragment holding
// the anchor itself. A bare URL typed or selected as text/plain is the last
// resort. URLs arrive absolute, so a relative href on the page is no concern.
// The title is the first non-empty line of the link text: a site's sidebar
// entry often carries a second line (a date, a menu label) after the name.
function readDroppedLink(dataTransfer) {
  if (!dataTransfer || typeof dataTransfer.getData !== 'function') return null;
  const get = (type) => { try { return dataTransfer.getData(type) || ''; } catch { return ''; } };
  // An icon drawn with a ligature font is text: Gemini's search results put
  // "chat_bubble" before the conversation's name. Such a name is one
  // lower-case snake_case word, which a title practically never is.
  const isIconName = (line) => /^[a-z][a-z0-9]*(_[a-z0-9]+)+$/.test(line);
  const firstLine = (text) => (text || '').split(/\r?\n/).map(l => l.trim())
    .find(l => l && !isIconName(l)) || '';
  let url = '';
  let title = '';
  const moz = get('text/x-moz-url');
  if (moz) {
    const lines = moz.split(/\r?\n/);
    url = (lines[0] || '').trim();
    title = firstLine(lines.slice(1).join('\n'));
  }
  if (!url) {
    url = get('text/uri-list').split(/\r?\n/).map(l => l.trim()).find(l => l && !l.startsWith('#')) || '';
  }
  if (!url) {
    const plain = get('text/plain').trim();
    if (/^https?:\/\/\S+$/i.test(plain)) url = plain;
  }
  if (!url || !isSafeUrl(url)) return null;
  if (!title && typeof DOMParser !== 'undefined') {
    const html = get('text/html');
    if (html) {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const root = doc.querySelector('a[href]') || doc.body;
      // A parsed fragment is never rendered, so innerText is no better than
      // textContent, which runs blocks together ("NamePinned"). Mark each
      // block's start with a line break so firstLine can keep the name alone.
      if (root) {
        root.querySelectorAll('mat-icon, [class*="material-icons"], [class*="material-symbols"], [class*="google-symbols"], svg')
          .forEach(el => el.remove());
        root.querySelectorAll('div, p, li, br, h1, h2, h3, h4, h5, h6, section, header, footer')
          .forEach(el => el.before(doc.createTextNode('\n')));
        title = firstLine(root.textContent);
      }
    }
  }
  return { url, title };
}

// Does this address point at one conversation rather than at the site's home or
// new-chat page? Only a drop needs to ask: the Save button reads the tab the
// user is looking at, while a dragged link can be any link on the page. Every
// home address is compared after normalizeUrl, so a tracking parameter or a
// trailing fragment cannot make the home page look like a conversation.
function isConversationLink(url, homeUrls) {
  let parsed;
  try { parsed = new URL(url); } catch { return false; }
  const target = normalizeUrl(url);
  const homes = [parsed.origin + '/', ...(homeUrls || []).filter(Boolean)];
  return !homes.some(h => normalizeUrl(h) === target);
}

// Query parameters that ARE a conversation's identity on some site, so
// normalizeUrl keeps them; every other parameter is noise (tracking, UI state)
// and is dropped. Duck.ai (12/2026, #131) serves every chat on one path and tells
// them apart only by `?chatID=<uuid>` -- without it two conversations compare
// equal, and the second save reads "Already saved". Case-sensitive, as sent.
const CONVERSATION_QUERY_PARAMS = ['chatID'];

function normalizeUrl(rawUrl) {
  try {
    const urlObj = new URL(rawUrl);
    const kept = new URLSearchParams();
    for (const name of CONVERSATION_QUERY_PARAMS) {
      const value = urlObj.searchParams.get(name);
      if (value !== null) kept.set(name, value);
    }
    const query = kept.toString();
    return urlObj.origin + urlObj.pathname + (query ? '?' + query : '');
  } catch (error) {
    // Security Fallback
    return rawUrl.split('?')[0].split('#')[0];
  }
}

// Normalizes an imported prompt value to { text, ... }, or returns null if it
// carries no usable text. Accepts the legacy plain-string shape and the current
// object shape; anything else (numbers, arrays, missing text) is rejected.
function normalizePromptData(promptData) {
  if (typeof promptData === 'string') return { text: promptData };
  if (promptData && typeof promptData === 'object' && !Array.isArray(promptData)
      && typeof promptData.text === 'string') {
    return { ...promptData, text: promptData.text };
  }
  return null;
}

function mergeImportData(importedData) {
  return new Promise((resolve, reject) => {
    // A backup is always a plain object; reject null, primitives, and arrays.
    if (typeof importedData !== 'object' || importedData === null || Array.isArray(importedData)) {
      return reject(new Error("Invalid Format"));
    }

    loadData({ folders: {}, pinnedFolders: [], folderParents: {} }, (data) => {
      let currentFolders = data.folders || {};
      let currentPinned = data.pinnedFolders || [];
      let currentParents = data.folderParents || {};
      const promptTree = data.promptTree;
      const promptBodies = data.promptBodies;

      const isPlainObject = (v) => v && typeof v === 'object' && !Array.isArray(v);

      // --- BACKWARD COMPATIBILITY MANAGEMENT ---
      // Current format wraps content in { folders, pinnedFolders, prompts };
      // the legacy format is a flat { folderName: chats[] } object.
      let foldersToImport = {};
      let pinsToImport = [];
      let promptsToImport = {};
      let parentsToImport = {};

      if (isPlainObject(importedData.folders)) {
        foldersToImport = importedData.folders;
        if (Array.isArray(importedData.pinnedFolders)) {
          pinsToImport = importedData.pinnedFolders;
        }
        if (isPlainObject(importedData.prompts)) {
          promptsToImport = importedData.prompts;
        }
        // Backups written before nesting existed simply carry no map: everything
        // they contain imports at the top level, which is what it was.
        if (isPlainObject(importedData.folderParents)) {
          parentsToImport = importedData.folderParents;
        }
      } else if (!('folders' in importedData) && !('prompts' in importedData)) {
        // Legacy flat format: the object itself maps folder names to chat arrays.
        foldersToImport = importedData;
      }

      // 1. Merge folders and conversations. Skip entries whose value isn't an
      //    array of chats, and validate each chat's shape before storing it.
      for (const [folderName, chats] of Object.entries(foldersToImport)) {
        if (typeof folderName !== 'string' || isUnsafeKey(folderName) || !Array.isArray(chats)) continue;
        if (!hasEntry(currentFolders, folderName)) currentFolders[folderName] = [];
        chats.forEach(importedChat => {
          if (isPlainObject(importedChat)
              && typeof importedChat.title === 'string'
              && typeof importedChat.url === 'string'
              && isSafeUrl(importedChat.url)) {
            const cleanTargetUrl = normalizeUrl(importedChat.url);
            const isDuplicate = currentFolders[folderName].some(chat => normalizeUrl(chat.url) === cleanTargetUrl);
            if (!isDuplicate) currentFolders[folderName].push(importedChat);
          }
        });
      }

      // 2. Merge pins (without creating duplicates). hasEntry, not truthiness:
      //    currentFolders['toString'] is inherited and truthy, so a backup could
      //    pin a folder that does not exist and leave an orphan in the pin list.
      pinsToImport.forEach(pin => {
        if (typeof pin === 'string' && !isUnsafeKey(pin) && !currentPinned.includes(pin)
            && hasEntry(currentFolders, pin)) {
          currentPinned.push(pin);
        }
      });

      // 3. Merge prompts into the prompt tree. A pre-4.9.0 backup carries no
      //    folder: like the migration, a pinned prompt goes to "Important" and
      //    the rest to "General". A newer one names each prompt's folder, plus
      //    the folder list (so empty folders survive), their nesting and pins.
      //    Every imported prompt gets a fresh id; titles never overwrite
      //    (placePromptNeverOverwrite), and hasEntry keeps a prompt called
      //    "toString" from looking like a collision.
      const promptEntries = Object.entries(promptsToImport);
      const importsPrompts = promptEntries.length > 0
        || (Array.isArray(importedData.promptFolders) && importedData.promptFolders.length > 0);
      if (importsPrompts && !data.promptLibraryOk) {
        // Never write over a prompt library that could not be read.
        reject(new Error('Prompt library unreadable'));
        return;
      }
      if (importsPrompts) {
        const names = promptFolderDefaults();
        const validName = (n) => typeof n === 'string' && n.trim() !== '' && !isUnsafeKey(n);
        if (Array.isArray(importedData.promptFolders)) {
          for (const name of importedData.promptFolders) {
            if (validName(name) && !hasEntry(promptTree.folders, name)) promptTree.folders[name] = [];
          }
        }
        const now = Date.now();
        for (const [promptTitle, promptData] of promptEntries) {
          if (typeof promptTitle !== 'string' || isUnsafeKey(promptTitle) || !promptTitle.trim()) continue;
          const normalized = normalizePromptData(promptData);
          if (!normalized) continue; // skip malformed prompt entries
          const ts = typeof normalized.timestamp === 'number' ? normalized.timestamp : now;
          const folderFor = () => {
            if (validName(normalized.folder)) {
              if (!hasEntry(promptTree.folders, normalized.folder)) promptTree.folders[normalized.folder] = [];
              return normalized.folder;
            }
            return ensureDefaultPromptFolder(promptTree,
              normalized.pinned ? names.important : names.general, !!normalized.pinned);
          };
          placePromptNeverOverwrite(promptTree, promptBodies, promptTitle, normalized.text, ts, folderFor, newPromptId);
        }
        if (isPlainObject(importedData.promptFolderParents)) {
          mergeImportedParents(promptTree.folders, promptTree.parents, importedData.promptFolderParents);
        }
        promptTree.parents = pruneFolderParents(promptTree.folders, promptTree.parents);
        if (Array.isArray(importedData.pinnedPromptFolders)) {
          for (const pin of importedData.pinnedPromptFolders) {
            if (typeof pin === 'string' && hasEntry(promptTree.folders, pin) && !promptTree.pinned.includes(pin)) {
              promptTree.pinned.push(pin);
            }
          }
        }
      }

      // 4. Merge the nesting, AFTER the folders so both ends can be checked
      //    against the merged result (see mergeImportedParents).
      mergeImportedParents(currentFolders, currentParents, parentsToImport);

      // Final save. Reject on a storage failure instead of resolving blindly:
      // an import that hit the quota was reporting "Import successful!" while
      // nothing had been written — the worst possible moment to be wrong, since
      // the user is likely restoring a backup after losing data.
      const toSave = {
        folders: currentFolders,
        pinnedFolders: currentPinned,
        folderParents: pruneFolderParents(currentFolders, currentParents),
      };
      if (importsPrompts) {
        toSave.promptTree = promptTree;
        toSave.promptBodies = promptBodies;
      }
      saveData(toSave, (err) => {
        if (err) reject(new Error(err));
        else resolve();
      });
    });
  });
}

// ---------------------------------------------------------------------------
// Prompt trigger helpers (used by background.js for #trigger + Space injection)
// ---------------------------------------------------------------------------

// Returns all prompts whose stripped title starts with prefix (case-insensitive).
// Each result: { name: stripped-title, text: prompt-body }
// `prompts` is loadData's flat view. A prompt whose body lives on another
// browser (text null) is skipped: offering it would inject nothing.
function findPromptsByPrefix(prompts, prefix) {
  const needle = prefix.toLowerCase();
  const results = [];
  for (const [title, data] of Object.entries(prompts)) {
    if (typeof data !== 'string' && (!data || typeof data.text !== 'string')) continue;
    const stripped = title.replace(EMOJI_PREFIX_REGEX, '').trim();
    if (stripped.toLowerCase().startsWith(needle)) {
      results.push({ name: stripped, text: typeof data === 'string' ? data : (data.text || '') });
    }
  }
  return results;
}

// Injected into the AI page via executeScript (runs in PAGE context).
// Idempotent: always reconstructs content from the first line + new suggestions.
// Pass an empty array to clear the suggestion lines (keeps only line 1).
// extensionLabel: optional string shown on line 2; suggestions appear on line 3.
// newFirstLine: optional override for line 1 (used by autocomplete to update the
//   trigger while keeping the suggestion structure stable in one operation).
function insertSuggestionsInEditor(suggestions, selectors, extensionLabel, newFirstLine) {
  // Runs in the page MAIN world (serialized standalone) — keep self-contained.
  const active = document.activeElement;
  const activeEditable = !!active &&
    (active.isContentEditable || active.tagName === 'TEXTAREA' || active.tagName === 'INPUT');
  // Heuristic fallback shared with injectPromptIntoEditor: lowest sizeable visible
  // textarea/contenteditable, used only when the site's selectors match nothing.
  // (No console.warn here — this runs on every keystroke; the warning lives in
  // injectPromptIntoEditor to avoid log spam.)
  const findComposer = () => {
    const els = Array.from(document.querySelectorAll('textarea, [contenteditable=""], [contenteditable="true"]'))
      .filter(el => {
        if (el.getAttribute('contenteditable') === 'false') return false;
        const r = el.getBoundingClientRect();
        return r.width > 120 && r.height > 12;
      });
    if (!els.length) return null;
    return els.reduce((lo, el) => el.getBoundingClientRect().bottom > lo.getBoundingClientRect().bottom ? el : lo);
  };
  let editor = null;
  if (activeEditable) {
    for (const sel of selectors) {
      try { if (active.matches(sel)) { editor = active; break; } } catch (_) {}
    }
    if (!editor && active === findComposer()) editor = active;
  } else {
    for (const sel of selectors) {
      try { const found = document.querySelector(sel); if (found) { editor = found; break; } } catch (_) {}
    }
    if (!editor) editor = findComposer();
  }
  if (!editor) return false;
  editor.focus();

  if (editor.isContentEditable) {
    // innerText respects <p>/<br> as \n (unlike textContent which concatenates).
    const firstLine = (editor.innerText ?? editor.textContent).split('\n')[0].trim();

    if (editor.classList.contains('ql-editor')) {
      // Quill (Gemini): use a single insertText with '\n' because Quill's Delta format
      // treats '\n' as a paragraph break natively. Using insertParagraph desynchronises
      // Quill's model from the DOM in Firefox MAIN world (wrong element type inserted).
      const line1 = newFirstLine !== undefined ? newFirstLine : firstLine;
      const label = extensionLabel ? '== ' + extensionLabel + ' ==' : '';
      const labelPart = (label && suggestions.length > 0) ? '\n' + label : '';
      // Everything below the trigger line: '' or '\n== label ==\n#a  #b'.
      const tail = suggestions.length > 0 ? labelPart + '\n' + suggestions.map(n => '#' + n).join('  ') : '';
      const newContent = line1 + tail;

      // This runs on every keystroke while "#name" is typed. Rewriting the whole
      // field (select all + insertText, below) made Gemini re-render every line
      // and left the caret at the end of the suggestions until the deferred
      // setSelection brought it back: the text visibly jumped, and a key typed
      // in that gap landed after the suggestions. So: touch nothing when the
      // suggestions are already the right ones, and otherwise rewrite only the
      // lines below the one being typed, through Quill's own API when the page
      // exposes it (synchronous, the caret never leaves line 1).
      const qlContainer = editor.parentElement;
      const qlRoot = qlContainer?.parentElement;
      const quill = qlRoot?.__quill ?? qlContainer?.__quill;
      const tailOf = (text) => {
        const body = text.replace(/\n+$/, '');
        const nl = body.indexOf('\n');
        return nl === -1 ? '' : body.slice(nl);
      };
      if (newFirstLine === undefined && tailOf(editor.innerText ?? editor.textContent) === tail) return true;
      if (quill && typeof quill.getText === 'function' && typeof quill.insertText === 'function'
          && typeof quill.deleteText === 'function' && typeof quill.setSelection === 'function') {
        const text = quill.getText();               // Quill always ends it with '\n'
        const end = Math.max(0, text.length - 1);
        const nl = text.indexOf('\n');
        const keep = newFirstLine !== undefined ? 0 : (nl === -1 ? end : nl);
        if (end > keep) quill.deleteText(keep, end - keep, 'user');
        const insert = newFirstLine !== undefined ? newContent : tail;
        if (insert) quill.insertText(keep, insert, 'user');
        quill.setSelection(newFirstLine !== undefined ? line1.length : keep, 0, 'api');
        return true;
      }

      document.execCommand('selectAll', false, null);
      document.execCommand('insertText', false, newContent);
      // Quill updates its selection asynchronously after insertText. Defer cursor
      // repositioning so Quill has settled before we set the cursor position.
      return new Promise(resolve => setTimeout(() => {
        // Prefer Quill's own setSelection API: authoritative and not overridable.
        if (quill?.setSelection) {
          quill.setSelection(line1.length, 0, 'api');
        } else {
          // Fallback Range API — Quill has settled so our Range won't be overridden.
          const firstBlock = editor.querySelector('p') ?? editor;
          const lastText = Array.from(firstBlock.childNodes).filter(n => n.nodeType === 3).pop();
          const range = document.createRange();
          if (lastText) {
            range.setStart(lastText, lastText.textContent.length);
            range.collapse(true);
          } else {
            range.selectNodeContents(firstBlock);
            range.collapse(false);
          }
          const sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
        }
        resolve(true);
      }, 0));
    }

    // ProseMirror (Claude) / React (ChatGPT): use insertParagraph for a reliable
    // paragraph break — '\n' in insertText is not guaranteed to split paragraphs.
    const line1 = newFirstLine !== undefined ? newFirstLine : firstLine;
    document.execCommand('selectAll', false, null);
    document.execCommand('delete', false, null);
    document.execCommand('insertText', false, line1);
    if (suggestions.length > 0) {
      document.execCommand('insertParagraph', false, null);
      if (extensionLabel) {
        document.execCommand('insertText', false, '== ' + extensionLabel + ' ==');
        document.execCommand('insertParagraph', false, null);
      }
      document.execCommand('insertText', false, suggestions.map(n => '#' + n).join('  '));
    }

    // Place cursor at the end of the first block element (the first line).
    const firstBlock = editor.querySelector('p, div') ?? editor;
    const lastText = Array.from(firstBlock.childNodes).filter(n => n.nodeType === 3).pop();
    const range = document.createRange();
    if (lastText) {
      range.setStart(lastText, lastText.textContent.length);
    } else {
      range.selectNodeContents(firstBlock);
      range.collapse(false);
    }
    range.collapse(true);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    return true;
  }

  if (editor.tagName === 'TEXTAREA' || editor.tagName === 'INPUT') {
    const firstLine = editor.value.split('\n')[0];
    const line1 = newFirstLine !== undefined ? newFirstLine : firstLine;
    // Textarea editors (e.g. Open WebUI) omit the '#' prefix in suggestion names
    // to avoid triggering site-specific token processors.
    let newContent = line1;
    if (suggestions.length > 0) {
      if (extensionLabel) newContent += '\n== ' + extensionLabel + ' ==';
      newContent += '\n' + suggestions.join('  ');
    }
    const proto = editor.tagName === 'TEXTAREA'
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
    const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (nativeSetter) nativeSetter.call(editor, newContent); else editor.value = newContent;
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    editor.setSelectionRange(line1.length, line1.length);
    return true;
  }

  return false;
}

// Injected into the AI page via chrome.scripting.executeScript (runs in PAGE context).
// Finds the chat editor with the given CSS selectors and replaces its full content.
// Returns true if the editor was found and the injection was attempted; false otherwise.
//
// Editor targeting & a known limitation: when the user is focused in an editable
// element, we act on it only if it matches `selectors` OR is the page's main
// composer by heuristic — never a different field (that would steal the caret).
// Consequence: while editing a *previous* message, the #-trigger is a no-op on
// sites with specific selectors (ChatGPT / Gemini / Claude) but works in place on
// sites with generic-fallback selectors (DeepSeek / Grok / Perplexity / local LLM). If a
// site changes its DOM, the positional fallback keeps the main composer working
// and logs a console warning. Both behaviours are harmless — neither hijacks the
// main composer. Same targeting logic in insertSuggestionsInEditor.
function injectPromptIntoEditor(promptText, selectors, forceClear) {
  // Runs in the page MAIN world (serialized standalone) — keep self-contained.
  const active = document.activeElement;
  const activeEditable = !!active &&
    (active.isContentEditable || active.tagName === 'TEXTAREA' || active.tagName === 'INPUT');
  // Heuristic fallback: the lowest sizeable visible textarea/contenteditable
  // (chat composers sit at the bottom). Used ONLY when the site's own selectors
  // match nothing, so a DOM redesign degrades gracefully instead of breaking.
  const findComposer = () => {
    const els = Array.from(document.querySelectorAll('textarea, [contenteditable=""], [contenteditable="true"]'))
      .filter(el => {
        if (el.getAttribute('contenteditable') === 'false') return false;
        const r = el.getBoundingClientRect();
        return r.width > 120 && r.height > 12;
      });
    if (!els.length) return null;
    return els.reduce((lo, el) => el.getBoundingClientRect().bottom > lo.getBoundingClientRect().bottom ? el : lo);
  };
  let editor = null;
  let viaFallback = false;
  if (activeEditable) {
    // Act on the focused element only when it's a recognized main editor — never
    // a different field (e.g. editing a previous message), which would steal the caret.
    for (const sel of selectors) {
      try { if (active.matches(sel)) { editor = active; break; } } catch (_) {}
    }
    // Selectors may be stale: still act on the focused field if it's the page's
    // main composer (heuristic) — but never on a different field.
    if (!editor && active === findComposer()) { editor = active; viaFallback = true; }
  } else {
    for (const sel of selectors) {
      try { const found = document.querySelector(sel); if (found) { editor = found; break; } } catch (_) {}
    }
    if (!editor) { editor = findComposer(); viaFallback = !!editor; }
  }
  if (!editor) return false;
  if (viaFallback) {
    console.warn('[Folders extension] composer selectors matched nothing — used a positional fallback. The site DOM likely changed; selectors need updating.');
  }
  editor.focus();

  if (editor.isContentEditable) {
    if (forceClear) {
      // Dispatch beforeinput BEFORE the actual delete so Perplexity's React handler
      // can clear its chip/token state first. In Chrome, execCommand('delete') also
      // fires beforeinput — the duplicate is harmless. In Firefox, execCommand may not
      // fire it at all, so we do it manually here before touching the DOM.
      document.execCommand('selectAll', false, null);
      editor.dispatchEvent(new InputEvent('beforeinput', {
        bubbles: true, cancelable: true, inputType: 'deleteContentBackward',
      }));
      document.execCommand('delete', false, null);
      editor.textContent = '';
      // Do NOT dispatch 'input' here: that would trigger a React re-render that
      // restores the chip from state, undoing the DOM clear we just performed.
    }
    // Text as the user sees it (innerText keeps <p>/<br> as \n; jsdom has neither).
    const readText = () => (editor.innerText ?? editor.textContent ?? '').trim();

    // --- Lexical (Kimi): drive the editor's own API instead of execCommand ---
    // Lexical owns its selection model and only adopts the DOM selection when the
    // browser fires 'selectionchange' — an async task, so it lands after this
    // function has returned. Every execCommand replace therefore runs against a
    // selection Lexical believes is collapsed at the start of the field: the
    // delete is a no-op and the prompt is inserted *before* the "#name" trigger
    // instead of replacing it. Neither a synthetic 'selectionchange' nor repeated
    // deletes fix that — the selection is the problem, so we bypass it and swap
    // the whole editor state. The editor instance is exposed on its own root
    // element, the same escape hatch used for Quill's __quill below.
    // Skipped on forceClear sites (Meta AI): their chip-clearing path is
    // validated live and must keep behaving exactly as it does today.
    const lex = forceClear ? null : editor.__lexicalEditor;
    if (lex && typeof lex.parseEditorState === 'function'
            && typeof lex.setEditorState === 'function') {
      try {
        const json = lex.getEditorState().toJSON();
        // Reuse the shape of the nodes already in the field: the serialized node
        // format gained fields across Lexical versions, and cloning what this
        // build just produced keeps us compatible with all of them.
        const kids = json.root.children || [];
        const paraProto = kids.find(c => c.type === 'paragraph')
          || { type: 'paragraph', version: 1, format: '', indent: 0, direction: 'ltr' };
        const textProto = (paraProto.children || []).find(c => c.type === 'text')
          || { type: 'text', version: 1, detail: 0, format: 0, mode: 'normal', style: '' };
        // Styling fields are reset to plain text so the prompt doesn't inherit
        // whatever formatting the "#name" trigger happened to carry.
        const mkText = line => Object.assign({}, textProto,
          { text: line, detail: 0, format: 0, mode: 'normal', style: '' });
        json.root.children = promptText.split('\n').map(line => Object.assign({}, paraProto,
          { children: line === '' ? [] : [mkText(line)], textFormat: 0, textStyle: '' }));
        lex.setEditorState(lex.parseEditorState(json));
        // Caret at the end of the injected prompt, via Lexical's own focus API.
        if (typeof lex.focus === 'function') {
          lex.focus(undefined, { defaultSelection: 'rootEnd' });
        }
        // The state swap replaced the content outright — no execCommand needed,
        // and re-running the path below would inject the prompt a second time.
        return true;
      } catch (_) { /* unexpected Lexical shape — fall through to execCommand */ }
    }

    // Three-step replace: select all → delete → insert.
    document.execCommand('selectAll', false, null);
    document.execCommand('delete', false, null);
    document.execCommand('insertText', false, promptText);

    // Fallback for editors that ignore execCommand('insertText') (some React/ProseMirror
    // implementations revert DOM changes via their own state). Skipped when forceClear
    // is true (e.g. Perplexity): their beforeinput handler already acts on the
    // execCommand above, so dispatching it again causes double injection.
    //
    // The comparison is whitespace-normalized: block-based editors (Lexical on
    // Kimi/Meta AI, ProseMirror on Claude/Mistral) render each line as its own
    // <p>, so a multi-line prompt that landed *correctly* still reads back with
    // different whitespace — a raw compare would take it for a failure and
    // inject the prompt a second time.
    const landed = readText().replace(/\s+/g, ' ');
    if (!forceClear && landed !== promptText.replace(/\s+/g, ' ').trim()) {
      editor.dispatchEvent(new InputEvent('beforeinput', {
        bubbles: true, cancelable: true,
        inputType: 'insertText', data: promptText,
      }));
    }
    return true;
  }

  if (editor.tagName === 'TEXTAREA' || editor.tagName === 'INPUT') {
    const proto = editor.tagName === 'TEXTAREA'
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
    const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (forceClear) {
      // Clear to empty first so the framework can flush any chip/token state before
      // the final value is set — prevents Firefox from re-rendering stale chips.
      if (nativeSetter) nativeSetter.call(editor, ''); else editor.value = '';
      editor.dispatchEvent(new Event('input', { bubbles: true }));
      editor.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (nativeSetter) {
      nativeSetter.call(editor, promptText);
    } else {
      editor.value = promptText;
    }
    // Dispatch both input and change: React listens to input, Svelte/Vue also use change.
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    editor.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  return false;
}

// ---------------------------------------------------------------------------
// Uninstall survey URL (chrome.runtime.setUninstallURL)
// ---------------------------------------------------------------------------

// chrome.i18n.getUILanguage() returns BCP-47 tags ('pt-BR', 'zh-CN', 'en-US').
// Only pt and zh have regional variants among the site's 43 locales; everything
// else collapses to its base tag. Deliberately does NOT validate against the
// list of 43 codes — that list belongs to the website (AF_LANGS), which does the
// final check with an English fallback. Keeping it out of here avoids shipping a
// second copy of the language list in the extension.
function normalizeUiLang(raw) {
  const [base, region] = String(raw || '').replace('_', '-').toLowerCase().split('-');
  if (base === 'pt') return region === 'br' ? 'pt_BR' : 'pt_PT';
  if (base === 'zh') return (region === 'tw' || region === 'hk' || region === 'mo') ? 'zh_TW' : 'zh_CN';
  if (base === 'no') return 'nb';           // the site ships nb, not no
  return base || 'en';
}

// Builds the URL the browser opens when the extension is removed. Pure by
// design: the callers (both background.js) read storage/manifest and pass the
// values in, so the whole thing stays unit-testable.
//
// The install *date* is sent, never a day count: the uninstall URL is set long
// before it is opened, so a precomputed count would be stale. The page derives
// the tenure itself. Date is UTC day-precision — no timestamp, nothing that
// could single out a user.
//
// PRIVACY: the values go in the URL *fragment*, never the query string. The
// browser opens this page on its own when the extension is removed, so anything
// in the query would already be in the request line — logged by the host, and
// leaked onward via Referer — before the user had a say. Fragments are never
// sent to the server, which is what makes the page's own promise ("nothing
// leaves your device until you press Send") and the privacy policy's "its
// address carries six non-identifying details" both literally true. Do not
// "simplify" this back to '?'.
function buildUninstallUrl(base, opts) {
  const o = opts || {};
  const p = new URLSearchParams();
  if (o.lang) p.set('l', normalizeUiLang(o.lang));
  if (o.version) p.set('v', String(o.version));
  if (o.browser) p.set('b', String(o.browser));
  // Omitted rather than faked when unknown; 'ie' flags a date inferred at update
  // time for users who were already installed when the survey shipped.
  if (o.installedAt) {
    p.set('i', new Date(o.installedAt).toISOString().slice(0, 10));
    if (o.estimated) p.set('ie', '1');
  }
  p.set('o', String(Number(o.opens) || 0));
  // 's' is what makes 'o' interpretable: opens alone cannot tell "opened the popup
  // four times and saved nothing" from "actually used it". saves === 0 means the
  // user never got the core action to work.
  p.set('s', String(Number(o.saves) || 0));
  return base + '#' + p.toString();
}

if (typeof module !== 'undefined') {
  module.exports = {
    EMOJI_PREFIX_REGEX,
    readDroppedLink,
    isConversationLink,
    assembleChunks,
    makeChunks,
    sortFolderNames,
    sortChats,
    compareNames,
    nameSortKey,
    MAX_FOLDER_DEPTH,
    getFolderParent,
    getFolderAncestors,
    getFolderDepth,
    getDescendantNames,
    getSubtreeHeight,
    getChildFolders,
    getRootFolderNames,
    folderSubtreeNames,
    pickFolders,
    sortedChildFolders,
    sortedRootFolders,
    flattenFolderChats,
    canNestFolder,
    withFolderParent,
    pruneFolderParents,
    folderDisplayPath,
    folderOpenPath,
    resolveFolderPath,
    resolveExistingFolder,
    folderSearchState,
    buildContextMenuModel,
    loadData,
    saveData,
    finishSave,
    bumpUsageStat,
    isStorageFullError,
    mergePromptEntry,
    decodePrompts,
    decodeStored,
    emptyPromptTree,
    normalizePromptTree,
    normalizePromptBodies,
    flattenPromptLibrary,
    promptTreeEntryCount,
    findPromptEntry,
    findPromptByTitle,
    promptTitleTaken,
    newPromptId,
    legacyPromptId,
    withoutOrphanBodies,
    diffPromptBodies,
    mergePromptBodies,
    promptFolderDefaults,
    adoptLegacyPrompts,
    migrateLegacyPrompts,
    readCloudPromptBodies,
    ensureDefaultPromptFolder,
    placePromptNeverOverwrite,
    mergeImportedParents,
    exportPromptLibrary,
    syncToBookmarksTree,
    bookmarkMirrorStamp,
    resyncBookmarksIfStale,
    masterFolderName,
    findMasterFolders,
    extractTitleLogic,
    isSafeUrl,
    modifierKeyLabel,
    currentModifierKeyLabel,
    normalizeUrl,
    CONVERSATION_QUERY_PARAMS,
    normalizePromptData,
    mergeImportData,
    findPromptsByPrefix,
    injectPromptIntoEditor,
    insertSuggestionsInEditor,
    normalizeUiLang,
    buildUninstallUrl,
    saveDataAsync,
    isUnsafeKey,
    hasEntry,
  };
}
