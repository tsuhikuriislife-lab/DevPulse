import Constants from 'expo-constants';

function extractExpoHostIp(): string | null {
  const hostUri =
    Constants.expoConfig?.hostUri ??
    (Constants as unknown as { manifest2?: { extra?: { expoGo?: { debuggerHost?: string } } } })
      .manifest2?.extra?.expoGo?.debuggerHost;

  if (!hostUri) {
    return null;
  }

  const host = hostUri.split(':')[0]?.trim();
  return host && host.length > 0 ? host : null;
}

export function getDefaultApiBaseUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (fromEnv && fromEnv.length > 0) {
    return fromEnv.replace(/\/$/, '');
  }

  const lanHost = extractExpoHostIp();
  if (lanHost) {
    return `http://${lanHost}:3000`;
  }

  return 'http://localhost:3000';
}

export function getGithubOAuthClientId(): string {
  return process.env.EXPO_PUBLIC_GITHUB_CLIENT_ID?.trim() ?? '';
}
