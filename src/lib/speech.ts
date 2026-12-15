interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechCtor() !== null;
}

export function startPeruvianSpeechDictation(callbacks: {
  onFinalText: (text: string) => void;
  onInterimText: (text: string) => void;
  onError: (msg: string) => void;
  onEnd: () => void;
}): (() => void) | null {
  const Ctor = getSpeechCtor();
  if (!Ctor) {
    callbacks.onError('Tu navegador no soporta dictado por voz nativo. Usa Chrome o Edge.');
    return null;
  }

  const recognition = new Ctor();
  recognition.lang = 'es-PE';
  recognition.continuous = true;
  recognition.interimResults = true;

  let stopped = false;

  recognition.onresult = (event) => {
    let interim = '';
    let finals = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      const transcript = result[0]?.transcript ?? '';
      if (result.isFinal) {
        finals += `${transcript} `;
      } else {
        interim += transcript;
      }
    }
    if (finals.trim()) {
      callbacks.onFinalText(finals.trim());
    }
    callbacks.onInterimText(interim.trim());
  };

  recognition.onerror = (event) => {
    if (event.error === 'aborted' || stopped) return;
    if (event.error === 'not-allowed') {
      callbacks.onError('Permiso de micrófono denegado. Habilita el micrófono en tu navegador.');
    } else {
      callbacks.onError(`Error de micrófono: ${event.error}`);
    }
  };

  recognition.onend = () => {
    callbacks.onEnd();
  };

  try {
    recognition.start();
  } catch {
    callbacks.onError('No se pudo iniciar el reconocimiento de voz.');
    return null;
  }

  return () => {
    stopped = true;
    try {
      recognition.stop();
    } catch {
      // Ignore already-stopped state
    }
  };
}

let activeNarrationToken = 0;

function splitNarrationSentences(text: string): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const rawParts = cleaned.split(/(?<=[.!?])\s+/);
  const chunks: string[] = [];
  let buffer = '';
  for (const part of rawParts) {
    if (!buffer) {
      buffer = part;
    } else if (buffer.length + part.length + 1 <= 200) {
      buffer = `${buffer} ${part}`;
    } else {
      chunks.push(buffer);
      buffer = part;
    }
  }
  if (buffer) chunks.push(buffer);
  return chunks;
}

export function speakCourtroomNarration(
  text: string,
  onEnd?: () => void,
  onError?: () => void
): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }
  const chunks = splitNarrationSentences(text);
  if (chunks.length === 0) return false;

  try {
    activeNarrationToken += 1;
    const token = activeNarrationToken;
    const startedAt = Date.now();
    window.speechSynthesis.cancel();

    const voices = window.speechSynthesis.getVoices();
    const spanishVoice =
      voices.find((v) => v.lang.toLowerCase().includes('es-pe')) ||
      voices.find((v) => v.lang.toLowerCase().startsWith('es'));

    const speakNext = (index: number) => {
      if (token !== activeNarrationToken) return;
      if (index >= chunks.length) {
        if (chunks.length >= 2 && Date.now() - startedAt < 800) {
          onError?.();
          return;
        }
        onEnd?.();
        return;
      }
      const utterance = new SpeechSynthesisUtterance(chunks[index]);
      if (spanishVoice) {
        utterance.voice = spanishVoice;
      }
      utterance.lang = 'es-PE';
      utterance.rate = 0.98;
      utterance.pitch = 0.96;
      utterance.onend = () => {
        if (token === activeNarrationToken) {
          speakNext(index + 1);
        }
      };
      utterance.onerror = (event) => {
        if (token !== activeNarrationToken) return;
        const errCode = (event as { error?: string }).error;
        if (errCode === 'interrupted' || errCode === 'canceled') return;
        activeNarrationToken += 1;
        onError?.();
      };
      window.speechSynthesis.speak(utterance);
    };

    speakNext(0);
    return true;
  } catch {
    return false;
  }
}

export function stopCourtroomNarration(): void {
  activeNarrationToken += 1;
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore speech synthesis errors
    }
  }
}
