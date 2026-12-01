/**
 * migrateStorage.js
 * The project was renamed from JARVIS to CYPHER, which renamed the browser
 * storage keys too. Copy any value saved under an old key to its new key so
 * nobody loses their theme, enrolment flag or chat session on upgrade.
 *
 * Imported for its side effect, first thing in main.jsx. Safe to run on every
 * load: it only copies when the new key is missing, and the old keys are left
 * in place so rolling back to an earlier build keeps working.
 */
const RENAMED_KEYS = [
  ['jarvis_theme', 'cypher_theme'],
  ['jarvis_enrolled', 'cypher_enrolled'],
  ['jarvis_session_id', 'cypher_session_id'],
];

try {
  for (const [oldKey, newKey] of RENAMED_KEYS) {
    const legacy = localStorage.getItem(oldKey);
    if (legacy !== null && localStorage.getItem(newKey) === null) {
      localStorage.setItem(newKey, legacy);
    }
  }
} catch {
  // localStorage can throw when storage is blocked; nothing to migrate then.
}
