import { MaterialIcons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Badge } from '../src/components/Badge';
import { Button, IconButton } from '../src/components/Button';
import { Card } from '../src/components/Card';
import { getGithubOAuthClientId } from '../src/services/config';
import { getGithubOAuthRedirectUri } from '../src/services/github-oauth';
import { useDevPulseStore } from '../src/state/devpulse-store';
import { colors, radii, spacing, typography } from '../src/theme/tokens';

export default function ConnectBackendScreen() {
  const router = useRouter();
  const {
    mode,
    apiBaseUrl,
    userProfile,
    isBusy,
    updateApiBaseUrl,
    checkApiHealth,
    signInWithGithub,
    signOutToDemo,
  } = useDevPulseStore();

  const [urlInput, setUrlInput] = useState(apiBaseUrl);
  const [healthStatus, setHealthStatus] = useState<string | null>(null);
  const [healthOk, setHealthOk] = useState<boolean | null>(null);
  const [testingHealth, setTestingHealth] = useState(false);

  const oauthConfigured = getGithubOAuthClientId().length > 0;
  const redirectUri = useMemo(
    () => getGithubOAuthRedirectUri(urlInput.trim().replace(/\/$/, '') || apiBaseUrl),
    [apiBaseUrl, urlInput],
  );

  const handleCopyRedirectUri = async () => {
    await Clipboard.setStringAsync(redirectUri);
    Alert.alert(
      'Redirect URI copiado',
      'Pégalo exactamente igual en GitHub → Developer settings → OAuth Apps → DevPulse → Authorization callback URL.',
    );
  };

  const handleTestHealth = async () => {
    setTestingHealth(true);
    setHealthStatus(null);
    try {
      await updateApiBaseUrl(urlInput);
      const res = await checkApiHealth(urlInput);
      setHealthOk(true);
      setHealthStatus(
        `Conectado a ${res.service} (${res.defaultLlmModel} · ramas protegidas).`,
      );
    } catch (error) {
      setHealthOk(false);
      setHealthStatus(
        error instanceof Error ? error.message : 'No se pudo alcanzar /health.',
      );
    } finally {
      setTestingHealth(false);
    }
  };

  const handleGithubLogin = async () => {
    try {
      const normalizedUrl = urlInput.trim().replace(/\/$/, '');
      await updateApiBaseUrl(normalizedUrl);
      const user = await signInWithGithub(normalizedUrl);
      Alert.alert(
        'Conectado a GitHub',
        `Sesión iniciada como @${user.githubLogin}. Tus repositorios reales ya están sincronizados.`,
      );
      router.replace('/');
    } catch (error) {
      Alert.alert(
        'No se pudo iniciar sesión',
        error instanceof Error ? error.message : 'Error al conectar con GitHub OAuth.',
      );
    }
  };

  const handleSignOut = async () => {
    await signOutToDemo();
    Alert.alert('Sesión cerrada', 'Se borró tu sesión local. Vuelve a conectar con GitHub cuando quieras.');
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <View style={styles.header}>
        {mode === 'api' ? (
          <IconButton
            icon="arrow-back"
            accessibilityLabel="Volver"
            onPress={() => router.back()}
          />
        ) : null}
        <Text style={styles.headerTitle}>
          {mode === 'api' ? 'Conexión con Backend y GitHub' : 'Iniciar sesión en DevPulse'}
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Card style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.cardTitle}>Estado actual</Text>
            <Badge
              label={mode === 'api' ? 'Conectado' : 'Sin sesión'}
              variant={mode === 'api' ? 'success' : 'warning'}
            />
          </View>
          <Text style={styles.bodyText}>
            {mode === 'api' && userProfile
              ? `Autenticado como @${userProfile.githubLogin}. El JWT se guarda en expo-secure-store; ningún token de GitHub ni clave LLM vive en el teléfono.`
              : 'Conecta tu cuenta de GitHub para acceder a tus repositorios, crear ramas, ejecutar agentes y abrir Pull Requests.'}
          </Text>
        </Card>

        <Card style={styles.card}>
          <Text style={styles.cardTitle}>1. URL del backend (`apps/api`)</Text>
          <Text style={styles.bodyText}>
            Usa tu IP LAN local (ej. `http://192.168.0.103:3000`) o tu URL HTTPS pública (Cloudflare Tunnel, Railway, Render o Fly.io).
          </Text>
          <TextInput
            value={urlInput}
            onChangeText={setUrlInput}
            placeholder="http://192.168.0.103:3000"
            placeholderTextColor={colors.outline}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            style={styles.urlInput}
          />
          <Button
            label={testingHealth ? 'Probando /health...' : 'Guardar URL y probar conexión'}
            icon="wifi-tethering"
            variant="secondary"
            compact
            disabled={testingHealth}
            onPress={() => void handleTestHealth()}
          />
          {healthStatus ? (
            <View
              style={[
                styles.statusBox,
                {
                  backgroundColor: healthOk ? colors.successContainer : colors.errorContainer,
                },
              ]}
            >
              <MaterialIcons
                name={healthOk ? 'check-circle' : 'error-outline'}
                size={16}
                color={healthOk ? colors.onSuccessContainer : colors.onErrorContainer}
              />
              <Text
                style={[
                  styles.statusText,
                  { color: healthOk ? colors.onSuccessContainer : colors.onErrorContainer },
                ]}
              >
                {healthStatus}
              </Text>
            </View>
          ) : null}
        </Card>

        <Card style={styles.card}>
          <Text style={styles.cardTitle}>2. Cuenta de GitHub (OAuth)</Text>
          <Text style={styles.bodyText}>
            {oauthConfigured
              ? 'EXPO_PUBLIC_GITHUB_CLIENT_ID detectado. Pulsa abajo para autorizar con GitHub y recibir tu JWT de sesión.'
              : 'Define EXPO_PUBLIC_GITHUB_CLIENT_ID en apps/mobile/.env (y GITHUB_OAUTH_CLIENT_ID / SECRET en la raíz) para activar el botón de inicio de sesión real.'}
          </Text>
          <View style={styles.redirectBox}>
            <Text style={styles.redirectLabel}>Authorization callback URL exacta:</Text>
            <Text style={styles.redirectValue} selectable>
              {redirectUri}
            </Text>
            <Button
              label="Copiar Redirect URI"
              icon="content-copy"
              variant="secondary"
              compact
              onPress={() => void handleCopyRedirectUri()}
            />
          </View>
          <Button
            label={isBusy ? 'Conectando...' : 'Conectar con GitHub (OAuth)'}
            icon="login"
            variant="primary"
            disabled={isBusy}
            onPress={() => void handleGithubLogin()}
          />
          {mode === 'api' ? (
            <Button
              label="Cerrar sesión"
              variant="destructive"
              compact
              onPress={() => void handleSignOut()}
            />
          ) : null}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.pageX,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.outlineVariant,
    backgroundColor: colors.surfaceContainerLowest,
  },
  headerTitle: {
    ...typography.headlineMd,
    color: colors.onSurface,
    flex: 1,
  },
  content: {
    padding: spacing.pageX,
    gap: spacing.md,
    paddingBottom: spacing['2xl'],
  },
  card: {
    gap: spacing.md,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  cardTitle: {
    ...typography.titleMd,
    color: colors.onSurface,
  },
  bodyText: {
    ...typography.bodySm,
    color: colors.onSurfaceMuted,
  },
  urlInput: {
    ...typography.monoMd,
    color: colors.onSurface,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
  statusBox: {
    borderRadius: radii.md,
    padding: spacing.sm + 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  statusText: {
    ...typography.bodySm,
    flex: 1,
  },
  redirectBox: {
    backgroundColor: colors.surfaceContainerLow,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    borderRadius: radii.md,
    padding: spacing.md,
    gap: spacing.xs,
  },
  redirectLabel: {
    ...typography.labelSm,
    color: colors.onSurfaceMuted,
  },
  redirectValue: {
    ...typography.monoSm,
    color: colors.onSurface,
  },
});
