// Gemini Folders became "AI Folders for Gemini" in 5.0.0, after a GEMINI trademark
// complaint relayed by the Chrome Web Store (12/2026). These are the rules that
// rename has to keep holding, in all 43 locales and listings:
//
// - our brand leads the name and "Gemini" is only a compatibility descriptor
//   after it — never the product name, never the first word;
// - the store title fits the 75-character cap of the manifest name and the CWS;
// - every listing says the extension is independent from Google;
// - the toolbar icon is a folder (indigo, with a white sparkle at its centre —
//   the maintainer's choice, made knowing the complaint was about GEMINI), never
//   the bare blue-violet star it used to be;
// - the bookmark mirror keeps its old name: findMasterFolders matches it by name
//   and syncToBookmarksTree deletes what it finds, so renaming it would orphan
//   every user's existing mirror, and aligning it on AI Folders' name would make
//   each extension delete the other's.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const LOCALES = path.join(ROOT, 'extensions/gemini-folders/_locales');
const MARKETING = path.join(ROOT, 'Marketing/gemini-folders');
const read = (locale) => JSON.parse(fs.readFileSync(path.join(LOCALES, locale, 'messages.json'), 'utf8'));
const locales = fs.readdirSync(LOCALES);

describe('the Gemini Folders name after the trademark complaint', () => {
  test.each(locales)('%s: our brand first, Gemini only as a descriptor', (locale) => {
    const m = read(locale);
    for (const key of ['appTitle', 'extName']) {
      const name = m[key].message;
      expect(name).toContain('Gemini');
      // Hebrew/Arabic start with the localized "folders" word; every locale starts
      // with something other than the trademark.
      expect(name.trimStart().startsWith('Gemini')).toBe(false);
      expect(name).not.toMatch(/Gemini Folders/);
    }
    expect(m.extName.message.startsWith(m.appTitle.message)).toBe(true);
  });

  // Chrome takes 75 characters, but addons.mozilla.org refuses a localized name over
  // 50 (the Greek 5.0.0/5.1.0 title, 55, was rejected at upload), and the stores read
  // the same extName. Both extensions, since the publisher fills AMO from it.
  test.each(locales)('%s: the store title fits AMO\'s 50-character cap', (locale) => {
    expect([...read(locale).extName.message].length).toBeLessThanOrEqual(50);
    const af = JSON.parse(fs.readFileSync(
      path.join(ROOT, 'extensions/ai-folders/_locales', locale, 'messages.json'), 'utf8'));
    expect([...af.extName.message].length).toBeLessThanOrEqual(50);
  });

  test('the bookmark mirror keeps its pre-5.0.0 name', () => {
    // Changing it would leave every existing mirror orphaned next to a new one.
    expect(read('en').masterFolderName.message).toBe('Gemini Folders (Sync)');
    for (const locale of locales) {
      const af = JSON.parse(fs.readFileSync(
        path.join(ROOT, 'extensions/ai-folders/_locales', locale, 'messages.json'), 'utf8'));
      expect(read(locale).masterFolderName.message).not.toBe(af.masterFolderName.message);
    }
  });

  test('no Gemini Folders listing still uses the old name or omits the disclaimer', () => {
    const files = fs.readdirSync(MARKETING).filter((f) => /^Promo.*\.txt$/.test(f));
    expect(files).toHaveLength(43);
    for (const f of files) {
      const text = fs.readFileSync(path.join(MARKETING, f), 'utf8');
      expect(text).not.toContain('Gemini Folders');
      // The disclaimer names Google LLC in every language, and sits before the
      // cross-promotion section so drop_cross_promo (build.py) can never cut it.
      const note = text.indexOf('Google LLC');
      expect(note).toBeGreaterThan(-1);
      expect(note).toBeLessThan(text.lastIndexOf('__AF_STORE_URL__'));
    }
  });

  test('the icon is a folder, not the old bare star', () => {
    const svg = fs.readFileSync(path.join(ROOT, 'extensions/gemini-folders/icon.svg'), 'utf8');
    // The folder outline shared with AI Folders' icon.
    expect(svg).toContain('M 8 38 Q 8 28 18 28 H 48');
    // The pre-5.0.0 mark: the star alone, in Gemini's blue-violet gradient.
    expect(svg).not.toMatch(/#9013fe/i);
    expect(svg).not.toMatch(/geminiGrad/);
  });
});
