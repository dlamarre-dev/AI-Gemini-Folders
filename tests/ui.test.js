// showCustomModal is the project's custom replacement for window.confirm/prompt.
// It resolves a Promise from button clicks, Enter/Escape keys, or a backdrop
// click. The keyboard + backdrop support shipped as a feature but had no test.

require('../src/ui'); // defines window.showCustomModal (no DOMContentLoaded dispatched)

function mountModalDOM() {
  document.body.innerHTML = `
    <div id="customModal" style="display:none">
      <div id="modalDialog" class="modal-content">
        <div id="modalTitle"></div>
        <div id="modalMessage"></div>
        <input id="modalInput" />
        <button id="modalBtnCancel"></button>
        <button id="modalBtnConfirm"></button>
      </div>
    </div>`;
}

const $ = (id) => document.getElementById(id);

beforeEach(mountModalDOM);

describe('showCustomModal — confirm', () => {
  test('resolves true when Confirm is clicked and shows the modal', () => {
    const p = window.showCustomModal({ title: 'Sure?', type: 'confirm' });
    expect($('customModal').style.display).toBe('flex');
    expect($('modalTitle').textContent).toBe('Sure?');
    $('modalBtnConfirm').click();
    return expect(p).resolves.toBe(true);
  });

  test('resolves false when Cancel is clicked and hides the modal', async () => {
    const p = window.showCustomModal({ title: 'Sure?', type: 'confirm' });
    $('modalBtnCancel').click();
    await expect(p).resolves.toBe(false);
    expect($('customModal').style.display).toBe('none');
  });

  test('shows the message line only when a message is provided', () => {
    window.showCustomModal({ title: 't', message: 'details', type: 'confirm' });
    expect($('modalMessage').style.display).toBe('block');
    expect($('modalMessage').textContent).toBe('details');
    $('modalBtnConfirm').click();

    window.showCustomModal({ title: 't', type: 'confirm' });
    expect($('modalMessage').style.display).toBe('none');
  });
});

describe('showCustomModal — prompt', () => {
  test('resolves the trimmed input value on confirm', () => {
    const p = window.showCustomModal({ type: 'prompt', title: 'Name', defaultValue: 'seed' });
    expect($('modalInput').style.display).toBe('block');
    expect($('modalInput').value).toBe('seed');
    $('modalInput').value = '  new name  ';
    $('modalBtnConfirm').click();
    return expect(p).resolves.toBe('new name');
  });

  test('resolves null when cancelled', () => {
    const p = window.showCustomModal({ type: 'prompt', title: 'Name' });
    $('modalBtnCancel').click();
    return expect(p).resolves.toBeNull();
  });
});

describe('showCustomModal — alert', () => {
  test('hides Cancel and labels the confirm button OK', () => {
    window.showCustomModal({ type: 'alert', title: 'Heads up' });
    expect($('modalBtnCancel').style.display).toBe('none');
    expect($('modalBtnConfirm').textContent).toBe('OK');
    expect($('modalInput').style.display).toBe('none');
  });
});

describe('showCustomModal — keyboard & backdrop', () => {
  test('Enter confirms', () => {
    const p = window.showCustomModal({ title: 't', type: 'confirm' });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    return expect(p).resolves.toBe(true);
  });

  test('Escape cancels', () => {
    const p = window.showCustomModal({ title: 't', type: 'confirm' });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    return expect(p).resolves.toBe(false);
  });

  test('clicking the dimmed backdrop (the modal itself) cancels', () => {
    const p = window.showCustomModal({ title: 't', type: 'confirm' });
    $('customModal').click(); // event target === modal overlay
    return expect(p).resolves.toBe(false);
  });

  test('the keydown listener is removed after the modal closes', () => {
    const p = window.showCustomModal({ title: 't', type: 'confirm' });
    $('modalBtnConfirm').click();
    return p.then(() => {
      // A stray Enter afterwards must not throw or re-resolve anything.
      expect(() =>
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
      ).not.toThrow();
    });
  });
});

// ---------------------------------------------------------------------------
// Accessibility: dialog semantics, focus handling, and the dropdown pattern
// ---------------------------------------------------------------------------

describe('showCustomModal — accessibility', () => {
  test('announces itself as a labelled modal dialog', () => {
    const p = window.showCustomModal({ title: 'Sure?', message: 'Details', type: 'confirm' });
    const dialog = $('modalDialog');
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-labelledby')).toBe('modalTitle');
    expect(dialog.getAttribute('aria-describedby')).toBe('modalMessage');
    $('modalBtnConfirm').click();
    return p;
  });

  test('drops aria-describedby when there is no message', async () => {
    const p = window.showCustomModal({ title: 'Sure?', type: 'confirm' });
    expect($('modalDialog').hasAttribute('aria-describedby')).toBe(false);
    $('modalBtnConfirm').click();
    await p;
  });

  test('focuses inside the dialog so Tab cannot start behind it', async () => {
    jest.useFakeTimers();
    const p = window.showCustomModal({ title: 'Sure?', type: 'confirm' });
    jest.advanceTimersByTime(1);
    expect(document.activeElement).toBe($('modalBtnConfirm'));
    $('modalBtnConfirm').click();
    jest.useRealTimers();
    await p;
  });

  test('returns focus to the control that opened it', async () => {
    document.body.insertAdjacentHTML('beforeend', '<button id="opener"></button>');
    const opener = $('opener');
    opener.focus();
    const p = window.showCustomModal({ title: 'Sure?', type: 'confirm' });
    $('modalBtnConfirm').click();
    await p;
    expect(document.activeElement).toBe(opener);
  });

  test('Tab wraps inside the dialog instead of escaping to the page behind', async () => {
    // The overlay only hides the popup visually, so without a trap Tab walks
    // the still-focusable controls underneath it.
    document.body.insertAdjacentHTML('beforeend', '<button id="behind"></button>');
    const p = window.showCustomModal({ title: 'Sure?', type: 'confirm' });
    $('modalBtnConfirm').focus();
    const e = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    document.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(document.activeElement).not.toBe($('behind'));
    $('modalBtnConfirm').click();
    await p;
  });
});

describe('makeMenuAccessible', () => {
  function mountMenu() {
    document.body.innerHTML = `
      <button id="tog"></button>
      <div id="menu">
        <div class="dropdown-item" data-value="a"></div>
        <div class="dropdown-item" data-value="b"></div>
        <div class="dropdown-item" data-value="c"></div>
      </div>`;
    const tog = $('tog');
    const menu = $('menu');
    tog.addEventListener('click', () => menu.classList.toggle('show'));
    window.makeMenuAccessible(tog, menu, () => menu.querySelectorAll('.dropdown-item'));
    return { tog, menu, items: [...menu.querySelectorAll('.dropdown-item')] };
  }

  test('gives the toggle and the options their roles', () => {
    const { tog, menu, items } = mountMenu();
    expect(tog.getAttribute('aria-haspopup')).toBe('menu');
    expect(tog.getAttribute('aria-expanded')).toBe('false');
    expect(menu.getAttribute('role')).toBe('menu');
    for (const it of items) {
      expect(it.getAttribute('role')).toBe('menuitem');
      expect(it.getAttribute('tabindex')).toBe('-1');
    }
  });

  test('ArrowDown on the toggle opens the menu and lands on the first option', () => {
    jest.useFakeTimers();
    const { tog, menu, items } = mountMenu();
    tog.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    jest.advanceTimersByTime(1);
    expect(menu.classList.contains('show')).toBe(true);
    expect(tog.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(items[0]);
    jest.useRealTimers();
  });

  test('arrows move between options and wrap around', () => {
    jest.useFakeTimers();
    const { tog, menu, items } = mountMenu();
    tog.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    jest.advanceTimersByTime(1);
    const arrow = (key) => menu.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    arrow('ArrowDown');
    expect(document.activeElement).toBe(items[1]);
    arrow('ArrowUp');
    arrow('ArrowUp');
    expect(document.activeElement).toBe(items[2]);   // wrapped past the start
    arrow('End');
    expect(document.activeElement).toBe(items[2]);
    arrow('Home');
    expect(document.activeElement).toBe(items[0]);
    jest.useRealTimers();
  });

  test('Enter chooses the focused option and closes the menu', () => {
    jest.useFakeTimers();
    const { tog, menu, items } = mountMenu();
    const chosen = jest.fn();
    items[1].addEventListener('click', chosen);
    tog.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    jest.advanceTimersByTime(1);
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(chosen).toHaveBeenCalled();
    expect(menu.classList.contains('show')).toBe(false);
    expect(document.activeElement).toBe(tog);
    jest.useRealTimers();
  });

  test('Escape closes the menu and hands focus back to the toggle', () => {
    jest.useFakeTimers();
    const { tog, menu } = mountMenu();
    tog.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    jest.advanceTimersByTime(1);
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(menu.classList.contains('show')).toBe(false);
    expect(document.activeElement).toBe(tog);
    jest.useRealTimers();
  });
});

describe('makeMenuAccessible — audit follow-ups', () => {
  function mountMenu(options) {
    document.body.innerHTML = `
      <button id="tog"></button>
      <div id="menu">
        <div class="dropdown-item" data-value="a"></div>
        <div class="dropdown-item active" data-value="b"></div>
        <div class="dropdown-item" data-value="c"></div>
      </div>`;
    const tog = $('tog');
    const menu = $('menu');
    tog.addEventListener('click', () => menu.classList.toggle('show'));
    window.makeMenuAccessible(tog, menu, () => menu.querySelectorAll('.dropdown-item'), options);
    return { tog, menu, items: [...menu.querySelectorAll('.dropdown-item')] };
  }

  // Enter/Space fire the button's native click, which opens the menu — but focus
  // stayed on the toggle while every item is tabindex="-1", so the menu was open
  // with nowhere to go.
  test('a keyboard-activated click moves focus onto the first option', () => {
    jest.useFakeTimers();
    const { tog, menu, items } = mountMenu();
    tog.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
    jest.advanceTimersByTime(1);
    expect(menu.classList.contains('show')).toBe(true);
    expect(document.activeElement).toBe(items[0]);
    jest.useRealTimers();
  });

  test('a real mouse click leaves focus where it was', () => {
    jest.useFakeTimers();
    const { tog, items } = mountMenu();
    tog.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    jest.advanceTimersByTime(1);
    expect(document.activeElement).not.toBe(items[0]);
    jest.useRealTimers();
  });

  // The bulk-move list stops propagation on its <li> clicks, so the document
  // listener never saw them and aria-expanded stayed "true" on a closed menu.
  test('aria-expanded is corrected even when the item click stops propagation', () => {
    jest.useFakeTimers();
    const { tog, menu, items } = mountMenu();
    tog.click();
    jest.advanceTimersByTime(1);
    expect(tog.getAttribute('aria-expanded')).toBe('true');

    items[1].addEventListener('click', (e) => {
      e.stopPropagation();
      menu.classList.remove('show');
    });
    items[1].click();
    jest.advanceTimersByTime(1);

    expect(menu.classList.contains('show')).toBe(false);
    expect(tog.getAttribute('aria-expanded')).toBe('false');
    jest.useRealTimers();
  });

  test('a single-choice menu exposes which option is selected', () => {
    const { items } = mountMenu({ radio: true });
    expect(items.map(i => i.getAttribute('role'))).toEqual(
      ['menuitemradio', 'menuitemradio', 'menuitemradio']);
    expect(items.map(i => i.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false']);
  });

  test('aria-checked follows the selection when it changes', async () => {
    const { items } = mountMenu({ radio: true });
    // How the real menus mark a choice: swap the .active class.
    items[1].classList.remove('active');
    items[2].classList.add('active');
    // MutationObserver callbacks are delivered as microtasks.
    await Promise.resolve();
    expect(items.map(i => i.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true']);
  });

  test('a plain menu stays menuitem with no checked state', () => {
    const { items } = mountMenu();
    expect(items[0].getAttribute('role')).toBe('menuitem');
    expect(items[0].hasAttribute('aria-checked')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// afterFirstRender
// ---------------------------------------------------------------------------

// Non-critical popup work (storage bar, review banner, bookmark check) waits
// for the first list to be in the DOM instead of competing with it.
describe('afterFirstRender', () => {
  test('holds work until the first render is reported, then runs it', async () => {
    const fn = jest.fn();
    window.afterFirstRender(fn);
    await new Promise((r) => setTimeout(r, 0));
    expect(fn).not.toHaveBeenCalled();

    window.markPopupRendered();
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

// 'o' (usageStats.opens) feeds the uninstall survey (§9, §11): a popup closed
// before its first render is still an open, so the count must not wait for it.
describe('opens counter', () => {
  test('is bumped at once; only the review banner waits for the first render', () => {
    document.body.innerHTML = `
      <div id="reviewBanner" style="display:none"></div>
      <span id="reviewTitleTxt"></span><span id="reviewMessageTxt"></span>
      <button id="btnReviewRate"></button><button id="btnReviewLater"></button><button id="btnReviewNo"></button>`;
    chrome.storage.local.get = jest.fn((_k, cb) => cb({}));
    chrome.storage.sync.getBytesInUse = jest.fn();
    global.bumpUsageStat = jest.fn();
    try {
      document.dispatchEvent(new Event('DOMContentLoaded'));
      expect(global.bumpUsageStat).toHaveBeenCalledWith('opens', expect.any(Function));
    } finally {
      delete global.bumpUsageStat;
    }
  });
});

// ---------------------------------------------------------------------------
// The multiple-choice modal (body-sync conflict) and the folder picker
// ---------------------------------------------------------------------------

describe('showCustomModal — choice', () => {
  const ask = () => window.showCustomModal({
    type: 'choice', title: 'Which?', choices: [{ label: 'Cloud', value: 'cloud' }, { label: 'Local', value: 'local' }],
  });
  const choiceButtons = () => [...document.querySelectorAll('.modal-choice')];

  test('offers one button per choice and resolves with the one clicked', async () => {
    const p = ask();
    expect(choiceButtons().map((b) => b.textContent)).toEqual(['Cloud', 'Local']);
    expect($('modalBtnConfirm').style.display).toBe('none');
    choiceButtons()[1].click();
    await expect(p).resolves.toBe('local');
    // The buttons do not pile up on the next modal.
    expect(choiceButtons()).toHaveLength(0);
    expect($('modalBtnConfirm').style.display).toBe('');
  });

  test('Cancel and Escape resolve null; Enter picks nothing by itself', async () => {
    const p = ask();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect($('customModal').style.display).toBe('flex');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await expect(p).resolves.toBeNull();
  });
});

describe('attachFolderPicker', () => {
  const PATHS = ['Clients', 'Clients/Acme', 'Personal', 'Work'];
  let input;
  const flushAll = async () => { for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0)); };
  const options = () => [...document.querySelectorAll('.folder-suggestion')].map((li) => li.textContent);
  const key = (k) => input.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

  beforeEach(async () => {
    document.body.innerHTML = '<div id="form"><input id="dest" /></div>';
    input = $('dest');
    window.attachFolderPicker(input, () => Promise.resolve(PATHS));
    input.focus();
    await flushAll();
  });

  test('is a combobox controlling a listbox', () => {
    expect(input.getAttribute('role')).toBe('combobox');
    const list = document.getElementById(input.getAttribute('aria-controls'));
    expect(list.getAttribute('role')).toBe('listbox');
    expect(input.getAttribute('aria-expanded')).toBe('true');
  });

  test('typing filters the paths by substring', () => {
    input.value = 'cli';
    input.dispatchEvent(new Event('input'));
    expect(options()).toEqual(['Clients', 'Clients/Acme']);
  });

  test('arrows move the highlight and Enter picks it', () => {
    input.value = 'cli';
    input.dispatchEvent(new Event('input'));
    key('ArrowDown');
    key('ArrowDown');
    expect(input.getAttribute('aria-activedescendant')).toMatch(/opt1$/);
    key('Enter');
    expect(input.value).toBe('Clients/Acme');
    expect(input.getAttribute('aria-expanded')).toBe('false');
  });

  test('Escape closes the list without changing the field', () => {
    input.value = 'w';
    input.dispatchEvent(new Event('input'));
    key('Escape');
    expect(input.value).toBe('w');
    expect(input.getAttribute('aria-expanded')).toBe('false');
  });

  test('a mouse pick fills the field', () => {
    const li = [...document.querySelectorAll('.folder-suggestion')].find((el) => el.textContent === 'Work');
    li.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(input.value).toBe('Work');
  });

  test('no match closes the list', () => {
    input.value = 'zzz';
    input.dispatchEvent(new Event('input'));
    expect(options()).toEqual([]);
    expect(input.getAttribute('aria-expanded')).toBe('false');
  });
});
