import { MaterialIcons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, radii, spacing, typography } from '../theme/tokens';

export type BadgeVariant = 'error' | 'success' | 'warning' | 'status' | 'neutral' | 'primaryTint';

interface BadgeProps {
  readonly label: string;
  readonly variant: BadgeVariant;
  readonly icon?: ComponentProps<typeof MaterialIcons>['name'];
}

const VARIANT_STYLES: Record<BadgeVariant, { bg: string; fg: string }> = {
  error: { bg: colors.errorContainer, fg: colors.onErrorContainer },
  success: { bg: colors.successContainer, fg: colors.onSuccessContainer },
  warning: { bg: colors.warningContainer, fg: colors.onWarningContainer },
  status: { bg: colors.secondaryContainer, fg: colors.onSecondaryContainer },
  neutral: { bg: colors.surfaceContainer, fg: colors.onSurfaceMuted },
  primaryTint: { bg: colors.primaryTint, fg: colors.onPrimaryTint },
};

export function Badge({ label, variant, icon }: BadgeProps) {
  const palette = VARIANT_STYLES[variant];

  return (
    <View style={[styles.badge, { backgroundColor: palette.bg }]}>
      {icon ? <MaterialIcons name={icon} size={13} color={palette.fg} /> : null}
      <Text style={[styles.text, { color: palette.fg }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.full,
    alignSelf: 'flex-start',
  },
  text: {
    ...typography.labelSm,
  },
});
