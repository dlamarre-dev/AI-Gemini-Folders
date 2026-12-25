// folders.js

// What is being dragged right now. dataTransfer.getData() returns '' during
// dragover by spec, so the payload cannot be inspected while deciding whether a
// drop target should light up — this is read instead. The popup is a single
// document, so one module-level value is enough.
let dragState = { kind: null, folder: null, store: null };
let globalDragWired = false;

// The way out of a folder is the whole popup: anywhere that is not a specific
// folder — above the list, below it, either side, the gaps between cards —
// drops the dragged sub-folder back at the top level. Folder cards stop
// propagation, so their own drop still wins wherever it applies.
//
// Wired on the document, once. Re-wiring per render would stack listeners and
// fire the un-nest save several times for one drop; and the document is also
// the only place that reliably sees a drag ending outside the popup, where the
// source element's own dragend may never run — a stale drag state would leave
// the popup offering itself as a drop target during the next, unrelated drag.
// A link dragged in from a web page (the site's sidebar or search results),
// as opposed to one of our own rows: those set dragState on dragstart, and an
// <a> row carries text/uri-list too, so the state is what tells them apart.
// Only the side panel can receive one in practice: a popup closes as soon as
// the page is clicked.
function isExternalLinkDrag(e) {
  if (dragState.kind !== null || !e.dataTransfer) return false;
  const types = Array.from(e.dataTransfer.types || []);
  return types.includes('text/uri-list') || types.includes('text/x-moz-url');
}

// Hands a dropped link to the save flow (initSaveConversation, popup-core.js);
// null folder = the default folder, as an empty folder field means on Save.
function dropExternalLink(e, folderName) {
  e.preventDefault();
  const link = readDroppedLink(e.dataTransfer);
  if (link && window.saveDroppedLink) window.saveDroppedLink(link, folderName);
}

// Empty space of the conversation list: the default folder. Without it a fresh
// install, which has no folder yet, would have nowhere to drop a link.
function overConversationList(e) {
  const list = document.getElementById(CONVERSATIONS.listId);
  return !!(list && e.target instanceof Node && list.contains(e.target));
}

function wireGlobalDragHandlers() {
  if (globalDragWired) return;
  globalDragWired = true;

  document.addEventListener('dragover', (e) => {
    if (isExternalLinkDrag(e) && overConversationList(e)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      return;
    }
    if (dragState.kind !== 'folder') return;
    // Also stops the browser from pasting the drag payload into whatever input
    // the pointer happens to be over.
    e.preventDefault();
    document.body.classList.add('drop-to-root');
  });

  document.addEventListener('drop', (e) => {
    document.body.classList.remove('drop-to-root');
    if (isExternalLinkDrag(e) && overConversationList(e)) { dropExternalLink(e, null); return; }
    if (dragState.kind !== 'folder') return;
    dropFolderAtRoot(e);
  });

  document.addEventListener('dragend', () => {
    dragState = { kind: null, folder: null, store: null };
    document.body.classList.remove('drop-to-root');
  });
}

// ---------------------------------------------------------------------------
// Folder stores
//
// The folder tree — nesting, pins, the dotted divider, rename, delete, drag &
// drop, lazy filling — is the same for conversations and for prompts (4.9.0 /
// 1.10.0). What differs is where the tree is stored and what a row is, and
// that is all a store describes:
//   listId / noResultsId / searchInputId / folderInputId   the DOM it renders into
//   load(cb)            → cb(state): { folders, parents, pinned, sortPref, open, … }
//   save(state, changes, cb)  changes: { folders?, parents?, pinned?, open? }
//   render(open, term)  re-render the whole list
//   buildRows(folderName, entries, rowCtx) → DocumentFragment
//   entryMatches(entry, needle)  search
//   dropEntry(payload, targetFolder)  a row dropped on a folder
//   rowKind             the `kind` of a row's drag payload
//   tabGroups           offer "open as tab group"
//   deleteConfirm()     the "folder is not empty" question
//   deleteConfirmSub(n) the same, when n sub-folders go with it
//   emptyState()        element shown when there is no folder at all
// Every action below takes its store last and defaults to conversations, which
// is what they were before the prompt tree existed.
// ---------------------------------------------------------------------------

const storageFullAlert = () => window.showCustomModal({
  title: chrome.i18n.getMessage("storageFullError") || 'Storage full — not saved.', type: 'alert', icon: 'warning',
});

const currentSearchTerm = (store) => {
  const searchInput = document.getElementById(store.searchInputId);
  return ((searchInput && searchInput.value) || "").toLowerCase();
};

const CONVERSATIONS = {
  kind: 'conversations',
  listId: 'folderList',
  noResultsId: 'noResults',
  searchInputId: 'searchInput',
  folderInputId: 'folderName',
  rowKind: 'chat',
  tabGroups: true,
  load(cb) {
    loadData({ folders: {}, pinnedFolders: [], sortPref: 'dateDesc', openFolders: [], folderParents: {} }, (data) => {
      cb({
        folders: data.folders,
        parents: data.folderParents || {},
        pinned: data.pinnedFolders || [],
        sortPref: data.sortPref,
        open: data.openFolders || [],
      });
    });
  },
  // Only the keys that changed are written: a pin must not rewrite every
  // conversation (and rebuild the bookmark mirror) just to move one name.
  save(state, changes, cb) {
    const out = {};
    if (changes.folders) out.folders = changes.folders;
    if (changes.parents) out.folderParents = changes.parents;
    if (changes.pinned) out.pinnedFolders = changes.pinned;
    if (changes.open) out.openFolders = changes.open;
    saveData(out, cb);
  },
  render(open, term) { displayFolders(open, term); },
  buildRows(folderName, chats, rowCtx) { return buildChatRows(folderName, chats, rowCtx); },
  entryMatches(chat, needle) { return (chat.title || '').toLowerCase().includes(needle); },
  dropEntry(payload, targetFolder) {
    const { sourceFolder, chatUrl } = payload;
    if (sourceFolder === targetFolder) return;
    moveChat(sourceFolder, targetFolder, chatUrl);
  },
  deleteConfirm() {
    return chrome.i18n.getMessage("confirmDeleteFolder")
      || "This folder contains conversations. Are you sure you want to delete it?";
  },
  deleteConfirmSub(count) {
    return (chrome.i18n.getMessage("confirmDeleteFolderSub")
      || "This folder, its {count} sub-folder(s) and all their conversations will be deleted. Are you sure?")
      .replace("{count}", count);
  },
  emptyState() {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    const emptyIcon = document.createElement('div');
    emptyIcon.className = 'empty-state-icon';
    emptyIcon.appendChild(icon('folderEmpty', 32));
    const msg = document.createElement('div');
    msg.textContent = chrome.i18n.getMessage('emptyFoldersHint')
      || 'No folders yet — open a conversation on a supported AI site and save it with + or the right-click menu.';
    empty.append(emptyIcon, msg);
    return empty;
  },
};

// onRendered (optional) runs once the list is in the DOM — the popup uses it to
// hold back work its first frame does not need (see afterFirstRender, ui.js).
function displayFolders(openFoldersArg = [], searchTerm = "", onRendered) {
  // Read by popup-core.js, which builds the list on the first visit to Folder
  // mode: any render counts, including one made while Prompt mode was showing
  // (an import, a save), or that visit would build it a second time.
  window.foldersRendered = true;
  renderFolderTree(CONVERSATIONS, openFoldersArg, searchTerm, onRendered);
}

function renderFolderTree(store, openFoldersArg = [], searchTerm = "", onRendered) {
  const folderList = document.getElementById(store.listId);
  const noResultsDiv = document.getElementById(store.noResultsId);
  const searchInput = document.getElementById(store.searchInputId);

  let openFolders = [];
  if (typeof openFoldersArg === 'string') openFolders = [openFoldersArg];
  else if (Array.isArray(openFoldersArg)) openFolders = openFoldersArg;

  store.load((state) => {
    folderList.textContent = "";
    const { folders, parents: folderParents, pinned: pinnedFolders, sortPref } = state;
    let hasResults = false;

    // Everything one folder card needs, so buildFolderElement can recurse into
    // sub-folders without re-reading storage or re-deriving the tree.
    const ctx = {
      store, state,
      folders, folderParents, pinnedFolders, sortPref, searchTerm,
      openFolders,
      savedOpenFolders: state.open || [], // Memorized state of open folders
      searchInput,
    };

    // Only root folders are laid out here; a sub-folder is rendered by its
    // parent, inside the parent's content area.
    const rootFolderNames = sortedRootFolders(folders, folderParents, pinnedFolders, sortPref);

    wireGlobalDragHandlers();

    let hasPinned = false;
    let transitionDone = false;

    rootFolderNames.forEach((folderName) => {
      const folderDiv = buildFolderElement(folderName, ctx, 1);
      if (!folderDiv) return;   // filtered out by the search term
      hasResults = true;

      const isPinned = pinnedFolders.includes(folderName);

      if (isPinned) hasPinned = true;
      if (!isPinned && hasPinned && !transitionDone && !searchTerm) {
        const divider = document.createElement('hr');
        divider.className = 'pin-divider';
        folderList.appendChild(divider);
        transitionDone = true;
      }

      folderList.appendChild(folderDiv);
    });

    if (noResultsDiv) noResultsDiv.style.display = (searchTerm && !hasResults) ? 'block' : 'none';
    else if (searchTerm && !hasResults && store.searchMiss) folderList.appendChild(store.searchMiss());

    // First-run empty state: no folders at all (distinct from a search miss).
    if (!searchTerm && Object.keys(folders).length === 0) {
      const empty = store.emptyState();
      if (empty) folderList.appendChild(empty);
    }
    if (onRendered) onRendered();
  });
}

// Builds one folder card — header, conversations, then its sub-folders — or
// returns null when the current search term filters it out.
//
// `depth` is 1 for a top-level folder. The recursion is bounded by construction:
// a card at MAX_FOLDER_DEPTH never asks for children, and getFolderParent never
// places a folder deeper than that anyway, so nothing can be lost by the cut.
function buildFolderElement(folderName, ctx, depth = 1) {
  const isChild = depth > 1;
  const { store, folders, folderParents, pinnedFolders, sortPref, searchTerm,
    savedOpenFolders, openFolders } = ctx;

  if (!Array.isArray(folders[folderName])) return null;

  const searchState = folderSearchState(folders, folderParents, folderName, searchTerm,
    (entry, needle) => store.entryMatches(entry, needle));
  if (!searchState.show) return null;
  // The folder itself matched (or its parent did): show all of its conversations,
  // not just the matching ones.
  const folderMatches = searchState.showAllChats;

  const chats = sortChats(folders[folderName], sortPref);
  const childNames = depth < MAX_FOLDER_DEPTH
    ? sortedChildFolders(folders, folderParents, folderName, sortPref) : [];
  // Everything a delete takes with it, at every level below — what the
  // confirmation has to count.
  const descendantCount = childNames.length
    ? getDescendantNames(folders, folderParents, folderName).length : 0;
  const isPinned = pinnedFolders.includes(folderName);

  const folderDiv = document.createElement('div');
  folderDiv.className = isChild ? `folder folder--child folder--depth-${depth}` : 'folder';
  // Store the raw folder name (with any emoji prefix) so open/closed state can
  // be re-collected from the DOM without relying on the displayed name, which
  // strips the emoji prefix and would never match the stored key.
  folderDiv.dataset.folderName = folderName;

  folderDiv.addEventListener('dragover', (e) => {
    // Something dragged from the page that is not a link this folder takes
    // (Perplexity's or Qwen's own sidebar drag, selected text, an image, a
    // link over a prompt folder): no highlight and no preventDefault, so the
    // browser shows its "no drop" cursor and the panel does not react at all.
    if (dragState.kind === null && !(isExternalLinkDrag(e) && store.rowKind === 'chat')) return;
    e.preventDefault();
    // Hovering a sub-folder must highlight the sub-folder, not both cards. The
    // parent already received dragleave when the pointer entered the child, so
    // its own highlight is cleared by then.
    e.stopPropagation();
    // stopPropagation keeps the document-level handler from running here, so
    // this is the only place that can turn the popup-wide cue back off.
    document.body.classList.remove('drop-to-root');
    if (folderDiv.classList.contains('is-source-folder')) return;
    // A link from the page (conversation folders only, checked above).
    if (isExternalLinkDrag(e)) {
      e.dataTransfer.dropEffect = 'copy';
      folderDiv.classList.add('drag-over');
      return;
    }
    // getData() is empty during dragover by spec, so the hover feedback reads
    // the module-level drag state instead of the payload.
    // A drag from the other tree (a prompt folder over a conversation folder)
    // has nothing to land here.
    if (dragState.store && dragState.store !== store) return;
    if (dragState.kind === 'folder') {
      const verdict = canNestFolder(folders, folderParents, dragState.folder, folderName);
      folderDiv.classList.toggle('drag-over', verdict.ok);
      folderDiv.classList.toggle('drag-invalid', !verdict.ok && verdict.reason !== 'already');
      return;
    }
    folderDiv.classList.add('drag-over');
  });

  folderDiv.addEventListener('dragleave', () => {
    folderDiv.classList.remove('drag-over');
    folderDiv.classList.remove('drag-invalid');
  });

  folderDiv.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    folderDiv.classList.remove('drag-over');
    folderDiv.classList.remove('drag-invalid');
    if (isExternalLinkDrag(e)) {
      if (store.rowKind === 'chat') dropExternalLink(e, folderName);
      return;
    }
    const dragData = e.dataTransfer.getData('text/plain');
    if (!dragData) return;
    // A payload with no `kind` is a conversation: that is what the previous
    // version sent, and a drag can outlive a re-render.
    let payload;
    try { payload = JSON.parse(dragData); } catch { return; }
    if (dragState.store && dragState.store !== store) return;
    if (payload.kind === 'folder') {
      nestFolder(payload.sourceFolder, folderName, store);
      return;
    }
    if ((payload.kind || 'chat') !== store.rowKind) return;
    store.dropEntry(payload, folderName);
  });

  const folderHeader = document.createElement('div');
  folderHeader.className = 'folder-header';
  folderHeader.style.display = 'flex';
  folderHeader.style.justifyContent = 'space-between';
  // Keyboard-accessible disclosure: the header acts as a button.
  folderHeader.setAttribute('role', 'button');
  folderHeader.setAttribute('tabindex', '0');

  const leftPart = document.createElement('div');
  leftPart.style.display = 'flex';

  // --- Folder icon: outline when empty, solid when it holds something ---
  const match = folderName.match(EMOJI_PREFIX_REGEX);
  const customIcon = match ? match[1] : null;
  const displayName = match ? folderName.replace(EMOJI_PREFIX_REGEX, '') : folderName;

  // A folder holding only sub-folders is not empty: it has something to
  // expand, something to open as a tab group, and it keeps the full icon.
  const isEmpty = chats.length === 0 && childNames.length === 0;
  leftPart.textContent = '';
  const iconSpan = document.createElement('span');
  iconSpan.className = 'folder-icon';
  // An emoji the user put in front of the name is theirs and is shown as
  // typed; only the default is one of our glyphs.
  if (customIcon) iconSpan.textContent = customIcon;
  else iconSpan.appendChild(icon(isEmpty ? 'folderEmpty' : 'folder', 16));
  const nameDiv = document.createElement('div');
  nameDiv.className = 'folder-name';
  nameDiv.textContent = displayName;
  leftPart.append(iconSpan, nameDiv);

  const actionsDiv = document.createElement('div');

  if (isChild) {
    // A sub-folder has no pin (see canNestFolder / sortedChildFolders — the
    // pin stays stored and comes back at the top level), so the slot carries
    // the way back out instead: one level up, which is what "out of its
    // folder" means at any depth. The drag gesture is not discoverable and is
    // unusable from the keyboard; this is.
    const unnestBtn = document.createElement('button');
    unnestBtn.className = 'action-btn unnest-btn';
    setIcon(unnestBtn, 'levelUp');
    unnestBtn.title = chrome.i18n.getMessage("btnUnnestFolder") || "Move out of its folder";
    unnestBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      liftFolder(folderName, store);
    });
    actionsDiv.appendChild(unnestBtn);
  } else {
    const pinBtn = document.createElement('button');
    pinBtn.className = `action-btn pin-btn ${isPinned ? 'is-pinned' : ''}`;
    setIcon(pinBtn, isPinned ? 'pinFilled' : 'pin');
    pinBtn.title = chrome.i18n.getMessage(isPinned ? "btnUnpin" : "btnPin");
    pinBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      togglePin(folderName, store);
    });
    actionsDiv.appendChild(pinBtn);
  }

  if (!isEmpty && store.tabGroups) {
    const openGroupBtn = document.createElement('button');
    openGroupBtn.className = 'action-btn open-group-btn';
    setIcon(openGroupBtn, 'tabs');
    openGroupBtn.title = chrome.i18n.getMessage("btnOpenGroup") || "Open in Tab Group";
    // A folder opens its whole subtree, at any level.
    const groupChats = flattenFolderChats(folders, folderParents, folderName, sortPref);
    openGroupBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openFolderInTabGroup(folderName, groupChats);
    });
    actionsDiv.appendChild(openGroupBtn);
  }

  const editFolderBtn = document.createElement('button');
  editFolderBtn.className = 'action-btn edit-btn';
  setIcon(editFolderBtn, 'edit');
  editFolderBtn.title = chrome.i18n.getMessage("btnRenameFolder");
  editFolderBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    renameFolder(folderName, store);
  });
  actionsDiv.appendChild(editFolderBtn);

  const delFolderBtn = document.createElement('button');
  delFolderBtn.className = 'action-btn delete-btn';
  setIcon(delFolderBtn, 'trash');
  delFolderBtn.title = chrome.i18n.getMessage("btnDeleteFolder");
  delFolderBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    // Deleting a folder takes its sub-folders with it, so an "empty" parent
    // must confirm too — otherwise one click silently removes named folders
    // the user cannot see from the header.
    if (descendantCount > 0) {
      const isSure = await window.showCustomModal({
        title: store.deleteConfirmSub(descendantCount),
        type: 'confirm'
      });
      if (!isSure) return;
    } else if (chats.length > 0) {
      const isSure = await window.showCustomModal({ title: store.deleteConfirm(), type: 'confirm' });
      if (!isSure) return;
    }
    store.load((state) => {
      const nextFolders = Object.assign({}, state.folders);
      const doomed = folderSubtreeNames(nextFolders, state.parents, folderName);
      doomed.forEach(name => { delete nextFolders[name]; });
      store.save(state, {
        folders: nextFolders,
        pinned: state.pinned.filter(name => !doomed.includes(name)),
        parents: pruneFolderParents(nextFolders, state.parents),
      }, (err) => {
        if (err) { storageFullAlert(); store.render(); return; }
        store.render(null, currentSearchTerm(store));
      });
    });
  });
  actionsDiv.appendChild(delFolderBtn);

  folderHeader.appendChild(leftPart);
  folderHeader.appendChild(actionsDiv);

  const folderContent = document.createElement('div');
  folderContent.className = 'folder-content';

  // --- Smart Open/Closed state management ---
  let isFolderOpen = false;

  if (searchTerm) {
    // If searching, open automatically if it matches
    isFolderOpen = true;
  } else {
    // Otherwise, rely on memorized history (default is closed unless saved)
    isFolderOpen = savedOpenFolders.includes(folderName) || openFolders.includes(folderName);
  }

  // Fix double-click bug by explicitly setting block or none upon creation
  folderContent.style.display = isFolderOpen ? 'block' : 'none';
  // Whether there is anything to expand is only known once the conversations
  // AND the sub-folders have been appended (a search can filter both away),
  // so the disclosure state is applied at the end of this function. The
  // toggle below reads the final value, since it only runs on a user action.
  let hasExpandable = false;
  // The conversations of a closed folder are built on its first opening
  // (fillContent, below), not at render: building every .chat-item of every
  // collapsed folder was most of the popup's opening time on a large library,
  // for rows nobody was looking at. Sub-folder cards are still built at once —
  // a header each, and they stay real drop targets and keep their own state.
  let fillContent = null;

  const toggleFolder = () => {
    // Clicking a folder names it as the destination of the next save.
    const folderNameInput = document.getElementById(store.folderInputId);
    if (folderNameInput) folderNameInput.value = folderDisplayPath(folders, folderParents, folderName);
    window.lastClickedFolder = window.lastClickedFolder || {};
    window.lastClickedFolder[store.kind] = folderName;
    const isCurrentlyOpen = folderContent.style.display === 'block';
    if (!isCurrentlyOpen && fillContent) { fillContent(); fillContent = null; }
    folderContent.style.display = isCurrentlyOpen ? 'none' : 'block';
    if (hasExpandable) {
      folderDiv.classList.toggle('is-open', !isCurrentlyOpen);
      folderHeader.setAttribute('aria-expanded', String(!isCurrentlyOpen));
    }

    // Save new state in Chrome Sync only if not searching
    if (!searchTerm) {
      store.load((state) => {
        let currentOpen = state.open.slice();
        if (isCurrentlyOpen) {
          // Close it: remove from the list
          currentOpen = currentOpen.filter(name => name !== folderName);
        } else {
          // Open it: add to the list
          if (!currentOpen.includes(folderName)) currentOpen.push(folderName);
        }
        store.save(state, { open: currentOpen });
      });
    }
  };
  folderHeader.addEventListener('click', toggleFolder);
  folderHeader.addEventListener('keydown', (e) => {
    // Ignore keys bubbling up from the action buttons inside the header.
    if (e.target !== folderHeader) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggleFolder();
    }
  });

  // The HEADER is the drag handle, not the whole card: .chat-item must stay
  // the innermost draggable so dragging a conversation is unaffected.
  folderHeader.setAttribute('draggable', 'true');
  folderHeader.addEventListener('dragstart', (e) => {
    if (document.body.classList.contains('bulk-active')) {
      e.preventDefault();
      return;
    }
    e.stopPropagation();
    dragState = { kind: 'folder', folder: folderName, store };
    folderDiv.classList.add('dragging-folder', 'is-source-folder');
    // NOT `is-dragging`: that class neutralizes pointer events on every
    // descendant of a .folder, and the header being dragged is one of them —
    // the drag source would stop being hit-testable the instant it started.
    // (That is what the `.dragging` exception exists for on chat items.)
    // Folder drags get their own class, which never touches a header.
    document.body.classList.add('is-dragging-folder');
    // The root drop zone only makes sense for a folder that is nested.
    if (isChild) document.body.classList.add('is-dragging-subfolder');
    e.dataTransfer.setData('text/plain', JSON.stringify({ kind: 'folder', sourceFolder: folderName }));
    e.dataTransfer.effectAllowed = 'move';
  });
  folderHeader.addEventListener('dragend', () => {
    dragState = { kind: null, folder: null, store: null };
    folderDiv.classList.remove('dragging-folder', 'is-source-folder');
    document.body.classList.remove('is-dragging-folder', 'is-dragging-subfolder');
  });
  // ----------------------------------------------------------------

  let appendedChatsCount = 0;
  let appendedChildCount = 0;

  // Rows go to a fragment that is put in FRONT of the sub-folders, so a late
  // fill lands where an immediate one would have.
  const buildChats = () => {
    const visible = (searchTerm && !folderMatches)
      ? chats.filter(entry => store.entryMatches(entry, searchTerm)) : chats;
    appendedChatsCount = visible.length;
    folderContent.prepend(store.buildRows(folderName, visible, { folderDiv, ctx }));
  };

  // Sub-folders come after the conversations, indented inside the parent.
  childNames.forEach((childName) => {
    const childDiv = buildFolderElement(childName, ctx, depth + 1);
    if (!childDiv) return;   // filtered out by the search term
    appendedChildCount++;
    folderContent.appendChild(childDiv);
  });

  if (isFolderOpen) {
    buildChats();
  } else {
    // Closed means no search term (a search opens every folder it shows), so
    // no conversation is filtered and the count is known without building.
    fillContent = buildChats;
    appendedChatsCount = chats.length;
  }

  // Chevron and content area are decided from the SAME counts, so a folder
  // can never advertise something to expand that was filtered away.
  hasExpandable = appendedChatsCount > 0 || appendedChildCount > 0;
  if (hasExpandable) {
    const chevron = document.createElement('span');
    chevron.className = 'folder-chevron';
    chevron.appendChild(icon('chevron'));
    leftPart.prepend(chevron);
    folderDiv.classList.toggle('is-open', isFolderOpen);
    folderHeader.setAttribute('aria-expanded', String(isFolderOpen));
  }

  folderDiv.appendChild(folderHeader);
  if (hasExpandable) folderDiv.appendChild(folderContent);
  return folderDiv;
}

// The conversation rows of one folder (already filtered and sorted).
function buildChatRows(folderName, chats, { folderDiv }) {
  const rows = document.createDocumentFragment();
  chats.forEach((chat) => {
      const chatItem = document.createElement('div');
      chatItem.className = 'chat-item';

      //Multiple selection
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'chat-checkbox';
      checkbox.dataset.folder = folderName;
      checkbox.dataset.url = chat.url;
      // Restore checked state after a re-render
      if (window.selectedChats && window.selectedChats.some(c => c.url === chat.url)) checkbox.checked = true;

      checkbox.addEventListener('change', (e) => {
        if (e.target.checked) {
          if (window.selectedChats) window.selectedChats.push({ folder: folderName, url: chat.url, chatObj: chat });
        } else {
          if (window.selectedChats) window.selectedChats = window.selectedChats.filter(c => c.url !== chat.url);
        }
        if (window.updateBulkActionBar) window.updateBulkActionBar();
      });

      chatItem.appendChild(checkbox);

      // Make the element draggable
      chatItem.setAttribute('draggable', 'true');

      chatItem.addEventListener('dragstart', (e) => {
        if (document.body.classList.contains('bulk-active')) {
          e.preventDefault();
          return;
        }
        chatItem.classList.add('dragging');
        document.body.classList.add('is-dragging');
        folderDiv.classList.add('is-source-folder');
        dragState = { kind: 'chat', folder: folderName, store: CONVERSATIONS };
        const dataToTransfer = JSON.stringify({ kind: 'chat', sourceFolder: folderName, chatUrl: chat.url });
        e.dataTransfer.setData('text/plain', dataToTransfer);
        e.dataTransfer.effectAllowed = 'move';
      });

      chatItem.addEventListener('dragend', () => {
        chatItem.classList.remove('dragging');
        document.body.classList.remove('is-dragging');
        folderDiv.classList.remove('is-source-folder');
        dragState = { kind: null, folder: null, store: null };
      });

      // Allow extensions to decorate chat items with site-specific colors and logos.
      // AI Folders defines window.getChatSiteInfo; Gemini Folders leaves it undefined.
      const siteInfo = window.getChatSiteInfo?.(chat);
      if (siteInfo) {
        chatItem.style.setProperty('--site-color', siteInfo.color);
        chatItem.classList.add(`site-${siteInfo.key}`);
        if (siteInfo.logo) {
          const logo = document.createElement('span');
          logo.className = 'chat-site-logo';
          // Pre-rasterized PNG logos; theme-dependent ones ship a -light variant.
          const logoImg = document.createElement('img');
          logoImg.alt = '';
          logoImg.src = (siteInfo.logoLight && window.matchMedia('(prefers-color-scheme: light)').matches)
            ? siteInfo.logoLight : siteInfo.logo;
          logo.appendChild(logoImg);
          chatItem.appendChild(logo);
        }
      }

      const link = document.createElement('a');
      link.className = 'chat-link';
      link.href = isSafeUrl(chat.url) ? chat.url : 'about:blank';
      link.target = '_blank';
      // The title stays on the first line (it is what makes a truncated title
      // readable); the second advertises the modifier-click gesture, which no
      // one would find otherwise. This tooltip is the whole discoverability
      // budget for it — there is deliberately no setting and no visible control.
      // {k} is filled with the key this platform actually has, so the user reads
      // "Cmd" on a Mac and "Ctrl" on Windows/Linux instead of having to pick.
      const modKey = currentModifierKeyLabel();
      link.title = chat.title + '\n' + (chrome.i18n.getMessage("chatLinkReuseHint")
        || "{k}-click: reuse the last tab").replace('{k}', modKey);
      link.textContent = chat.title;

      // Plain click: reuse the tab already showing this conversation instead of
      // spawning a duplicate. Ctrl/Cmd-click: reuse the last tab we opened.
      // Middle-click (auxclick, never listened to) and Shift-click stay 100%
      // native — that is the escape hatch, so keeping the href/target="_blank"
      // above intact is load-bearing, not decorative.
      link.addEventListener('click', (e) => {
        if (e.button !== 0 || e.shiftKey || e.altKey) return;
        if (link.href === 'about:blank') return;   // URL rejected by isSafeUrl
        e.preventDefault();
        openConversation(chat.url, { reuse: e.ctrlKey || e.metaKey });
      });

      link.setAttribute('draggable', 'false');

      // Container for conversation buttons
      const chatActionsDiv = document.createElement('div');
      chatActionsDiv.className = 'chat-actions';

      const editBtn = document.createElement('button');
      editBtn.className = 'action-btn edit-btn';
      setIcon(editBtn, 'edit');
      editBtn.title = chrome.i18n.getMessage("btnRename");
      editBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        renameChat(folderName, chat.url, chat.title);
      });

      const delBtn = document.createElement('button');
      delBtn.className = 'action-btn delete-btn';
      setIcon(delBtn, 'trash');
      delBtn.title = chrome.i18n.getMessage("btnDelete");
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        deleteChat(folderName, chat.url);
      });

      chatActionsDiv.appendChild(editBtn);
      chatActionsDiv.appendChild(delBtn);

      chatItem.appendChild(link);
      chatItem.appendChild(chatActionsDiv);
      rows.appendChild(chatItem);
  });
  return rows;

}

// Re-render with the current search term, keeping whatever is open.
function refreshFolderList() {
  const searchInput = document.getElementById('searchInput');
  displayFolders(collectOpenFolders(), searchInput ? searchInput.value.toLowerCase() : "");
}

async function renameChat(folderName, chatUrl, currentTitle) {
  const newTitle = await window.showCustomModal({
    title: chrome.i18n.getMessage("promptRename") || "New conversation name:",
    type: 'prompt',
    defaultValue: currentTitle
  });
  if (newTitle !== null && newTitle.trim() !== "") {
    loadData({ folders: {} }, (data) => {
      let folders = data.folders;
      // The folder may have been deleted or renamed on another device (or by the
      // service worker) while the popup was open: folders[name] is then missing
      // and .findIndex threw inside the storage callback, so the action silently
      // did nothing. Re-render instead, which shows the folder is gone.
      if (!hasEntry(folders, folderName)) { refreshFolderList(); return; }
      // Find the real index in the database via URL
      const realIndex = folders[folderName].findIndex(c => c.url === chatUrl);
      if (realIndex !== -1) {
        folders[folderName][realIndex].title = newTitle.trim();
        saveData({ folders: folders }, (err) => {
          if (err) { window.showCustomModal({ title: chrome.i18n.getMessage("storageFullError") || 'Storage full — not saved.', type: 'alert', icon: 'warning' }); return; }
          const searchInput = document.getElementById('searchInput');
          displayFolders(folderName, searchInput ? searchInput.value.toLowerCase() : "");
        });
      }
    });
  }
}

function deleteChat(folderName, chatUrl) {
  loadData({ folders: {} }, (data) => {
    let folders = data.folders;
    if (!hasEntry(folders, folderName)) { refreshFolderList(); return; } // see renameChat
    const realIndex = folders[folderName].findIndex(c => c.url === chatUrl);
    if (realIndex !== -1) {
      folders[folderName].splice(realIndex, 1);
      saveData({ folders: folders }, (err) => {
        if (err) { window.showCustomModal({ title: chrome.i18n.getMessage("storageFullError") || 'Storage full — not saved.', type: 'alert', icon: 'warning' }); return; }
        const searchInput = document.getElementById('searchInput');
        displayFolders(folderName, searchInput ? searchInput.value.toLowerCase() : "");
      });
    }
  });
}

function moveChat(sourceFolder, targetFolder, chatUrl) {
  loadData({ folders: {}, openFolders: [], folderParents: {} }, (data) => {
    let folders = data.folders;
    if (!hasEntry(folders, sourceFolder)) { refreshFolderList(); return; } // see renameChat

    const realIndex = folders[sourceFolder].findIndex(c => c.url === chatUrl);
    if (realIndex === -1) return;

    // Remove conversation from source folder
    const chatToMove = folders[sourceFolder].splice(realIndex, 1)[0];

    // Ensure target folder exists
    if (!hasEntry(folders, targetFolder)) folders[targetFolder] = [];

    // Prevent duplicates in target folder
    const cleanTargetUrl = normalizeUrl(chatToMove.url);
    const isDuplicate = folders[targetFolder].some(chat => normalizeUrl(chat.url) === cleanTargetUrl);
    if (!isDuplicate) {
      folders[targetFolder].push(chatToMove);
    }

    // Memorize all currently open folders
    const openFolders = collectOpenFolders();

    // Ensure destination folder will also be open
    if (!openFolders.includes(targetFolder)) {
      openFolders.push(targetFolder);
    }
    // …and every folder above it, or a conversation moved into a sub-folder
    // lands inside a collapsed folder and looks lost.
    for (const name of folderOpenPath(folders, data.folderParents || {}, targetFolder)) {
      if (!openFolders.includes(name)) openFolders.push(name);
    }

    saveData({ folders: folders, openFolders: openFolders }, (err) => {
      if (err) { window.showCustomModal({ title: chrome.i18n.getMessage("storageFullError") || 'Storage full — not saved.', type: 'alert', icon: 'warning' }); return; }
      const searchInput = document.getElementById('searchInput');
      displayFolders(openFolders, searchInput ? searchInput.value.toLowerCase() : "");
    });
  });
}

// Shared by the drop zone and by the empty space under the list.
function dropFolderAtRoot(e) {
  e.preventDefault();
  const dragData = e.dataTransfer.getData('text/plain');
  if (!dragData) return;
  let payload;
  try { payload = JSON.parse(dragData); } catch { return; }
  if (payload.kind === 'folder') unnestFolder(payload.sourceFolder, dragState.store || CONVERSATIONS);
}

// Which folders are expanded right now, read back from the DOM.
//
// `:scope >` matters: .folder now nests, so a plain '.folder-content' lookup
// would happily return a SUB-folder's content area and report the parent's state
// from it.
function collectOpenFolders(store = CONVERSATIONS) {
  const open = [];
  // Scoped to this store's list: both trees are in the popup document at once.
  const list = document.getElementById(store.listId) || document;
  list.querySelectorAll('.folder').forEach(folder => {
    const content = folder.querySelector(':scope > .folder-content');
    if (content && content.style.display === 'block') {
      open.push(folder.dataset.folderName);
    }
  });
  return open;
}

// Drop a folder into another one. The whole validity question lives in
// canNestFolder (utils.js); this only persists the answer.
function nestFolder(childName, parentName, store = CONVERSATIONS) {
  store.load((state) => {
    const { folders, parents } = state;
    const verdict = canNestFolder(folders, parents, childName, parentName);
    if (!verdict.ok) {
      // 'self' and 'already' are no-ops the user did not really ask for; only a
      // refusal that needs explaining gets a modal.
      if (verdict.reason === 'depth') {
        window.showCustomModal({ title: nestTooDeepMessage(), type: 'alert' });
      } else if (verdict.reason === 'cycle') {
        window.showCustomModal({
          title: chrome.i18n.getMessage("errorNestCycle")
            || "A folder cannot be moved inside one of its own sub-folders.",
          type: 'alert'
        });
      }
      return;
    }

    const openFolders = collectOpenFolders(store);
    // The new parent and everything above it must be open, or the folder the
    // user just dragged disappears.
    for (const name of folderOpenPath(folders, parents, parentName)) {
      if (!openFolders.includes(name)) openFolders.push(name);
    }

    store.save(state, {
      parents: pruneFolderParents(folders, withFolderParent(parents, childName, parentName)),
      open: openFolders,
    }, (err) => {
      if (err) { storageFullAlert(); return; }
      store.render(openFolders, currentSearchTerm(store));
    });
  });
}

// The refusal for a level too many. The number is filled in from the constant,
// never written into 43 translations that would then all have to change with it.
function nestTooDeepMessage() {
  return (chrome.i18n.getMessage("errorNestTooDeep")
    || "Sub-folders can go up to {n} levels deep.").replace('{n}', MAX_FOLDER_DEPTH);
}

// Back to the top level (a drop outside every folder). A pin that was set before
// the folder was nested becomes live again here, because nothing ever removed it.
function unnestFolder(childName, store = CONVERSATIONS) {
  moveFolderUnder(childName, () => null, store);
}

// One level up: under the grandparent, or the top level when there is none.
// That is the level-up button. Always valid — a subtree that fitted lower fits higher.
function liftFolder(childName, store = CONVERSATIONS) {
  moveFolderUnder(childName, (folders, parents, parent) => getFolderParent(folders, parents, parent), store);
}

function moveFolderUnder(childName, pickTarget, store = CONVERSATIONS) {
  store.load((state) => {
    const { folders, parents } = state;
    const parent = getFolderParent(folders, parents, childName);
    if (parent === null) return;
    const target = pickTarget(folders, parents, parent);

    const openFolders = collectOpenFolders(store);
    const nextParents = pruneFolderParents(folders, withFolderParent(parents, childName, target));
    if (target !== null) {
      for (const name of folderOpenPath(folders, nextParents, target)) {
        if (!openFolders.includes(name)) openFolders.push(name);
      }
    }
    store.save(state, { parents: nextParents, open: openFolders }, (err) => {
      if (err) { storageFullAlert(); return; }
      store.render(openFolders, currentSearchTerm(store));
    });
  });
}

function togglePin(folderName, store = CONVERSATIONS) {
  store.load((state) => {
    let pinned = state.pinned.slice();

    // A sub-folder shows no pin button; refuse anyway, so a stale DOM cannot pin
    // a folder whose pin would then sit invisible until it returns to the top.
    if (getFolderParent(state.folders, state.parents, folderName) !== null) return;

    if (pinned.includes(folderName)) {
      pinned = pinned.filter(name => name !== folderName);
    } else {
      pinned.push(folderName);
    }

    store.save(state, { pinned }, () => {
      // Refresh display while keeping search active
      store.render(null, currentSearchTerm(store));
    });
  });
}

// Create a folder from the "+ Folder" button. Accepts a path ("Clients/New"),
// resolved like a save used to be (resolveFolderPath): since a save no longer
// creates folders, this is the one place a sub-folder can be created. Returns a
// promise of the created name, or null when nothing was created.
async function createFolderFromPrompt(store = CONVERSATIONS) {
  const last = window.lastClickedFolder && window.lastClickedFolder[store.kind];
  const state = await new Promise(r => store.load(r));
  const prefill = last && hasEntry(state.folders, last)
    ? folderDisplayPath(state.folders, state.parents, last) + '/' : '';
  const typed = await window.showCustomModal({
    title: chrome.i18n.getMessage("promptNewFolder") || "New folder:",
    type: 'prompt',
    defaultValue: prefill,
    placeholder: chrome.i18n.getMessage("emojiTipPlaceholder") || "Tip: Start with an emoji! (Win+. or Cmd+Ctrl+Space)",
  });
  if (!typed || !typed.trim() || typed.trim() === prefill.trim()) return null;
  const value = typed.trim().replace(/\/+$/, '');

  const fresh = await new Promise(r => store.load(r));
  const resolved = resolveFolderPath(fresh.folders, fresh.parents, value);
  const alert = (key, fallback) => window.showCustomModal({ title: chrome.i18n.getMessage(key) || fallback, type: 'alert' });
  if (resolved.error === 'nestTooDeep') { await window.showCustomModal({ title: nestTooDeepMessage(), type: 'alert' }); return null; }
  if (resolved.error === 'exists' || resolved.created.length === 0) {
    await alert("errorFolderExists", "A folder with this name already exists.");
    return null;
  }
  if (isUnsafeKey(resolved.name)) { await alert("reservedNameError", 'That name is reserved — please choose another.'); return null; }

  const folders = Object.assign({}, fresh.folders);
  let parents = Object.assign({}, fresh.parents);
  const path = [...resolved.chain, resolved.name];
  for (let i = 0; i < path.length; i++) {
    if (!hasEntry(folders, path[i])) {
      folders[path[i]] = [];
      if (i > 0) parents = withFolderParent(parents, path[i], path[i - 1]);
    }
  }
  const open = collectOpenFolders(store);
  for (const name of resolved.chain) if (!open.includes(name)) open.push(name);
  const changes = { folders, open };
  if (path.length > 1) changes.parents = pruneFolderParents(folders, parents);
  const err = await new Promise(r => store.save(fresh, changes, r));
  if (err) { storageFullAlert(); return null; }
  store.render(open, currentSearchTerm(store));
  return resolved.name;
}

async function renameFolder(oldName, store = CONVERSATIONS) {
  const newName = await window.showCustomModal({
    title: chrome.i18n.getMessage("promptRenameFolder") || "New name:",
    type: 'prompt',
    defaultValue: oldName,
    placeholder: chrome.i18n.getMessage("emojiTipPlaceholder") || "Tip: Start with an emoji! (Win+. or Cmd+Ctrl+Space)"
  });

  // If user cancels, leaves empty, or doesn't change name
  if (!newName || newName.trim() === "" || newName.trim() === oldName) return;

  const trimmedNewName = newName.trim();

  // Renaming TO one of these currently reports "already exists" by accident
  // (Object.prototype is truthy), which is the right refusal for the wrong
  // reason — and the assignment below would reassign the object's prototype.
  // Say what is actually going on instead.
  if (isUnsafeKey(trimmedNewName)) {
    await window.showCustomModal({
      title: chrome.i18n.getMessage("reservedNameError") || 'That name is reserved — please choose another.',
      type: 'alert',
    });
    return;
  }

  store.load(async (state) => {
    const folders = Object.assign({}, state.folders);
    const pinned = state.pinned.slice();
    const parents = Object.assign({}, state.parents);

    // Check we are not overwriting another folder
    if (hasEntry(folders, trimmedNewName)) {
      await window.showCustomModal({
        title: chrome.i18n.getMessage("errorFolderExists") || "A folder with this name already exists.",
        type: 'alert'
      });
      return;
    }
    if (!hasEntry(folders, oldName)) { store.render(null, currentSearchTerm(store)); return; }

    // 1. Transfer all entries to the new name
    folders[trimmedNewName] = folders[oldName];
    // 2. Delete the old folder
    delete folders[oldName];

    // 3. Update pin list if this folder was in it
    const pinIndex = pinned.indexOf(oldName);
    if (pinIndex !== -1) {
      pinned[pinIndex] = trimmedNewName;
    }

    // 4. Follow the rename through the nesting map, in BOTH directions: the key
    //    if this folder is nested, and every entry pointing at it if it is a
    //    parent. Missing either one turns the rename into an accidental un-nest.
    if (hasEntry(parents, oldName)) {
      parents[trimmedNewName] = parents[oldName];
      delete parents[oldName];
    }
    for (const child of Object.keys(parents)) {
      if (parents[child] === oldName) parents[child] = trimmedNewName;
    }

    store.save(state, { folders, pinned, parents: pruneFolderParents(folders, parents) }, (err) => {
      if (err) { storageFullAlert(); store.render(); return; }
      store.render(trimmedNewName, currentSearchTerm(store));
    });
  });
}

async function openFolderInTabGroup(folderName, chats) {
  if (chats.length === 0) return;

  if (chats.length > 10) {
    let confirmMsg = chrome.i18n.getMessage("confirmOpenManyTabs");
    if (confirmMsg) {
      confirmMsg = confirmMsg.replace("{count}", chats.length);
    } else {
      confirmMsg = `Open ${chats.length} tabs?`;
    }

    const isSure = await window.showCustomModal({
      title: confirmMsg,
      type: 'confirm'
    });

    if (!isSure) {
      return;
    }
  }

  try {
    const tabIds = [];

    // 1. Create all tabs in background. Gate on isSafeUrl (defence-in-depth): the
    //    import path already rejects unsafe URLs, but legacy/corrupt storage must
    //    never reach chrome.tabs.create with a javascript:/data: URL.
    for (const chat of chats) {
      if (!isSafeUrl(chat.url)) continue;
      const tab = await chrome.tabs.create({ url: chat.url, active: false });
      tabIds.push(tab.id);
    }

    // 2. Group tabs
    if (tabIds.length > 0) {
      const groupId = await chrome.tabs.group({ tabIds: tabIds });

      // 3. Customize group
      await chrome.tabGroups.update(groupId, {
        title: folderName,
        color: "blue", // Options: grey, blue, red, yellow, green, pink, purple, cyan, orange
        collapsed: false
      });

      // 4. Focus on first tab
      await chrome.tabs.update(tabIds[0], { active: true });
    }
  } catch (error) {
    console.error("Tab Group Creation Error:", error);
    const alertMsg = chrome.i18n.getMessage("errorTabGroup") || "Error creating tab group. Check permissions.";
    await window.showCustomModal({
      title: alertMsg,
      type: 'alert'
    });
  }
}

// Finds an open tab already showing `url`, or null.
//
// SECURITY INVARIANT — do not "fix" this by adding the "tabs" permission (it
// triggers the "read your browsing history" warning and re-prompts every
// installed user). Without it, chrome.tabs.query({}) still lists every tab but
// only populates tab.url for hosts covered by host_permissions, so a tab whose
// URL we cannot read is by construction not one of ours and is never touched.
// The permission model does the filtering for us. isSafeUrl is the second
// filter: it rejects chrome-extension:, so the popup's own page, import.html
// and welcome.html can never be matched.
// The url: filter of tabs.query is off-limits for the same reason — it requires
// "tabs". Filter in JS instead.
async function queryAllTabs() {
  try {
    const tabs = await chrome.tabs.query({});
    return Array.isArray(tabs) ? tabs : [];
  } catch (error) {
    return [];   // unreadable → behave as if nothing is open
  }
}

// The tab already showing `url`, or null. Matching goes through normalizeUrl,
// i.e. the same URL identity the save dedup and the import merge already use.
function findTabShowingUrl(tabs, url) {
  const wanted = normalizeUrl(url);
  return tabs.find(t => t && t.url && isSafeUrl(t.url) && normalizeUrl(t.url) === wanted) || null;
}

// Picks the tab a Ctrl/Cmd-click should navigate, or null to open a new one.
//
// A remembered tab id is never trusted on its own: it goes stale the moment the
// tab closes and ids are recycled across a browser restart, so the worst failure
// would be making a page the user cared about disappear. It is only a tiebreaker
// inside a candidate set recomputed on every click — which collapses every
// failure mode (tab closed, moved, navigated elsewhere, pinned, unreadable) into
// the same "no candidate → new tab" branch.
//
// window.isSupportedTabUrl is provided by each extension (AF: getSiteByUrl;
// GF: the gemini.google.com hostname). folders.js stays site-agnostic: without
// the hook, reuse simply never fires.
function pickReusableTab(tabs, activeTab, reuseTabId) {
  const candidates = tabs.filter(t =>
    t && t.url &&                              // readable ⇒ covered by host_permissions
    isSafeUrl(t.url) &&                        // excludes chrome-extension:, about:, file:
    !t.pinned &&                               // never touch a pinned tab
    t.windowId === activeTab?.windowId &&      // current window only
    window.isSupportedTabUrl?.(t.url)          // one of our sites
  );
  return candidates.find(t => t.id === reuseTabId)      // "the last tab"
      || candidates.find(t => t.id === activeTab?.id)   // else the one being looked at
      || null;
}

// Opens a saved conversation.
//   default        activate the tab already showing it, else open a new one
//   reuse: true    (Ctrl/Cmd-click) point the last tab we opened at it instead
// Reuse is opt-in per click by design: the modifier IS the consent, which is why
// there is no setting for it.
async function openConversation(url, { reuse = false } = {}) {
  try {
    const tabs = await queryAllTabs();
    const found = findTabShowingUrl(tabs, url);

    if (found) {
      // Already open somewhere: activate it, even on a Ctrl/Cmd-click —
      // navigating a second tab to a page that is already displayed would be
      // pointless. This one may cross windows; reuse below may not.
      await chrome.tabs.update(found.id, { active: true });
      // Activating a tab in another window doesn't raise that window.
      // windows.update requires no permission.
      if (found.windowId != null && chrome.windows) {
        await chrome.windows.update(found.windowId, { focused: true });
      }
      await rememberReusableTab(found.id);
    } else {
      let target = null;
      if (reuse) {
        const activeTab = (await chrome.tabs.query({ active: true, currentWindow: true }))?.[0];
        const { reuseTabId } = await chrome.storage.local.get(['reuseTabId']) || {};
        target = pickReusableTab(tabs, activeTab, reuseTabId);
      }
      if (target) {
        await chrome.tabs.update(target.id, { url, active: true });
        await rememberReusableTab(target.id);
      } else {
        // Remembering the tabs we create too is what makes the extension end up
        // owning exactly one tab: the next Ctrl/Cmd-click reuses this one rather
        // than hijacking a tab the user opened.
        const tab = await chrome.tabs.create({ url });
        await rememberReusableTab(tab?.id);
      }
    }
  } catch (error) {
    // The tab died between the query and the update, or the API rejected.
    try { await chrome.tabs.create({ url }); } catch (e) { /* nothing left to try */ }
  }
  // After the awaits, never before: tearing down the popup page can drop
  // in-flight extension API calls. A side panel stays: keeping it open while
  // the user moves between conversations is the whole point of it (#106).
  if (!(window.isPanelMode && window.isPanelMode())) window.close();
}

// storage.local, not sync: a tab id means nothing on another machine, and this
// writes on every open (CLAUDE.md §7 — don't burn the sync write quota).
async function rememberReusableTab(tabId) {
  if (tabId == null) return;
  try { await chrome.storage.local.set({ reuseTabId: tabId }); } catch (e) { /* non-fatal */ }
}

window.displayFolders = displayFolders;
window.openConversation = openConversation;
window.renderFolderTree = renderFolderTree;
window.createFolderFromPrompt = createFolderFromPrompt;
window.collectOpenFolders = collectOpenFolders;
window.CONVERSATIONS = CONVERSATIONS;
// The prompt rows (prompts.js) start drags of their own and must set the same
// module-level state the drop targets read.
window.setFolderDragState = (state) => { dragState = state; };

if (typeof module !== 'undefined') {
  // In Node/Jest the sort helpers are globals in the browser (from utils.js),
  // but not available in module scope — pull them from utils for test compatibility.
  const _u = require('./utils');
  /* global sortFolderNames, sortChats, EMOJI_PREFIX_REGEX */
  if (typeof sortFolderNames === 'undefined') global.sortFolderNames = _u.sortFolderNames;
  if (typeof sortChats === 'undefined') global.sortChats = _u.sortChats;
  if (typeof EMOJI_PREFIX_REGEX === 'undefined') global.EMOJI_PREFIX_REGEX = _u.EMOJI_PREFIX_REGEX;
  // Folder-nesting helpers, same reason: globals in the browser, module-scoped here.
  for (const name of ['MAX_FOLDER_DEPTH', 'getFolderParent', 'getFolderAncestors', 'getDescendantNames',
    'getChildFolders', 'getRootFolderNames',
    'folderSubtreeNames', 'sortedChildFolders', 'sortedRootFolders', 'flattenFolderChats',
    'canNestFolder', 'withFolderParent', 'pruneFolderParents', 'folderDisplayPath',
    'folderOpenPath', 'folderSearchState', 'resolveFolderPath', 'hasEntry', 'isUnsafeKey',
    'modifierKeyLabel', 'currentModifierKeyLabel']) {
    if (typeof global[name] === 'undefined') global[name] = _u[name];
  }

  module.exports = {
    displayFolders,
    renameChat,
    deleteChat,
    moveChat,
    nestFolder,
    unnestFolder,
    liftFolder,
    collectOpenFolders,
    togglePin,
    renameFolder,
    renderFolderTree,
    createFolderFromPrompt,
    CONVERSATIONS,
    openFolderInTabGroup,
    // Re-exported from utils.js, where it now lives (whats-new.js needs it too).
    modifierKeyLabel: _u.modifierKeyLabel,
    queryAllTabs,
    findTabShowingUrl,
    pickReusableTab,
    openConversation,
  };
}

