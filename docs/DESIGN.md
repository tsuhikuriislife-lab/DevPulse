---
name: "DevPulse Design System"
description: "Crisp, developer-focused mobile design system for DevPulse combining high-legibility typography, neutral surfaces, and decisive crimson and sky accents."
---

## Overview

DevPulse is a mobile-first developer workspace built with React Native / Expo for reviewing agentic coding sessions, inspecting diffs, and shipping pull requests from anywhere. The visual language is **Crisp & Technical**: high-contrast neutral light surfaces keep code diffs, commit hashes, and test logs effortless to scan in daylight, while decisive crimson (`#95002A` / `#BE123C`) and sky (`#006398`) accents direct attention to primary actions, active branches, and interactive controls.

## Colors

Light mode is the default polarity. Neutral surfaces step cleanly from `#FFFFFF` cards over `#F9F9F9` canvas to `#F3F3F3` recessed containers. Status colors (`success`, `warning`, `error`) and diff highlights (`diff-add`, `diff-del`) carry semantic state only—never decorative flair.

```yaml
colors:
  success: "#15803D"
  on-success: "#FFFFFF"
  success-container: "#DCFCE7"
  on-success-container: "#14532D"
  warning: "#B45309"
  on-warning: "#FFFFFF"
  warning-container: "#FEF3C7"
  on-warning-container: "#78350F"
  diff-add-bg: "#ECFDF5"
  diff-add-text: "#065F46"
  diff-del-bg: "#FEF2F2"
  diff-del-text: "#991B1B"
  light:
    primary: "#95002A"
    on-primary: "#FFFFFF"
    primary-container: "#BE123C"
    on-primary-container: "#FFFFFF"
    primary-tint: "#FFEDEC"
    on-primary-tint: "#67001B"
    secondary: "#006398"
    on-secondary: "#FFFFFF"
    secondary-container: "#E7F2FF"
    on-secondary-container: "#003351"
    tertiary: "#00524B"
    on-tertiary: "#FFFFFF"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    surface: "#F9F9F9"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F3F3F3"
    surface-container: "#EEEEEE"
    surface-container-high: "#E8E8E8"
    surface-container-highest: "#E2E2E2"
    on-surface: "#1A1C1C"
    on-surface-muted: "#5D5F5F"
    outline: "#767777"
    outline-variant: "#E2E2E2"
    inverse-surface: "#1A1C1C"
    inverse-on-surface: "#F3F3F3"
```

## Typography

**Plus Jakarta Sans** anchors screen titles and section headers with geometric clarity; **Inter** handles UI copy, summaries, and controls; **JetBrains Mono** renders repository slugs, branch names, commit SHAs, test assertions, and mobile code diffs with tabular precision.

```yaml
typography:
  headline-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 30px
    letterSpacing: -0.4px
  headline-lg-mobile:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 22px
    fontWeight: 700
    lineHeight: 28px
    letterSpacing: -0.3px
  headline-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 18px
    fontWeight: 700
    lineHeight: 24px
    letterSpacing: -0.2px
  title-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: -0.1px
  body-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0px
  label-md:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 14px
    letterSpacing: 0.2px
  mono-md:
    fontFamily: "JetBrains Mono"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "JetBrains Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 17px
    letterSpacing: 0px
```

## Layout & Spacing

Mobile-first `390px` portrait layout with `16px` horizontal page padding and a `4px` base grid. Cards stack with `12px` vertical gaps; internal card padding is `14px`–`16px`. Sticky headers and bottom action docks reserve explicit vertical clearance so scrolled content never hides behind floating controls.

```yaml
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  2xl: 32px
  page-x: 16px
```

## Elevation & Depth

Surfaces rely on crisp `1px` neutral borders (`outline-variant`) and subtle tonal separation (`surface-container-lowest` cards on `surface`) rather than heavy drop shadows. Only floating primary buttons and sticky bottom docks carry a light ambient shadow to signal persistent layering.

## Shapes

Cards use `14px` corners (`rounded-lg`), inputs and code blocks use `10px` (`rounded-md`), buttons use `10px` (`rounded-md`), and filter chips and status badges use full pill geometry (`rounded-full`).

```yaml
rounded:
  xs: 4px
  sm: 8px
  md: 10px
  lg: 14px
  xl: 18px
  full: 9999px
```

## Motion & Micro-interaction

Transitions are immediate and mechanical. Button presses and chip toggles respond in `100ms`; tab switches and drawer reveals settle in `200ms` with ease-out deceleration. Only `transform`, `opacity`, and color properties animate.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
```

## Voice & Content Strategy

All UI copy is in **Spanish**, direct, and developer-native. Use sentence case for headings and buttons ("Iniciar sesión", "Revisar cambios", "Aprobar y hacer Merge"). Keep technical identifiers (`mateo/simap-api`, `feat/filtro-fechas`, `a3f91c2`, `ReportFilter.test.ts:42`) in monospace without translating code symbols. Actions name concrete outcomes rather than generic labels.

## Components (Stitch reference)

- **Badge**: `badge-numeric`, `badge-dot`
- **Button**: `button-primary`, `button-icon`, `button-with-icon`
- **Card**: `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field**: `input-field-text`, `input-field-icon`
- **Tabs**: `tabs-horizontal`, `tabs-with-icon`
