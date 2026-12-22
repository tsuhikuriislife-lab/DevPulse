import {
  LLM_PROVIDER_CATALOG,
  getLlmProviderOption,
  type LlmProviderName,
} from '@devpulse/shared';
import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Avatar } from '../../src/components/Avatar';
import { Badge } from '../../src/components/Badge';
import { Button } from '../../src/components/Button';
import { Card } from '../../src/components/Card';
import { SwitchControl } from '../../src/components/SwitchControl';
import { useDevPulseStore } from '../../src/state/devpulse-store';
import { colors, radii, spacing, typography } from '../../src/theme/tokens';

export default function SettingsScreen() {
  const router = useRouter();
  const {
    mode,
    userProfile,
    repos,
    preferences,
    togglePushNotifications,
    toggleOnDeviceVoice,
    updateLlmProvider,
    updateLlmKey,
  } = useDevPulseStore();

  const [draftKey, setDraftKey] = useState('');
  const [savingProvider, setSavingProvider] = useState(false);
  const [savingKey, setSavingKey] = useState(false);

  const activeProvider = getLlmProviderOption(preferences.llmProvider);

  const handleSelectProvider = async (providerId: LlmProviderName) => {
    if (providerId === preferences.llmProvider || savingProvider) {
      return;
    }
    setSavingProvider(true);
    try {
      await updateLlmProvider(providerId);
      setDraftKey('');
    } catch (error) {
      Alert.alert(
        'Error al cambiar proveedor',
        error instanceof Error ? error.message : 'No se pudo actualizar el proveedor de IA.',
      );
    } finally {
      setSavingProvider(false);
    }
  };

  const handleSaveKey = async () => {
    if (draftKey.trim().length < 8) {
      Alert.alert('Clave inválida', 'Ingresa una clave API válida de al menos 8 caracteres.');
      return;
    }
    setSavingKey(true);
    try {
      await updateLlmKey(draftKey, preferences.llmProvider);
      setDraftKey('');
      Alert.alert(
        'Clave guardada',
        mode === 'api'
          ? `Tu clave de ${activeProvider.label} se cifró con AES-256-GCM en el servidor.`
          : `Inicia sesión con GitHub para guardar tu clave de ${activeProvider.label}.`,
      );
    } catch (error) {
      Alert.alert(
        'Error al guardar clave',
        error instanceof Error ? error.message : 'No se pudo actualizar la clave BYOK.',
      );
    } finally {
      setSavingKey(false);
    }
  };

  const handleTogglePush = async (next: boolean) => {
    try {
      await togglePushNotifications(next);
    } catch (error) {
      Alert.alert(
        'Error en notificaciones',
        error instanceof Error ? error.message : 'No se pudo actualizar Expo Push.',
      );
    }
  };

  const displayHandle = `@${userProfile?.githubLogin ?? 'mateo'}`;
  const initials = (userProfile?.githubLogin ?? 'M').slice(0, 1).toUpperCase();

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      {/* Cabecera */}
      <View style={styles.header}>
        <View style={styles.brandRow}>
          <View style={styles.logoMark}>
            <MaterialIcons name="bolt" size={18} color={colors.onPrimary} />
          </View>
          <Text style={styles.headerTitle}>Repos y Ajustes</Text>
        </View>
        <Avatar initials={initials} size={32} tone="primary" />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {/* Cuenta GitHub conectada */}
        <Card style={styles.accountCard}>
          <View style={styles.accountLeft}>
            <Avatar initials={initials} size={44} tone="primary" />
            <View style={styles.accountText}>
              <Text style={styles.accountHandle}>{displayHandle}</Text>
              <Text style={styles.accountSub}>
                {mode === 'api'
                  ? 'GitHub conectado · API en vivo'
                  : 'Sin sesión iniciada · Conecta tu cuenta de GitHub'}
              </Text>
            </View>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/connect')}
            style={styles.changeBtn}
          >
            <Text style={styles.changeBtnText}>{mode === 'api' ? 'Cambiar' : 'Conectar'}</Text>
          </Pressable>
        </Card>

        {/* Repositorios conectados */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Repositorios conectados</Text>
          <Card padded={false}>
            {repos.map((repo, index) => (
              <View
                key={repo.id}
                style={[styles.listRow, index > 0 ? styles.rowDivider : null]}
              >
                <Text style={styles.repoSlug} numberOfLines={1}>
                  {repo.fullName}
                </Text>
                <Badge
                  label={repo.workflowConfigured ? 'Configurado' : 'Pendiente configurar'}
                  variant={repo.workflowConfigured ? 'success' : 'warning'}
                />
              </View>
            ))}
          </Card>
        </View>

        {/* Proveedor de IA (BYOK) */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Proveedor de IA</Text>
          <Card style={styles.aiCard}>
            <View style={styles.aiTopRow}>
              <View style={styles.aiTitleGroup}>
                <Text style={styles.aiTitle}>{activeProvider.label}</Text>
                <Text style={styles.aiSub}>{activeProvider.subtitle}</Text>
              </View>
              <Badge
                label={preferences.llmKeyConfigured ? 'Activa' : 'Sin clave'}
                variant={preferences.llmKeyConfigured ? 'success' : 'warning'}
              />
            </View>

            {/* 1. Selector de proveedor */}
            <View style={styles.aiFieldBlock}>
              <Text style={styles.aiFieldLabel}>Proveedor</Text>
              <View style={styles.chipWrap}>
                {LLM_PROVIDER_CATALOG.map((provider) => {
                  const selected = provider.id === preferences.llmProvider;
                  return (
                    <Pressable
                      key={provider.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      disabled={savingProvider}
                      onPress={() => void handleSelectProvider(provider.id)}
                      style={[
                        styles.providerChip,
                        selected ? styles.providerChipActive : null,
                      ]}
                    >
                      <Text
                        style={[
                          styles.providerChipText,
                          selected ? styles.providerChipTextActive : null,
                        ]}
                      >
                        {provider.shortLabel}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* 2. Clave API */}
            <View style={[styles.aiFieldBlock, styles.aiSectionDivider]}>
              <View style={styles.aiKeyHeader}>
                <Text style={styles.aiFieldLabel}>Clave API ({activeProvider.shortLabel})</Text>
                <Text style={styles.maskedKey}>{preferences.geminiKeyMasked}</Text>
              </View>
              <TextInput
                value={draftKey}
                onChangeText={setDraftKey}
                placeholder={activeProvider.keyPlaceholder}
                placeholderTextColor={colors.outline}
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry
                style={styles.apiKeyInput}
              />
              <Button
                label={savingKey ? 'Guardando clave...' : 'Guardar clave API'}
                icon="key"
                variant="primary"
                compact
                disabled={savingKey || draftKey.trim().length < 8}
                onPress={() => void handleSaveKey()}
              />
              <Text style={styles.aiHelperText}>
                En modo API real la clave se cifra con AES-256-GCM en el servidor y nunca se guarda en texto plano en el teléfono.
              </Text>
            </View>

            {/* Nota de selección por sesión */}
            <View style={[styles.aiFieldBlock, styles.aiSectionDivider]}>
              <Text style={styles.aiHelperText}>
                El modelo y el esfuerzo de razonamiento se eligen en cada sesión: al crear una nueva sesión o desde el chip superior del chat durante la conversación.
              </Text>
            </View>
          </Card>
        </View>

        {/* Preferencias */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Preferencias</Text>
          <Card padded={false}>
            <View style={styles.listRow}>
              <Text style={styles.prefLabel}>Notificaciones push</Text>
              <SwitchControl
                value={preferences.pushNotifications}
                onValueChange={(next) => void handleTogglePush(next)}
                accessibilityLabel="Notificaciones push"
              />
            </View>
            <View style={[styles.listRow, styles.rowDivider]}>
              <View style={styles.prefStack}>
                <Text style={styles.prefLabel}>Conservar ramas tras Merge</Text>
                <Text style={styles.prefHelper}>Siempre activo</Text>
              </View>
              <SwitchControl
                value={preferences.preserveBranchesAfterMerge}
                disabled
                accessibilityLabel="Conservar ramas tras Merge"
              />
            </View>
            <View style={[styles.listRow, styles.rowDivider]}>
              <Text style={styles.prefLabel}>Transcripción de voz en el dispositivo</Text>
              <SwitchControl
                value={preferences.onDeviceVoice}
                onValueChange={toggleOnDeviceVoice}
                accessibilityLabel="Transcripción de voz en el dispositivo"
              />
            </View>
          </Card>
        </View>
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
    justifyContent: 'space-between',
    paddingHorizontal: spacing.pageX,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.outlineVariant,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  logoMark: {
    width: 32,
    height: 32,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    ...typography.headlineLgMobile,
    color: colors.onSurface,
  },
  content: {
    padding: spacing.pageX,
    gap: spacing.lg,
    paddingBottom: spacing['2xl'],
  },
  accountCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  accountLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    flex: 1,
  },
  accountText: {
    flex: 1,
  },
  accountHandle: {
    ...typography.titleMd,
    color: colors.onSurface,
  },
  accountSub: {
    ...typography.bodySm,
    color: colors.onSurfaceMuted,
  },
  changeBtn: {
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs + 2,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceContainer,
  },
  changeBtnText: {
    ...typography.labelSm,
    color: colors.onSurface,
  },
  section: {
    gap: spacing.sm,
  },
  sectionLabel: {
    ...typography.labelMd,
    color: colors.onSurfaceMuted,
  },
  listRow: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: colors.outlineVariant,
  },
  repoSlug: {
    ...typography.monoSm,
    color: colors.onSurface,
    flex: 1,
  },
  aiCard: {
    gap: spacing.md,
  },
  aiTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  aiTitleGroup: {
    gap: spacing.xs,
  },
  aiTitle: {
    ...typography.titleMd,
    color: colors.onSurface,
  },
  aiSub: {
    ...typography.bodySm,
    color: colors.onSurfaceMuted,
  },
  aiFieldBlock: {
    gap: spacing.sm,
  },
  aiSectionDivider: {
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.outlineVariant,
  },
  aiFieldLabel: {
    ...typography.labelMd,
    color: colors.onSurface,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs + 2,
  },
  providerChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 4,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    backgroundColor: colors.surface,
  },
  providerChipActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  providerChipText: {
    ...typography.labelSm,
    color: colors.onSurface,
  },
  providerChipTextActive: {
    color: colors.onPrimary,
  },
  aiKeyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  maskedKey: {
    ...typography.monoSm,
    color: colors.onSurfaceMuted,
  },
  apiKeyInput: {
    ...typography.monoMd,
    color: colors.onSurface,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
  aiHelperText: {
    ...typography.bodySm,
    color: colors.onSurfaceMuted,
  },
  modelList: {
    gap: spacing.xs + 2,
  },
  modelOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    backgroundColor: colors.surface,
  },
  modelOptionActive: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceContainerLow,
  },
  modelInfo: {
    flex: 1,
    gap: 2,
  },
  modelLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  modelLabel: {
    ...typography.bodyMd,
    color: colors.onSurface,
  },
  modelLabelActive: {
    ...typography.titleMd,
    color: colors.primary,
  },
  modelId: {
    ...typography.monoSm,
    color: colors.onSurfaceMuted,
  },
  effortRow: {
    flexDirection: 'row',
    gap: spacing.xs + 2,
  },
  effortOption: {
    flex: 1,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm + 2,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    backgroundColor: colors.surface,
    alignItems: 'center',
    gap: 2,
  },
  effortOptionActive: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceContainerLow,
  },
  effortLabel: {
    ...typography.labelMd,
    color: colors.onSurface,
  },
  effortLabelActive: {
    color: colors.primary,
  },
  effortDesc: {
    ...typography.bodySm,
    color: colors.onSurfaceMuted,
    textAlign: 'center',
    fontSize: 11,
    lineHeight: 14,
  },
  prefStack: {
    flex: 1,
    gap: 2,
  },
  prefLabel: {
    ...typography.bodyMd,
    color: colors.onSurface,
    flexShrink: 1,
  },
  prefHelper: {
    ...typography.bodySm,
    color: colors.onSurfaceMuted,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(26, 28, 28, 0.45)',
    justifyContent: 'center',
    padding: spacing.pageX,
  },
  modalCard: {
    gap: spacing.md,
  },
  modalTitle: {
    ...typography.titleMd,
    color: colors.onSurface,
  },
  modalBody: {
    ...typography.bodySm,
    color: colors.onSurfaceMuted,
  },
  modalInput: {
    ...typography.monoMd,
    color: colors.onSurface,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
  modalActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  flexOne: {
    flex: 1,
  },
});
