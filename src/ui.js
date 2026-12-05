// ui.js

// ---- Side panel mode (#106) ----
// The same popup.html is also the browser's side panel (Chrome/Edge side_panel,
// Firefox sidebar_action), opened as popup.html?panel=1. A panel stays open
// across tab switches, so the few behaviours that assumed a short-lived popup
// ask this: fixed size, closing after a click, data read once at open.
function isPanelMode() {
  try { return new URLSearchParams(window.location.search).has('panel'); } catch (e) { return false; }
}
window.isPanelMode = isPanelMode;
if (isPanelMode() && document.documentElement) document.documentElement.classList.add('panel');

function updateStorageBar() {
  chrome.storage.sync.getBytesInUse(null, (bytesInUse) => {
    if (chrome.runtime.lastError) {
      console.error("[StorageBar] API error:", chrome.runtime.lastError);
      return;
    }

    const currentBytes = bytesInUse || 0;
    const maxBytes = chrome.storage.sync.QUOTA_BYTES || 102400;
    const percentage = (currentBytes / maxBytes) * 100;

    const storageFill = document.getElementById('storageFill');
    const storageTooltip = document.getElementById('storageTooltip');

    if (!storageFill || !storageTooltip) {
      return;
    }

    storageFill.style.width = `${Math.min(percentage, 100)}%`;

    const kbUsed = (currentBytes / 1024).toFixed(1);
    const kbMax = (maxBytes / 1024).toFixed(0);

    let infoTemplate = chrome.i18n.getMessage("storageInfo");

    if (infoTemplate) {
      storageTooltip.title = infoTemplate
        .replace("{used}", kbUsed)
        .replace("{max}", kbMax)
        .replace("{pct}", percentage.toFixed(1));
    } else {
      storageTooltip.title = `${kbUsed} Ko / ${kbMax} Ko (${percentage.toFixed(1)}%)`;
    }

    if (percentage > 90) {
      storageFill.classList.add('warning');
    } else {
      storageFill.classList.remove('warning');
    }
  });
}

chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === 'sync') {
    setTimeout(updateStorageBar, 100);
  }
});

// type 'choice' shows one button per entry of `choices` ({ label, value }) plus
// Cancel, and resolves with the chosen value (null on Cancel / Escape). Enter
// picks nothing there: every choice is consequential, so it must be clicked.
function showCustomModal({ title, message = '', type = 'confirm', defaultValue = '', placeholder = '', icon: iconName, choices = [] }) {
  return new Promise((resolve) => {
    const modal = document.getElementById('customModal');
    const titleEl = document.getElementById('modalTitle');
    const msgEl = document.getElementById('modalMessage');
    const inputEl = document.getElementById('modalInput');
    const btnCancel = document.getElementById('modalBtnCancel');
    const btnConfirm = document.getElementById('modalBtnConfirm');

    // A status glyph in front of the title; the title itself stays plain text,
    // so it still names the dialog. An alert is an error unless it says
    // otherwise (`icon: 'checkCircle'` for good news, `icon: ''` for none) —
    // defaulting here is what stops a new error alert from shipping bare.
    if (iconName === undefined) iconName = type === 'alert' ? 'warning' : '';
    if (iconName) setIconLabel(titleEl, iconName, title, 18);
    else titleEl.textContent = title;

    if (message) {
      msgEl.textContent = message;
      msgEl.style.display = 'block';
    } else {
      msgEl.style.display = 'none';
    }

    if (type === 'prompt') {
      inputEl.value = defaultValue;
      inputEl.placeholder = placeholder;
      inputEl.style.display = 'block';
      setTimeout(() => inputEl.focus(), 100);
    } else {
      inputEl.style.display = 'none';
    }

    const choiceButtons = [];
    btnConfirm.style.display = '';
    if (type === 'alert') {
      btnCancel.style.display = 'none';
      btnConfirm.textContent = 'OK';
    } else if (type === 'choice') {
      btnCancel.style.display = 'inline-block';
      btnCancel.textContent = chrome.i18n.getMessage("modalBtnCancel") || "Cancel";
      btnConfirm.style.display = 'none';
      for (const choice of choices) {
        const b = document.createElement('button');
        b.className = 'secondary-btn modal-choice';
        b.textContent = choice.label;
        b.addEventListener('click', () => { cleanup(); resolve(choice.value); });
        btnCancel.parentElement.insertBefore(b, btnCancel);
        choiceButtons.push(b);
      }
    } else {
      btnCancel.style.display = 'inline-block';
      btnCancel.textContent = chrome.i18n.getMessage("modalBtnCancel") || "Cancel";
      btnConfirm.textContent = chrome.i18n.getMessage("modalBtnConfirm") || "Confirm";
    }

    // Dialog semantics. The markup is a plain <div> pair, so a screen reader had
    // no way to know a dialog had opened or what it was called.
    const dialog = modal.querySelector('.modal-content') || modal;
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'modalTitle');
    if (message) dialog.setAttribute('aria-describedby', 'modalMessage');
    else dialog.removeAttribute('aria-describedby');

    // Return focus where it came from once we're done — otherwise dismissing the
    // modal drops the user at the top of the popup.
    const previouslyFocused = document.activeElement;

    modal.style.display = 'flex';

    // Focus something inside the dialog. Without this, confirm/alert left focus
    // on the background control, so Tab walked the page behind the overlay and
    // Enter only worked because the key handler is global.
    if (type === 'choice') {
      setTimeout(() => (choiceButtons[0] || btnCancel).focus(), 0);
    } else if (type !== 'prompt') {
      setTimeout(() => btnConfirm.focus(), 0);
    }

    // Keep Tab inside the dialog. The overlay only hides the popup visually
    // (display toggling), so everything behind it stays focusable.
    // Visibility is checked on the inline style rather than offsetParent: this
    // modal hides its optional parts with style.display, and offsetParent is
    // always null under jsdom, which would silently empty the list in tests.
    const focusables = () => Array.from(
      dialog.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')
    ).filter(el => el.style.display !== 'none' && !el.hidden && !el.disabled);

    const onTrapKeydown = (e) => {
      if (e.key !== 'Tab') return;
      const items = focusables();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !dialog.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !dialog.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };

    const confirm = () => {
      cleanup();
      resolve(type === 'prompt' ? inputEl.value.trim() : true);
    };

    const cancel = () => {
      cleanup();
      resolve(type === 'prompt' || type === 'choice' ? null : false);
    };

    // Enter confirms (also from inside the prompt input), Escape cancels.
    // Capture phase so we act before any field-level key handling.
    const onKeydown = (e) => {
      if (e.key === 'Enter') {
        if (type === 'choice') return;   // the focused button handles its own Enter
        e.preventDefault();
        confirm();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
      }
    };

    // Clicking the dimmed backdrop (not the dialog box itself) dismisses the modal.
    const onOverlayClick = (e) => {
      if (e.target === modal) cancel();
    };

    const cleanup = () => {
      modal.style.display = 'none';
      choiceButtons.forEach(b => b.remove());
      btnConfirm.style.display = '';
      btnConfirm.onclick = null;
      btnCancel.onclick = null;
      document.removeEventListener('keydown', onKeydown, true);
      document.removeEventListener('keydown', onTrapKeydown, true);
      modal.removeEventListener('click', onOverlayClick);
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
        previouslyFocused.focus();
      }
    };

    document.addEventListener('keydown', onKeydown, true);
    document.addEventListener('keydown', onTrapKeydown, true);
    modal.addEventListener('click', onOverlayClick);

    btnConfirm.onclick = confirm;
    btnCancel.onclick = cancel;
  });
}

// Makes a custom dropdown reachable without a mouse.
//
// The toggles were real <button>s, so keyboard users could open these menus —
// and then hit a dead end, because the options were <div>/<li> with a click
// listener and nothing else: not focusable, not announced, not activatable.
// Follows the WAI menu-button pattern: roles, arrow-key roving focus, Enter or
// Space to choose, Escape to close and hand focus back to the toggle.
//
// Open state is read from the existing `.show` class rather than owned here, so
// each caller keeps its own show/hide logic untouched.
//
// options.radio marks the menu as a single-choice group (the sort menus):
// items become menuitemradio and their aria-checked mirrors options.selectedClass
// (default 'active'), so a screen reader can tell which ordering is in effect —
// with role="menuitem" the current choice was visual only.
function makeMenuAccessible(toggleBtn, menu, getItems, options) {
  if (!toggleBtn || !menu) return;

  const opts = options || {};
  const isRadioGroup = !!opts.radio;
  const selectedClass = opts.selectedClass || 'active';
  const items = () => Array.from(getItems ? getItems() : menu.children);
  // Two conventions in the codebase: the sort menus toggle a `.show` class, the
  // bulk-move list toggles the `hidden` attribute. Pick one at wiring time —
  // testing `!menu.hidden` on a plain <div> is always true, which would make the
  // menu look permanently open.
  const usesHidden = menu.hasAttribute('hidden');
  const isOpen = () => usesHidden ? !menu.hidden : menu.classList.contains('show');

  const itemRole = isRadioGroup ? 'menuitemradio' : 'menuitem';
  toggleBtn.setAttribute('aria-haspopup', 'menu');
  toggleBtn.setAttribute('aria-expanded', 'false');
  menu.setAttribute('role', 'menu');
  const tagItems = () => {
    for (const item of items()) {
      item.setAttribute('role', itemRole);
      item.setAttribute('tabindex', '-1');
      if (isRadioGroup) {
        item.setAttribute('aria-checked', String(item.classList.contains(selectedClass)));
      }
    }
  };
  tagItems();

  // The selected class is applied asynchronously (loadData) and again on every
  // choice, so watch for it instead of asking each caller to report it.
  if (isRadioGroup && typeof MutationObserver !== 'undefined') {
    new MutationObserver(tagItems).observe(menu, {
      attributes: true, attributeFilter: ['class'], subtree: true, childList: true,
    });
  }

  // The class/hidden flip happens in the caller's own click handler, so mirror
  // it into aria-expanded afterwards rather than trying to own the state.
  const syncExpanded = () => toggleBtn.setAttribute('aria-expanded', String(isOpen()));
  toggleBtn.addEventListener('click', () => setTimeout(syncExpanded, 0));
  document.addEventListener('click', () => setTimeout(syncExpanded, 0));
  // Choosing an item closes the menu, but the bulk-move list stops propagation
  // on its <li> clicks, so the document listener above never sees them and
  // aria-expanded stayed "true" on a closed menu. Capture fires regardless.
  menu.addEventListener('click', () => setTimeout(syncExpanded, 0), true);

  const focusItem = (i) => {
    const list = items();
    if (list.length === 0) return;
    const idx = ((i % list.length) + list.length) % list.length;
    list[idx].focus();
  };

  const close = (refocus) => {
    if (usesHidden) menu.hidden = true;
    else menu.classList.remove('show');
    syncExpanded();
    if (refocus) toggleBtn.focus();
  };

  toggleBtn.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      // Let the caller's click handler open the menu, then move into it.
      if (!isOpen()) toggleBtn.click();
      setTimeout(() => { syncExpanded(); focusItem(e.key === 'ArrowDown' ? 0 : -1); }, 0);
    } else if (e.key === 'Escape' && isOpen()) {
      e.preventDefault();
      close(true);
    }
  });

  // Enter and Space fire the button's native click, which opens the menu — but
  // focus stayed on the toggle while every item is tabindex="-1", so the menu
  // was open with nowhere to go. The WAI pattern puts focus on the first item.
  // detail === 0 marks a keyboard-generated click, so a real mouse click still
  // leaves focus alone. preventDefault is not an option here: it would suppress
  // the very click that opens the menu.
  toggleBtn.addEventListener('click', (e) => {
    if (e.detail !== 0) return;
    setTimeout(() => { if (isOpen()) focusItem(0); }, 0);
  });

  menu.addEventListener('keydown', (e) => {
    const list = items();
    const current = list.indexOf(document.activeElement);
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); focusItem(current + 1); break;
      case 'ArrowUp':   e.preventDefault(); focusItem(current - 1); break;
      case 'Home':      e.preventDefault(); focusItem(0); break;
      case 'End':       e.preventDefault(); focusItem(-1); break;
      case 'Escape':    e.preventDefault(); close(true); break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (document.activeElement && list.includes(document.activeElement)) {
          document.activeElement.click();
          close(true);
        }
        break;
      default: break;
    }
  });
}

// Work the popup needs, but not for its first frame: the storage bar, the review
// banner and its open counter, the bookmark-mirror check. They used to start
// alongside the first render and compete with it for the storage IPC and the
// main thread. They now wait until popup-core.js reports that the visible list
// is in the DOM (markPopupRendered), then for an idle moment. The fallback
// timer keeps them from waiting for ever if that report never comes.
const FIRST_RENDER_FALLBACK_MS = 1500;
let markPopupRendered;
const popupRendered = new Promise((resolve) => {
  markPopupRendered = resolve;
  setTimeout(resolve, FIRST_RENDER_FALLBACK_MS);
});
function afterFirstRender(fn) {
  popupRendered.then(() => {
    // Firefox has no requestIdleCallback in every context; a macrotask still
    // lets the frame that showed the list paint first.
    if (typeof requestIdleCallback === 'function') requestIdleCallback(() => fn(), { timeout: 500 });
    else setTimeout(fn, 0);
  });
}


// ---------------------------------------------------------------------------
// Folder picker — the destination field of both save forms (4.9.0 / 1.10.0).
//
// A save no longer creates folders, so the field only has to find an existing
// one: typing filters the folder paths (folderDisplayPath, "Parent/Child") by
// substring, and the list under the field offers them. ARIA combobox pattern —
// the input keeps focus, aria-activedescendant names the highlighted option —
// with Arrow keys, Enter to pick and Escape to close. getPaths() returns (a
// promise of) every path, read fresh on each opening so a folder created a
// moment ago is offered.
// ---------------------------------------------------------------------------
let folderPickerCount = 0;
function attachFolderPicker(input, getPaths, { max = 8 } = {}) {
  if (!input || input.dataset.folderPicker) return null;
  input.dataset.folderPicker = '1';
  const id = `folderPickerList${++folderPickerCount}`;

  const wrap = document.createElement('div');
  wrap.className = 'folder-picker';
  input.parentNode.insertBefore(wrap, input);
  wrap.appendChild(input);

  const list = document.createElement('ul');
  list.className = 'folder-suggestions';
  list.id = id;
  list.setAttribute('role', 'listbox');
  list.hidden = true;
  wrap.appendChild(list);

  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', id);
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('autocomplete', 'off');

  let options = [];
  let active = -1;
  let allPaths = [];

  const close = () => {
    list.hidden = true;
    active = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  };

  const highlight = (index) => {
    active = index;
    options.forEach((li, i) => li.setAttribute('aria-selected', String(i === active)));
    if (active >= 0 && options[active]) {
      input.setAttribute('aria-activedescendant', options[active].id);
      options[active].scrollIntoView?.({ block: 'nearest' });
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  };

  const pick = (path) => {
    input.value = path;
    close();
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };

  const renderList = () => {
    const needle = input.value.trim().toLowerCase();
    const matches = allPaths
      .filter(p => !needle || p.toLowerCase().includes(needle))
      .slice(0, max);
    list.replaceChildren();
    options = matches.map((path, i) => {
      const li = document.createElement('li');
      li.id = `${id}-opt${i}`;
      li.className = 'folder-suggestion';
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      li.textContent = path;
      // mousedown, not click: the input must not lose focus (and close the list)
      // before the choice registers.
      li.addEventListener('mousedown', (e) => { e.preventDefault(); pick(path); });
      list.appendChild(li);
      return li;
    });
    // Nothing to offer, or the field already holds exactly the only match.
    const exact = matches.length === 1 && matches[0].toLowerCase() === needle;
    if (matches.length === 0 || exact) { close(); return; }
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    highlight(-1);
  };

  const open = async () => {
    try { allPaths = (await getPaths()) || []; } catch { allPaths = []; }
    if (document.activeElement === input) renderList();
  };

  input.addEventListener('focus', open);
  input.addEventListener('input', () => { if (allPaths.length) renderList(); else open(); });
  input.addEventListener('blur', () => setTimeout(close, 0));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (list.hidden) { open(); e.preventDefault(); return; }
      e.preventDefault();
      const n = options.length;
      if (!n) return;
      highlight(e.key === 'ArrowDown' ? (active + 1) % n : (active <= 0 ? n - 1 : active - 1));
    } else if (e.key === 'Enter' && !list.hidden && active >= 0) {
      e.preventDefault();
      e.stopPropagation();
      pick(options[active].textContent);
    } else if (e.key === 'Escape' && !list.hidden) {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  });

  return { close, refresh: open };
}

window.showCustomModal = showCustomModal;
window.attachFolderPicker = attachFolderPicker;
window.updateStorageBar = updateStorageBar;
window.afterFirstRender = afterFirstRender;
window.markPopupRendered = () => markPopupRendered();
window.makeMenuAccessible = makeMenuAccessible;

document.addEventListener('DOMContentLoaded', () => {
  const storageTooltip = document.getElementById('storageTooltip');
  if (storageTooltip) {
    storageTooltip.title = chrome.i18n.getMessage("storageCalc") || "Calcul...";
  }

  afterFirstRender(updateStorageBar);

  // --- REVIEW BANNER ---
  const reviewBanner = document.getElementById('reviewBanner');
  if (reviewBanner) {
    setIconLabel(document.getElementById('reviewTitleTxt'), 'star', chrome.i18n.getMessage("reviewTitle"));
    document.getElementById('reviewMessageTxt').textContent = chrome.i18n.getMessage("reviewMessage") || "Your support helps this open-source project immensely!";
    const btnReviewRate = document.getElementById('btnReviewRate');
    btnReviewRate.textContent = chrome.i18n.getMessage("reviewRateBtn") || "Rate 5 stars";
    document.getElementById('btnReviewLater').textContent = chrome.i18n.getMessage("reviewLaterBtn") || "Maybe later";
    document.getElementById('btnReviewNo').textContent = chrome.i18n.getMessage("reviewNoBtn") || "No thanks";

    // The open count goes through bumpUsageStat (utils.js), which queues it
    // behind any save counted in this page, so neither increment is lost.
    // It is counted at once — a popup closed before its first render is still
    // an open, and 'o' feeds the uninstall survey (§9, §11) — while only the
    // banner itself waits for afterFirstRender.
    chrome.storage.local.get(['reviewState'], (data) => bumpUsageStat('opens', (stats) => afterFirstRender(() => {
      let reviewState = data.reviewState || { status: 'pending', nextPromptDate: 0 };

      if (reviewState.status === 'rated' || reviewState.status === 'dismissed') return;

      const meetsThreshold = stats.saves >= 15 || stats.opens >= 50;
      const isTimeForLater = reviewState.status === 'later' && Date.now() > reviewState.nextPromptDate;

      if ((reviewState.status === 'pending' && meetsThreshold) || isTimeForLater) {
        reviewBanner.style.display = 'block';
      }

      const markRatingInteraction = () => chrome.storage.local.set({ afPromoRatingDate: Date.now() });

      document.getElementById('btnReviewRate').addEventListener('click', () => {
        chrome.storage.local.set({ reviewState: { status: 'rated' } });
        markRatingInteraction();
        reviewBanner.style.display = 'none';
      });

      document.getElementById('btnReviewLater').addEventListener('click', () => {
        const nextDate = Date.now() + (5 * 24 * 60 * 60 * 1000);
        chrome.storage.local.set({ reviewState: { status: 'later', nextPromptDate: nextDate } });
        markRatingInteraction();
        reviewBanner.style.display = 'none';
      });

      document.getElementById('btnReviewNo').addEventListener('click', () => {
        chrome.storage.local.set({ reviewState: { status: 'dismissed' } });
        markRatingInteraction();
        reviewBanner.style.display = 'none';
      });
    })));
  }
});
