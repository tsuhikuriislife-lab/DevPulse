import { MaterialIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, IconButton } from '../../src/components/Button';
import { Card } from '../../src/components/Card';
import { DiffViewer } from '../../src/components/DiffViewer';
import { useDevPulseStore } from '../../src/state/devpulse-store';
import { colors, radii, spacing, typography } from '../../src/theme/tokens';

type ReviewTab = 'resumen' | 'archivos' | 'tests';

export default function ReviewChangesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const {
    mode,
    getSession,
    loadSessionReviewData,
    requestAgentFix,
    createPr,
    closeSession,
  } = useDevPulseStore();

  const sessionId = id ?? 'filtro-fechas';
  const session = getSession(sessionId) ?? getSession('filtro-fechas');
  const [activeTab, setActiveTab] = useState<ReviewTab>('resumen');
  const [selectedFileIndex, setSelectedFileIndex] = useState(0);

  useEffect(() => {
    void loadSessionReviewData(sessionId).catch(() => undefined);
  }, [loadSessionReviewData, sessionId]);

  if (!session) {
    return null;
  }

  const failedCheck = session.checks.find((c) => c.status === 'failed');
  const activeFile = session.files[selectedFileIndex] ?? session.files[0];

  const handleRequestFix = async () => {
    try {
      await requestAgentFix(session.id);
      Alert.alert(
        'Iteración enviada',
        mode === 'api'
          ? 'Se envió la solicitud de corrección al agente en GitHub Actions.'
          : 'El agente aplicó el ajuste de fechas ISO-8601 y los 24/24 tests pasaron en verde.',
      );
    } catch (error) {
      Alert.alert(
        'Error',
        error instanceof Error ? error.message : 'No se pudo solicitar el arreglo.',
      );
    }
  };

  const handleCreatePr = async () => {
    try {
      await createPr(session.id);
      router.replace({ pathname: '/pr/[id]', params: { id: session.id } });
    } catch (error) {
      Alert.alert(
        'No se pudo crear el PR',
        error instanceof Error ? error.message : 'Error al abrir el Pull Request.',
      );
    }
  };

  const handleDiscard = () => {
    Alert.alert(
      'Descartar sesión',
      `Se cerrará la sesión sin abrir PR. La rama ${session.workBranch} se conserva en GitHub.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Descartar',
          style: 'destructive',
          onPress: () => {
            void closeSession(session.id)
              .then(() => router.replace('/'))
              .catch((error: unknown) =>
                Alert.alert(
                  'Error',
                  error instanceof Error ? error.message : 'No se pudo cerrar la sesión.',
                ),
              );
          },
        },
      ],
    );
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      {/* Cabecera contextual */}
      <View style={styles.header}>
        <IconButton
          icon="arrow-back"
          accessibilityLabel="Volver a la sesión"
          onPress={() => router.back()}
        />
        <View style={styles.headerTitles}>
          <Text style={styles.headerTitle}>Revisar cambios</Text>
          <Text style={styles.compareSlug} numberOfLines={1}>
            {session.baseBranch}...{session.workBranch}
          </Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {/* Tabs horizontales */}
        <View style={styles.tabsShell}>
          {(
            [
              { id: 'resumen', label: 'Resumen' },
              { id: 'archivos', label: `Archivos (${session.files.length})` },
              { id: 'tests', label: 'Tests & Logs' },
            ] as const
          ).map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <Pressable
                key={tab.id}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => setActiveTab(tab.id)}
                style={[styles.tabItem, selected ? styles.tabItemActive : null]}
              >
                <Text style={[styles.tabLabel, selected ? styles.tabLabelActive : null]}>
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Bloque de checks */}
        <Card style={styles.checksBar}>
          {session.checks.map((check) => {
            const isFailed = check.status === 'failed';
            return (
              <View key={check.name} style={styles.checkItem}>
                <MaterialIcons
                  name={isFailed ? 'cancel' : 'check-circle'}
                  size={16}
                  color={isFailed ? colors.error : colors.success}
                />
                <Text
                  style={[
                    styles.checkLabel,
                    { color: isFailed ? colors.error : colors.success },
                  ]}
                >
                  {check.label}
                </Text>
              </View>
            );
          })}
        </Card>

        {/* Bloque de error de test legible */}
        {(activeTab === 'resumen' || activeTab === 'tests') && failedCheck ? (
          <View style={styles.errorCard}>
            <View style={styles.errorTitleRow}>
              <MaterialIcons name="bug-report" size={18} color={colors.onErrorContainer} />
              <Text style={styles.errorTitle}>
                {failedCheck.errorTitle ?? 'Fallo en suite de pruebas'}
              </Text>
            </View>
            <View style={styles.errorExcerptBox}>
              <Text style={styles.errorExcerptText}>
                {failedCheck.errorExcerpt ?? 'Error en ejecución de tests.'}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => void handleRequestFix()}
              style={styles.fixButton}
            >
              <MaterialIcons name="auto-fix-high" size={16} color={colors.primary} />
              <Text style={styles.fixButtonText}>Pedir al agente que lo arregle</Text>
            </Pressable>
          </View>
        ) : null}

        {activeTab === 'tests' && !failedCheck ? (
          <View style={styles.allGreenCard}>
            <MaterialIcons name="check-circle" size={18} color={colors.onSuccessContainer} />
            <Text style={styles.allGreenText}>
              Build, Lint y toda la suite de tests pasaron sin errores en esta rama.
            </Text>
          </View>
        ) : null}

        {/* Lista compacta de archivos modificados */}
        {activeTab === 'resumen' || activeTab === 'archivos' ? (
          <Card padded={false}>
            <View style={styles.filesHeader}>
              <Text style={styles.filesHeaderTitle}>
                Archivos modificados ({session.files.length})
              </Text>
              <Text style={styles.filesHeaderStats}>
                +{session.totalAdditions} / -{session.totalDeletions}
              </Text>
            </View>
            {session.files.map((file, idx) => {
              const selected = idx === selectedFileIndex;
              return (
                <Pressable
                  key={file.filename}
                  accessibilityRole="button"
                  onPress={() => setSelectedFileIndex(idx)}
                  style={[
                    styles.fileRow,
                    idx > 0 ? styles.rowDivider : null,
                    selected ? styles.fileRowSelected : null,
                  ]}
                >
                  <Text
                    style={[
                      styles.fileName,
                      selected ? { color: colors.onPrimaryTint } : null,
                    ]}
                    numberOfLines={1}
                  >
                    {file.filename}
                  </Text>
                  <Text
                    style={[
                      styles.fileStats,
                      file.deletions === 0 ? { color: colors.diffAddText } : null,
                    ]}
                  >
                    +{file.additions} / -{file.deletions}
                  </Text>
                </Pressable>
              );
            })}
          </Card>
        ) : null}

        {/* Visor de diff optimizado para 390px */}
        {(activeTab === 'resumen' || activeTab === 'archivos') && activeFile ? (
          <DiffViewer file={activeFile} />
        ) : null}
      </ScrollView>

      {/* Barra inferior de acciones */}
      <View
        style={[styles.dock, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}
      >
        <Button
          label="Descartar"
          variant="destructive"
          compact
          onPress={handleDiscard}
          style={styles.flexOne}
        />
        <Button
          label="Iterar"
          variant="secondary"
          compact
          onPress={() => router.back()}
          style={styles.flexOne}
        />
        <Button
          label="Crear PR"
          variant="primary"
          compact
          onPress={() => void handleCreatePr()}
          style={styles.flexOne}
        />
      </View>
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  headerTitles: {
    flex: 1,
  },
  headerTitle: {
    ...typography.headlineMd,
    color: colors.onSurface,
  },
  compareSlug: {
    ...typography.monoSm,
    color: colors.onSurfaceMuted,
  },
  content: {
    padding: spacing.pageX,
    gap: spacing.md,
    paddingBottom: spacing.xl,
  },
  tabsShell: {
    flexDirection: 'row',
    gap: spacing.xs,
    padding: spacing.xs,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceContainer,
  },
  tabItem: {
    flex: 1,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
    borderRadius: radii.sm,
    alignItems: 'center',
  },
  tabItemActive: {
    backgroundColor: colors.surfaceContainerLowest,
  },
  tabLabel: {
    ...typography.labelSm,
    color: colors.onSurfaceMuted,
  },
  tabLabelActive: {
    color: colors.onSurface,
  },
  checksBar: {
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  checkItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  checkLabel: {
    ...typography.labelSm,
  },
  errorCard: {
    backgroundColor: colors.errorContainer,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    borderRadius: radii.lg,
    padding: spacing.md,
    gap: spacing.sm,
  },
  errorTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  errorTitle: {
    ...typography.labelMd,
    color: colors.onErrorContainer,
  },
  errorExcerptBox: {
    backgroundColor: colors.surfaceContainerLowest,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    padding: spacing.sm,
  },
  errorExcerptText: {
    ...typography.monoSm,
    color: colors.onErrorContainer,
  },
  fixButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceContainerLowest,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
  },
  fixButtonText: {
    ...typography.labelMd,
    color: colors.onSurface,
  },
  allGreenCard: {
    backgroundColor: colors.successContainer,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    borderRadius: radii.lg,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  allGreenText: {
    ...typography.bodySm,
    color: colors.onSuccessContainer,
    flex: 1,
  },
  filesHeader: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.surfaceContainerLow,
    borderBottomWidth: 1,
    borderBottomColor: colors.outlineVariant,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  filesHeaderTitle: {
    ...typography.labelMd,
    color: colors.onSurface,
  },
  filesHeaderStats: {
    ...typography.monoSm,
    color: colors.onSurfaceMuted,
  },
  fileRow: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  fileRowSelected: {
    backgroundColor: colors.primaryTint,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: colors.outlineVariant,
  },
  fileName: {
    ...typography.monoSm,
    color: colors.onSurface,
    flex: 1,
  },
  fileStats: {
    ...typography.monoSm,
    color: colors.onSurfaceMuted,
  },
  dock: {
    backgroundColor: colors.surfaceContainerLowest,
    borderTopWidth: 1,
    borderTopColor: colors.outlineVariant,
    paddingHorizontal: spacing.pageX,
    paddingTop: spacing.md,
    flexDirection: 'row',
    gap: spacing.sm,
  },
});
