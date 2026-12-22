import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { colors, spacing, typography } from '../../src/theme/tokens';

/**
 * Ruta receptora de deep-link cuando el sistema abre `auth/callback` en Expo Router.
 * `WebBrowser.openAuthSessionAsync` captura el `code` antes; esta vista evita pantallas vacías.
 */
export default function AuthCallbackScreen() {
  const router = useRouter();

  useEffect(() => {
    const timer = setTimeout(() => {
      router.replace('/connect');
    }, 250);
    return () => clearTimeout(timer);
  }, [router]);

  return (
    <View style={styles.container}>
      <ActivityIndicator size="small" color={colors.primary} />
      <Text style={styles.text}>Completando autenticación con GitHub…</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    gap: spacing.md,
    padding: spacing.lg,
  },
  text: {
    ...typography.bodyMd,
    color: colors.onSurfaceMuted,
  },
});
