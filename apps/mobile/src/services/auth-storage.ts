import * as SecureStore from 'expo-secure-store';

const JWT_STORAGE_KEY = 'devpulse_session_jwt';
const API_URL_STORAGE_KEY = 'devpulse_api_url';
const LLM_MODEL_STORAGE_KEY = 'devpulse_llm_model';
const LLM_EFFORTS_STORAGE_KEY = 'devpulse_llm_efforts';

export async function loadStoredJwt(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(JWT_STORAGE_KEY);
  } catch {
    return null;
  }
}

export async function saveStoredJwt(token: string): Promise<void> {
  await SecureStore.setItemAsync(JWT_STORAGE_KEY, token);
}

export async function clearStoredJwt(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(JWT_STORAGE_KEY);
  } catch {
    // Ignorar si ya no existe
  }
}

export async function loadStoredApiUrl(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(API_URL_STORAGE_KEY);
  } catch {
    return null;
  }
}

export async function saveStoredApiUrl(url: string): Promise<void> {
  const normalized = url.trim().replace(/\/$/, '');
  if (normalized.length === 0) {
    await SecureStore.deleteItemAsync(API_URL_STORAGE_KEY);
    return;
  }
  await SecureStore.setItemAsync(API_URL_STORAGE_KEY, normalized);
}

export async function loadStoredLlmModel(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(LLM_MODEL_STORAGE_KEY);
  } catch {
    return null;
  }
}

export async function saveStoredLlmModel(model: string): Promise<void> {
  const normalized = model.trim();
  if (normalized.length === 0) {
    await SecureStore.deleteItemAsync(LLM_MODEL_STORAGE_KEY);
    return;
  }
  await SecureStore.setItemAsync(LLM_MODEL_STORAGE_KEY, normalized);
}

export async function loadStoredLlmEfforts(): Promise<Record<string, string>> {
  try {
    const raw = await SecureStore.getItemAsync(LLM_EFFORTS_STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, string>;
    }
    return {};
  } catch {
    return {};
  }
}

export async function saveStoredLlmEfforts(efforts: Readonly<Record<string, string>>): Promise<void> {
  await SecureStore.setItemAsync(LLM_EFFORTS_STORAGE_KEY, JSON.stringify(efforts));
}
