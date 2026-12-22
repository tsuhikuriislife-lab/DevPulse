import fs from 'node:fs';
import path from 'node:path';
import type { RunnerContextPackage } from '@devpulse/shared';

const MAX_REPO_DOC_CHARS = 6000;

export interface RepoGuidelines {
  readonly filesRead: readonly string[];
  readonly combinedText: string;
}

/**
 * Lee automáticamente los archivos de convenciones del repositorio objetivo
 * (`AGENTS.md`, `CLAUDE.md`, `README.md`) con presupuesto acotado de tokens.
 */
export function loadRepositoryGuidelines(workspaceRoot: string): RepoGuidelines {
  const candidates = ['AGENTS.md', 'CLAUDE.md', 'README.md'] as const;
  const sections: string[] = [];
  const filesRead: string[] = [];
  let remainingBudget = MAX_REPO_DOC_CHARS;

  for (const filename of candidates) {
    if (remainingBudget <= 200) {
      break;
    }
    const fullPath = path.join(workspaceRoot, filename);
    if (!fs.existsSync(fullPath)) {
      continue;
    }
    try {
      const stat = fs.statSync(fullPath);
      if (!stat.isFile()) {
        continue;
      }
      const raw = fs.readFileSync(fullPath, 'utf8').trim();
      if (raw.length === 0) {
        continue;
      }
      const excerpt =
        raw.length > remainingBudget ? `${raw.slice(0, remainingBudget)}\n... [truncado]` : raw;
      sections.push(`### ${filename}\n${excerpt}`);
      filesRead.push(filename);
      remainingBudget -= excerpt.length;
    } catch {
      // Ignora archivos ilegibles sin abortar la ejecución
    }
  }

  return {
    filesRead,
    combinedText: sections.join('\n\n'),
  };
}

export function buildAgentSystemPrompt(
  context: RunnerContextPackage,
  guidelines: RepoGuidelines,
): string {
  const lines = [
    'Eres el agente autónomo de programación de DevPulse operando dentro de un repositorio Git.',
    'Reglas obligatorias:',
    '1. Inspecciona los archivos reales del repositorio con `list_files`, `search_text` y `read_file` antes de editar. Nunca asumas contenido de memoria.',
    '   - **Eficiencia de lectura:** agrupa **múltiples llamadas** (`read_file`, `search_text`, `list_files`) en un mismo turno cuando sean independientes en lugar de pedir un archivo por paso.',
    '   - **Lectura focalizada:** para archivos grandes, usa primero `search_text` y luego `read_file` con `startLine`/`endLine` en vez de leer el archivo completo.',
    '2. Haz cambios mínimos, limpios y estrictamente alineados con la tarea solicitada.',
    '3. Nunca toques archivos `.env` ni `.git/`, ni intentes abrir PRs ni hacer push a main/master (el runner gestiona Git al final).',
    '4. **Verificación condicional:** ejecuta `run_verification` **únicamente** si modificaste archivos (`write_file` o `replace_in_file`) o si el usuario pidió explícitamente correr tests/build/lint. No la ejecutes para preguntas, explicaciones o resúmenes. Si algo falla tras tus cambios, analiza el error e intenta corregirlo antes de terminar.',
    '5. Cuando termines (o si llegas a un bloqueo claro), responde ÚNICAMENTE con un bloque JSON válido con este esquema exacto en español:',
    '```json',
    '{',
    '  "summary": "Resumen breve y claro en español de qué cambió y por qué (máx. 3 frases).",',
    '  "rollingSummary": "Memoria comprimida para próximas iteraciones: decisiones tomadas, archivos clave y pendientes.",',
    '  "commitMessage": "feat(scope): mensaje conciso estilo Conventional Commits"',
    '}',
    '```',
    '',
    `Repositorio: ${context.repositoryFullName}`,
    `Rama base: ${context.baseBranch} → Rama de trabajo: ${context.workBranch}`,
    `Presupuesto máximo de pasos: ${context.maxAgentSteps}`,
  ];

  if (guidelines.combinedText.length > 0) {
    lines.push('', '## Guías y convenciones del repositorio objetivo', guidelines.combinedText);
  }

  return lines.join('\n');
}

export function buildInitialUserPrompt(context: RunnerContextPackage): string {
  const parts: string[] = [
    `## Objetivo de la sesión\n${context.objective}`,
  ];

  if (context.rollingSummary) {
    parts.push(`## Resumen acumulado previo (rollingSummary)\n${context.rollingSummary}`);
  }

  if (context.touchedFiles.length > 0) {
    parts.push(`## Archivos tocados en la rama\n- ${context.touchedFiles.join('\n- ')}`);
  }

  if (context.lastFailedChecks.length > 0) {
    const errors = context.lastFailedChecks
      .map((check) => `- **${check.name}**: ${check.errorExcerpt ?? 'falló sin detalle'}`)
      .join('\n');
    parts.push(`## Últimos errores de verificación a corregir\n${errors}`);
  }

  if (context.recentMessages.length > 0) {
    const history = context.recentMessages
      .map((msg) => `[${msg.role}] ${msg.content}`)
      .join('\n');
    parts.push(`## Turnos recientes de la conversación\n${history}`);
  }

  parts.push(
    'Inspecciona el código necesario, aplica los cambios solo si la tarea lo requiere, ejecuta `run_verification` únicamente si editaste archivos o el usuario lo pidió explícitamente, y cierra con el JSON estructurado.',
  );

  return parts.join('\n\n');
}

export interface ParsedFinalSummary {
  readonly summary: string;
  readonly rollingSummary: string | null;
  readonly commitMessage: string;
}

export function parseFinalAgentResponse(
  rawText: string,
  fallbackBranch: string,
): ParsedFinalSummary {
  const trimmed = rawText.trim();
  const fencedMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fencedMatch?.[1]?.trim() ?? trimmed;

  try {
    const parsed: unknown = JSON.parse(candidate);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const record = parsed as Record<string, unknown>;
      const summary =
        typeof record.summary === 'string' && record.summary.trim().length > 0
          ? record.summary.trim()
          : trimmed || 'Ejecución del agente completada.';
      const rollingSummary =
        typeof record.rollingSummary === 'string' && record.rollingSummary.trim().length > 0
          ? record.rollingSummary.trim()
          : null;
      const commitMessage =
        typeof record.commitMessage === 'string' && record.commitMessage.trim().length > 0
          ? record.commitMessage.trim()
          : `chore(devpulse): actualizar ${fallbackBranch}`;

      return { summary, rollingSummary, commitMessage };
    }
  } catch {
    // Si el modelo respondió en prosa española directa, la preservamos íntegra como resumen.
  }

  return {
    summary: trimmed.length > 0 ? trimmed.slice(0, 4000) : 'Ejecución del agente completada.',
    rollingSummary: trimmed.length > 0 ? trimmed.slice(0, 1500) : null,
    commitMessage: `chore(devpulse): iteración en ${fallbackBranch}`,
  };
}
