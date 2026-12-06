import { useState, useEffect, useCallback, useRef } from 'react';
import { useVoice } from './useVoice';
import { useVADTranscribe } from './useVADTranscribe';
import { useSocket } from './useSocket';
import { getSessionId } from '../utils/sessionId';
import { hasWakeWord, stripAllWakeWords, isBareWakeWord } from '../utils/wakeWords';

const MAX_COMMAND_HISTORY = 50;

// Wake words for the server-transcription fallback (Electron / browsers without
// a Google speech key) live in utils/wakeWords.js. A command must contain one
// so we don't forward ambient speech to the AI.

// 'jarvis' is the persisted identifier for the default expert and for assistant
// messages in stored chat history. It is never shown to the user (the visible
// name comes from the label tables), so it stays to keep old history loading.
export const useCypher = () => {
  const [messages, setMessages] = useState([]);
  const [thinking, setThinking] = useState(false);
  const [searching, setSearching] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [expertId, setExpertIdState] = useState('jarvis');
  const [commandHistory, setCommandHistory] = useState([]);
  const [deleteConfirmData, setDeleteConfirmData] = useState(null);
  const [actionConfirmData, setActionConfirmData] = useState(null);
  const [sessionId] = useState(() => getSessionId());

  const voice = useVoice();
  const socket = useSocket();
  const commandHistoryIndexRef = useRef(-1);
  // Ref so the wake-word callback always calls the latest sendCommand
  // without needing to restart the speech recognizer on every re-render.
  const sendCommandRef = useRef(null);
  // Stable ref to voice.speak — avoids recreating handleVadTranscript on every render
  const voiceSpeakRef = useRef(null);
  voiceSpeakRef.current = voice.speak;

  // ── VAD "active listen" window ────────────────────────────────────────────
  // When the VAD hears "Hello CYPHER" with NO inline command, it sets this
  // flag for 10 seconds. Any speech during that window is treated as the
  // follow-on command — no wake word required.
  const vadListenUntilRef = useRef(0);

  // Opened after "Yes, Sir?", after every reply (so follow-ups need no wake
  // word) and for longer while a yes/no confirmation is waiting. Judged by
  // when the user STARTED speaking, because transcription can take seconds.
  const activateVadListen = useCallback((ms = 12000) => {
    vadListenUntilRef.current = Date.now() + ms;
  }, []);

  // ── One listener at a time ─────────────────────────────────────────────────
  // When the background agent (Electron) is running, it answers "Hey Cypher"
  // whenever this tab is NOT in front; this tab only listens while it is
  // visible and focused. Otherwise both would answer the same command.
  const [overlayPresent, setOverlayPresent] = useState(false);
  const [hudFocused, setHudFocused] = useState(
    () => typeof document !== 'undefined' && !document.hidden && document.hasFocus()
  );
  useEffect(() => {
    const update = () => setHudFocused(!document.hidden && document.hasFocus());
    window.addEventListener('focus', update);
    window.addEventListener('blur', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.removeEventListener('focus', update);
      window.removeEventListener('blur', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);

  // ── Server-transcription voice fallback ───────────────────────────────────
  // Runs at all times in parallel — primary listener in Electron, reliable
  // backup in the browser (Web Speech API can silently drop out).
  const handleVadTranscript = useCallback((text, meta = {}) => {
    const lower = text.toLowerCase().trim();

    if (!hasWakeWord(lower)) {
      // No wake word — but accept if the user started speaking inside the window
      if ((meta.startedAt || Date.now()) < vadListenUntilRef.current) {
        vadListenUntilRef.current = 0;
        console.log('[VAD] 🎤 Active listen → command:', text);
        sendCommandRef.current?.(text.trim());
      } else {
        console.log('[VAD] No wake word in:', lower);
      }
      return;
    }

    // Strip wake word to extract any inline command
    const cmd = stripAllWakeWords(text);
    console.log('[VAD] ✅ Wake word detected! Command:', cmd || '(activation only)');

    if (cmd.length > 0) {
      // Inline command — fire immediately
      sendCommandRef.current?.(cmd);
    } else {
      // Bare wake word — open a listen window for the next utterance
      activateVadListen();
      voiceSpeakRef.current?.('Yes, Sir?');
    }
  }, [activateVadListen]);

  // Run VAD whenever voice is on — unless the background agent is running and
  // this tab is not in front (then the agent answers instead).
  const vadEnabled = voice.voiceEnabled && !(overlayPresent && !hudFocused);

  useVADTranscribe(
    handleVadTranscript,
    vadEnabled,
    () => voice.speaking
  );

  // Register socket event listeners
  useEffect(() => {
    socket.on('cypher:thinking', () => {
      setThinking(true);
      setSearching(false);
      setExecuting(false);
    });

    socket.on('cypher:searching', () => {
      setSearching(true);
    });

    socket.on('cypher:executing', () => {
      setExecuting(true);
    });

    socket.on('cypher:response', (data) => {
      setThinking(false);
      setSearching(false);
      setExecuting(false);

      const cypherMessage = {
        id: Date.now() + Math.random(),
        role: 'jarvis',
        content: data.display || data.speak,
        speak: data.speak,
        expertId: data.expertId || expertId,
        commandType: data.commandType,
        webSearchUsed: data.webSearchUsed,
        action: data.action,
        success: data.success,
        timestamp: data.timestamp || new Date().toISOString(),
      };

      setMessages(prev => [...prev, cypherMessage]);

      // Speak the response
      if (data.speak) {
        voiceSpeakRef.current?.(data.speak);
      }
      // A follow-up can be said without the wake word for a few seconds.
      activateVadListen();
    });

    socket.on('overlay:present', (data) => setOverlayPresent(!!data?.present));

    socket.on('cypher:error', (data) => {
      setThinking(false);
      setSearching(false);
      setExecuting(false);

      setMessages(prev => [...prev, {
        id: Date.now(),
        role: 'jarvis',
        content: `**Error**: ${data.message}`,
        speak: data.message,
        expertId,
        commandType: 'chat',
        timestamp: new Date().toISOString(),
        isError: true,
      }]);
    });

    socket.on('cypher:history', (data) => {
      if (data.messages && data.messages.length > 0) {
        const formatted = data.messages.map(msg => ({
          id: msg._id || Date.now() + Math.random(),
          role: msg.role,
          content: msg.message,
          expertId: msg.expertId,
          commandType: msg.commandType,
          webSearchUsed: msg.webSearchUsed,
          timestamp: msg.timestamp,
        }));
        setMessages(formatted);
      }
    });

    // Delete confirmation gate
    socket.on('cypher:confirm_delete', (data) => {
      setThinking(false);
      setSearching(false);
      setExecuting(false);
      setDeleteConfirmData(data);
      // Speak the confirmation request; "yes"/"no" can then be said without the wake word.
      if (data.speak) voiceSpeakRef.current?.(data.speak);
      activateVadListen(25000);
    });

    // Power action confirmation gate (shutdown/restart/logoff)
    socket.on('cypher:confirm_action', (data) => {
      setThinking(false);
      setSearching(false);
      setExecuting(false);
      setActionConfirmData(data);
      if (data.speak) voiceSpeakRef.current?.(data.speak);
      activateVadListen(25000);
    });

    // The server finished or dropped a pending confirmation — close any popup.
    socket.on('cypher:cancel_action', () => {
      setActionConfirmData(null);
      setDeleteConfirmData(null);
    });

    return () => {
      socket.off('cypher:thinking');
      socket.off('cypher:searching');
      socket.off('cypher:executing');
      socket.off('cypher:response');
      socket.off('cypher:error');
      socket.off('cypher:history');
      socket.off('cypher:confirm_delete');
      socket.off('cypher:confirm_action');
      socket.off('cypher:cancel_action');
      socket.off('overlay:present');
    };
  // NOTE: 'voice' object intentionally excluded — it's a new object every render.
  // voice.speak is accessed via voiceSpeakRef.current to avoid restarting listeners.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, expertId]);

  // Load history on connect
  useEffect(() => {
    if (socket.connected) {
      socket.requestHistory({ sessionId, limit: 50 });
    }
  }, [socket.connected, sessionId]);

  // Start wake word mode — use a stable ref-based callback so the
  // speech recognizer doesn't need to restart every time sendCommand changes.
  // We start it even if voiceBackendFailed so the browser periodically retries,
  // and the VAD fallback runs in parallel via useVADTranscribe.
  useEffect(() => {
    if (voice.voiceSupported && voice.voiceEnabled) {
      voice.startWakeWordMode((cmd) => {
        // Always calls the latest sendCommand via ref
        sendCommandRef.current?.(cmd);
      });
    } else if (!voice.voiceSupported && voice.voiceEnabled) {
      // Web Speech API not supported — rely entirely on VAD fallback.
      // Log once so the user knows.
      console.warn('[Cypher] Web Speech API unavailable. Using Gemini VAD transcription fallback.');
    }
    // Re-run only when voice support or enabled status changes.
    // sendCommand changes are handled via sendCommandRef — no need to restart
    // the speech recognizer every time (that's what causes wake word dropouts).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice.voiceSupported, voice.voiceEnabled]);

  /**
   * Send a command to CYPHER
   */
  const sendCommand = useCallback((message) => {
    if (!message?.trim()) return;
    const trimmed = message.trim();
    const lower = trimmed.toLowerCase();

    // ── Filter out bare wake-word-only utterances ──────────────────────────────
    // If the user says just "Hello Cypher" / "Hey Cypher" with no command after,
    // the wake word detector already handled it — don't forward to the AI.
    if (isBareWakeWord(lower)) return;

    // "mute cypher" / "unmute cypher" — also accept the common mishearing "cipher".
    const NAME = '(?:cypher|cipher)';
    const MUTE_RE   = new RegExp(`^(?:mute ${NAME}(?: voice)?|${NAME} mute)$`);
    const UNMUTE_RE = new RegExp(`^(?:unmute ${NAME}(?: voice)?|${NAME} unmute)$`);

    if (MUTE_RE.test(lower)) {
      voice.setVoiceEnabled(false);
      setMessages(prev => [...prev, {
        id: Date.now() + Math.random(),
        role: 'user',
        content: trimmed,
        expertId,
        commandType: 'system',
        timestamp: new Date().toISOString(),
      }, {
        id: Date.now() + Math.random(),
        role: 'jarvis',
        content: '🔇 CYPHER voice muted',
        speak: '',
        expertId,
        commandType: 'system',
        timestamp: new Date().toISOString(),
      }]);
      return;
    }

    if (UNMUTE_RE.test(lower)) {
      voice.setVoiceEnabled(true);
      setMessages(prev => [...prev, {
        id: Date.now() + Math.random(),
        role: 'user',
        content: trimmed,
        expertId,
        commandType: 'system',
        timestamp: new Date().toISOString(),
      }, {
        id: Date.now() + Math.random(),
        role: 'jarvis',
        content: '🔊 CYPHER voice unmuted',
        speak: 'Unmuted',
        expertId,
        commandType: 'system',
        timestamp: new Date().toISOString(),
      }]);
      voice.speak('Unmuted');
      return;
    }

    // Add user message to UI
    const userMessage = {
      id: Date.now() + Math.random(),
      role: 'user',
      content: trimmed,
      expertId,
      commandType: 'chat',
      timestamp: new Date().toISOString(),
    };

    setMessages(prev => [...prev, userMessage]);

    // Add to command history
    setCommandHistory(prev => {
      const updated = [trimmed, ...prev.filter(c => c !== trimmed)];
      return updated.slice(0, MAX_COMMAND_HISTORY);
    });
    commandHistoryIndexRef.current = -1;

    // Try socket first, fall back to REST
    if (socket.connected) {
      socket.sendCommand({ message: trimmed, sessionId, expertId });
    } else {
      // REST fallback
      setThinking(true);
      fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: trimmed, sessionId, expertId }),
      })
        .then(r => r.json())
        .then(data => {
          setThinking(false);
          setMessages(prev => [...prev, {
            id: Date.now(),
            role: 'jarvis',
            content: data.display || data.speak,
            speak: data.speak,
            expertId,
            commandType: data.commandType,
            timestamp: new Date().toISOString(),
          }]);
          if (data.speak) voice.speak(data.speak);
        })
        .catch(err => {
          setThinking(false);
          console.error('[Cypher] REST fallback failed:', err);
          setMessages(prev => [...prev, {
            id: Date.now(),
            role: 'jarvis',
            content: '**Connection error.** Could not reach the server, sir. Please check that the server is running.',
            speak: 'Connection error. Server unreachable, sir.',
            expertId,
            commandType: 'chat',
            timestamp: new Date().toISOString(),
            isError: true,
          }]);
        });
    }
  }, [socket, sessionId, expertId, voice]);

  // Keep the ref always pointing to the latest sendCommand
  sendCommandRef.current = sendCommand;

  /**
   * Switch expert persona
   */
  const setExpertId = useCallback((newExpertId) => {
    setExpertIdState(newExpertId);
    socket.switchExpert({ sessionId, expertId: newExpertId });
    setMessages([]); // Clear chat on expert switch
  }, [socket, sessionId]);

  /**
   * Navigate command history
   */
  const getPreviousCommand = useCallback(() => {
    const nextIndex = commandHistoryIndexRef.current + 1;
    if (nextIndex < commandHistory.length) {
      commandHistoryIndexRef.current = nextIndex;
      return commandHistory[nextIndex];
    }
    return null;
  }, [commandHistory]);

  const getNextCommand = useCallback(() => {
    const prevIndex = commandHistoryIndexRef.current - 1;
    if (prevIndex >= 0) {
      commandHistoryIndexRef.current = prevIndex;
      return commandHistory[prevIndex];
    }
    commandHistoryIndexRef.current = -1;
    return '';
  }, [commandHistory]);

  /**
   * Clear all messages
   */
  const clearMessages = useCallback(() => {
    setMessages([]);
  }, []);

  /** Confirm a pending delete */
  const confirmDelete = useCallback(() => {
    if (!deleteConfirmData) return;
    socket.emit('user:confirm_delete', {
      target: deleteConfirmData.target,
      sessionId,
      rawCommand: `delete ${deleteConfirmData.target}`,
    });
    setDeleteConfirmData(null);
  }, [deleteConfirmData, socket, sessionId]);

  /** Cancel a pending delete (also clears it on the server, so a later "yes" can't confirm it) */
  const cancelDelete = useCallback(() => {
    setDeleteConfirmData(null);
    socket.emit('user:cancel_action', { sessionId });
    voice.speak('Delete cancelled, sir.');
  }, [voice, socket, sessionId]);

  /** Confirm a pending power action (shutdown/restart/logoff) */
  const confirmAction = useCallback(() => {
    if (!actionConfirmData) return;
    socket.emit('user:confirm_action', { sessionId, expertId });
    setActionConfirmData(null);
  }, [actionConfirmData, socket, sessionId, expertId]);

  /** Cancel a pending power action */
  const cancelAction = useCallback(() => {
    setActionConfirmData(null);
    socket.emit('user:cancel_action', { sessionId });
    voice.speak('Cancelled, sir.');
  }, [socket, sessionId, voice]);

  return {
    messages,
    thinking,
    searching,
    executing,
    expertId,
    sessionId,
    commandHistory,
    deleteConfirmData,
    actionConfirmData,
    connected: socket.connected,
    socket: socket, // raw socket for page scan etc.
    // Voice
    transcript: voice.transcript,
    listening: voice.listening,
    speaking: voice.speaking,
    wakeWordDetected: voice.wakeWordDetected,
    wakeWordHasCommand: voice.wakeWordHasCommand,
    voiceEnabled: voice.voiceEnabled,
    voiceSupported: voice.voiceSupported,
    setVoiceEnabled: voice.setVoiceEnabled,
    startListening: voice.startListening,
    stopListening: voice.stopListening,
    stopSpeaking: voice.stopSpeaking,
    speak: voice.speak,
    // Actions
    sendCommand,
    setExpertId,
    getPreviousCommand,
    getNextCommand,
    clearMessages,
    confirmDelete,
    cancelDelete,
    confirmAction,
    cancelAction,
  };
};
