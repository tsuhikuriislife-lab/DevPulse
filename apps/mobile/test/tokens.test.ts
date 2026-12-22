import { PRESERVE_BRANCH_AFTER_MERGE, SESSION_STATUSES } from '@devpulse/shared';
import { describe, expect, it } from 'vitest';
import { colors, fontFamilies, radii, spacing, theme } from '../src/theme/tokens';

describe('apps/mobile DESIGN.md tokens', () => {
  it('matches the official DevPulse color tokens from docs/DESIGN.md', () => {
    expect(colors.primary).toBe('#95002A');
    expect(colors.primaryContainer).toBe('#BE123C');
    expect(colors.secondary).toBe('#006398');
    expect(colors.surface).toBe('#F9F9F9');
    expect(colors.surfaceContainerLowest).toBe('#FFFFFF');
    expect(colors.surfaceContainerLow).toBe('#F3F3F3');
    expect(colors.diffAddBg).toBe('#ECFDF5');
    expect(colors.diffAddText).toBe('#065F46');
    expect(colors.diffDelBg).toBe('#FEF2F2');
    expect(colors.diffDelText).toBe('#991B1B');
  });

  it('defines typography families, spacing grid, and radii accurately', () => {
    expect(fontFamilies.display).toBe('Plus Jakarta Sans');
    expect(fontFamilies.body).toBe('Inter');
    expect(fontFamilies.mono).toBe('JetBrains Mono');
    expect(spacing.pageX).toBe(16);
    expect(radii.lg).toBe(14);
    expect(radii.md).toBe(10);
    expect(radii.full).toBe(9999);
    expect(theme.typography.monoSm.fontSize).toBe(12);
  });

  it('imports shared contracts cleanly across workspaces', () => {
    expect(PRESERVE_BRANCH_AFTER_MERGE).toBe(true);
    expect(SESSION_STATUSES).toContain('ready_for_review');
  });
});
