import { Pressable, StyleSheet, View } from 'react-native';
import { colors, radii } from '../theme/tokens';

interface SwitchControlProps {
  readonly value: boolean;
  readonly onValueChange?: (next: boolean) => void;
  readonly disabled?: boolean;
  readonly accessibilityLabel: string;
}

export function SwitchControl({
  value,
  onValueChange,
  disabled = false,
  accessibilityLabel,
}: SwitchControlProps) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={() => onValueChange?.(!value)}
      style={[
        styles.track,
        {
          backgroundColor: value ? colors.primary : colors.surfaceContainerHighest,
          justifyContent: value ? 'flex-end' : 'flex-start',
          opacity: disabled ? 0.65 : 1,
        },
      ]}
    >
      <View style={styles.thumb} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: {
    width: 44,
    height: 24,
    borderRadius: radii.full,
    padding: 4,
    flexDirection: 'row',
    alignItems: 'center',
  },
  thumb: {
    width: 16,
    height: 16,
    borderRadius: radii.full,
    backgroundColor: colors.onPrimary,
  },
});
