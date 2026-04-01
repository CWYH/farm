import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

// Mock os.homedir so getClaudeProjectsDir points to our temp dir
let tempHome;

vi.mock('os', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    homedir: () => tempHome,
  };
});

// Mock ctx for handleListFolders
vi.mock('../../agent/context.js', () => ({
  default: {
    CONFIG: { workDir: '/test' },
    sendToServer: vi.fn(),
  },
}));

describe('agent/history.js — hidden directory filtering', () => {
  beforeEach(() => {
    tempHome = mkdtempSync(join(tmpdir(), 'history-test-'));
    mkdirSync(join(tempHome, '.claude', 'projects'), { recursive: true });
  });

  afterEach(() => {
    rmSync(tempHome, { recursive: true, force: true });
  });

  // ─── handleListFolders: filter hidden directories ──────────────

  describe('handleListFolders()', () => {
    it('should exclude folders whose name starts with "."', async () => {
      const projectsDir = join(tempHome, '.claude', 'projects');

      // Create normal project folder with a session file
      const normalFolder = '-home-user-projects-myapp';
      mkdirSync(join(projectsDir, normalFolder));
      writeFileSync(
        join(projectsDir, normalFolder, 'session1.jsonl'),
        JSON.stringify({ cwd: '/home/user/projects/myapp', type: 'user', message: { content: 'hello' } }) + '\n'
      );

      // Create hidden folder (should be filtered out)
      const hiddenFolder = '.hidden-folder';
      mkdirSync(join(projectsDir, hiddenFolder));
      writeFileSync(
        join(projectsDir, hiddenFolder, 'session2.jsonl'),
        JSON.stringify({ cwd: '/home/user/.hidden', type: 'user', message: { content: 'hi' } }) + '\n'
      );

      const ctx = (await import('../../agent/context.js')).default;
      const { handleListFolders } = await import('../../agent/history.js');

      await handleListFolders({ requestId: 'req-1', _requestClientId: 'client-1' });

      expect(ctx.sendToServer).toHaveBeenCalledOnce();
      const call = ctx.sendToServer.mock.calls[0][0];
      expect(call.type).toBe('folders_list');
      expect(call.requestId).toBe('req-1');

      // Only the normal folder should be returned
      expect(call.folders).toHaveLength(1);
      expect(call.folders[0].name).toBe(normalFolder);

      // Verify no hidden folders leaked through
      const folderNames = call.folders.map(f => f.name);
      expect(folderNames).not.toContain(hiddenFolder);
    });

    it('should keep folders that do not start with "."', async () => {
      const projectsDir = join(tempHome, '.claude', 'projects');

      const normalFolder = '-home-user-projects-my-project';
      mkdirSync(join(projectsDir, normalFolder));
      writeFileSync(
        join(projectsDir, normalFolder, 'session.jsonl'),
        JSON.stringify({ cwd: '/home/user/projects/my-project', type: 'user', message: { content: 'manage' } }) + '\n'
      );

      const ctx = (await import('../../agent/context.js')).default;
      ctx.sendToServer.mockClear();
      const { handleListFolders } = await import('../../agent/history.js');

      await handleListFolders({ requestId: 'req-2', _requestClientId: 'client-2' });

      const call = ctx.sendToServer.mock.calls[0][0];
      expect(call.folders).toHaveLength(1);
      expect(call.folders[0].name).toBe(normalFolder);
    });

    it('should return empty array when all folders are hidden', async () => {
      const projectsDir = join(tempHome, '.claude', 'projects');

      const hiddenOnly = '.some-hidden-dir';
      mkdirSync(join(projectsDir, hiddenOnly));
      writeFileSync(
        join(projectsDir, hiddenOnly, 's.jsonl'),
        JSON.stringify({ cwd: '/hidden' }) + '\n'
      );

      const ctx = (await import('../../agent/context.js')).default;
      ctx.sendToServer.mockClear();
      const { handleListFolders } = await import('../../agent/history.js');

      await handleListFolders({ requestId: 'req-3', _requestClientId: 'client-3' });

      const call = ctx.sendToServer.mock.calls[0][0];
      expect(call.folders).toHaveLength(0);
    });
  });
});
