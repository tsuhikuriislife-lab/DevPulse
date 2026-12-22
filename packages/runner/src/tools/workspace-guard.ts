import fs from 'node:fs';
import path from 'node:path';

const FORBIDDEN_SEGMENTS = new Set(['.git']);
const FORBIDDEN_FILE_PATTERNS = [/^\.env($|\.)/i];

/**
 * Resuelve una ruta relativa de forma estrictamente acotada al repositorio objetivo.
 * Bloquea path traversal (`..`), symlinks fuera del workspace, acceso a `.git/` y archivos `.env*`.
 */
export function resolveSafeWorkspacePath(
  workspaceRoot: string,
  requestedPath: string,
  options: { readonly allowMissing?: boolean } = {},
): string {
  const normalizedRoot = fs.realpathSync(path.resolve(workspaceRoot));
  const cleanedRequest = requestedPath.trim().replace(/^[/\\]+/, '');

  if (cleanedRequest.length === 0) {
    return normalizedRoot;
  }

  const candidate = path.resolve(normalizedRoot, cleanedRequest);
  const relative = path.relative(normalizedRoot, candidate);

  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Acceso denegado fuera del workspace del repositorio: "${requestedPath}".`);
  }

  const segments = relative.split(path.sep).filter((segment) => segment.length > 0);
  for (const segment of segments) {
    if (FORBIDDEN_SEGMENTS.has(segment)) {
      throw new Error(`Acceso denegado al directorio interno protegido "${segment}".`);
    }
  }

  const basename = segments.at(-1) ?? '';
  if (FORBIDDEN_FILE_PATTERNS.some((pattern) => pattern.test(basename))) {
    throw new Error(`Acceso denegado al archivo sensible "${basename}".`);
  }

  if (fs.existsSync(candidate)) {
    const realTarget = fs.realpathSync(candidate);
    const realRelative = path.relative(normalizedRoot, realTarget);
    if (realRelative.startsWith('..') || path.isAbsolute(realRelative)) {
      throw new Error(`Symlink fuera del workspace bloqueado: "${requestedPath}".`);
    }
    return realTarget;
  }

  if (!options.allowMissing) {
    throw new Error(`El archivo o directorio "${requestedPath}" no existe.`);
  }

  // Valida que el ancestro existente más cercano tampoco apunte fuera del workspace vía symlink.
  let ancestor = path.dirname(candidate);
  while (!fs.existsSync(ancestor) && ancestor !== path.dirname(ancestor)) {
    ancestor = path.dirname(ancestor);
  }
  if (fs.existsSync(ancestor)) {
    const realAncestor = fs.realpathSync(ancestor);
    const ancestorRel = path.relative(normalizedRoot, realAncestor);
    if (ancestorRel.startsWith('..') || path.isAbsolute(ancestorRel)) {
      throw new Error(`Ruta destino fuera del workspace bloqueada: "${requestedPath}".`);
    }
  }

  return candidate;
}

export function isIgnoredDirectory(name: string): boolean {
  return (
    name === '.git' ||
    name === 'node_modules' ||
    name === 'dist' ||
    name === 'build' ||
    name === '.expo' ||
    name === '.next' ||
    name === 'coverage' ||
    name === '.turbo'
  );
}
