import {
  REASONING_EFFORT_OPTIONS,
  getLlmModelOption,
  getLlmProviderOption,
  type LlmProviderName,
  type ReasoningEffort,
} from '@devpulse/shared';
import { MaterialIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Badge } from './Badge';
import { colors, radii, spacing, typography } from '../theme/tokens';

interface ModelEffortSelectorProps {
  readonly provider: LlmProviderName;
  readonly modelId: string;
  readonly effort: ReasoningEffort;
  readonly onChangeModel: (modelId: string) => void;
  readonly onChangeEffort: (effort: ReasoningEffort) => void;
  readonly compact?: boolean;
}

export function ModelEffortSelector({
  provider,
  modelId,
  effort,
  onChangeModel,
  onChangeEffort,
  compact = false,
}: ModelEffortSelectorProps) {
  const providerOption = getLlmProviderOption(provider);
  const activeModel = getLlmModelOption(provider, modelId);
  const isCustomModel = activeModel === undefined && modelId.trim().length > 0;
  const supportsEffort = activeModel?.supportsEffort === true;
  const [customInput, setCustomInput] = useState(isCustomModel ? modelId : '');

  const handleApplyCustomModel = () => {
    const trimmed = customInput.trim();
    if (trimmed.length === 0) {
      return;
    }
    onChangeModel(trimmed);
  };

  return (
    <View style={styles.root}>
      {/* Selector de modelo */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={styles.label}>Modelo ({providerOption.shortLabel})</Text>
          <Text style={styles.subLabel}>{providerOption.subtitle}</Text>
        </View>

        <View style={styles.modelList}>
          {providerOption.models.map((model) => {
            const selected = model.id === modelId;
            return (
              <Pressable
                key={model.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => onChangeModel(model.id)}
                style={[
                  styles.modelOption,
                  compact ? styles.modelOptionCompact : null,
                  selected ? styles.modelOptionActive : null,
                ]}
              >
                <View style={styles.modelInfo}>
                  <View style={styles.modelLabelRow}>
                    <Text
                      style={[
                        styles.modelLabel,
                        selected ? styles.modelLabelActive : null,
                      ]}
                    >
                      {model.label}
                    </Text>
                    {model.tag ? (
                      <Badge
                        label={model.tag}
                        variant={selected ? 'primaryTint' : 'neutral'}
                      />
                    ) : null}
                  </View>
                  <Text style={styles.modelId}>{model.id}</Text>
                </View>
                <MaterialIcons
                  name={selected ? 'check-circle' : 'radio-button-unchecked'}
                  size={20}
                  color={selected ? colors.primary : colors.outline}
                />
              </Pressable>
            );
          })}
        </View>

        {/* Modelo personalizado */}
        <View style={styles.customBox}>
          <View style={styles.customHeader}>
            <Text style={styles.customLabel}>Otro modelo (ID exacto)</Text>
            {isCustomModel ? <Badge label="Personalizado" variant="primaryTint" /> : null}
          </View>
          <View style={styles.customRow}>
            <TextInput
              value={customInput}
              onChangeText={setCustomInput}
              placeholder={`Ej: ${providerOption.defaultModel}`}
              placeholderTextColor={colors.outline}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="done"
              onSubmitEditing={handleApplyCustomModel}
              style={styles.customInput}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Usar modelo personalizado"
              disabled={customInput.trim().length === 0}
              onPress={handleApplyCustomModel}
              style={[
                styles.customBtn,
                customInput.trim().length === 0 ? styles.customBtnDisabled : null,
              ]}
            >
              <Text style={styles.customBtnText}>Usar</Text>
            </Pressable>
          </View>
          {isCustomModel ? (
            <Text style={styles.modelId}>Activo: {modelId}</Text>
          ) : null}
        </View>
      </View>

      {/* Selector de esfuerzo */}
      <View style={[styles.section, styles.divider]}>
        <View style={styles.sectionHeader}>
          <Text style={styles.label}>Esfuerzo de razonamiento</Text>
          {supportsEffort ? (
            <Badge
              label={
                REASONING_EFFORT_OPTIONS.find((opt) => opt.id === effort)?.label ?? 'Medio'
              }
              variant="primaryTint"
            />
          ) : (
            <Badge label="Fijo" variant="neutral" />
          )}
        </View>

        {supportsEffort ? (
          <View style={styles.effortRow}>
            {REASONING_EFFORT_OPTIONS.map((option) => {
              const selected = option.id === effort;
              return (
                <Pressable
                  key={option.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => onChangeEffort(option.id)}
                  style={[
                    styles.effortOption,
                    selected ? styles.effortOptionActive : null,
                  ]}
                >
                  <Text
                    style={[
                      styles.effortLabel,
                      selected ? styles.effortLabelActive : null,
                    ]}
                  >
                    {option.label}
                  </Text>
                  {!compact ? (
                    <Text style={styles.effortDesc} numberOfLines={2}>
                      {option.description}
                    </Text>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        ) : (
          <Text style={styles.helperText}>
            {activeModel?.label ?? modelId} no expone esfuerzo de razonamiento configurable.
          </Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: spacing.md,
  },
  section: {
    gap: spacing.sm,
  },
  divider: {
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.outlineVariant,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  label: {
    ...typography.labelMd,
    color: colors.onSurface,
  },
  subLabel: {
    ...typography.bodySm,
    color: colors.onSurfaceMuted,
    flexShrink: 1,
  },
  modelList: {
    gap: spacing.xs + 2,
  },
  modelOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    backgroundColor: colors.surface,
  },
  modelOptionCompact: {
    paddingVertical: spacing.sm,
  },
  modelOptionActive: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceContainerLow,
  },
  modelInfo: {
    flex: 1,
    gap: 2,
  },
  modelLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  modelLabel: {
    ...typography.bodyMd,
    color: colors.onSurface,
  },
  modelLabelActive: {
    ...typography.titleMd,
    color: colors.primary,
  },
  modelId: {
    ...typography.monoSm,
    color: colors.onSurfaceMuted,
  },
  customBox: {
    marginTop: spacing.xs,
    gap: spacing.xs,
  },
  customHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  customLabel: {
    ...typography.labelSm,
    color: colors.onSurfaceMuted,
  },
  customRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  customInput: {
    ...typography.monoSm,
    color: colors.onSurface,
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  customBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
  },
  customBtnDisabled: {
    opacity: 0.45,
  },
  customBtnText: {
    ...typography.labelSm,
    color: colors.onPrimary,
  },
  effortRow: {
    flexDirection: 'row',
    gap: spacing.xs + 2,
  },
  effortOption: {
    flex: 1,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm + 2,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    backgroundColor: colors.surface,
    alignItems: 'center',
    gap: 2,
  },
  effortOptionActive: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceContainerLow,
  },
  effortLabel: {
    ...typography.labelMd,
    color: colors.onSurface,
  },
  effortLabelActive: {
    color: colors.primary,
  },
  effortDesc: {
    ...typography.bodySm,
    color: colors.onSurfaceMuted,
    textAlign: 'center',
    fontSize: 11,
    lineHeight: 14,
  },
  helperText: {
    ...typography.bodySm,
    color: colors.onSurfaceMuted,
  },
});
