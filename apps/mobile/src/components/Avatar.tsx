import { StyleSheet, Text, View } from 'react-native';
import { colors, radii, typography } from '../theme/tokens';

interface AvatarProps {
  readonly initials: string;
  readonly size?: number;
  readonly tone?: 'primary' | 'secondary' | 'neutral';
}

export function Avatar({ initials, size = 32, tone = 'primary' }: AvatarProps) {
  const palette =
    tone === 'primary'
      ? { bg: colors.primaryTint, fg: colors.onPrimaryTint }
      : tone === 'secondary'
        ? { bg: colors.secondaryContainer, fg: colors.onSecondaryContainer }
        : { bg: colors.surfaceContainer, fg: colors.onSurface };

  return (
    <View
      style={[
        styles.circle,
        {
          width: size,
          height: size,
          borderRadius: radii.full,
          backgroundColor: palette.bg,
        },
      ]}
    >
      <Text
        style={[
          styles.initials,
          { color: palette.fg, fontSize: Math.max(11, Math.round(size * 0.38)) },
        ]}
      >
        {initials}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  circle: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.outlineVariant,
  },
  initials: {
    ...typography.labelMd,
  },
});
