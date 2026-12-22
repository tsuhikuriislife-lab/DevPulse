import type { SessionFilter, SessionStatus } from '@devpulse/shared';
import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Avatar } from '../../src/components/Avatar';
import { Badge, type BadgeVariant } from '../../src/components/Badge';
import { IconButton } from '../../src/components/Button';
import type { DemoSession } from '../../src/state/demo-data';
import { useDevPulseStore } from '../../src/state/devpulse-store';
import { colors, radii, spacing, typography } from '../../src/theme/tokens';

const FILTER_OPTIONS: readonly { readonly id: SessionFilter; readonly label: string }[] = [
  { id: 'all', label: 'Todas' },
  { id: 'running', label: 'En curso' },
  { id: 'review', label: 'Revisar' },
  { id: 'error', label: 'Error' },
  { id: 'pr_open', label: 'PR abierto' },
];

function getStatusBadge(status: SessionStatus): { label: string; variant: BadgeVariant } {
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

function matchesFilter(session: DemoSession, filter: SessionFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'running':
      return session.status === 'running';
    case 'review':
      return session.status === 'ready_for_review';
    case 'error':
      return session.status === 'needs_fix';
    case 'pr_open':
      return session.status === 'pr_open';
  }
}

export default function SessionsScreen() {
  const router = useRouter();
  const { mode, userProfile, sessions, isBusy, refreshAll } = useDevPulseStore();
  const [selectedFilter, setSelectedFilter] = useState<SessionFilter>('all');

  const filteredSessions = useMemo(
    () => sessions.filter((session) => matchesFilter(session, selectedFilter)),
    [sessions, selectedFilter],
  );

  const initials = (userProfile?.githubLogin ?? 'M').slice(0, 1).toUpperCase();

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      {/* Cabecera */}
      <View style={styles.header}>
        <View style={styles.brandRow}>
          <View style={styles.logoMark}>
            <MaterialIcons name="bolt" size={18} color={colors.onPrimary} />
          </View>
          <Text style={styles.brandTitle}>DevPulse</Text>
        </View>
        <View style={styles.headerActions}>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/connect')}
            style={[
              styles.connectionPill,
              mode === 'api' ? styles.connectionPillLive : styles.connectionPillDemo,
            ]}
          >
            <View
              style={[
                styles.connectionDot,
                { backgroundColor: mode === 'api' ? colors.success : colors.warning },
              ]}
            />
            <Text
              style={[
                styles.connectionText,
                { color: mode === 'api' ? colors.onSuccessContainer : colors.onWarningContainer },
              ]}
            >
              {mode === 'api' ? 'En línea' : 'Sin sesión'}
            </Text>
          </Pressable>
          <Avatar initials={initials} size={32} tone="primary" />
          <IconButton
            icon="settings"
            accessibilityLabel="Ajustes"
            onPress={() => router.push('/(tabs)/settings')}
          />
        </View>
      </View>

      {/* Filtros horizontales */}
      <View style={styles.filterContainer}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterStrip}
        >
          {FILTER_OPTIONS.map((option) => {
            const isSelected = option.id === selectedFilter;
            return (
              <Pressable
                key={option.id}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                onPress={() => setSelectedFilter(option.id)}
                style={[styles.filterChip, isSelected ? styles.filterChipActive : styles.filterChipIdle]}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    isSelected ? styles.filterChipTextActive : styles.filterChipTextIdle,
                  ]}
                >
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* Lista de sesiones */}
      <FlatList
        data={filteredSessions}
        keyExtractor={(item) => item.id}
        refreshing={isBusy}
        onRefresh={() => void refreshAll()}
        contentContainerStyle={styles.listContent}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <MaterialIcons name="terminal" size={28} color={colors.onSurfaceMuted} />
            <Text style={styles.emptyTitle}>Sin sesiones en este filtro</Text>
            <Text style={styles.emptyBody}>
              Cambia el filtro o inicia una nueva sesión con el botón inferior.
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const badge = getStatusBadge(item.status);
          return (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                if (item.status === 'pr_open' && item.prNumber !== null) {
                  router.push({ pathname: '/pr/[id]', params: { id: item.id } });
                } else {
                  router.push({ pathname: '/session/[id]', params: { id: item.id } });
                }
              }}
              style={({ pressed }) => [
                styles.sessionCard,
                pressed ? styles.sessionCardPressed : null,
              ]}
            >
              <View style={styles.cardHeader}>
                <View style={styles.repoMeta}>
                  <Text style={styles.repoSlug} numberOfLines={1}>
                    {item.repositoryFullName}
                  </Text>
                  <View style={styles.branchRow}>
                    <MaterialIcons name="call-split" size={14} color={colors.onSurfaceMuted} />
                    <Text style={styles.branchName} numberOfLines={1}>
                      {item.workBranch}
                    </Text>
                  </View>
                </View>
                <Badge label={badge.label} variant={badge.variant} />
              </View>

              <Text style={styles.cardDescription}>{item.description}</Text>

              <View style={styles.cardFooter}>
                <Text style={styles.commitsText}>
                  {item.commitsCount} {item.commitsCount === 1 ? 'commit' : 'commits'}
                </Text>
                <View style={styles.testStatusRow}>
                  <MaterialIcons
                    name={item.testsFailed ? 'cancel' : 'check-circle'}
                    size={15}
                    color={item.testsFailed ? colors.error : colors.success}
                  />
                  <Text
                    style={[
                      styles.testStatusText,
                      { color: item.testsFailed ? colors.error : colors.success },
                    ]}
                  >
                    {item.testsBadgeText}
                  </Text>
                </View>
              </View>
            </Pressable>
          );
        }}
      />

      {/* FAB flotante "+ Nueva sesión" */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Nueva sesión"
        onPress={() => router.push('/new-session')}
        style={({ pressed }) => [styles.fab, pressed ? styles.fabPressed : null]}
      >
        <MaterialIcons name="add" size={20} color={colors.onPrimary} />
        <Text style={styles.fabLabel}>Nueva sesión</Text>
      </Pressable>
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
    backgroundColor: colors.surface,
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
  brandTitle: {
    ...typography.headlineLgMobile,
    color: colors.onSurface,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  connectionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    borderRadius: radii.full,
  },
  connectionPillLive: {
    backgroundColor: colors.successContainer,
  },
  connectionPillDemo: {
    backgroundColor: colors.warningContainer,
  },
  connectionDot: {
    width: 7,
    height: 7,
    borderRadius: radii.full,
  },
  connectionText: {
    ...typography.labelSm,
  },
  filterContainer: {
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  filterStrip: {
    paddingHorizontal: spacing.pageX,
    gap: spacing.sm,
    paddingBottom: spacing.xs,
  },
  filterChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radii.full,
  },
  filterChipActive: {
    backgroundColor: colors.inverseSurface,
    borderWidth: 1,
    borderColor: colors.inverseSurface,
  },
  filterChipIdle: {
    backgroundColor: colors.surfaceContainerLowest,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
  },
  filterChipText: {
    ...typography.labelMd,
  },
  filterChipTextActive: {
    color: colors.inverseOnSurface,
  },
  filterChipTextIdle: {
    color: colors.onSurfaceMuted,
  },
  listContent: {
    paddingHorizontal: spacing.pageX,
    paddingTop: spacing.xs,
    paddingBottom: 96,
  },
  separator: {
    height: spacing.md,
  },
  sessionCard: {
    backgroundColor: colors.surfaceContainerLowest,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    borderRadius: radii.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  sessionCardPressed: {
    borderColor: colors.primary,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  repoMeta: {
    flex: 1,
    gap: spacing.xs,
  },
  repoSlug: {
    ...typography.monoMd,
    color: colors.onSurface,
  },
  branchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  branchName: {
    ...typography.monoSm,
    color: colors.onSurfaceMuted,
    flexShrink: 1,
  },
  cardDescription: {
    ...typography.bodySm,
    color: colors.onSurfaceMuted,
  },
  cardFooter: {
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.outlineVariant,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  commitsText: {
    ...typography.monoSm,
    color: colors.onSurfaceMuted,
  },
  testStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  testStatusText: {
    ...typography.labelSm,
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: spacing['2xl'],
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
  },
  emptyTitle: {
    ...typography.titleMd,
    color: colors.onSurface,
  },
  emptyBody: {
    ...typography.bodySm,
    color: colors.onSurfaceMuted,
    textAlign: 'center',
  },
  fab: {
    position: 'absolute',
    right: spacing.pageX,
    bottom: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radii.full,
    backgroundColor: colors.primary,
    elevation: 5,
    shadowColor: '#000000',
    shadowOpacity: 0.16,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  fabPressed: {
    backgroundColor: colors.primaryContainer,
  },
  fabLabel: {
    ...typography.labelLg,
    color: colors.onPrimary,
  },
});
