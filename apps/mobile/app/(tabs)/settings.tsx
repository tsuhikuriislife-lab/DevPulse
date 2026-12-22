import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import {
  Alert,
  Modal,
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
    updateGeminiKey,
  } = useDevPulseStore();

  const [keyModalOpen, setKeyModalOpen] = useState(false);
  const [draftKey, setDraftKey] = useState('');

  const handleSaveKey = async () => {
    if (draftKey.trim().length < 8) {
      Alert.alert('Clave inválida', 'Ingresa una clave API válida de al menos 8 caracteres.');
      return;
    }
    try {
      await updateGeminiKey(draftKey);
      setDraftKey('');
      setKeyModalOpen(false);
    } catch (error) {
      Alert.alert(
        'Error al guardar clave',
        error instanceof Error ? error.message : 'No se pudo actualizar la clave BYOK.',
      );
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
                  : 'Modo demo · Pulsa Conectar para API real'}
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
                <Text style={styles.aiTitle}>Gemini API</Text>
                <Text style={styles.aiSub}>Google AI Studio · BYOK</Text>
              </View>
              <Badge
                label={preferences.llmKeyConfigured ? 'Activa' : 'Sin clave'}
                variant={preferences.llmKeyConfigured ? 'success' : 'warning'}
              />
            </View>
            <View style={styles.aiBottomRow}>
              <Text style={styles.maskedKey}>{preferences.geminiKeyMasked}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setKeyModalOpen(true)}
                style={styles.outlineSmallBtn}
              >
                <Text style={styles.outlineSmallBtnText}>Cambiar clave</Text>
              </Pressable>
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

      {/* Modal BYOK */}
      <Modal
        visible={keyModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setKeyModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <Card style={styles.modalCard}>
            <Text style={styles.modalTitle}>Actualizar clave BYOK (Gemini)</Text>
            <Text style={styles.modalBody}>
              En producción la clave se cifra con AES-256-GCM en el servidor y nunca se guarda en texto plano en el teléfono.
            </Text>
            <TextInput
              value={draftKey}
              onChangeText={setDraftKey}
              placeholder="AIzaSy..."
              placeholderTextColor={colors.outline}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              style={styles.modalInput}
            />
            <View style={styles.modalActions}>
              <Button
                label="Cancelar"
                variant="secondary"
                compact
                onPress={() => setKeyModalOpen(false)}
                style={styles.flexOne}
              />
              <Button
                label="Guardar"
                variant="primary"
                compact
                onPress={() => void handleSaveKey()}
                style={styles.flexOne}
              />
            </View>
          </Card>
        </View>
      </Modal>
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
  aiBottomRow: {
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.outlineVariant,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  maskedKey: {
    ...typography.monoSm,
    color: colors.onSurfaceMuted,
  },
  outlineSmallBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    backgroundColor: colors.surfaceContainerLowest,
  },
  outlineSmallBtnText: {
    ...typography.labelSm,
    color: colors.onSurface,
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
