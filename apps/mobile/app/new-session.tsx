import {
  getDefaultEffortForModel,
  validateWorkBranchName,
  type InputMode,
  type ReasoningEffort,
} from '@devpulse/shared';
import { MaterialIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Badge } from '../src/components/Badge';
import { Button, IconButton } from '../src/components/Button';
import { Card } from '../src/components/Card';
import { ModelEffortSelector } from '../src/components/ModelEffortSelector';
import { SwitchControl } from '../src/components/SwitchControl';
import { useOnDeviceDictation } from '../src/services/speech';
import { useDevPulseStore } from '../src/state/devpulse-store';
import { colors, radii, spacing, typography } from '../src/theme/tokens';

const SAMPLE_VOICE_TRANSCRIPT =
  'Agrega un filtro por rango de fechas en el listado de reportes y valida que la fecha final sea mayor a la inicial.';

function buildDefaultWorkBranch(): string {
  return `feat/sesion-${Math.random().toString(36).slice(2, 6)}`;
}

export default function NewSessionScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ repo?: string }>();
  const { repos, preferences, createSession, loadRepoBranches } = useDevPulseStore();
  const dictation = useOnDeviceDictation();

  const initialRepo =
    repos.find((r) => r.fullName === params.repo)?.fullName ?? repos[0]?.fullName ?? 'mateo/simap-api';

  const [selectedRepo, setSelectedRepo] = useState(initialRepo);
  const [repoPickerOpen, setRepoPickerOpen] = useState(false);
  const [baseBranch, setBaseBranch] = useState('main');
  const [createNewBranch, setCreateNewBranch] = useState(true);
  const [workBranch, setWorkBranch] = useState(() => buildDefaultWorkBranch());
  const [selectedModel, setSelectedModel] = useState(preferences.llmModel);
  const [selectedEffort, setSelectedEffort] = useState<ReasoningEffort>(
    () =>
      preferences.llmEffortsByModel[preferences.llmModel] ??
      getDefaultEffortForModel(preferences.llmProvider, preferences.llmModel),
  );
  const [prompt, setPrompt] = useState('');
  const [inputMode, setInputMode] = useState<InputMode>('text');
  const [submitting, setSubmitting] = useState(false);

  const activeRepo = useMemo(
    () => repos.find((r) => r.fullName === selectedRepo) ?? repos[0],
    [repos, selectedRepo],
  );

  const lastLoadedRepoRef = useRef<string | null>(null);
  useEffect(() => {
    if (lastLoadedRepoRef.current === selectedRepo) {
      return;
    }
    lastLoadedRepoRef.current = selectedRepo;
    void loadRepoBranches(selectedRepo).catch(() => undefined);
  }, [loadRepoBranches, selectedRepo]);

  const branchValidation = useMemo(
    () => validateWorkBranchName(workBranch, baseBranch),
    [workBranch, baseBranch],
  );
  const branchAlreadyExists =
    createNewBranch && Boolean(activeRepo?.branches.includes(workBranch.trim()));

  const canSubmit =
    branchValidation.valid && !branchAlreadyExists && prompt.trim().length > 0 && !submitting;

  const handleToggleBaseBranch = () => {
    const branches = activeRepo?.branches ?? ['main'];
    const currentIndex = branches.indexOf(baseBranch);
    const nextBranch = branches[(currentIndex + 1) % branches.length] ?? 'main';
    setBaseBranch(nextBranch);
  };

  const handleDictate = () => {
    if (dictation.isListening) {
      dictation.stopDictation();
      return;
    }
    setInputMode('voice');
    void dictation.startDictation((transcript) => {
      setPrompt(transcript);
      setInputMode('voice');
    }, SAMPLE_VOICE_TRANSCRIPT);
  };

  const handleStartSession = async () => {
    if (!branchValidation.valid || prompt.trim().length === 0) {
      return;
    }
    setSubmitting(true);
    try {
      const created = await createSession({
        repositoryFullName: selectedRepo,
        baseBranch,
        workBranch: branchValidation.normalized,
        createBranch: createNewBranch,
        prompt,
        inputMode,
        llmModel: selectedModel,
        reasoningEffort: selectedEffort,
      });
      router.replace({ pathname: '/session/[id]', params: { id: created.id } });
    } catch (error) {
      Alert.alert(
        'No se pudo crear la sesión',
        error instanceof Error ? error.message : 'Error al iniciar la sesión.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      {/* Cabecera contextual */}
      <View style={styles.header}>
        <IconButton
          icon="arrow-back"
          accessibilityLabel="Volver a sesiones"
          onPress={() => router.back()}
        />
        <Text style={styles.headerTitle}>Nueva sesión</Text>
      </View>

      <KeyboardAvoidingView
        style={styles.flexOne}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          {/* Selector de repositorio */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Repositorio</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => setRepoPickerOpen((prev) => !prev)}
              style={styles.selectBox}
            >
              <View style={styles.selectLeft}>
                <MaterialIcons name="code" size={18} color={colors.onSurfaceMuted} />
                <Text style={styles.monoValue}>{selectedRepo}</Text>
              </View>
              <MaterialIcons
                name={repoPickerOpen ? 'expand-less' : 'expand-more'}
                size={20}
                color={colors.onSurfaceMuted}
              />
            </Pressable>

            {repoPickerOpen ? (
              <Card padded={false} style={styles.dropdownCard}>
                {repos.map((repo, idx) => {
                  const selected = repo.fullName === selectedRepo;
                  return (
                    <Pressable
                      key={repo.id}
                      onPress={() => {
                        setSelectedRepo(repo.fullName);
                        setBaseBranch(repo.defaultBranch);
                        setRepoPickerOpen(false);
                      }}
                      style={[
                        styles.dropdownRow,
                        idx > 0 ? styles.rowDivider : null,
                        selected ? styles.dropdownRowSelected : null,
                      ]}
                    >
                      <Text
                        style={[
                          styles.monoSmValue,
                          selected ? { color: colors.onPrimaryTint } : null,
                        ]}
                      >
                        {repo.fullName}
                      </Text>
                      {selected ? (
                        <MaterialIcons name="check" size={16} color={colors.primary} />
                      ) : null}
                    </Pressable>
                  );
                })}
              </Card>
            ) : null}
          </View>

          {/* Rama base y nueva rama */}
          <Card style={styles.branchCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.fieldLabel}>Rama base</Text>
              <Pressable
                accessibilityRole="button"
                onPress={handleToggleBaseBranch}
                style={styles.baseBranchChip}
              >
                <MaterialIcons name="call-split" size={14} color={colors.onSurface} />
                <Text style={styles.monoSmValue}>{baseBranch}</Text>
                <MaterialIcons name="expand-more" size={14} color={colors.onSurface} />
              </Pressable>
            </View>

            <View style={styles.newBranchRow}>
              <View style={styles.newBranchCopy}>
                <Text style={styles.fieldLabel}>+ Crear nueva rama</Text>
                <Text style={styles.helperText}>
                  Aislada desde {baseBranch} antes de abrir PR
                </Text>
              </View>
              <SwitchControl
                value={createNewBranch}
                onValueChange={setCreateNewBranch}
                accessibilityLabel="Crear nueva rama"
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.smallLabel}>Nombre de la rama de trabajo</Text>
              <TextInput
                value={workBranch}
                onChangeText={setWorkBranch}
                placeholder="feat/nombre-rama"
                placeholderTextColor={colors.outline}
                autoCapitalize="none"
                autoCorrect={false}
                style={[
                  styles.monoInput,
                  !branchValidation.valid || branchAlreadyExists ? styles.inputError : null,
                ]}
              />
              {!branchValidation.valid ? (
                <View style={styles.errorBanner}>
                  <MaterialIcons name="shield" size={15} color={colors.onErrorContainer} />
                  <Text style={styles.errorBannerText}>{branchValidation.reason}</Text>
                </View>
              ) : branchAlreadyExists ? (
                <View style={styles.errorBanner}>
                  <MaterialIcons name="info-outline" size={15} color={colors.onErrorContainer} />
                  <Text style={styles.errorBannerText}>
                    Esta rama ya existe en el repositorio. Cambia el nombre o desactiva "Crear nueva rama" para reutilizarla.
                  </Text>
                </View>
              ) : null}
            </View>
          </Card>

          {/* Selector de modelo y esfuerzo para esta sesión */}
          <Card>
            <ModelEffortSelector
              provider={preferences.llmProvider}
              modelId={selectedModel}
              effort={selectedEffort}
              onChangeModel={(nextModel) => {
                setSelectedModel(nextModel);
                setSelectedEffort(
                  preferences.llmEffortsByModel[nextModel] ??
                    getDefaultEffortForModel(preferences.llmProvider, nextModel),
                );
              }}
              onChangeEffort={setSelectedEffort}
            />
          </Card>

          {/* Instrucción + dictado on-device */}
          <View style={styles.promptSection}>
            <View style={styles.rowBetween}>
              <Text style={styles.fieldLabel}>Instrucción para el agente</Text>
              {inputMode === 'voice' ? (
                <Badge
                  label={dictation.isListening ? 'Escuchando...' : 'Texto transcrito'}
                  variant="success"
                  icon="graphic-eq"
                />
              ) : (
                <Badge label="Texto" variant="neutral" />
              )}
            </View>

            <TextInput
              value={prompt}
              onChangeText={(next) => {
                setPrompt(next);
                setInputMode('text');
              }}
              multiline
              numberOfLines={4}
              textAlignVertical="top"
              placeholder="Describe qué quieres cambiar o díctalo con tu voz..."
              placeholderTextColor={colors.outline}
              style={styles.promptInput}
            />

            <Button
              label={
                dictation.isListening
                  ? 'Detener dictado (en el dispositivo)'
                  : 'Dictar (transcripción en el dispositivo)'
              }
              icon="mic"
              variant="tint"
              onPress={handleDictate}
            />
            {dictation.lastError ? (
              <Text style={styles.helperText}>{dictation.lastError}</Text>
            ) : null}
          </View>
        </ScrollView>

        {/* Dock inferior */}
        <View style={[styles.dock, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
          <Button
            label={submitting ? 'Iniciando sesión...' : 'Iniciar sesión'}
            icon="play-arrow"
            variant="primary"
            disabled={!canSubmit}
            onPress={() => void handleStartSession()}
          />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  flexOne: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.pageX,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.outlineVariant,
    backgroundColor: colors.surface,
  },
  headerTitle: {
    ...typography.headlineMd,
    color: colors.onSurface,
  },
  content: {
    padding: spacing.pageX,
    gap: spacing.lg,
    paddingBottom: spacing.xl,
  },
  fieldGroup: {
    gap: spacing.xs,
  },
  fieldLabel: {
    ...typography.labelMd,
    color: colors.onSurface,
  },
  smallLabel: {
    ...typography.labelSm,
    color: colors.onSurfaceMuted,
  },
  selectBox: {
    backgroundColor: colors.surfaceContainerLowest,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  selectLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  monoValue: {
    ...typography.monoMd,
    color: colors.onSurface,
  },
  monoSmValue: {
    ...typography.monoSm,
    color: colors.onSurface,
  },
  dropdownCard: {
    marginTop: spacing.xs,
  },
  dropdownRow: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dropdownRowSelected: {
    backgroundColor: colors.primaryTint,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: colors.outlineVariant,
  },
  branchCard: {
    gap: spacing.md,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  baseBranchChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceContainer,
  },
  newBranchRow: {
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.outlineVariant,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  newBranchCopy: {
    flex: 1,
    gap: 2,
  },
  helperText: {
    ...typography.bodySm,
    color: colors.onSurfaceMuted,
  },
  inputGroup: {
    gap: spacing.xs,
  },
  monoInput: {
    ...typography.monoMd,
    color: colors.onSurface,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
  inputError: {
    borderColor: colors.error,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.errorContainer,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs + 2,
  },
  errorBannerText: {
    ...typography.bodySm,
    color: colors.onErrorContainer,
    flex: 1,
  },
  promptSection: {
    gap: spacing.md,
  },
  promptInput: {
    ...typography.bodyMd,
    color: colors.onSurface,
    backgroundColor: colors.surfaceContainerLowest,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    borderRadius: radii.lg,
    padding: spacing.md,
    minHeight: 112,
  },
  dock: {
    backgroundColor: colors.surfaceContainerLowest,
    borderTopWidth: 1,
    borderTopColor: colors.outlineVariant,
    paddingHorizontal: spacing.pageX,
    paddingTop: spacing.md,
  },
});
