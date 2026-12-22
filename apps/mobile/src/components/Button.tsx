import { MaterialIcons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import { colors, radii, spacing, typography } from '../theme/tokens';

export type ButtonVariant = 'primary' | 'secondary' | 'destructive' | 'tint';

interface ButtonProps {
  readonly label: string;
  readonly onPress: () => void;
  readonly variant?: ButtonVariant;
  readonly icon?: ComponentProps<typeof MaterialIcons>['name'];
  readonly disabled?: boolean;
  readonly compact?: boolean;
  readonly style?: StyleProp<ViewStyle>;
}

const VARIANT_CONFIG: Record<
  ButtonVariant,
  { bg: string; pressedBg: string; fg: string; borderColor?: string }
> = {
  primary: {
    bg: colors.primary,
    pressedBg: colors.primaryContainer,
    fg: colors.onPrimary,
  },
  secondary: {
    bg: colors.surfaceContainerLowest,
    pressedBg: colors.surfaceContainerLow,
    fg: colors.onSurface,
    borderColor: colors.outlineVariant,
  },
  destructive: {
    bg: colors.errorContainer,
    pressedBg: '#FBC7C1',
    fg: colors.onErrorContainer,
  },
  tint: {
    bg: colors.primaryTint,
    pressedBg: '#FCD9D7',
    fg: colors.onPrimaryTint,
    borderColor: colors.primary,
  },
};

export function Button({
  label,
  onPress,
  variant = 'primary',
  icon,
  disabled = false,
  compact = false,
  style,
}: ButtonProps) {
  const palette = VARIANT_CONFIG[variant];

  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        compact ? styles.compact : styles.regular,
        {
          backgroundColor: pressed ? palette.pressedBg : palette.bg,
          borderColor: palette.borderColor ?? 'transparent',
          borderWidth: palette.borderColor ? 1 : 0,
          opacity: disabled ? 0.55 : 1,
        },
        style,
      ]}
    >
      {icon ? <MaterialIcons name={icon} size={compact ? 16 : 18} color={palette.fg} /> : null}
      <Text style={[compact ? typography.labelMd : typography.labelLg, { color: palette.fg }]}>
        {label}
      </Text>
    </Pressable>
  );
}

interface IconButtonProps {
  readonly icon: ComponentProps<typeof MaterialIcons>['name'];
  readonly accessibilityLabel: string;
  readonly onPress: () => void;
  readonly tone?: 'surface' | 'primary' | 'primaryTint';
  readonly size?: number;
}

export function IconButton({
  icon,
  accessibilityLabel,
  onPress,
  tone = 'surface',
  size = 36,
}: IconButtonProps) {
  const palette =
    tone === 'primary'
      ? { bg: colors.primary, pressedBg: colors.primaryContainer, fg: colors.onPrimary, border: false }
      : tone === 'primaryTint'
        ? { bg: colors.primaryTint, pressedBg: '#FCD9D7', fg: colors.onPrimaryTint, border: false }
        : {
            bg: colors.surfaceContainerLowest,
            pressedBg: colors.surfaceContainerLow,
            fg: colors.onSurface,
            border: true,
          };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [
        styles.iconButton,
        {
          width: size,
          height: size,
          borderRadius: radii.full,
          backgroundColor: pressed ? palette.pressedBg : palette.bg,
          borderWidth: palette.border ? 1 : 0,
          borderColor: colors.outlineVariant,
        },
      ]}
    >
      <MaterialIcons name={icon} size={18} color={palette.fg} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radii.md,
  },
  regular: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  compact: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
  iconButton: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
