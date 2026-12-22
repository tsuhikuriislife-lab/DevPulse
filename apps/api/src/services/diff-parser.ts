import type { DiffFileStatus, DiffHunk, DiffLine } from '@devpulse/shared';

const HUNK_HEADER_REGEX = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/**
 * Parsea un patch en formato unified diff de la API Compare de GitHub
 * a hunks estructurados y ligeros para el visor móvil de 390px.
 */
export function parseUnifiedPatch(patch: string | undefined | null): DiffHunk[] {
  if (!patch || patch.trim().length === 0) {
    return [];
  }

  const hunks: DiffHunk[] = [];
  let currentHunk: { header: string; lines: DiffLine[] } | null = null;
  let oldLine = 0;
  let newLine = 0;

  for (const rawLine of patch.split(/\r?\n/)) {
    const headerMatch = HUNK_HEADER_REGEX.exec(rawLine);
    if (headerMatch) {
      if (currentHunk) {
        hunks.push(currentHunk);
      }
      oldLine = Number.parseInt(headerMatch[1] ?? '0', 10);
      newLine = Number.parseInt(headerMatch[2] ?? '0', 10);
      currentHunk = {
        header: rawLine,
        lines: [],
      };
      continue;
    }

    if (!currentHunk) {
      continue;
    }

    if (rawLine.startsWith('+')) {
      currentHunk.lines.push({
        type: 'addition',
        content: rawLine.slice(1),
        oldLineNumber: null,
        newLineNumber: newLine,
      });
      newLine += 1;
    } else if (rawLine.startsWith('-')) {
      currentHunk.lines.push({
        type: 'deletion',
        content: rawLine.slice(1),
        oldLineNumber: oldLine,
        newLineNumber: null,
      });
      oldLine += 1;
    } else if (rawLine.startsWith('\\')) {
      currentHunk.lines.push({
        type: 'meta',
        content: rawLine,
        oldLineNumber: null,
        newLineNumber: null,
      });
    } else {
      const content = rawLine.startsWith(' ') ? rawLine.slice(1) : rawLine;
      currentHunk.lines.push({
        type: 'context',
        content,
        oldLineNumber: oldLine,
        newLineNumber: newLine,
      });
      oldLine += 1;
      newLine += 1;
    }
  }

  if (currentHunk) {
    hunks.push(currentHunk);
  }

  return hunks;
}

export function normalizeGithubFileStatus(status: string | undefined): DiffFileStatus {
  switch (status) {
    case 'added':
      return 'added';
    case 'removed':
      return 'removed';
    case 'renamed':
      return 'renamed';
    default:
      return 'modified';
  }
}
