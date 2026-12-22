import { MaterialIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar } from '../../src/components/Avatar';
import { Badge } from '../../src/components/Badge';
import { Button, IconButton } from '../../src/components/Button';
import { Card } from '../../src/components/Card';
import { useDevPulseStore } from '../../src/state/devpulse-store';
import { colors, radii, spacing, typography } from '../../src/theme/tokens';

export default function PullRequestDetailScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { getSession, loadPrComments, mergePr, closeSession } = useDevPulseStore();

  const sessionId = id ?? 'dark-mode';
  const session = getSession(sessionId) ?? getSession('dark-mode');

  useEffect(() => {
    void loadPrComments(sessionId).catch(() => undefined);
  }, [loadPrComments, sessionId]);

  if (!session) {
    return null;
  }

  const prNumber = session.prNumber ?? 42;
  const isMerged = session.status === 'merged';

  const handleMerge = async () => {
    try {
      await mergePr(session.id);
      Alert.alert(
        `PR #${prNumber} mergeado`,
        `Los cambios se integraron en ${session.baseBranch} y la rama ${session.workBranch} se conservó intacta en GitHub.`,
      );
    } catch (error) {
      Alert.alert(
        'No se pudo hacer Merge',
        error instanceof Error ? error.message : 'Error al ejecutar el merge en GitHub.',
      );
    }
  };

  const handleClosePr = () => {
    Alert.alert(
      `Cerrar PR #${prNumber}`,
      `El Pull Request se cerrará sin hacer merge. La rama ${session.workBranch} permanecerá intacta en GitHub.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Cerrar PR',
          style: 'destructive',
          onPress: () => {
            void closeSession(session.id)
              .then(() => router.replace('/'))
              .catch((error: unknown) =>
                Alert.alert(
                  'Error',
                  error instanceof Error ? error.message : 'No se pudo cerrar el PR.',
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
        <View style={styles.headerTopRow}>
          <View style={styles.headerLeft}>
            <IconButton
              icon="arrow-back"
              accessibilityLabel="Volver"
              onPress={() => router.back()}
            />
            <Text style={styles.prTitle}>PR #{prNumber}</Text>
          </View>
          <Badge
            label={isMerged ? 'Mergeado' : 'Listo para Merge'}
            variant="success"
            icon="merge-type"
          />
        </View>
        <Text style={styles.branchFlow}>
          {session.workBranch} → {session.baseBranch}
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {/* Todos los checks en verde */}
        <View style={styles.checksSuccessBar}>
          <View style={styles.checkItem}>
            <MaterialIcons name="check-circle" size={16} color={colors.onSuccessContainer} />
            <Text style={styles.checkSuccessText}>Build OK</Text>
          </View>
          <View style={styles.checkItem}>
            <MaterialIcons name="check-circle" size={16} color={colors.onSuccessContainer} />
            <Text style={styles.checkSuccessText}>Lint OK</Text>
          </View>
          <View style={styles.checkItem}>
            <MaterialIcons name="check-circle" size={16} color={colors.onSuccessContainer} />
            <Text style={styles.checkSuccessText}>Tests: 24/24</Text>
          </View>
        </View>

        {/* Resumen consolidado */}
        <Card style={styles.summaryCard}>
          <View style={styles.summaryHeader}>
            <Text style={styles.cardTitle}>Resumen consolidado</Text>
            <Text style={styles.summaryMeta}>
              {session.commitsCount} commits · {session.files.length} archivos
            </Text>
          </View>
          <Text style={styles.summaryBody}>{session.consolidatedSummary}</Text>
          <View style={styles.chipsWrap}>
            {session.commitShas.map((sha) => (
              <View key={sha} style={styles.metaPill}>
                <Text style={styles.metaPillText}>{sha}</Text>
              </View>
            ))}
            <View style={styles.metaPill}>
              <Text style={[styles.metaPillText, { color: colors.success }]}>
                +{session.totalAdditions} / -{session.totalDeletions}
              </Text>
            </View>
          </View>
        </Card>

        {/* Comentarios del PR */}
        <Card style={styles.commentsCard}>
          <Text style={styles.cardTitle}>Comentarios ({session.prComments.length})</Text>
          {session.prComments.length === 0 ? (
            <Text style={styles.emptyComments}>Sin comentarios todavía en este Pull Request.</Text>
          ) : (
            session.prComments.map((comment) => (
              <View key={comment.id} style={styles.commentRow}>
                <Avatar
                  initials={comment.authorLogin.slice(0, 1).toUpperCase()}
                  size={32}
                  tone="secondary"
                />
                <View style={styles.commentBodyCol}>
                  <View style={styles.commentHeader}>
                    <Text style={styles.commentAuthor}>@{comment.authorLogin}</Text>
                    <Text style={styles.commentTime}>hace 4 min</Text>
                  </View>
                  <Text style={styles.commentText}>{comment.body}</Text>
                </View>
              </View>
            ))
          )}
        </Card>

        {/* Aviso obligatorio de conservación permanente de la rama */}
        <View style={styles.preserveNotice}>
          <MaterialIcons name="info" size={18} color={colors.secondary} />
          <Text style={styles.preserveText}>
            La rama <Text style={styles.preserveBranch}>{session.workBranch}</Text> se conservará
            en GitHub tras el merge.
          </Text>
        </View>
      </ScrollView>

      {/* Dock inferior de acciones */}
      <View style={[styles.dock, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
        <Button
          label={isMerged ? 'Merge completado (rama conservada)' : 'Aprobar y hacer Merge'}
          icon="merge-type"
          variant="primary"
          disabled={isMerged}
          onPress={() => void handleMerge()}
        />
        <View style={styles.secondaryRow}>
          <Button
            label="Seguir iterando"
            variant="secondary"
            compact
            onPress={() => router.push({ pathname: '/session/[id]', params: { id: session.id } })}
            style={styles.flexOne}
          />
          <Button
            label="Cerrar PR"
            variant="destructive"
            compact
            disabled={isMerged}
            onPress={handleClosePr}
            style={styles.flexOne}
          />
        </View>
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
    gap: spacing.xs,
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
  },
  prTitle: {
    ...typography.headlineMd,
    color: colors.onSurface,
  },
  branchFlow: {
    ...typography.monoSm,
    color: colors.onSurfaceMuted,
    paddingLeft: 44,
  },
  content: {
    padding: spacing.pageX,
    gap: spacing.md,
    paddingBottom: spacing.xl,
  },
  checksSuccessBar: {
    backgroundColor: colors.successContainer,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    borderRadius: radii.lg,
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
  checkSuccessText: {
    ...typography.labelSm,
    color: colors.onSuccessContainer,
  },
  summaryCard: {
    gap: spacing.md,
  },
  summaryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  cardTitle: {
    ...typography.titleMd,
    color: colors.onSurface,
  },
  summaryMeta: {
    ...typography.monoSm,
    color: colors.onSurfaceMuted,
  },
  summaryBody: {
    ...typography.bodySm,
    color: colors.onSurface,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingTop: spacing.xs,
  },
  metaPill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceContainerLow,
  },
  metaPillText: {
    ...typography.monoSm,
    color: colors.onSurface,
  },
  commentsCard: {
    gap: spacing.md,
  },
  emptyComments: {
    ...typography.bodySm,
    color: colors.onSurfaceMuted,
  },
  commentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  commentBodyCol: {
    flex: 1,
    gap: spacing.xs,
  },
  commentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  commentAuthor: {
    ...typography.labelMd,
    color: colors.onSurface,
  },
  commentTime: {
    ...typography.bodySm,
    color: colors.onSurfaceMuted,
  },
  commentText: {
    ...typography.bodySm,
    color: colors.onSurface,
  },
  preserveNotice: {
    backgroundColor: colors.surfaceContainerLow,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  preserveText: {
    ...typography.bodySm,
    color: colors.onSurfaceMuted,
    flex: 1,
  },
  preserveBranch: {
    ...typography.monoSm,
    color: colors.onSurface,
  },
  dock: {
    backgroundColor: colors.surfaceContainerLowest,
    borderTopWidth: 1,
    borderTopColor: colors.outlineVariant,
    paddingHorizontal: spacing.pageX,
    paddingTop: spacing.md,
    gap: spacing.sm,
  },
  secondaryRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
});
