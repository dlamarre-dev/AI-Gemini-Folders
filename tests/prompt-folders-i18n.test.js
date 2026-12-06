// Prompt folders (GF 4.9.0 / AF 1.10.0) added strings to the popup. Each one has
// to exist in all 43 locales of both extensions, non-empty, with its
// placeholders intact; a missing key would render as an empty modal title or a
// blank button, since chrome.i18n answers "" for an unknown key.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const EXTS = ['ai-folders', 'gemini-folders'];
const localesOf = (ext) => fs.readdirSync(path.join(ROOT, 'extensions', ext, '_locales'));
const read = (ext, locale) => JSON.parse(fs.readFileSync(
  path.join(ROOT, 'extensions', ext, '_locales', locale, 'messages.json'), 'utf8'));

// key -> placeholders the text must keep
const NEW_KEYS = {
  promptFolderImportant: [],
  confirmDeletePromptFolder: [],
  confirmDeletePromptFolderSub: ['{count}'],
  errorFolderNotFound: [],
  promptBodyElsewhere: [],
  syncConflictTitle: [],
  syncConflictBody: ['{n}'],
  syncConflictUseCloud: ['{date}'],
  syncConflictUseLocal: ['{date}'],
  syncConflictNever: [],
  untitledPrompt: [],
};
// Rewritten for this release: the old wording described what no longer holds
// (a synced on/off for the whole library; a folder typed, and so created, at save).
// folderModeTitle: with prompts in folders too, "Folder Mode" no longer told the two modes apart.
const CHANGED_KEYS = { syncPromptsTooltip: [], folderPlaceholder: [], welcomeSaveBody: ['{b}'], folderModeTitle: [] };

describe('prompt-folder strings ship in every locale', () => {
  for (const ext of EXTS) {
    test(`${ext}: all 43 locales carry them, non-empty, placeholders intact`, () => {
      const locales = localesOf(ext);
      expect(locales).toHaveLength(43);
      const problems = [];
      for (const locale of locales) {
        const messages = read(ext, locale);
        for (const [key, holes] of Object.entries({ ...NEW_KEYS, ...CHANGED_KEYS })) {
          const text = messages[key] && messages[key].message;
          if (!text || !text.trim()) { problems.push(`${locale}.${key} missing`); continue; }
          for (const h of holes) if (!text.includes(h)) problems.push(`${locale}.${key} lost ${h}`);
        }
      }
      expect(problems).toEqual([]);
    });
  }

  test('the wording is product-neutral, so AI Folders and Gemini Folders cannot drift', () => {
    for (const locale of localesOf('ai-folders')) {
      const af = read('ai-folders', locale);
      const gf = read('gemini-folders', locale);
      for (const key of [...Object.keys(NEW_KEYS), ...Object.keys(CHANGED_KEYS)]) {
        expect([locale, key, gf[key].message]).toEqual([locale, key, af[key].message]);
      }
    }
  });

  test('the English texts say what this release does', () => {
    for (const ext of EXTS) {
      const en = read(ext, 'en');
      // Folders and titles always sync; the toggle is about the text only.
      expect(en.syncPromptsTooltip.message).toMatch(/text/i);
      expect(en.syncPromptsTooltip.message).toMatch(/always/i);
      // A save picks a folder, it no longer names (and creates) one.
      expect(en.welcomeSaveBody.message).not.toMatch(/type a folder name/i);
      // Both modes have folders now; the conversation side is named for what it holds.
      expect(en.folderModeTitle.message).toBe('Conversation Mode');
    }
  });
});
