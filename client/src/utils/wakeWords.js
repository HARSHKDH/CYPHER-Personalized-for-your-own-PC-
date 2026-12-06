/**
 * wakeWords.js
 * One place that defines how CYPHER's name is recognised in speech.
 *
 * Speech recognisers rarely spell a brand name the way we do: "Cypher" comes
 * back as "cipher", "sypher" and sometimes "cyber". Matching is on whole words
 * (\b), so "cipher" never fires inside "decipher" and "computer" never fires
 * inside "computers".
 *
 * The same rules are copied into electron/assistant.html (a standalone page
 * that cannot import this file) — keep the two in sync.
 */

// Spellings that are only ever the assistant's name.
const NAMES = ['cypher', 'cipher', 'sypher', 'sifer', 'cypha'];
// Spellings that are also ordinary words ("cyber security"): they only count
// at the very start of what was said, or straight after a greeting.
const LOOSE_NAMES = ['cyber', 'saifer'];
// Mishearings seen in testing that are real words. They count ONLY when they
// are the whole utterance ("decipher" said on its own = "Hey Cypher").
const BARE_ONLY_NAMES = ['decipher', 'diaper', 'sapphire'];
const GREETINGS = ['hello', 'hey', 'okay', 'ok', 'hi', 'wake up'];

const N = NAMES.join('|');
const L = LOOSE_NAMES.join('|');
const G = GREETINGS.join('|');
const G_OPT = `(?:(?:${G})[\\s,]+)?`;

// Anywhere in the text: [greeting] name | greeting loose-name | computer
const ANY      = `${G_OPT}(?:${N})|(?:${G})[\\s,]+(?:${L})`;
const ANY_PC   = `${ANY}|computer`;

const ANYWHERE_RE      = new RegExp(`\\b(?:${ANY_PC})\\b`, 'i');
const ANYWHERE_ALL_RE  = new RegExp(`\\b(?:${ANY_PC})\\b[,.!?]?`, 'gi');
const NAME_ONLY_RE     = new RegExp(`\\b(?:${ANY})\\b`, 'i');
const LOOSE_START_RE   = new RegExp(`^\\s*(?:${L})\\b[,.!?]?`, 'i');
const LEADING_RE       = new RegExp(`^\\s*(?:${G_OPT}(?:${N}|${L})|computer)\\b[,.!?]?\\s*`, 'i');
const BARE_ONLY_RE     = new RegExp(`^\\s*${G_OPT}(?:${BARE_ONLY_NAMES.join('|')})\\s*[,.!?]?\\s*$`, 'i');

/** True if the text contains the wake word. */
export const hasWakeWord = (text = '') =>
  ANYWHERE_RE.test(text) || LOOSE_START_RE.test(text) || BARE_ONLY_RE.test(text);

/** Like hasWakeWord, but only the assistant's name counts (not "computer"). */
export const hasNameWakeWord = (text = '') =>
  NAME_ONLY_RE.test(text) || LOOSE_START_RE.test(text) || BARE_ONLY_RE.test(text);

/** Remove a wake word from the START of the text, leaving the command. */
export const stripLeadingWakeWord = (text = '') =>
  (BARE_ONLY_RE.test(text) ? '' : text.replace(LEADING_RE, '').trim());

/** Remove every wake word from the text. */
export const stripAllWakeWords = (text = '') =>
  (BARE_ONLY_RE.test(text) ? '' : text.replace(LOOSE_START_RE, ' ').replace(ANYWHERE_ALL_RE, ' ')
    .replace(/\s+/g, ' ').replace(/^[\s,.]+/, '').trim());

/** True if the utterance is ONLY a wake word, with no command after it. */
export const isBareWakeWord = (text = '') =>
  hasWakeWord(text) && stripAllWakeWords(text) === '';
