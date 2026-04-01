import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { createTestDb, cleanupTestDb, createDbOperations } from '../helpers/testDb.js';
import { MockWebSocket, createMockAgent, createMockWebClient, WS_OPEN } from '../helpers/mockWs.js';

/**
 * Tests for organization-related agent and WebSocket patterns.
 * Tests the logic patterns from ws-agent.js and ws-utils.js for org features
 * without importing them directly (to avoid config.js side effects).
 */

let db, userDb, orgDb, sessionDb;

beforeEach(() => {
  if (db) { try { db.close(); } catch (e) {} }
  const result = createTestDb();
  db = result.db;
  const ops = createDbOperations(db);
  userDb = ops.userDb;
  orgDb = ops.orgDb;
  sessionDb = ops.sessionDb;
});

afterAll(() => cleanupTestDb());

// Helper
function createUser(username, role = 'user') {
  return userDb.createFull(username, 'hash123', `${username}@test.com`, role);
}

describe('Org Agent Authentication', () => {
  describe('verifyAgent pattern', () => {
    it('should authenticate org agent by secret', () => {
      const alice = createUser('alice', 'admin');
      const org = orgDb.create('Test Org', alice.id);
      const orgAgent = orgDb.addAgent(org.id, { safeMode: true, baseDir: '/home/shared' });

      // Simulate verifyAgent: check org_agents table
      const found = orgDb.getAgentBySecret(orgAgent.agent_secret);
      expect(found).not.toBeNull();
      expect(found.org_id).toBe(org.id);
      expect(found.safe_mode).toBe(1);
      expect(found.base_dir).toBe('/home/shared');
    });

    it('should return null for user agent secret used as org agent', () => {
      const alice = createUser('alice', 'admin');
      // Alice's personal agent secret should NOT match org_agents
      const found = orgDb.getAgentBySecret(alice.agent_secret);
      expect(found).toBeNull();
    });

    it('should distinguish between multiple org agents', () => {
      const alice = createUser('alice', 'admin');
      const org1 = orgDb.create('Org1', alice.id);
      const org2 = orgDb.create('Org2', alice.id);
      const agent1 = orgDb.addAgent(org1.id, { baseDir: '/dir1' });
      const agent2 = orgDb.addAgent(org2.id, { baseDir: '/dir2' });

      const found1 = orgDb.getAgentBySecret(agent1.agent_secret);
      const found2 = orgDb.getAgentBySecret(agent2.agent_secret);
      expect(found1.org_id).toBe(org1.id);
      expect(found2.org_id).toBe(org2.id);
      expect(found1.base_dir).toBe('/dir1');
      expect(found2.base_dir).toBe('/dir2');
    });
  });

  describe('agent registration with org info', () => {
    it('should store orgId, safeMode, baseDir on agent object', () => {
      const alice = createUser('alice', 'admin');
      const org = orgDb.create('Test Org', alice.id);
      const orgAgent = orgDb.addAgent(org.id, { safeMode: true, baseDir: '/shared' });

      // Simulate completeAgentRegistration with org info
      const agents = new Map();
      const ws = new MockWebSocket();
      const agentId = 'agent_org_001';

      agents.set(agentId, {
        ws,
        name: 'OrgAgent',
        workDir: '/shared',
        conversations: new Map(),
        sessionKey: null,
        isAlive: true,
        capabilities: ['terminal'],
        proxyPorts: [],
        status: 'syncing',
        ownerId: null,
        ownerUsername: null,
        orgId: org.id,
        safeMode: true,
        baseDir: '/shared'
      });

      const agent = agents.get(agentId);
      expect(agent.orgId).toBe(org.id);
      expect(agent.safeMode).toBe(true);
      expect(agent.baseDir).toBe('/shared');
      expect(agent.ownerId).toBeNull(); // org agents don't have a single owner
    });
  });
});

describe('Org Agent Visibility', () => {
  describe('broadcastAgentList filter pattern', () => {
    it('should show org agent to org members', () => {
      const alice = createUser('alice', 'admin');
      const bob = createUser('bob', 'pro');
      const org = orgDb.create('Visible Org', alice.id);
      orgDb.addMember(org.id, bob.id, 'member');

      // Simulate the filter logic from broadcastAgentList
      const agent = { id: 'agent_1', orgId: org.id, ownerId: null };
      const client = { userId: bob.id, role: 'pro' };

      const isVisible = (
        agent.ownerId === client.userId ||  // personal agent
        (!agent.ownerId && client.role === 'admin') || // global agent
        (agent.orgId && orgDb.isMember(agent.orgId, client.userId)) // org agent
      );

      expect(isVisible).toBe(true);
    });

    it('should hide org agent from non-members', () => {
      const alice = createUser('alice', 'admin');
      const charlie = createUser('charlie', 'pro');
      const org = orgDb.create('Private Org', alice.id);
      // charlie is NOT a member

      const agent = { id: 'agent_1', orgId: org.id, ownerId: null };
      const client = { userId: charlie.id, role: 'pro' };

      const isVisible = (
        agent.ownerId === client.userId ||
        (!agent.ownerId && client.role === 'admin') ||
        (agent.orgId && orgDb.isMember(agent.orgId, client.userId))
      );

      expect(isVisible).toBe(false);
    });

    it('should show personal agent only to owner', () => {
      const alice = createUser('alice', 'admin');
      const bob = createUser('bob', 'pro');

      const agent = { id: 'agent_2', orgId: null, ownerId: alice.id };

      // Alice sees it
      const aliceVisible = agent.ownerId === alice.id;
      expect(aliceVisible).toBe(true);

      // Bob does not
      const bobVisible = !!(
        agent.ownerId === bob.id ||
        (!agent.ownerId && bob.role === 'admin') ||
        (agent.orgId && orgDb.isMember(agent.orgId, bob.id))
      );
      expect(bobVisible).toBe(false);
    });
  });
});

describe('Org Conversation Security', () => {
  describe('create_conversation checks', () => {
    it('should allow org member to create conversation in allowed dir', () => {
      const alice = createUser('alice', 'admin');
      const bob = createUser('bob', 'pro');
      const org = orgDb.create('Team', alice.id);
      orgDb.addMember(org.id, bob.id, 'member', {
        allowedDirs: ['/home/shared/project-a', '/home/shared/project-b']
      });

      const member = orgDb.getMember(org.id, bob.id);
      const allowedDirs = JSON.parse(member.allowed_dirs);
      const workDir = '/home/shared/project-a';

      const isAllowed = allowedDirs.length === 0 || allowedDirs.some(d =>
        workDir === d || workDir.startsWith(d + '/')
      );
      expect(isAllowed).toBe(true);
    });

    it('should deny org member from creating conversation outside allowed dirs', () => {
      const alice = createUser('alice', 'admin');
      const bob = createUser('bob', 'pro');
      const org = orgDb.create('Team', alice.id);
      orgDb.addMember(org.id, bob.id, 'member', {
        allowedDirs: ['/home/shared/project-a']
      });

      const member = orgDb.getMember(org.id, bob.id);
      const allowedDirs = JSON.parse(member.allowed_dirs);
      const workDir = '/home/shared/project-b';

      const isAllowed = allowedDirs.length === 0 || allowedDirs.some(d =>
        workDir === d || workDir.startsWith(d + '/')
      );
      expect(isAllowed).toBe(false);
    });

    it('should allow all dirs when allowedDirs is empty', () => {
      const alice = createUser('alice', 'admin');
      const bob = createUser('bob', 'pro');
      const org = orgDb.create('Team', alice.id);
      orgDb.addMember(org.id, bob.id, 'member', { allowedDirs: [] });

      const member = orgDb.getMember(org.id, bob.id);
      const allowedDirs = JSON.parse(member.allowed_dirs);
      const workDir = '/anywhere/at/all';

      const isAllowed = allowedDirs.length === 0 || allowedDirs.some(d =>
        workDir === d || workDir.startsWith(d + '/')
      );
      expect(isAllowed).toBe(true);
    });
  });

  describe('token limit checks', () => {
    it('should block chat when token limit exceeded', () => {
      const alice = createUser('alice', 'admin');
      const bob = createUser('bob', 'pro');
      const org = orgDb.create('Team', alice.id);
      orgDb.addMember(org.id, bob.id, 'member', { monthlyTokenLimit: 1000 });
      orgDb.resetTokensIfNeeded(org.id, bob.id);
      orgDb.incrementTokens(org.id, bob.id, 1000);

      expect(orgDb.isWithinTokenLimit(org.id, bob.id)).toBe(false);
    });

    it('should allow chat when under token limit', () => {
      const alice = createUser('alice', 'admin');
      const bob = createUser('bob', 'pro');
      const org = orgDb.create('Team', alice.id);
      orgDb.addMember(org.id, bob.id, 'member', { monthlyTokenLimit: 1000 });
      orgDb.resetTokensIfNeeded(org.id, bob.id);
      orgDb.incrementTokens(org.id, bob.id, 500);

      expect(orgDb.isWithinTokenLimit(org.id, bob.id)).toBe(true);
    });
  });

  describe('instance limit checks', () => {
    it('should block session creation at instance limit', () => {
      const alice = createUser('alice', 'admin');
      const bob = createUser('bob', 'pro');
      const org = orgDb.create('Team', alice.id);
      const agent = orgDb.addAgent(org.id);
      orgDb.addMember(org.id, bob.id, 'member', { monthlyInstanceLimit: 1 });

      // Create one active session
      sessionDb.create('sess_1', agent.agent_secret, 'agent', '/work', null, null, bob.id);
      orgDb.setSessionOrgId('sess_1', org.id);

      expect(orgDb.isWithinInstanceLimit(org.id, bob.id)).toBe(false);
    });
  });
});

describe('Org Token Tracking (turn_completed pattern)', () => {
  it('should accumulate token usage on turn_completed', () => {
    const alice = createUser('alice', 'admin');
    const bob = createUser('bob', 'pro');
    const org = orgDb.create('Team', alice.id);
    orgDb.addMember(org.id, bob.id, 'member');

    // Simulate turn_completed with usage delta
    const usage = { inputTokens: 150, outputTokens: 350 };
    const totalDelta = (usage.inputTokens || 0) + (usage.outputTokens || 0);

    orgDb.resetTokensIfNeeded(org.id, bob.id);
    orgDb.incrementTokens(org.id, bob.id, totalDelta);

    expect(orgDb.getMember(org.id, bob.id).tokens_used).toBe(500);

    // Second turn
    const usage2 = { inputTokens: 200, outputTokens: 800 };
    orgDb.incrementTokens(org.id, bob.id, usage2.inputTokens + usage2.outputTokens);

    expect(orgDb.getMember(org.id, bob.id).tokens_used).toBe(1500);
  });

  it('should handle zero usage gracefully', () => {
    const alice = createUser('alice', 'admin');
    const bob = createUser('bob', 'pro');
    const org = orgDb.create('Team', alice.id);
    orgDb.addMember(org.id, bob.id, 'member');

    const usage = { inputTokens: 0, outputTokens: 0 };
    const totalDelta = usage.inputTokens + usage.outputTokens;
    if (totalDelta > 0) {
      orgDb.incrementTokens(org.id, bob.id, totalDelta);
    }

    expect(orgDb.getMember(org.id, bob.id).tokens_used).toBe(0);
  });
});
