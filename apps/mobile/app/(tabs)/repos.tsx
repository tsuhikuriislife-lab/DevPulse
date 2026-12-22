import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Avatar } from '../../src/components/Avatar';
import { Badge } from '../../src/components/Badge';
import { Button } from '../../src/components/Button';
import { Card } from '../../src/components/Card';
import { useDevPulseStore } from '../../src/state/devpulse-store';
import { colors, radii, spacing, typography } from '../../src/theme/tokens';

export default function ReposScreen() {
  const router = useRouter();
  const { mode, userProfile, repos, sessions, isBusy, syncRepositories } = useDevPulseStore();
  const [lastSyncedText, setLastSyncedText] = useState(
    mode === 'api' ? 'Conectado a GitHub vía DevPulse API' : 'Modo demo · conecta GitHub en Ajustes',
  );

  const handleSync = async () => {
    try {
      if (mode === 'api') {
        await syncRepositories();
        setLastSyncedText('Sincronizado con GitHub hace un instante');
      } else {
        setLastSyncedText('Modo demo actualizado (conecta GitHub para repos reales)');
      }
    } catch (error) {
      setLastSyncedText(error instanceof Error ? error.message : 'Error al sincronizar repos.');
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.header}>
        <View style={styles.brandRow}>
          <View style={styles.logoMark}>
            <MaterialIcons name="bolt" size={18} color={colors.onPrimary} />
          </View>
          <Text style={styles.headerTitle}>Repositorios</Text>
        </View>
        <Avatar
          initials={(userProfile?.githubLogin ?? 'M').slice(0, 1).toUpperCase()}
          size={32}
          tone="primary"
        />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.syncRow}>
          <Text style={styles.syncCaption} numberOfLines={1}>
            {lastSyncedText}
          </Text>
          <Pressable
            accessibilityRole="button"
            disabled={isBusy}
            onPress={() => void handleSync()}
            style={styles.syncPill}
          >
            <MaterialIcons name="sync" size={15} color={colors.secondary} />
            <Text style={styles.syncPillText}>{isBusy ? 'Sincronizando...' : 'Sincronizar'}</Text>
          </Pressable>
        </View>

        {repos.map((repo) => {
          const activeCount = sessions.filter(
            (s) => s.repositoryFullName === repo.fullName && s.status !== 'merged' && s.status !== 'closed',
          ).length;

          return (
            <Card key={repo.id} style={styles.repoCard}>
              <View style={styles.repoTopRow}>
                <View style={styles.repoInfo}>
                  <Text style={styles.repoSlug}>{repo.fullName}</Text>
                  <View style={styles.metaRow}>
                    <MaterialIcons name="call-split" size={14} color={colors.onSurfaceMuted} />
                    <Text style={styles.metaText}>
                      Base: {repo.defaultBranch} · {activeCount}{' '}
                      {activeCount === 1 ? 'sesión activa' : 'sesiones activas'}
                    </Text>
                  </View>
                </View>
                <Badge
                  label={repo.workflowConfigured ? 'Configurado' : 'Pendiente configurar'}
                  variant={repo.workflowConfigured ? 'success' : 'warning'}
                />
              </View>

              <View style={styles.repoFooter}>
                <Text style={styles.workflowPath}>.github/workflows/devpulse.yml</Text>
                <Button
                  label="Nueva sesión"
                  icon="add"
                  compact
                  variant={repo.workflowConfigured ? 'primary' : 'secondary'}
                  onPress={() =>
                    router.push({ pathname: '/new-session', params: { repo: repo.fullName } })
                  }
                />
              </View>
            </Card>
          );
        })}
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
    gap: spacing.md,
    paddingBottom: spacing['2xl'],
  },
  syncRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  syncCaption: {
    ...typography.bodySm,
    color: colors.onSurfaceMuted,
  },
  syncPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.full,
    backgroundColor: colors.secondaryContainer,
  },
  syncPillText: {
    ...typography.labelSm,
    color: colors.onSecondaryContainer,
  },
  repoCard: {
    gap: spacing.md,
  },
  repoTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  repoInfo: {
    flex: 1,
    gap: spacing.xs,
  },
  repoSlug: {
    ...typography.monoMd,
    color: colors.onSurface,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  metaText: {
    ...typography.bodySm,
    color: colors.onSurfaceMuted,
  },
  repoFooter: {
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.outlineVariant,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  workflowPath: {
    ...typography.monoSm,
    color: colors.onSurfaceMuted,
    flexShrink: 1,
  },
});
