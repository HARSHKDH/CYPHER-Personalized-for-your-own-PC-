/**
 * POST /api/transcribe
 * Body: { audio: "<base64 string>", mimeType: "audio/webm" }
 * Returns: { transcript: string }
 *
 * Used by the background agent (Electron overlay) and the HUD for voice input.
 * Sends audio to Gemini for transcription since the Web Speech API
 * is not available in Electron without Google's internal API key.
 */
const router = require('express').Router();
const { GoogleGenerativeAI } = require('@google/generative-ai');

const API_KEY = process.env.GEMINI_API_KEY || '';

// Tried in order. flash-lite comes first: it does not "think" before answering,
// so a short clip comes back in about a second instead of four or five. Each
// model has its own free-tier quota, so when one is rate limited the next
// usually still works.
// (gemini-2.0-flash is retired and gemini-2.5-flash-lite is closed to new API
// keys, so the "-latest" aliases are used instead; they follow Google's
// current models.)
const TRANSCRIBE_MODELS = [
  'gemini-flash-lite-latest',
  'gemini-2.5-flash',
  'gemini-flash-latest',
];

// Errors worth retrying on another model (overload, rate limit, retired model).
const RETRYABLE = /503|overloaded|unavailable|429|quota|resource.?exhausted|rate.?limit|404|not.?found/i;
const REQUEST_TIMEOUT_MS = 15000;

// Deliberately NOT told the assistant's name: priming the model with "Cypher"
// made it hear "cypher" in unclear audio (a spoken "yes" came back as
// "cypher"). The wake-word matcher already accepts common spellings.
const PROMPT =
  'Transcribe exactly what is said in this short audio clip. ' +
  'Return ONLY the raw spoken words in lowercase with no punctuation, ' +
  'no explanation, no quotes. Never add words that were not clearly spoken. ' +
  'If there is silence or nothing intelligible, return exactly: [silence]';

const withTimeout = (promise, ms) => Promise.race([
  promise,
  new Promise((_, reject) => setTimeout(() => reject(new Error(`timed out after ${ms} ms (503)`)), ms)),
]);

router.post('/', async (req, res) => {
  const { audio, mimeType = 'audio/webm' } = req.body;

  if (!audio) {
    return res.status(400).json({ transcript: '', error: 'No audio provided' });
  }

  if (!API_KEY) {
    return res.status(503).json({ transcript: '', error: 'No GEMINI_API_KEY configured' });
  }

  const genAI = new GoogleGenerativeAI(API_KEY);
  let lastErr;

  for (const modelName of TRANSCRIBE_MODELS) {
    try {
      const model = genAI.getGenerativeModel({ model: modelName });
      const result = await withTimeout(model.generateContent([
        { inlineData: { data: audio, mimeType } },
        PROMPT,
      ]), REQUEST_TIMEOUT_MS);

      let transcript = (result.response.text() || '').toLowerCase().trim();
      if (transcript === '[silence]' || transcript === 'silence') transcript = '';

      console.log('[Transcribe] →', transcript || '(empty)', modelName !== TRANSCRIBE_MODELS[0] ? `(fallback: ${modelName})` : '');
      return res.json({ transcript });

    } catch (err) {
      if (err.message && RETRYABLE.test(err.message)) {
        console.warn(`[Transcribe] ${modelName} unavailable (${err.message.slice(0, 80)}) — trying next model...`);
        lastErr = err;
        continue;
      }
      console.error('[Transcribe] Gemini error:', err.message);
      return res.status(500).json({ transcript: '', error: err.message });
    }
  }

  console.error('[Transcribe] All models failed:', lastErr?.message);
  return res.status(503).json({ transcript: '', error: 'All transcription models are unavailable right now' });
});

module.exports = router;
