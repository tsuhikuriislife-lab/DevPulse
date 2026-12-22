import type { DiffFile } from '@devpulse/shared';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors, radii, spacing, typography } from '../theme/tokens';

interface DiffViewerProps {
  readonly file: DiffFile;
}

export function DiffViewer({ file }: DiffViewerProps) {
  const firstHunk = file.hunks[0];

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.filename} numberOfLines={1}>
          {file.filename}
        </Text>
        {firstHunk ? (
          <Text style={styles.hunkHeader} numberOfLines={1}>
            {firstHunk.header}
          </Text>
        ) : null}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={styles.codeBlock}>
          {file.hunks.map((hunk, hunkIdx) => (
            <View key={`${hunk.header}-${hunkIdx}`}>
              {hunkIdx > 0 ? (
                <View style={styles.separatorRow}>
                  <Text style={styles.hunkHeader}>{hunk.header}</Text>
                </View>
              ) : null}
              {hunk.lines.map((line, lineIdx) => {
                const isAdd = line.type === 'addition';
                const isDel = line.type === 'deletion';
                const rowBg = isAdd
                  ? colors.diffAddBg
                  : isDel
                    ? colors.diffDelBg
                    : colors.surfaceContainerLowest;
                const textColor = isAdd
                  ? colors.diffAddText
                  : isDel
                    ? colors.diffDelText
                    : colors.onSurfaceMuted;
                const gutter = isAdd
                  ? '+'
                  : isDel
                    ? '-'
                    : String(line.newLineNumber ?? line.oldLineNumber ?? '');

                return (
                  <View key={`${hunkIdx}-${lineIdx}`} style={[styles.lineRow, { backgroundColor: rowBg }]}>
                    <Text style={[styles.gutter, { color: textColor }]}>{gutter}</Text>
                    <Text style={[styles.codeText, { color: textColor }]}>{line.content}</Text>
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.surfaceContainerLowest,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    borderRadius: radii.lg,
    overflow: 'hidden',
  },
  header: {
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
  filename: {
    ...typography.monoSm,
    color: colors.onSurface,
    flexShrink: 1,
  },
  hunkHeader: {
    ...typography.monoSm,
    color: colors.onSurfaceMuted,
  },
  codeBlock: {
    minWidth: '100%',
  },
  separatorRow: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    backgroundColor: colors.surfaceContainerLow,
  },
  lineRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    gap: spacing.sm,
  },
  gutter: {
    ...typography.monoSm,
    width: 24,
    textAlign: 'right',
  },
  codeText: {
    ...typography.monoSm,
  },
});
