// prompts.js — Shared Prompt-library UI for both extensions' popups.
//
// Since 4.9.0 / 1.10.0 the library is a folder tree, rendered by the same code
// as the conversation folders (renderFolderTree, folders.js) through the
// PROMPTS store below. This file supplies what is specific to prompts: the
// store (promptTree + promptBodies, see utils.js), the prompt rows with inline
// editing/auto-save and their actions (insert / copy / rename / delete), the
// save form, search, sort and the body-sync switch with its conflict dialog.
// The only site-specific piece — inserting a prompt into the active AI tab's
// editor — is delegated to window.insertPromptIntoActiveTab(text), which each
// extension defines in its own popup.js. That hook returns true on success and
// owns its own "not supported / editor not found" messaging.
//
// Loaded as a classic script before popup.js, so these top-level declarations
// are globals; popup.js calls initPromptsUI() from its DOMContentLoaded handler.

function autoResize(ta) {
  ta.style.height = 'auto';
  ta.style.height = Math.min(ta.scrollHeight, 200) + 'px';
}

const PROMPT_DELAY = { AUTOSAVE: 600, ICON: 1500 };

const promptStorageFullAlert = () => {
  if (window.showCustomModal) {
    window.showCustomModal({
      title: chrome.i18n.getMessage("storageFullError") || 'Storage full — not saved.',
      icon: 'warning',
      type: 'alert',
    });
  }
};

// --- Inline-edit autosave -----------------------------------------------------
//
// Typing in a prompt used to arm a 600 ms timer owned by that textarea's closure,
// and nothing else. Three ways that lost work silently:
//   1. closing the popup destroyed the document, and the timer with it;
//   2. renaming first moved the key, so the late callback looked up a title that
//      no longer existed and gave up;
//   3. any re-render — delete, search, mode toggle — rebuilt every node and
//      orphaned its timer.
// The edit now lives in one module-level slot that can be flushed on demand.
// There is only ever one: editing a second prompt means the first lost focus.
// It is keyed by the prompt's id, which a rename does not change.
let _pendingEdit = null;   // { id, text, timer }

// Writes still running. Clearing _pendingEdit is synchronous but the load/save
// that follows is not, so without this a caller that flushed and then read
// storage could read it *before* the write it just triggered had landed — blur
// followed by a click on Rename was enough to resurrect the old text.
let _commitChain = Promise.resolve();
let _commitsInFlight = 0;

function commitPendingEdit() {
  const pending = _pendingEdit;
  if (!pending) return Promise.resolve();
  clearTimeout(pending.timer);
  _pendingEdit = null;
  return new Promise((resolve) => {
    loadData({}, (data) => {
      // Gone (deleted on this or another browser).
      if (!findPromptEntry(data.promptTree, pending.id)) { resolve(); return; }
      // Never write a body set that could not be read: it would replace it.
      if (!data.promptLibraryOk) { promptStorageFullAlert(); resolve(); return; }
      const bodies = withoutOrphanBodies(data.promptTree, data.promptBodies);
      bodies[pending.id] = { text: pending.text, updatedAt: Date.now() };
      saveData({ promptBodies: bodies }, (err) => {
        // The old autosave passed no callback at all, so a full quota lost the
        // edit without a word.
        if (err) promptStorageFullAlert();
        resolve();
      });
    });
  });
}

// Commits the pending edit, if any, then runs `cb`. Safe to call unconditionally.
//
// `cb` runs only once every commit already queued has finished writing, so a
// caller may read storage inside it and be sure of seeing the edit. When there
// is nothing pending and nothing in flight the callback still runs
// synchronously — most callers are just re-rendering, and making them all
// asynchronous would be a needless behaviour change.
function flushPendingEdit(cb) {
  const runCb = () => { if (cb) { try { cb(); } catch (e) { console.error(e); } } };
  if (!_pendingEdit && _commitsInFlight === 0) { runCb(); return; }

  _commitsInFlight++;
  _commitChain = _commitChain
    .then(commitPendingEdit)
    .catch((e) => { console.error('Prompt autosave failed:', e); })
    .then(() => { _commitsInFlight--; });
  _commitChain.then(runCb);
}

function queueEdit(id, text) {
  // Switching prompts commits the previous one instead of dropping it.
  if (_pendingEdit && _pendingEdit.id !== id) flushPendingEdit();
  if (_pendingEdit) clearTimeout(_pendingEdit.timer);
  _pendingEdit = { id, text, timer: setTimeout(() => flushPendingEdit(), PROMPT_DELAY.AUTOSAVE) };
}

// Last-ditch save when the popup is dismissed. Genuinely best-effort: the write
// goes through async storage APIs and the document is torn down immediately
// after, so it may not land. `blur` is the path that actually saves — it fires
// first whenever focus moves — and this only covers closing the popup with the
// caret still in the box.
if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('pagehide', () => flushPendingEdit());
}

// --- The prompt folder store (see "Folder stores", folders.js) ---------------

// The folder view hands each entry its body text, so the search can match on
// it, and dates it by its latest edit, so "newest first" means what it says.
// Neither is stored in the tree: promptTreeFolders() strips them back out.
function promptFolderView(tree, bodies) {
  const folders = {};
  for (const [name, entries] of Object.entries(tree.folders)) {
    folders[name] = entries.map((e) => {
      const body = hasEntry(bodies, e.id) ? bodies[e.id] : null;
      return {
        id: e.id,
        title: e.title,
        timestamp: Math.max(e.timestamp || 0, body ? body.updatedAt || 0 : 0),
        text: body ? body.text : null,
      };
    });
  }
  return folders;
}

function promptTreeFolders(viewFolders, tree) {
  const created = new Map();
  for (const entries of Object.values(tree.folders)) for (const e of entries) created.set(e.id, e.timestamp);
  const out = {};
  for (const [name, entries] of Object.entries(viewFolders)) {
    out[name] = entries.map(e => ({
      id: e.id,
      title: e.title,
      timestamp: created.has(e.id) ? created.get(e.id) : e.timestamp,
    }));
  }
  return out;
}

const PROMPTS = {
  kind: 'prompts',
  listId: 'promptList',
  noResultsId: null,
  searchInputId: 'promptSearchInput',
  folderInputId: 'promptFolder',
  rowKind: 'prompt',
  tabGroups: false,
  load(cb) {
    loadData({ promptSortPref: 'dateDesc', openPromptFolders: [], openPrompts: [] }, (data) => {
      const tree = data.promptTree;
      cb({
        folders: promptFolderView(tree, data.promptBodies),
        parents: tree.parents,
        pinned: tree.pinned,
        sortPref: data.promptSortPref || 'dateDesc',
        open: data.openPromptFolders || [],
        openPrompts: data.openPrompts || [],
        tree,
        bodies: data.promptBodies,
        ok: data.promptLibraryOk,
      });
    });
  },
  // A structural change rewrites the whole tree (one synced blob). Deleting a
  // folder also drops the bodies of the prompts it held, on this side.
  save(state, changes, cb) {
    const out = {};
    if (changes.folders || changes.parents || changes.pinned) {
      if (!state.ok) { if (cb) cb('Prompt library unreadable'); return; }
      const folders = changes.folders ? promptTreeFolders(changes.folders, state.tree) : state.tree.folders;
      out.promptTree = {
        folders,
        parents: changes.parents || state.tree.parents,
        pinned: changes.pinned || state.tree.pinned,
      };
      if (changes.folders) {
        const live = new Set();
        for (const entries of Object.values(folders)) for (const e of entries) live.add(e.id);
        const bodies = {};
        let dropped = false;
        for (const [id, body] of Object.entries(state.bodies)) {
          if (live.has(id) || !findPromptEntry(state.tree, id)) bodies[id] = body;
          else dropped = true;
        }
        if (dropped) out.promptBodies = bodies;
      }
    }
    if (changes.open) out.openPromptFolders = changes.open;
    saveData(out, cb);
  },
  render(open, term) {
    flushPendingEdit(() => renderFolderTree(PROMPTS, open || [],
      term !== undefined ? term : promptSearchTerm()));
  },
  buildRows(folderName, entries, { folderDiv, ctx }) {
    const rows = document.createDocumentFragment();
    entries.forEach(entry => rows.appendChild(buildPromptItem(entry, folderName, ctx.state, folderDiv)));
    return rows;
  },
  entryMatches(entry, needle) {
    return (entry.title || '').toLowerCase().includes(needle)
      || (entry.text || '').toLowerCase().includes(needle);
  },
  dropEntry(payload, targetFolder) {
    if (payload.sourceFolder === targetFolder) return;
    movePrompt(payload.id, targetFolder);
  },
  deleteConfirm() {
    return chrome.i18n.getMessage("confirmDeletePromptFolder")
      || "This folder contains prompts. Are you sure you want to delete it?";
  },
  deleteConfirmSub(count) {
    return (chrome.i18n.getMessage("confirmDeletePromptFolderSub")
      || "This folder, its {count} sub-folder(s) and all their prompts will be deleted. Are you sure?")
      .replace("{count}", count);
  },
  emptyState() {
    return Object.assign(document.createElement('div'), {
      className: 'empty-state prompt-empty',
      textContent: chrome.i18n.getMessage("promptNoSavedYet") || 'No prompts saved yet.',
    });
  },
  searchMiss() {
    return Object.assign(document.createElement('div'), {
      className: 'empty-state prompt-empty',
      textContent: chrome.i18n.getMessage("noResults") || 'No results found',
    });
  },
};
window.PROMPTS = PROMPTS;

function promptSearchTerm() {
  return (document.getElementById('promptSearchInput')?.value || '').toLowerCase().trim();
}

// Every folder above `name`, plus `name`: what must be open for it to show.
function withOpenPath(open, tree, name) {
  const next = open.slice();
  for (const n of folderOpenPath(tree.folders, tree.parents, name)) if (!next.includes(n)) next.push(n);
  return next;
}

function movePrompt(id, targetFolder) {
  flushPendingEdit(() => loadData({ openPromptFolders: [] }, (data) => {
    const tree = data.promptTree;
    const hit = findPromptEntry(tree, id);
    if (!hit || !hasEntry(tree.folders, targetFolder) || hit.folder === targetFolder) return;
    if (!data.promptLibraryOk) { promptStorageFullAlert(); return; }
    tree.folders[hit.folder].splice(hit.index, 1);
    tree.folders[targetFolder].push(hit.entry);
    const open = withOpenPath(collectOpenFolders(PROMPTS), tree, targetFolder);
    saveData({ promptTree: tree, openPromptFolders: open }, (err) => {
      if (err) { promptStorageFullAlert(); return; }
      PROMPTS.render(open);
    });
  }));
}

function buildPromptItem(entry, folderName, state, folderDiv) {
  const { id, title } = entry;
  const hasBody = typeof entry.text === 'string';
  const openPrompts = (state && state.openPrompts) || [];

  const item = document.createElement('div');
  item.className = 'prompt-item' + (hasBody ? '' : ' prompt-item--elsewhere');
  item.dataset.promptId = id;
  const header = document.createElement('div');
  header.className = 'prompt-header';
  // Keyboard-accessible disclosure: the header acts as a button.
  header.setAttribute('role', 'button');
  header.setAttribute('tabindex', '0');
  const titleEl = document.createElement('div');
  titleEl.className = 'prompt-title';
  titleEl.textContent = title;
  const actions = document.createElement('div');
  actions.className = 'prompt-actions';

  const textArea = document.createElement('textarea');

  const sendBtn = document.createElement('button');
  sendBtn.className = 'action-btn prompt-insert-btn';
  setIcon(sendBtn, 'play');
  sendBtn.title = chrome.i18n.getMessage("promptInsertBtn") || 'Insert into chat';
  sendBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (!textArea.value) return;
    // Delegated to the extension: handles site detection, injection, and any
    // failure messaging. Returns true only if the prompt was inserted.
    const inserted = await window.insertPromptIntoActiveTab(textArea.value);
    if (inserted) {
      setIcon(sendBtn, 'check');
      setTimeout(() => { setIcon(sendBtn, 'play'); }, PROMPT_DELAY.ICON);
    }
  });

  const copyBtn = document.createElement('button');
  copyBtn.className = 'action-btn prompt-copy-btn';
  setIcon(copyBtn, 'copy');
  copyBtn.title = chrome.i18n.getMessage("promptCopyTitle") || 'Copy';
  copyBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!textArea.value) return;
    navigator.clipboard.writeText(textArea.value);
    setIcon(copyBtn, 'check');
    setTimeout(() => { setIcon(copyBtn, 'copy'); }, PROMPT_DELAY.ICON);
  });

  // A prompt whose body lives on another browser has nothing to insert or copy
  // until something is typed here.
  const syncBodyButtons = () => {
    sendBtn.disabled = !textArea.value;
    copyBtn.disabled = !textArea.value;
  };

  const renameBtn = document.createElement('button');
  renameBtn.className = 'action-btn edit-btn';
  setIcon(renameBtn, 'edit');
  renameBtn.title = chrome.i18n.getMessage("btnRename") || 'Rename';
  renameBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    const newTitle = await window.showCustomModal({
      title: chrome.i18n.getMessage("promptRenamePrompt") || "New prompt name:",
      type: 'prompt',
      defaultValue: title,
    });
    if (!newTitle || newTitle.trim() === '' || newTitle.trim() === title) return;
    const trimmed = newTitle.trim();
    if (isUnsafeKey(trimmed)) {
      window.showCustomModal({
        title: chrome.i18n.getMessage("reservedNameError") || 'That name is reserved — please choose another.',
        type: 'alert',
      });
      return;
    }
    // Commit first, so the read below sees the edit.
    flushPendingEdit(() => loadData({}, async (data) => {
      const tree = data.promptTree;
      if (!data.promptLibraryOk) { promptStorageFullAlert(); return; }
      if (!findPromptEntry(tree, id)) { PROMPTS.render(); return; }
      let bodies = null;
      const other = findPromptByTitle(tree, trimmed);
      if (other && other.entry.id !== id) {
        // Titles are unique (the `#name` trigger looks prompts up by title),
        // so taking a title means replacing the prompt that holds it.
        const confirmed = await window.showCustomModal({
          title: chrome.i18n.getMessage("promptDuplicateWarning") || "A prompt with this title already exists. Overwrite?",
          type: 'confirm',
        });
        if (!confirmed) return;
        tree.folders[other.folder].splice(other.index, 1);
        bodies = Object.assign({}, data.promptBodies);
        delete bodies[other.entry.id];
      }
      // The id does not change, so the body — here and on every other
      // browser — stays attached: only the synced tree is written.
      findPromptEntry(tree, id).entry.title = trimmed;
      const toSave = { promptTree: tree };
      if (bodies) toSave.promptBodies = bodies;
      saveData(toSave, (err) => {
        if (err) { promptStorageFullAlert(); return; }
        PROMPTS.render();
      });
    }));
  });

  const deleteBtn = document.createElement('button');
  deleteBtn.className = 'action-btn delete-btn';
  setIcon(deleteBtn, 'trash');
  deleteBtn.title = chrome.i18n.getMessage("promptDeleteTitle") || 'Delete';
  deleteBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    const isSure = await window.showCustomModal({
      title: chrome.i18n.getMessage("confirmDeletePrompt") || "Delete this prompt?",
      type: 'confirm'
    });
    if (!isSure) return;
    flushPendingEdit(() => loadData({}, (data) => {
      const tree = data.promptTree;
      const hit = findPromptEntry(tree, id);
      if (!hit) { PROMPTS.render(); return; }
      if (!data.promptLibraryOk) { promptStorageFullAlert(); return; }
      tree.folders[hit.folder].splice(hit.index, 1);
      const bodies = Object.assign({}, data.promptBodies);
      delete bodies[id];
      saveData({ promptTree: tree, promptBodies: bodies }, (err) => {
        if (err) { promptStorageFullAlert(); return; }
        PROMPTS.render();
      });
    }));
  });

  actions.appendChild(sendBtn);
  actions.appendChild(copyBtn);
  actions.appendChild(renameBtn);
  actions.appendChild(deleteBtn);
  header.appendChild(titleEl);
  header.appendChild(actions);

  textArea.className = 'prompt-text-edit';
  textArea.value = hasBody ? entry.text : '';
  if (!hasBody) {
    textArea.placeholder = chrome.i18n.getMessage("promptBodyElsewhere")
      || 'The text of this prompt is saved in another browser. Type here to give it one in this browser.';
  }
  textArea.setAttribute('writingsuggestions', 'false');
  textArea.setAttribute('spellcheck', 'false');
  syncBodyButtons();

  textArea.addEventListener('input', () => {
    autoResize(textArea);
    syncBodyButtons();
    queueEdit(id, textArea.value);
  });

  // Losing focus means the user is done with this box — commit immediately
  // rather than gambling on the debounce outliving whatever they do next.
  textArea.addEventListener('blur', () => flushPendingEdit());

  textArea.addEventListener('click', (e) => e.stopPropagation());

  let isPromptOpen = openPrompts.includes(id);
  textArea.style.display = isPromptOpen ? 'block' : 'none';
  header.setAttribute('aria-expanded', String(isPromptOpen));

  const togglePrompt = () => {
    const isCurrentlyOpen = textArea.style.display === 'block';
    textArea.style.display = isCurrentlyOpen ? 'none' : 'block';
    header.setAttribute('aria-expanded', String(!isCurrentlyOpen));
    if (!isCurrentlyOpen) autoResize(textArea);

    loadData({ openPrompts: [] }, (storageData) => {
      let currentOpen = storageData.openPrompts || [];
      if (isCurrentlyOpen) {
        currentOpen = currentOpen.filter(openId => openId !== id);
      } else if (!currentOpen.includes(id)) {
        currentOpen.push(id);
      }
      saveData({ openPrompts: currentOpen });
    });
  };
  header.addEventListener('click', togglePrompt);
  header.addEventListener('keydown', (e) => {
    // Ignore keys bubbling up from the action buttons inside the header.
    if (e.target !== header) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      togglePrompt();
    }
  });

  // A prompt row drags into another prompt folder, like a conversation does.
  item.setAttribute('draggable', 'true');
  item.addEventListener('dragstart', (e) => {
    item.classList.add('dragging');
    document.body.classList.add('is-dragging');
    if (folderDiv) folderDiv.classList.add('is-source-folder');
    if (window.setFolderDragState) window.setFolderDragState({ kind: 'prompt', folder: folderName, store: PROMPTS });
    e.dataTransfer.setData('text/plain', JSON.stringify({ kind: 'prompt', sourceFolder: folderName, id }));
    e.dataTransfer.effectAllowed = 'move';
  });
  item.addEventListener('dragend', () => {
    item.classList.remove('dragging');
    document.body.classList.remove('is-dragging');
    if (folderDiv) folderDiv.classList.remove('is-source-folder');
    if (window.setFolderDragState) window.setFolderDragState({ kind: null, folder: null, store: null });
  });
  textArea.setAttribute('draggable', 'false');

  item.appendChild(header);
  item.appendChild(textArea);
  if (isPromptOpen) requestAnimationFrame(() => autoResize(textArea));
  return item;
}

// onRendered (optional) runs once the list is in the DOM — the popup uses it to
// hold back work its first frame does not need (see afterFirstRender, ui.js).
function displayPrompts(onRendered) {
  if (!document.getElementById('promptList')) return;
  // Every re-render replaces the whole list, so an uncommitted edit in one of the
  // outgoing textareas would be thrown away — searching or switching modes
  // mid-sentence used to be enough to lose it.
  flushPendingEdit(() => renderFolderTree(PROMPTS, [], promptSearchTerm(), onRendered));
}
window.displayPrompts = displayPrompts;
// Read by the side panel's live refresh (popup-core.js), which must not rebuild
// the list under an edit that has not been written yet.
window.hasPendingPromptEdit = () => !!_pendingEdit || _commitsInFlight > 0;

// Every prompt folder path, for the save form's folder picker.
function promptFolderPaths() {
  return new Promise((resolve) => loadData({}, (data) => {
    const tree = data.promptTree;
    resolve(Object.keys(tree.folders).map(n => folderDisplayPath(tree.folders, tree.parents, n))
      .sort((a, b) => a.localeCompare(b)));
  }));
}

// --- Body sync: on / off and the conflict question ---------------------------

function formatSyncDate(ts) {
  if (!ts) return chrome.i18n.getMessage("syncConflictNever") || '—';
  try {
    return new Date(ts).toLocaleString(chrome.i18n.getUILanguage ? chrome.i18n.getUILanguage() : undefined,
      { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return new Date(ts).toLocaleString();
  }
}

// Switch this browser's body sync on. When the cloud and this browser hold
// different text for the same prompt, the user picks which side wins (for
// every conflicting prompt at once), or cancels. Resolves with true when the
// setting is now on.
async function enablePromptBodySync() {
  const data = await new Promise(r => flushPendingEdit(() => loadData({}, r)));
  const cloud = await new Promise(r => readCloudPromptBodies(r));
  if (!data.promptLibraryOk || !cloud.ok) { promptStorageFullAlert(); return false; }

  const local = data.promptBodies;
  const { conflicts, cloudLatest, localLatest } = diffPromptBodies(cloud.bodies, local);
  let prefer = 'cloud';
  if (conflicts.length > 0) {
    const choice = await window.showCustomModal({
      type: 'choice',
      icon: '',
      title: chrome.i18n.getMessage("syncConflictTitle") || 'Some prompts differ between the cloud and this browser',
      message: (chrome.i18n.getMessage("syncConflictBody")
        || '{n} prompt(s) have different text in the cloud and in this browser. Which version should be kept?')
        .replace('{n}', conflicts.length),
      choices: [
        { value: 'cloud', label: (chrome.i18n.getMessage("syncConflictUseCloud") || 'Cloud version (modified {date})').replace('{date}', formatSyncDate(cloudLatest)) },
        { value: 'local', label: (chrome.i18n.getMessage("syncConflictUseLocal") || 'This browser (modified {date})').replace('{date}', formatSyncDate(localLatest)) },
      ],
    });
    if (!choice) return false;
    prefer = choice;
  }
  const merged = withoutOrphanBodies(data.promptTree, mergePromptBodies(cloud.bodies, local, prefer));
  const err = await new Promise(r => saveData({ promptBodies: merged, syncPromptBodies: true }, r));
  if (err) { promptStorageFullAlert(); return false; }
  return true;
}

// Switch it off: this browser keeps a local copy of what the cloud holds. The
// cloud copy stays, for the browsers that still sync bodies.
async function disablePromptBodySync() {
  const data = await new Promise(r => flushPendingEdit(() => loadData({}, r)));
  if (!data.promptLibraryOk) { promptStorageFullAlert(); return false; }
  const err = await new Promise(r => saveData({ promptBodies: data.promptBodies, syncPromptBodies: false }, r));
  if (err) { promptStorageFullAlert(); return false; }
  return true;
}


function folderNotFoundMessage() {
  return chrome.i18n.getMessage("errorFolderNotFound")
    || 'No folder by that name. Pick one from the list, or create it with the folder button.';
}

// Wires up all the prompt-mode controls. Call once from popup.js on DOMContentLoaded.
function initPromptsUI() {
  const promptTitleInput = document.getElementById('promptTitle');
  const promptFolderInput = document.getElementById('promptFolder');
  const promptTextInput = document.getElementById('promptText');
  const savePromptBtn = document.getElementById('savePromptBtn');
  const syncPromptsToggle = document.getElementById('syncPromptsToggle');
  const promptStatusDiv = document.getElementById('promptStatus');
  const toggleAddPromptPanelBtn = document.getElementById('toggleAddPromptPanelBtn');
  const addPromptPanel = document.getElementById('addPromptPanel');
  const newPromptFolderBtn = document.getElementById('newPromptFolderBtn');

  const showStatus = (iconName, text, color, ms) => {
    setIconLabel(promptStatusDiv, iconName, text);
    promptStatusDiv.style.color = color;
    promptStatusDiv.style.display = 'block';
    setTimeout(() => promptStatusDiv.style.display = 'none', ms);
  };

  if (promptFolderInput && window.attachFolderPicker) window.attachFolderPicker(promptFolderInput, promptFolderPaths);

  if (newPromptFolderBtn) {
    newPromptFolderBtn.addEventListener('click', () => flushPendingEdit(() => createFolderFromPrompt(PROMPTS)));
  }

  // --- Body sync toggle (per browser: storage.local) ---
  chrome.storage.local.get(['syncPromptBodies'], (data) => {
    syncPromptsToggle.checked = !!(data && data.syncPromptBodies);
  });

  let switching = false;
  syncPromptsToggle.addEventListener('change', async (e) => {
    const wanted = e.target.checked;
    if (switching) { syncPromptsToggle.checked = !wanted; return; }
    switching = true;
    try {
      const ok = wanted ? await enablePromptBodySync() : await disablePromptBodySync();
      syncPromptsToggle.checked = ok ? wanted : !wanted;
      if (ok) displayPrompts();
    } finally {
      switching = false;
    }
  });

  // --- Save prompt ---
  let isSavingPrompt = false;
  savePromptBtn.addEventListener('click', async () => {
    if (isSavingPrompt) return;
    isSavingPrompt = true;

    const title = promptTitleInput.value.trim() || chrome.i18n.getMessage("untitledPrompt") || 'Untitled Prompt';
    // "__proto__" would hit Object.prototype's setter instead of creating a key:
    // the entry vanishes on JSON.stringify (isUnsafeKey, utils.js).
    if (isUnsafeKey(title)) {
      showStatus('warning', chrome.i18n.getMessage("reservedNameError") || 'That name is reserved — please choose another.', 'red', 2000);
      isSavingPrompt = false;
      return;
    }
    const text = promptTextInput.value.trim();
    if (!text) {
      showStatus('warning', chrome.i18n.getMessage("promptCannotBeEmpty") || 'Prompt cannot be empty!', 'red', 2000);
      isSavingPrompt = false;
      return;
    }

    loadData({ openPromptFolders: [] }, async (data) => {
      const tree = data.promptTree;
      if (!data.promptLibraryOk) {
        showStatus('warning', chrome.i18n.getMessage("storageFullError") || 'Storage full — prompt not saved.', 'red', 4000);
        isSavingPrompt = false;
        return;
      }
      const target = resolveExistingFolder(tree.folders, tree.parents, promptFolderInput ? promptFolderInput.value : '');
      if (target.notFound) {
        showStatus('warning', folderNotFoundMessage(), 'red', 4000);
        isSavingPrompt = false;
        return;
      }
      const folder = target.empty
        ? ensureDefaultPromptFolder(tree, promptFolderDefaults().general, false)
        : target.name;

      const bodies = Object.assign({}, data.promptBodies);
      const now = Date.now();
      const existing = findPromptByTitle(tree, title);
      if (existing) {
        const confirmed = await window.showCustomModal({
          title: chrome.i18n.getMessage("promptDuplicateWarning") || "A prompt with this title already exists. Overwrite?",
          type: 'confirm'
        });
        if (!confirmed) { isSavingPrompt = false; return; }
        // Overwriting keeps the prompt's id (so every browser's copy follows)
        // and moves it where this save says.
        tree.folders[existing.folder].splice(existing.index, 1);
        tree.folders[folder].push({ id: existing.entry.id, title, timestamp: now });
        bodies[existing.entry.id] = { text, updatedAt: now };
      } else {
        const id = newPromptId();
        tree.folders[folder].push({ id, title, timestamp: now });
        bodies[id] = { text, updatedAt: now };
      }
      const open = withOpenPath(data.openPromptFolders || [], tree, folder);
      saveData({ promptTree: tree, promptBodies: bodies, openPromptFolders: open }, (err) => {
        isSavingPrompt = false;
        if (err) {
          showStatus('warning', chrome.i18n.getMessage("storageFullError") || 'Storage full — prompt not saved.', 'red', 4000);
          return;
        }
        promptTitleInput.value = '';
        promptTextInput.value = '';
        if (promptFolderInput) promptFolderInput.value = '';
        showStatus('checkCircle', chrome.i18n.getMessage("promptSaved") || 'Prompt saved!', '#1e8e3e', 2000);
        if (addPromptPanel) {
          addPromptPanel.style.display = 'none';
          if (toggleAddPromptPanelBtn) setIconLabel(toggleAddPromptPanelBtn, 'add', chrome.i18n.getMessage("promptAddBtn") || "Add Prompt");
        }
        PROMPTS.render(open);
      });
    });
  });

  // --- Prompt search ---
  // Debounce: displayPrompts re-reads + decompresses all storage and rebuilds
  // the list on every call, so coalesce fast typing into one render.
  let promptSearchDebounce;
  document.getElementById('promptSearchInput').addEventListener('input', () => {
    clearTimeout(promptSearchDebounce);
    promptSearchDebounce = setTimeout(() => displayPrompts(), 150);
  });

  // --- Prompt sort ---
  const promptSortToggleBtn = document.getElementById('promptSortToggleBtn');
  const promptSortMenu = document.getElementById('promptSortMenu');

  promptSortToggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    promptSortMenu.classList.toggle('show');
  });

  // Keyboard + screen-reader access for the sort options (src/ui.js).
  if (window.makeMenuAccessible) {
    // A single-choice group: aria-checked follows the .active class.
    window.makeMenuAccessible(promptSortToggleBtn, promptSortMenu,
      () => promptSortMenu.querySelectorAll('.dropdown-item'), { radio: true });
  }

  // A plain sync key (saveData passes it through as-is), so read just that key:
  // a full loadData here decompressed the whole library for one word.
  chrome.storage.sync.get(['promptSortPref'], (data) => {
    const promptSortPref = (data && data.promptSortPref) || 'dateDesc';
    const activeItem = document.querySelector(`#promptSortMenu .dropdown-item[data-value="${promptSortPref}"]`);
    if (activeItem) activeItem.classList.add('active');
    // Mark the toggle when a non-default order is active (dateDesc is the default).
    promptSortToggleBtn.classList.toggle('has-custom-sort', promptSortPref !== 'dateDesc');
  });

  document.querySelectorAll('#promptSortMenu .dropdown-item').forEach(item => {
    item.addEventListener('click', () => {
      const value = item.getAttribute('data-value');
      document.querySelectorAll('#promptSortMenu .dropdown-item').forEach(i => i.classList.remove('active'));
      item.classList.add('active');
      promptSortMenu.classList.remove('show');
      promptSortToggleBtn.classList.toggle('has-custom-sort', value !== 'dateDesc');
      const open = collectOpenFolders(PROMPTS);
      saveData({ promptSortPref: value }, () => PROMPTS.render(open));
    });
  });

  // --- Add-prompt panel toggle ---
  if (toggleAddPromptPanelBtn && addPromptPanel) {
    toggleAddPromptPanelBtn.addEventListener('click', () => {
      const isHidden = addPromptPanel.style.display === 'none';
      addPromptPanel.style.display = isHidden ? 'block' : 'none';
      if (isHidden) setIconLabel(toggleAddPromptPanelBtn, 'remove', chrome.i18n.getMessage("btnCancel") || "Cancel");
      else setIconLabel(toggleAddPromptPanelBtn, 'add', chrome.i18n.getMessage("promptAddBtn") || "Add Prompt");
    });
  }
}
window.initPromptsUI = initPromptsUI;

// Exposed for unit tests only (Node; `module` is undefined in the popup). The
// autosave state lives for one popup session in production, but a test file
// shares one module instance across every test — without this, an edit left
// pending by one test leaks into the next. Same pattern as prompt-trigger.js.
if (typeof module !== 'undefined') {
  module.exports = {
    resetAutosaveState() {
      if (_pendingEdit) clearTimeout(_pendingEdit.timer);
      _pendingEdit = null;
      _commitChain = Promise.resolve();
      _commitsInFlight = 0;
    },
    PROMPTS,
    promptFolderView,
    promptTreeFolders,
    enablePromptBodySync,
    disablePromptBodySync,
    flushPendingEdit,
  };
}
