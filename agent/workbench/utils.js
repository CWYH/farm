import { exec } from 'child_process';
import { promisify } from 'util';
import { resolve, isAbsolute, sep } from 'path';
import { realpathSync } from 'fs';

export const execAsync = promisify(exec);

/**
 * Path security validation.
 * When allowedDirs is provided (org safe mode), validates the resolved path
 * is within one of the allowed directories. Resolves symlinks to prevent bypass.
 *
 * @param {string} filePath - The path to validate
 * @param {string} workDir - Current working directory
 * @param {string[]|null} allowedDirs - Allowed directory list (null = no restriction)
 * @returns {string} The resolved absolute path
 * @throws {Error} If path is outside allowed directories
 */
export function resolveAndValidatePath(filePath, workDir, allowedDirs = null) {
  const resolved = isAbsolute(filePath) ? resolve(filePath) : resolve(workDir, filePath);

  // When allowedDirs is set, enforce directory sandbox
  if (allowedDirs && allowedDirs.length > 0) {
    let real;
    try {
      real = realpathSync(resolved);
    } catch {
      // File may not exist yet (e.g. create/write); validate the parent directory
      const parent = resolve(resolved, '..');
      try {
        real = realpathSync(parent) + sep + resolved.split(sep).pop();
      } catch {
        // Parent doesn't exist either — check against the raw resolved path
        real = resolved;
      }
    }

    const normalizedReal = real.toLowerCase();
    const isAllowed = allowedDirs.some(dir => {
      const normalizedDir = resolve(dir).toLowerCase();
      return normalizedReal === normalizedDir || normalizedReal.startsWith(normalizedDir + sep);
    });
    if (!isAllowed) {
      throw new Error(`Access denied: path "${filePath}" is outside allowed directories`);
    }
  }

  return resolved;
}

// Helper: resolve git root for a working directory
export async function getGitRoot(workDir) {
  try {
    const { stdout } = await execAsync('git rev-parse --show-toplevel', {
      cwd: workDir, timeout: 5000, windowsHide: true
    });
    return stdout.trim();
  } catch {
    return workDir;
  }
}

// Helper: validate file path for shell safety
export function validateGitPath(filePath) {
  return filePath && !/[`$;|&><!\n\r]/.test(filePath);
}

// Binary file extensions → MIME type mapping
export const BINARY_EXTENSIONS = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xls': 'application/vnd.ms-excel',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp',
  '.ico': 'image/x-icon'
};
