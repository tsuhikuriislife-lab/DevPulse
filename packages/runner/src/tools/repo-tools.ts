import fs from 'node:fs';
import path from 'node:path';
import type { CheckName, RunnerCheckPayload } from '@devpulse/shared';
import type { AgentToolDefinition } from '../providers/types.js';
import { runRepositoryVerification } from './verifier.js';
import { isIgnoredDirectory, resolveSafeWorkspacePath } from './workspace-guard.js';

const MAX_LIST_ENTRIES = 200;
const MAX_READ_CHARS = 32_000;
const MAX_SEARCH_MATCHES = 60;
const MAX_SEARCH_FILE_BYTES = 256 * 1024;

export const AGENT_TOOL_DEFINITIONS: readonly AgentToolDefinition[] = [
  {
    name: 'list_files',
    description:
      'Lista archivos del repositorio dentro de un subdirectorio relativo (por defecto la raíz). Omite node_modules, .git y dist.',
    parameters: {
      type: 'object',
      properties: {
        directory: {
          type: 'string',
          description: 'Directorio relativo dentro del repo (opcional, por defecto ".").',
        },
        maxDepth: {
          type: 'integer',
          description: 'Profundidad máxima de recorrido (1 a 6, por defecto 4).',
        },
      },
    },
  },
  {
    name: 'search_text',
    description:
      'Busca una subcadena exacta (insensible a mayúsculas opcional) en los archivos de texto del repositorio.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Texto a buscar.' },
        directory: { type: 'string', description: 'Subdirectorio relativo opcional.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'read_file',
    description:
      'Lee el contenido de un archivo del repositorio con rango de líneas opcional. Úsalo siempre antes de editar.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Ruta relativa del archivo.' },
        startLine: { type: 'integer', description: 'Línea inicial (1-indexed, opcional).' },
        endLine: { type: 'integer', description: 'Línea final inclusiva (opcional).' },
      },
      required: ['path'],
    },
  },
  {
    name: 'write_file',
    description: 'Crea un archivo nuevo o reemplaza completamente el contenido de un archivo del repositorio.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Ruta relativa del archivo.' },
        content: { type: 'string', description: 'Contenido completo del archivo.' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'replace_in_file',
    description: 'Reemplaza un bloque exacto de texto en un archivo existente del repositorio.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Ruta relativa del archivo.' },
        target: { type: 'string', description: 'Texto exacto a reemplazar.' },
        replacement: { type: 'string', description: 'Nuevo texto de reemplazo.' },
      },
      required: ['path', 'target', 'replacement'],
    },
  },
  {
    name: 'run_verification',
    description:
      'Ejecuta los scripts de verificación del repositorio (build, lint, test) y devuelve resultados estructurados y extractos de error.',
    parameters: {
      type: 'object',
      properties: {
        checks: {
          type: 'array',
          items: { type: 'string', enum: ['build', 'lint', 'test'] },
          description: 'Subconjunto de verificaciones a correr (opcional, por defecto build, lint y test).',
        },
      },
    },
  },
];

export interface ToolExecutionContext {
  readonly workspaceRoot: string;
  readonly commandTimeoutMs?: number;
  readonly onChecksExecuted?: (checks: RunnerCheckPayload[]) => void;
}

function collectFiles(root: string, startDir: string, maxDepth: number): string[] {
  const results: string[] = [];

  function walk(currentDir: string, depth: number): void {
    if (depth > maxDepth || results.length >= MAX_LIST_ENTRIES) {
      return;
    }
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (results.length >= MAX_LIST_ENTRIES) {
        break;
      }
      if (entry.isDirectory()) {
        if (isIgnoredDirectory(entry.name)) {
          continue;
        }
        walk(path.join(currentDir, entry.name), depth + 1);
      } else if (entry.isFile()) {
        if (/^\.env($|\.)/i.test(entry.name)) {
          continue;
        }
        const rel = path.relative(root, path.join(currentDir, entry.name)).replace(/\\/g, '/');
        results.push(rel);
      }
    }
  }

  walk(startDir, 0);
  return results;
}

function asString(value: unknown, fieldName: string): string {
  if (typeof value !== 'string') {
    throw new Error(`El parámetro "${fieldName}" debe ser un texto.`);
  }
  return value;
}

function asOptionalPositiveInt(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isInteger(value) && value > 0) {
    return value;
  }
  return undefined;
}

export async function executeRepoTool(
  toolName: string,
  args: Record<string, unknown>,
  ctx: ToolExecutionContext,
): Promise<string> {
  switch (toolName) {
    case 'list_files': {
      const dirArg = typeof args.directory === 'string' ? args.directory : '.';
      const maxDepth = Math.min(Math.max(asOptionalPositiveInt(args.maxDepth) ?? 4, 1), 6);
      const safeDir = resolveSafeWorkspacePath(ctx.workspaceRoot, dirArg);
      const files = collectFiles(fs.realpathSync(path.resolve(ctx.workspaceRoot)), safeDir, maxDepth);
      return JSON.stringify({ count: files.length, files });
    }

    case 'search_text': {
      const query = asString(args.query, 'query').trim();
      if (query.length === 0) {
        throw new Error('La consulta de búsqueda no puede estar vacía.');
      }
      const dirArg = typeof args.directory === 'string' ? args.directory : '.';
      const rootReal = fs.realpathSync(path.resolve(ctx.workspaceRoot));
      const safeDir = resolveSafeWorkspacePath(ctx.workspaceRoot, dirArg);
      const files = collectFiles(rootReal, safeDir, 6);
      const needle = query.toLowerCase();
      const matches: Array<{ file: string; line: number; text: string }> = [];

      for (const relFile of files) {
        if (matches.length >= MAX_SEARCH_MATCHES) {
          break;
        }
        const fullPath = path.join(rootReal, relFile);
        const stat = fs.statSync(fullPath);
        if (stat.size > MAX_SEARCH_FILE_BYTES) {
          continue;
        }
        const content = fs.readFileSync(fullPath, 'utf8');
        if (content.includes('\u0000')) {
          continue;
        }
        const lines = content.split(/\r?\n/);
        for (let i = 0; i < lines.length; i += 1) {
          const line = lines[i] ?? '';
          if (line.toLowerCase().includes(needle)) {
            matches.push({ file: relFile, line: i + 1, text: line.trim().slice(0, 200) });
            if (matches.length >= MAX_SEARCH_MATCHES) {
              break;
            }
          }
        }
      }

      return JSON.stringify({ query, matchCount: matches.length, matches });
    }

    case 'read_file': {
      const filePath = asString(args.path, 'path');
      const safePath = resolveSafeWorkspacePath(ctx.workspaceRoot, filePath);
      const content = fs.readFileSync(safePath, 'utf8');
      const lines = content.split(/\r?\n/);
      const startLine = asOptionalPositiveInt(args.startLine) ?? 1;
      const endLine = Math.min(asOptionalPositiveInt(args.endLine) ?? lines.length, lines.length);

      const slice = lines
        .slice(startLine - 1, endLine)
        .map((line, idx) => `${startLine + idx}: ${line}`)
        .join('\n');

      const truncated =
        slice.length > MAX_READ_CHARS
          ? `${slice.slice(0, MAX_READ_CHARS)}\n... [truncado]`
          : slice;

      return JSON.stringify({
        path: filePath,
        totalLines: lines.length,
        startLine,
        endLine,
        content: truncated,
      });
    }

    case 'write_file': {
      const filePath = asString(args.path, 'path');
      const content = asString(args.content, 'content');
      const safePath = resolveSafeWorkspacePath(ctx.workspaceRoot, filePath, { allowMissing: true });
      fs.mkdirSync(path.dirname(safePath), { recursive: true });
      fs.writeFileSync(safePath, content, 'utf8');
      return JSON.stringify({ ok: true, path: filePath, bytesWritten: Buffer.byteLength(content, 'utf8') });
    }

    case 'replace_in_file': {
      const filePath = asString(args.path, 'path');
      const target = asString(args.target, 'target');
      const replacement = asString(args.replacement, 'replacement');
      const safePath = resolveSafeWorkspacePath(ctx.workspaceRoot, filePath);
      const current = fs.readFileSync(safePath, 'utf8');

      if (!current.includes(target)) {
        throw new Error(`No se encontró el bloque exacto a reemplazar en "${filePath}".`);
      }

      const updated = current.replace(target, replacement);
      fs.writeFileSync(safePath, updated, 'utf8');
      return JSON.stringify({ ok: true, path: filePath });
    }

    case 'run_verification': {
      const rawChecks = Array.isArray(args.checks) ? args.checks : undefined;
      const validChecks = rawChecks?.filter(
        (c): c is CheckName => c === 'build' || c === 'lint' || c === 'test',
      );
      const checks = await runRepositoryVerification({
        workspaceRoot: ctx.workspaceRoot,
        checks: validChecks && validChecks.length > 0 ? validChecks : undefined,
        timeoutMs: ctx.commandTimeoutMs,
      });
      ctx.onChecksExecuted?.(checks);
      return JSON.stringify({ checks });
    }

    default:
      throw new Error(`Herramienta desconocida solicitada por el modelo: "${toolName}".`);
  }
}
