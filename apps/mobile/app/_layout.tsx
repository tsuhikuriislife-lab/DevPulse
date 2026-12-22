import { Inter_400Regular, Inter_600SemiBold } from '@expo-google-fonts/inter';
import { JetBrainsMono_500Medium } from '@expo-google-fonts/jetbrains-mono';
import {
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
} from '@expo-google-fonts/plus-jakarta-sans';
import { MaterialIcons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';
import { Stack, usePathname, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { DevPulseStoreProvider, useDevPulseStore } from '../src/state/devpulse-store';
import { colors, radii, spacing, typography } from '../src/theme/tokens';

void SplashScreen.preventAutoHideAsync();

function AppNavigator() {
  const router = useRouter();
  const pathname = usePathname();
  const { mode, isBootstrapping, isRestoringSession } = useDevPulseStore();

  useEffect(() => {
    if (isBootstrapping) {
      return;
    }
    if (mode !== 'api' && pathname !== '/connect' && pathname !== '/auth/callback') {
      router.replace('/connect');
    }
  }, [isBootstrapping, mode, pathname, router]);

  if (isBootstrapping) {
    return (
      <View style={styles.authLoader}>
        <View style={styles.logoMark}>
          <MaterialIcons name="bolt" size={28} color={colors.onPrimary} />
        </View>
        <Text style={styles.loaderTitle}>
          {isRestoringSession ? 'Iniciando sesión...' : 'Cargando DevPulse...'}
        </Text>
        <Text style={styles.loaderSubtitle}>
          {isRestoringSession
            ? 'Cargando tu cuenta, repositorios y sesiones desde el servidor.'
            : 'Verificando si tienes una sesión guardada.'}
        </Text>
        <ActivityIndicator size="small" color={colors.primary} style={styles.spinner} />
      </View>
    );
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.surface },
        animation: 'slide_from_right',
      }}
    >
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="connect" />
      <Stack.Screen name="new-session" />
      <Stack.Screen name="session/[id]" />
      <Stack.Screen name="review/[id]" />
      <Stack.Screen name="pr/[id]" />
    </Stack>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    Inter_400Regular,
    Inter_600SemiBold,
    JetBrainsMono_500Medium,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      void SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) {
    return (
      <View style={styles.loader}>
        <ActivityIndicator size="small" color={colors.primary} />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <DevPulseStoreProvider>
        <StatusBar style="dark" />
        <AppNavigator />
      </DevPulseStoreProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loader: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  authLoader: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.xl,
    gap: spacing.sm,
  },
  logoMark: {
    width: 52,
    height: 52,
    borderRadius: radii.lg,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  loaderTitle: {
    ...typography.headlineMd,
    color: colors.onSurface,
    textAlign: 'center',
  },
  loaderSubtitle: {
    ...typography.bodySm,
    color: colors.onSurfaceMuted,
    textAlign: 'center',
    maxWidth: 290,
  },
  spinner: {
    marginTop: spacing.md,
  },
});
