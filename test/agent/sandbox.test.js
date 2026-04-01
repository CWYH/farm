import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { resolveAndValidatePath } from '../../agent/workbench/utils.js';
import { resolve, sep } from 'path';
import { mkdirSync, existsSync, writeFileSync, rmdirSync, unlinkSync } from 'fs';
import { join } from 'path';

// Setup temp dirs for testing
const TMP_ROOT = join(process.cwd(), 'test', '.tmp', 'sandbox_test');
const ALLOWED_DIR = join(TMP_ROOT, 'allowed');
const FORBIDDEN_DIR = join(TMP_ROOT, 'forbidden');

function ensureDirs() {
  for (const d of [TMP_ROOT, ALLOWED_DIR, FORBIDDEN_DIR]) {
    if (!existsSync(d)) mkdirSync(d, { recursive: true });
  }
  // Create a test file in allowed dir
  writeFileSync(join(ALLOWED_DIR, 'test.txt'), 'hello');
  writeFileSync(join(FORBIDDEN_DIR, 'secret.txt'), 'secret');
}

function cleanupDirs() {
  try { unlinkSync(join(ALLOWED_DIR, 'test.txt')); } catch {}
  try { unlinkSync(join(FORBIDDEN_DIR, 'secret.txt')); } catch {}
  try { rmdirSync(ALLOWED_DIR); } catch {}
  try { rmdirSync(FORBIDDEN_DIR); } catch {}
  try { rmdirSync(TMP_ROOT); } catch {}
}

describe('resolveAndValidatePath', () => {
  // =========================================================================
  // Basic path resolution (no allowedDirs)
  // =========================================================================
  describe('without allowedDirs', () => {
    it('should resolve relative path against workDir', () => {
      const result = resolveAndValidatePath('file.txt', '/home/user/project');
      expect(result).toBe(resolve('/home/user/project', 'file.txt'));
    });

    it('should resolve absolute path directly', () => {
      const result = resolveAndValidatePath('/tmp/file.txt', '/home/user/project');
      expect(result).toBe(resolve('/tmp/file.txt'));
    });

    it('should allow any path when allowedDirs is null', () => {
      expect(() => resolveAndValidatePath('/etc/passwd', '/home/user')).not.toThrow();
    });

    it('should allow any path when allowedDirs is empty array', () => {
      expect(() => resolveAndValidatePath('/etc/passwd', '/home/user', [])).not.toThrow();
    });
  });

  // =========================================================================
  // With allowedDirs restriction
  // =========================================================================
  describe('with allowedDirs restriction', () => {
    beforeAll(() => ensureDirs());
    afterAll(() => cleanupDirs());

    it('should allow file inside allowed directory', () => {
      const result = resolveAndValidatePath(
        join(ALLOWED_DIR, 'test.txt'),
        TMP_ROOT,
        [ALLOWED_DIR]
      );
      expect(result).toBe(resolve(ALLOWED_DIR, 'test.txt'));
    });

    it('should allow the allowed directory itself', () => {
      const result = resolveAndValidatePath(
        ALLOWED_DIR,
        TMP_ROOT,
        [ALLOWED_DIR]
      );
      expect(result).toBe(resolve(ALLOWED_DIR));
    });

    it('should deny file outside allowed directory', () => {
      expect(() => resolveAndValidatePath(
        join(FORBIDDEN_DIR, 'secret.txt'),
        TMP_ROOT,
        [ALLOWED_DIR]
      )).toThrow('Access denied');
    });

    it('should deny parent directory traversal', () => {
      expect(() => resolveAndValidatePath(
        '../forbidden/secret.txt',
        ALLOWED_DIR,
        [ALLOWED_DIR]
      )).toThrow('Access denied');
    });

    it('should deny absolute path outside allowed dirs', () => {
      expect(() => resolveAndValidatePath(
        FORBIDDEN_DIR + '/secret.txt',
        ALLOWED_DIR,
        [ALLOWED_DIR]
      )).toThrow('Access denied');
    });

    it('should allow relative path within workDir that is allowed', () => {
      const result = resolveAndValidatePath(
        'test.txt',
        ALLOWED_DIR,
        [ALLOWED_DIR]
      );
      expect(result).toBe(resolve(ALLOWED_DIR, 'test.txt'));
    });

    it('should support multiple allowed dirs', () => {
      // File in second allowed dir should work
      const result = resolveAndValidatePath(
        join(FORBIDDEN_DIR, 'secret.txt'),
        TMP_ROOT,
        [ALLOWED_DIR, FORBIDDEN_DIR]
      );
      expect(result).toBe(resolve(FORBIDDEN_DIR, 'secret.txt'));
    });

    it('should allow non-existent file in allowed dir (for create/write)', () => {
      // File doesn't exist yet but parent is in allowed dir
      const result = resolveAndValidatePath(
        join(ALLOWED_DIR, 'newfile.txt'),
        TMP_ROOT,
        [ALLOWED_DIR]
      );
      expect(result).toBe(resolve(ALLOWED_DIR, 'newfile.txt'));
    });

    it('should deny non-existent file outside allowed dir', () => {
      expect(() => resolveAndValidatePath(
        join(FORBIDDEN_DIR, 'newfile.txt'),
        TMP_ROOT,
        [ALLOWED_DIR]
      )).toThrow('Access denied');
    });
  });

  // =========================================================================
  // Path traversal attack vectors
  // =========================================================================
  describe('path traversal attacks', () => {
    beforeAll(() => ensureDirs());
    afterAll(() => cleanupDirs());

    it('should block dot-dot traversal', () => {
      expect(() => resolveAndValidatePath(
        ALLOWED_DIR + '/../forbidden/secret.txt',
        TMP_ROOT,
        [ALLOWED_DIR]
      )).toThrow('Access denied');
    });

    it('should block double dot-dot traversal', () => {
      expect(() => resolveAndValidatePath(
        '../../etc/passwd',
        ALLOWED_DIR,
        [ALLOWED_DIR]
      )).toThrow('Access denied');
    });

    it('should block absolute path that resolves outside', () => {
      expect(() => resolveAndValidatePath(
        resolve(TMP_ROOT),
        ALLOWED_DIR,
        [ALLOWED_DIR]
      )).toThrow('Access denied');
    });

    it('should block prefix collision (e.g. /allowed-extra is not /allowed)', () => {
      // Create a dir that has the allowed dir as prefix but is different
      const trickDir = ALLOWED_DIR + '-extra';
      if (!existsSync(trickDir)) mkdirSync(trickDir, { recursive: true });
      try {
        writeFileSync(join(trickDir, 'trick.txt'), 'gotcha');
        expect(() => resolveAndValidatePath(
          join(trickDir, 'trick.txt'),
          TMP_ROOT,
          [ALLOWED_DIR]
        )).toThrow('Access denied');
      } finally {
        try { unlinkSync(join(trickDir, 'trick.txt')); } catch {}
        try { rmdirSync(trickDir); } catch {}
      }
    });
  });
});
