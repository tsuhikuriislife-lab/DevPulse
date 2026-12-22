import {
  REASONING_EFFORT_OPTIONS,
  getDefaultEffortForModel,
  getLlmModelOption,
  type ReasoningEffort,
  type RunActivityEvent,
  type RunEventKind,
  type SessionStatus,
} from '@devpulse/shared';
import { MaterialIcons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Badge, type BadgeVariant } from '../../src/components/Badge';
import { Button, IconButton } from '../../src/components/Button';
import { Card } from '../../src/components/Card';
import { ModelEffortSelector } from '../../src/components/ModelEffortSelector';
import { useOnDeviceDictation } from '../../src/services/speech';
import { useDevPulseStore } from '../../src/state/devpulse-store';
import { colors, radii, spacing, typography } from '../../src/theme/tokens';

function getBadgeForSession(status: SessionStatus): { label: string; variant: BadgeVariant } {
  switch (status) {
    case 'running':
      return { label: 'En curso', variant: 'status' };
    case 'ready_for_review':
      return { label: 'Revisar', variant: 'warning' };
    case 'needs_fix':
      return { label: 'Error', variant: 'error' };
    case 'pr_open':
      return { label: 'PR abierto', variant: 'success' };
    case 'merged':
      return { label: 'Mergeado', variant: 'success' };
    case 'closed':
      return { label: 'Cerrada', variant: 'neutral' };
    case 'active':
      return { label: 'Activa', variant: 'neutral' };
  }
}

function formatEventTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function getEventIcon(kind: RunEventKind): keyof typeof MaterialIcons.glyphMap {
  switch (kind) {
    case 'thought':
      return 'psychology';
    case 'tool':
      return 'build';
    case 'verification':
      return 'verified';
    case 'git':
      return 'cloud-upload';
    case 'error':
      return 'error-outline';
    case 'step':
      return 'bolt';
  }
}

export default function SessionContextScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const {
    getSession,
    preferences,
    appendIteration,
    refreshSessionDetail,
    updateSessionLlmConfig,
  } = useDevPulseStore();
  const dictation = useOnDeviceDictation();
  const sessionId = id ?? 'filtro-fechas';
  const session = getSession(sessionId) ?? getSession('filtro-fechas');

  const [draft, setDraft] = useState('');
  const [draftMode, setDraftMode] = useState<'text' | 'voice'>('text');
  const [modelModalOpen, setModelModalOpen] = useState(false);
  const scrollViewRef = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const hasScrolledInitialRef = useRef(false);
  const prevTurnCountRef = useRef(0);

  useEffect(() => {
    void refreshSessionDetail(sessionId).catch(() => undefined);
  }, [refreshSessionDetail, sessionId]);

  const isRunning = session?.status === 'running';
  useEffect(() => {
    if (!isRunning) {
      return;
    }
    const intervalId = setInterval(() => {
      void refreshSessionDetail(sessionId).catch(() => undefined);
    }, 2500);
    return () => clearInterval(intervalId);
  }, [isRunning, refreshSessionDetail, sessionId]);

  useEffect(() => {
    hasScrolledInitialRef.current = false;
    prevTurnCountRef.current = 0;
  }, [sessionId]);

  const turnsCount = session?.turns.length ?? 0;
  const liveActivityCount = session?.liveActivity?.length ?? 0;
  useEffect(() => {
    if (turnsCount === 0) {
      return;
    }
    if (turnsCount > prevTurnCountRef.current) {
      const animated = hasScrolledInitialRef.current;
      requestAnimationFrame(() => {
        scrollViewRef.current?.scrollToEnd({ animated });
      });
      hasScrolledInitialRef.current = true;
      prevTurnCountRef.current = turnsCount;
    }
  }, [turnsCount]);

  useEffect(() => {
    if (!isRunning || liveActivityCount === 0) {
      return;
    }
    requestAnimationFrame(() => {
      scrollViewRef.current?.scrollToEnd({ animated: true });
    });
  }, [isRunning, liveActivityCount]);

  if (!session) {
    return null;
  }

  const statusBadge = getBadgeForSession(session.status);
  const activeModelId = session.llmModel ?? preferences.llmModel;
  const activeModel = getLlmModelOption(preferences.llmProvider, activeModelId);
  const activeEffort: ReasoningEffort =
    session.reasoningEffort ??
    preferences.llmEffortsByModel[activeModelId] ??
    getDefaultEffortForModel(preferences.llmProvider, activeModelId);
  const activeEffortLabel =
    REASONING_EFFORT_OPTIONS.find((opt) => opt.id === activeEffort)?.label ?? 'Medio';
  const effortSuffix = activeModel?.supportsEffort ? ` · ${activeEffortLabel}` : '';

  const handleSend = async () => {
    if (draft.trim().length === 0) {
      return;
    }
    Keyboard.dismiss();
    const textToSend = draft;
    const modeToSend = draftMode;
    setDraft('');
    setDraftMode('text');
    try {
      await appendIteration(session.id, textToSend, modeToSend);
    } catch (error) {
      setDraft(textToSend);
      Alert.alert(
        'No se pudo enviar la iteración',
        error instanceof Error ? error.message : 'Error al enviar el mensaje.',
      );
    }
  };

  const handleVoiceShortcut = () => {
    if (dictation.isListening) {
      dictation.stopDictation();
      return;
    }
    void dictation.startDictation(
      (transcript) => {
        setDraftMode('voice');
        setDraft(transcript);
      },
      'Asegura que el validador devuelva código 400 si falta alguno de los parámetros.',
    );
  };

  const handleCopyContext = async () => {
    const promptWithContext = [
      `Repositorio: ${session.repositoryFullName}`,
      `Rama: ${session.baseBranch} → ${session.workBranch}`,
      `Resumen: ${session.consolidatedSummary}`,
      ...session.turns.slice(-4).map((t) => `[${t.kind}] ${t.content}`),
    ].join('\n');
    await Clipboard.setStringAsync(promptWithContext);
    Alert.alert('Copiado al portapapeles', 'Prompt con contexto de la sesión copiado.');
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      {/* Cabecera fija contextual */}
      <View style={styles.header}>
        <View style={styles.headerTopRow}>
          <View style={styles.headerLeft}>
            <IconButton
              icon="arrow-back"
              accessibilityLabel="Volver"
              size={34}
              onPress={() => router.back()}
            />
            <View style={styles.headerTitles}>
              <Text style={styles.sessionTitle} numberOfLines={1}>
                {session.title}
              </Text>
              <Text style={styles.repoSlug} numberOfLines={1}>
                {session.repositoryFullName}
              </Text>
            </View>
          </View>
          <Button
            label={session.prNumber ? `Ver PR #${session.prNumber}` : 'Revisar cambios'}
            compact
            variant="primary"
            onPress={() => {
              if (session.prNumber) {
                router.push({ pathname: '/pr/[id]', params: { id: session.id } });
              } else {
                router.push({ pathname: '/review/[id]', params: { id: session.id } });
              }
            }}
          />
        </View>

        <View style={styles.headerBottomRow}>
          <View style={styles.branchRow}>
            <MaterialIcons name="call-split" size={14} color={colors.onSurfaceMuted} />
            <Text style={styles.branchFlow} numberOfLines={1}>
              {session.baseBranch} → {session.workBranch}
            </Text>
          </View>
          <Badge label={statusBadge.label} variant={statusBadge.variant} />
        </View>
      </View>

      <KeyboardAvoidingView
        style={styles.flexOne}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Hilo conversacional persistente */}
        <ScrollView
          ref={scrollViewRef}
          contentContainerStyle={styles.thread}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => {
            if (!hasScrolledInitialRef.current && turnsCount > 0) {
              scrollViewRef.current?.scrollToEnd({ animated: false });
              hasScrolledInitialRef.current = true;
            }
          }}
        >
          {session.turns.map((turn) => {
            if (turn.kind === 'user') {
              return (
                <View key={turn.id} style={styles.userTurn}>
                  <Badge
                    label={turn.inputMode === 'voice' ? 'Voz' : 'Texto'}
                    variant="neutral"
                    icon={turn.inputMode === 'voice' ? 'mic' : undefined}
                  />
                  <View style={styles.userBubble}>
                    <Text style={styles.userBubbleText}>{turn.content}</Text>
                  </View>
                </View>
              );
            }

            const hasFileChanges =
              (turn.filesChangedCount ?? 0) > 0 ||
              (turn.additions ?? 0) > 0 ||
              (turn.deletions ?? 0) > 0;

            return (
              <Card key={turn.id} style={styles.agentCard}>
                <View style={styles.agentHeader}>
                  <View style={styles.agentTitleRow}>
                    <MaterialIcons name="smart-toy" size={18} color={colors.primary} />
                    <Text style={styles.agentTitle}>Agente DevPulse</Text>
                  </View>
                  {hasFileChanges && turn.commitSha ? (
                    <View style={styles.shaPill}>
                      <Text style={styles.shaText}>{turn.commitSha}</Text>
                    </View>
                  ) : null}
                </View>

                <Text style={styles.agentSummary}>{turn.content}</Text>

                {hasFileChanges ? (
                  <>
                    <View style={styles.metricsWrap}>
                      {turn.additions !== undefined && turn.deletions !== undefined ? (
                        <View style={styles.metricChip}>
                          <Text style={styles.metricMono}>
                            +{turn.additions} / -{turn.deletions}
                          </Text>
                        </View>
                      ) : null}
                      {turn.filesChangedCount !== undefined ? (
                        <View style={styles.metricChip}>
                          <Text style={styles.metricLabel}>
                            {turn.filesChangedCount === 1
                              ? '1 archivo'
                              : `${turn.filesChangedCount} archivos`}
                          </Text>
                        </View>
                      ) : null}
                      {turn.testSummary ? (
                        <Badge
                          label={turn.testSummary}
                          variant={turn.testFailed ? 'error' : 'success'}
                        />
                      ) : null}
                    </View>

                    <View style={styles.agentFooter}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() =>
                          router.push({ pathname: '/review/[id]', params: { id: session.id } })
                        }
                        style={styles.reviewLink}
                      >
                        <Text style={styles.reviewLinkText}>Ver diff y errores</Text>
                        <MaterialIcons name="arrow-forward" size={16} color={colors.secondary} />
                      </Pressable>
                    </View>
                  </>
                ) : null}
              </Card>
            );
          })}

          {session.status === 'running' ? (
            (() => {
              const events: readonly RunActivityEvent[] = session.liveActivity ?? [];
              const latestEvent = events.at(-1);
              const recentEvents = events.slice(-6);
              const latestThought = [...events]
                .reverse()
                .find((ev) => ev.kind === 'thought' && ev.detail && ev.detail.trim().length > 0);
              const stepBadge =
                latestEvent?.step && latestEvent.maxSteps
                  ? `Paso ${latestEvent.step}/${latestEvent.maxSteps}`
                  : null;

              return (
                <View style={styles.liveCard}>
                  <View style={styles.liveHeader}>
                    <ActivityIndicator size="small" color={colors.onSecondaryContainer} />
                    <View style={styles.runningTextCol}>
                      <Text style={styles.runningTitle} numberOfLines={2}>
                        {latestEvent?.label ?? 'Iniciando agente en GitHub Actions...'}
                      </Text>
                      <Text style={styles.runningMeta}>
                        {latestEvent
                          ? `Última actividad: ${formatEventTime(latestEvent.timestamp)}`
                          : `workflow: ${session.runningWorkflow ?? 'devpulse.yml'}`}
                      </Text>
                    </View>
                    {stepBadge ? (
                      <View style={styles.liveStepPill}>
                        <Text style={styles.liveStepText}>{stepBadge}</Text>
                      </View>
                    ) : null}
                  </View>

                  {latestThought?.detail ? (
                    <View style={styles.reasoningBox}>
                      <View style={styles.reasoningHeader}>
                        <MaterialIcons name="psychology" size={14} color={colors.primary} />
                        <Text style={styles.reasoningLabel}>Razonamiento</Text>
                      </View>
                      <Text style={styles.reasoningText}>{latestThought.detail}</Text>
                    </View>
                  ) : null}

                  {recentEvents.length > 0 ? (
                    <View style={styles.timeline}>
                      {recentEvents.map((ev, idx) => (
                        <View key={`${ev.timestamp}-${idx}`} style={styles.timelineRow}>
                          <MaterialIcons
                            name={getEventIcon(ev.kind)}
                            size={14}
                            color={
                              ev.kind === 'error'
                                ? colors.error
                                : ev.kind === 'thought'
                                  ? colors.primary
                                  : colors.onSecondaryContainer
                            }
                            style={styles.timelineIcon}
                          />
                          <View style={styles.timelineContent}>
                            <Text style={styles.timelineLabel} numberOfLines={2}>
                              {ev.label}
                            </Text>
                            {ev.detail && ev.kind !== 'thought' ? (
                              <Text style={styles.timelineDetail} numberOfLines={2}>
                                {ev.detail}
                              </Text>
                            ) : null}
                          </View>
                          <Text style={styles.timelineTime}>{formatEventTime(ev.timestamp)}</Text>
                        </View>
                      ))}
                    </View>
                  ) : (
                    <Text style={styles.waitingHint}>
                      Preparando el entorno en GitHub Actions y descargando el repositorio...
                    </Text>
                  )}
                </View>
              );
            })()
          ) : null}

          {/* Acción de respaldo manual (regla #10 de CLAUDE.md) */}
          <Pressable
            accessibilityRole="button"
            onPress={() => void handleCopyContext()}
            style={styles.copyContextBtn}
          >
            <MaterialIcons name="content-copy" size={15} color={colors.onSurfaceMuted} />
            <Text style={styles.copyContextText}>Copiar prompt con contexto</Text>
          </Pressable>
        </ScrollView>

        {/* Selector compacto de modelo y esfuerzo durante la sesión */}
        <View style={styles.modelBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cambiar modelo y esfuerzo de la sesión"
            onPress={() => setModelModalOpen(true)}
            style={styles.modelChipBtn}
          >
            <MaterialIcons name="auto-awesome" size={14} color={colors.primary} />
            <Text style={styles.modelChipText} numberOfLines={1}>
              {activeModel?.label ?? activeModelId}
              {effortSuffix}
            </Text>
            <MaterialIcons name="expand-more" size={16} color={colors.onSurfaceMuted} />
          </Pressable>
        </View>

        {/* Barra inferior fija de iteración */}
        <View
          style={[
            styles.inputBar,
            { paddingBottom: Math.max(insets.bottom, spacing.sm) },
          ]}
        >
          <TextInput
            value={draft}
            onChangeText={(next) => {
              setDraft(next);
              setDraftMode('text');
            }}
            placeholder="Escribe una iteración..."
            placeholderTextColor={colors.outline}
            style={styles.chatInput}
            returnKeyType="send"
            onSubmitEditing={() => void handleSend()}
          />
          <IconButton
            icon="mic"
            accessibilityLabel="Dictar en el dispositivo"
            tone="primaryTint"
            size={40}
            onPress={handleVoiceShortcut}
          />
          <IconButton
            icon="send"
            accessibilityLabel="Enviar"
            tone="primary"
            size={40}
            onPress={() => void handleSend()}
          />
        </View>
      </KeyboardAvoidingView>

      {/* Modal para cambiar modelo y esfuerzo durante la sesión */}
      <Modal
        visible={modelModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setModelModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <Card style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Modelo y esfuerzo de esta sesión</Text>
              <IconButton
                icon="close"
                accessibilityLabel="Cerrar"
                size={32}
                onPress={() => setModelModalOpen(false)}
              />
            </View>
            <ScrollView style={styles.modalScroll} showsVerticalScrollIndicator={false}>
              <ModelEffortSelector
                provider={preferences.llmProvider}
                modelId={activeModelId}
                effort={activeEffort}
                compact
                onChangeModel={(nextModel) => {
                  const nextEffort =
                    preferences.llmEffortsByModel[nextModel] ??
                    getDefaultEffortForModel(preferences.llmProvider, nextModel);
                  updateSessionLlmConfig(session.id, {
                    llmModel: nextModel,
                    reasoningEffort: nextEffort,
                  });
                }}
                onChangeEffort={(nextEffort) => {
                  updateSessionLlmConfig(session.id, {
                    llmModel: activeModelId,
                    reasoningEffort: nextEffort,
                  });
                }}
              />
            </ScrollView>
            <Button
              label="Listo"
              variant="primary"
              compact
              onPress={() => setModelModalOpen(false)}
            />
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
  flexOne: {
    flex: 1,
  },
  header: {
    backgroundColor: colors.surfaceContainerLowest,
    borderBottomWidth: 1,
    borderBottomColor: colors.outlineVariant,
    paddingHorizontal: spacing.pageX,
    paddingVertical: spacing.md,
    gap: spacing.sm,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  headerTitles: {
    flex: 1,
  },
  sessionTitle: {
    ...typography.titleMd,
    color: colors.onSurface,
  },
  repoSlug: {
    ...typography.monoSm,
    color: colors.onSurfaceMuted,
  },
  headerBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingTop: 2,
  },
  branchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flex: 1,
  },
  branchFlow: {
    ...typography.monoSm,
    color: colors.onSurfaceMuted,
    flexShrink: 1,
  },
  thread: {
    padding: spacing.pageX,
    gap: spacing.lg,
    paddingBottom: spacing.xl,
  },
  userTurn: {
    alignItems: 'flex-end',
    gap: spacing.xs,
  },
  userBubble: {
    maxWidth: '88%',
    backgroundColor: colors.inverseSurface,
    borderRadius: radii.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  userBubbleText: {
    ...typography.bodyMd,
    color: colors.inverseOnSurface,
  },
  agentCard: {
    gap: spacing.md,
  },
  agentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  agentTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  agentTitle: {
    ...typography.titleMd,
    color: colors.onSurface,
  },
  shaPill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceContainer,
  },
  shaText: {
    ...typography.monoSm,
    color: colors.onSurface,
  },
  agentSummary: {
    ...typography.bodySm,
    color: colors.onSurface,
  },
  metricsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
  },
  metricChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceContainerLow,
  },
  metricMono: {
    ...typography.monoSm,
    color: colors.onSurface,
  },
  metricLabel: {
    ...typography.labelSm,
    color: colors.onSurfaceMuted,
  },
  agentFooter: {
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.outlineVariant,
    alignItems: 'flex-end',
  },
  reviewLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  reviewLinkText: {
    ...typography.labelMd,
    color: colors.secondary,
  },
  liveCard: {
    backgroundColor: colors.secondaryContainer,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    borderRadius: radii.lg,
    padding: spacing.md,
    gap: spacing.sm + 2,
  },
  liveHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
  },
  runningTextCol: {
    flex: 1,
    gap: 2,
  },
  runningTitle: {
    ...typography.labelMd,
    color: colors.onSecondaryContainer,
  },
  runningMeta: {
    ...typography.monoSm,
    color: colors.onSecondaryContainer,
    opacity: 0.85,
  },
  liveStepPill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radii.full,
    backgroundColor: colors.surfaceContainerLowest,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
  },
  liveStepText: {
    ...typography.monoSm,
    color: colors.onSurface,
    fontSize: 11,
  },
  reasoningBox: {
    backgroundColor: colors.surfaceContainerLowest,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    padding: spacing.sm + 2,
    gap: spacing.xs,
  },
  reasoningHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  reasoningLabel: {
    ...typography.labelSm,
    color: colors.primary,
  },
  reasoningText: {
    ...typography.bodySm,
    color: colors.onSurface,
  },
  timeline: {
    borderTopWidth: 1,
    borderTopColor: colors.outlineVariant,
    paddingTop: spacing.sm,
    gap: spacing.xs + 2,
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs + 2,
  },
  timelineIcon: {
    marginTop: 2,
  },
  timelineContent: {
    flex: 1,
    gap: 1,
  },
  timelineLabel: {
    ...typography.labelSm,
    color: colors.onSecondaryContainer,
  },
  timelineDetail: {
    ...typography.bodySm,
    color: colors.onSecondaryContainer,
    opacity: 0.8,
    fontSize: 12,
    lineHeight: 16,
  },
  timelineTime: {
    ...typography.monoSm,
    color: colors.onSecondaryContainer,
    opacity: 0.75,
    fontSize: 11,
  },
  waitingHint: {
    ...typography.bodySm,
    color: colors.onSecondaryContainer,
    opacity: 0.9,
  },
  copyContextBtn: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: radii.full,
    backgroundColor: colors.surfaceContainerLow,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
  },
  copyContextText: {
    ...typography.labelSm,
    color: colors.onSurfaceMuted,
  },
  inputBar: {
    backgroundColor: colors.surfaceContainerLowest,
    borderTopWidth: 1,
    borderTopColor: colors.outlineVariant,
    paddingHorizontal: spacing.pageX,
    paddingTop: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  chatInput: {
    ...typography.bodySm,
    color: colors.onSurface,
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    borderRadius: radii.full,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  modelBar: {
    backgroundColor: colors.surfaceContainerLowest,
    borderTopWidth: 1,
    borderTopColor: colors.outlineVariant,
    paddingHorizontal: spacing.pageX,
    paddingTop: spacing.xs + 2,
    paddingBottom: 2,
    flexDirection: 'row',
  },
  modelChipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs,
    borderRadius: radii.full,
    backgroundColor: colors.surfaceContainerLow,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    maxWidth: '100%',
  },
  modelChipText: {
    ...typography.labelSm,
    color: colors.onSurface,
    flexShrink: 1,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(26, 28, 28, 0.45)',
    justifyContent: 'center',
    padding: spacing.pageX,
  },
  modalCard: {
    gap: spacing.md,
    maxHeight: '82%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  modalTitle: {
    ...typography.titleMd,
    color: colors.onSurface,
    flex: 1,
  },
  modalScroll: {
    maxHeight: 420,
  },
});
