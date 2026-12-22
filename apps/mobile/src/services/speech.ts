import { requireOptionalNativeModule } from 'expo-modules-core';
import { useCallback, useEffect, useRef, useState } from 'react';

interface SpeechRecognitionModuleLike {
  requestPermissionsAsync(): Promise<{ granted: boolean }>;
  start(options: {
    lang: string;
    interimResults: boolean;
    continuous?: boolean;
  }): void;
  stop(): void;
  addListener(
    eventName: 'result' | 'end' | 'error',
    listener: (event: Record<string, unknown>) => void,
  ): { remove(): void };
}

function tryLoadNativeSpeechModule(): SpeechRecognitionModuleLike | null {
  // Comprueba primero sin lanzar errores si el módulo nativo existe en este binario (Expo Go vs Dev Build).
  const optionalNative = requireOptionalNativeModule<SpeechRecognitionModuleLike>(
    'ExpoSpeechRecognition',
  );
  if (
    optionalNative &&
    typeof optionalNative.start === 'function' &&
    typeof optionalNative.requestPermissionsAsync === 'function'
  ) {
    return optionalNative;
  }
  return null;
}

export interface OnDeviceDictationState {
  readonly isNativeAvailable: boolean;
  readonly isListening: boolean;
  readonly lastError: string | null;
  startDictation(onTranscript: (text: string) => void, fallbackSample?: string): Promise<void>;
  stopDictation(): void;
}

/**
 * Dictado por voz 100% on-device (nunca sube audio al backend).
 * - En Expo Dev Build / app compilada: usa `expo-speech-recognition` en español (`es-ES`).
 * - En Expo Go (donde el módulo nativo no viene embebido): no crashea y avisa / permite simulación editable.
 */
export function useOnDeviceDictation(): OnDeviceDictationState {
  const nativeModRef = useRef<SpeechRecognitionModuleLike | null>(null);
  const [isNativeAvailable, setIsNativeAvailable] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const subscriptionsRef = useRef<Array<{ remove(): void }>>([]);

  useEffect(() => {
    const mod = tryLoadNativeSpeechModule();
    nativeModRef.current = mod;
    setIsNativeAvailable(mod !== null);

    return () => {
      for (const sub of subscriptionsRef.current) {
        sub.remove();
      }
      subscriptionsRef.current = [];
    };
  }, []);

  const stopDictation = useCallback(() => {
    try {
      nativeModRef.current?.stop();
    } catch {
      // Ignora si ya estaba detenido
    }
    setIsListening(false);
  }, []);

  const startDictation = useCallback(
    async (onTranscript: (text: string) => void, fallbackSample?: string) => {
      setLastError(null);
      const mod = nativeModRef.current;

      if (!mod) {
        // Fallback seguro en Expo Go sin romper la prueba interactiva
        setIsListening(true);
        if (fallbackSample) {
          onTranscript(fallbackSample);
        }
        setLastError(
          'Dictado nativo disponible en Expo Dev Build; en Expo Go puedes usar el micrófono del teclado o editar el texto.',
        );
        setTimeout(() => setIsListening(false), 700);
        return;
      }

      const permission = await mod.requestPermissionsAsync();
      if (!permission.granted) {
        setLastError('Permiso de micrófono o reconocimiento de voz denegado.');
        return;
      }

      for (const sub of subscriptionsRef.current) {
        sub.remove();
      }
      subscriptionsRef.current = [];

      const resultSub = mod.addListener('result', (event) => {
        const results = event.results as Array<{ transcript?: string }> | undefined;
        const transcript = results?.[0]?.transcript;
        if (typeof transcript === 'string' && transcript.length > 0) {
          onTranscript(transcript);
        }
      });
      const endSub = mod.addListener('end', () => {
        setIsListening(false);
      });
      const errSub = mod.addListener('error', (event) => {
        const msg = typeof event.message === 'string' ? event.message : 'Error de reconocimiento de voz.';
        setLastError(msg);
        setIsListening(false);
      });
      subscriptionsRef.current = [resultSub, endSub, errSub];

      setIsListening(true);
      mod.start({
        lang: 'es-ES',
        interimResults: true,
        continuous: false,
      });
    },
    [],
  );

  return {
    isNativeAvailable,
    isListening,
    lastError,
    startDictation,
    stopDictation,
  };
}
