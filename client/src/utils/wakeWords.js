/**
 * wakeWords.js
 * One place that defines how CYPHER's name is recognised in speech.
 *
 * Speech recognisers rarely spell a brand name the way we do, so "Cypher" is
 * often transcribed as "cipher". Matching is done on whole words (\b), which
 * keeps "cipher" from firing inside "de-cipher" and "computer" from firing
 * inside "computers".
 */

// What the recogniser might write for the assistant's name.
const NAMES = ['cypher', 'cipher', 'sypher', 'sifer'];
const GREETINGS = ['hello', 'hey', 'okay', 'ok', 'hi', 'wake up'];

const NAME_PATTERN = NAMES.join('|');
const GREETING_PATTERN = GREETINGS.join('|');

// Optional greeting + (name | "computer")
const WAKE = `(?:(?:${GREETING_PATTERN})[\\s,]+)?(?:${NAME_PATTERN}|computer)`;
// Same, but the name only — "computer" is too common to wake the login screen.
const NAME_ONLY = `(?:(?:${GREETING_PATTERN})[\\s,]+)?(?:${NAME_PATTERN})`;

const ANYWHERE_RE = new RegExp(`\\b${WAKE}\\b`, 'i');
const ANYWHERE_ALL_RE = new RegExp(`\\b${WAKE}\\b[,.!?]?`, 'gi');
const LEADING_RE = new RegExp(`^\\s*${WAKE}\\b[,.!?]?\\s*`, 'i');
const NAME_ONLY_RE = new RegExp(`\\b${NAME_ONLY}\\b`, 'i');

/** True if the text contains the wake word anywhere. */
export const hasWakeWord = (text = '') => ANYWHERE_RE.test(text);

/** Like hasWakeWord, but only the assistant's name counts (not "computer"). */
export const hasNameWakeWord = (text = '') => NAME_ONLY_RE.test(text);

/** Remove a wake word from the START of the text, leaving the command. */
export const stripLeadingWakeWord = (text = '') => text.replace(LEADING_RE, '').trim();

/** Remove every wake word from the text. */
export const stripAllWakeWords = (text = '') =>
  text.replace(ANYWHERE_ALL_RE, ' ').replace(/\s+/g, ' ').replace(/^[\s,.]+/, '').trim();

/** True if the utterance is ONLY a wake word, with no command after it. */
export const isBareWakeWord = (text = '') =>
  hasWakeWord(text) && stripAllWakeWords(text) === '';
