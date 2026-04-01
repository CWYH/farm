import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { createTestDb, cleanupTestDb, createDbOperations } from '../helpers/testDb.js';

let db, userDb, sessionDb, orgDb;

beforeEach(() => {
  if (db) { try { db.close(); } catch (e) {} }
  const result = createTestDb();
  db = result.db;
  const ops = createDbOperations(db);
  userDb = ops.userDb;
  sessionDb = ops.sessionDb;
  orgDb = ops.orgDb;
});

afterAll(() => { cleanupTestDb(); });

// Helper to create a user quickly
function createUser(username, role = 'user') {
  return userDb.createFull(username, 'hash123', `${username}@test.com`, role);
}

describe('orgDb', () => {
  // =========================================================================
  // Organization CRUD
  // =========================================================================
  describe('create', () => {
    it('should create an organization', () => {
      const owner = createUser('alice', 'admin');
      const org = orgDb.create('Test Org', owner.id);
      expect(org.id).toMatch(/^org_/);
      expect(org.name).toBe('Test Org');
      expect(org.owner_id).toBe(owner.id);
      expect(org.created_at).toBeGreaterThan(0);
    });

    it('should auto-add owner as admin member', () => {
      const owner = createUser('alice', 'admin');
      const org = orgDb.create('My Org', owner.id);
      const member = orgDb.getMember(org.id, owner.id);
      expect(member).not.toBeNull();
      expect(member.role).toBe('admin');
    });

    it('should create org with custom settings', () => {
      const owner = createUser('alice');
      const org = orgDb.create('Custom Org', owner.id, { maxAgents: 5 });
      const fetched = orgDb.get(org.id);
      expect(JSON.parse(fetched.settings)).toEqual({ maxAgents: 5 });
    });
  });

  describe('get', () => {
    it('should return org by id', () => {
      const owner = createUser('alice');
      const org = orgDb.create('Get Org', owner.id);
      const fetched = orgDb.get(org.id);
      expect(fetched.name).toBe('Get Org');
      expect(fetched.owner_id).toBe(owner.id);
    });

    it('should return null for non-existent org', () => {
      expect(orgDb.get('org_nonexistent')).toBeNull();
    });
  });

  describe('getByOwner', () => {
    it('should return orgs owned by user', () => {
      const owner = createUser('alice');
      orgDb.create('Org A', owner.id);
      orgDb.create('Org B', owner.id);
      const orgs = orgDb.getByOwner(owner.id);
      expect(orgs).toHaveLength(2);
    });

    it('should not return orgs owned by others', () => {
      const alice = createUser('alice');
      const bob = createUser('bob');
      orgDb.create('Alice Org', alice.id);
      orgDb.create('Bob Org', bob.id);
      const aliceOrgs = orgDb.getByOwner(alice.id);
      expect(aliceOrgs).toHaveLength(1);
      expect(aliceOrgs[0].name).toBe('Alice Org');
    });
  });

  describe('getByUser', () => {
    it('should return orgs user is a member of', () => {
      const alice = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Shared Org', alice.id);
      orgDb.addMember(org.id, bob.id, 'member');
      const bobOrgs = orgDb.getByUser(bob.id);
      expect(bobOrgs).toHaveLength(1);
      expect(bobOrgs[0].name).toBe('Shared Org');
    });

    it('should include orgs where user is owner (auto-member)', () => {
      const alice = createUser('alice');
      orgDb.create('My Org', alice.id);
      const orgs = orgDb.getByUser(alice.id);
      expect(orgs).toHaveLength(1);
    });
  });

  describe('update', () => {
    it('should update org name', () => {
      const owner = createUser('alice');
      const org = orgDb.create('Old Name', owner.id);
      const updated = orgDb.update(org.id, { name: 'New Name' });
      expect(updated.name).toBe('New Name');
      expect(orgDb.get(org.id).name).toBe('New Name');
    });

    it('should update org settings', () => {
      const owner = createUser('alice');
      const org = orgDb.create('Org', owner.id);
      orgDb.update(org.id, { settings: { limit: 100 } });
      expect(JSON.parse(orgDb.get(org.id).settings)).toEqual({ limit: 100 });
    });

    it('should return null for non-existent org', () => {
      expect(orgDb.update('org_fake', { name: 'X' })).toBeNull();
    });
  });

  describe('delete', () => {
    it('should delete org', () => {
      const owner = createUser('alice');
      const org = orgDb.create('Doomed Org', owner.id);
      orgDb.delete(org.id);
      expect(orgDb.get(org.id)).toBeNull();
    });

    it('should cascade delete members when foreign keys enabled', () => {
      // Enable foreign keys for cascade test
      db.pragma('foreign_keys = ON');
      const alice = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Cascade Org', alice.id);
      orgDb.addMember(org.id, bob.id);
      orgDb.delete(org.id);
      expect(orgDb.getMember(org.id, bob.id)).toBeNull();
      expect(orgDb.getMember(org.id, alice.id)).toBeNull();
      db.pragma('foreign_keys = OFF');
    });

    it('should cascade delete org agents when foreign keys enabled', () => {
      db.pragma('foreign_keys = ON');
      const owner = createUser('alice');
      const org = orgDb.create('Agent Org', owner.id);
      const agent = orgDb.addAgent(org.id, { baseDir: '/tmp' });
      orgDb.delete(org.id);
      expect(orgDb.getAgentBySecret(agent.agent_secret)).toBeNull();
      db.pragma('foreign_keys = OFF');
    });
  });

  // =========================================================================
  // Member Management
  // =========================================================================
  describe('addMember', () => {
    it('should add a member with default settings', () => {
      const owner = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Team', owner.id);
      const member = orgDb.addMember(org.id, bob.id);
      expect(member.org_id).toBe(org.id);
      expect(member.user_id).toBe(bob.id);
      expect(member.role).toBe('member');
      expect(member.monthly_instance_limit).toBe(3);
      expect(member.tokens_used).toBe(0);
    });

    it('should add member with custom options', () => {
      const owner = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Custom Team', owner.id);
      const member = orgDb.addMember(org.id, bob.id, 'admin', {
        allowedDirs: ['/home/bob/project'],
        monthlyTokenLimit: 100000,
        monthlyInstanceLimit: 5
      });
      expect(member.role).toBe('admin');
      expect(JSON.parse(member.allowed_dirs)).toEqual(['/home/bob/project']);
      expect(member.monthly_token_limit).toBe(100000);
      expect(member.monthly_instance_limit).toBe(5);
    });
  });

  describe('getMember', () => {
    it('should return member data', () => {
      const owner = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Team', owner.id);
      orgDb.addMember(org.id, bob.id);
      const member = orgDb.getMember(org.id, bob.id);
      expect(member).not.toBeNull();
      expect(member.user_id).toBe(bob.id);
    });

    it('should return null for non-member', () => {
      const owner = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Team', owner.id);
      expect(orgDb.getMember(org.id, bob.id)).toBeNull();
    });
  });

  describe('getMembers', () => {
    it('should return all members with user info', () => {
      const alice = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Team', alice.id);
      orgDb.addMember(org.id, bob.id);
      const members = orgDb.getMembers(org.id);
      expect(members).toHaveLength(2); // alice (owner) + bob
      expect(members.some(m => m.username === 'alice')).toBe(true);
      expect(members.some(m => m.username === 'bob')).toBe(true);
    });
  });

  describe('getUserMemberships', () => {
    it('should return all org memberships for a user', () => {
      const alice = createUser('alice');
      const bob = createUser('bob');
      const org1 = orgDb.create('Org1', alice.id);
      const org2 = orgDb.create('Org2', alice.id);
      orgDb.addMember(org1.id, bob.id);
      orgDb.addMember(org2.id, bob.id);
      const memberships = orgDb.getUserMemberships(bob.id);
      expect(memberships).toHaveLength(2);
    });
  });

  describe('updateMember', () => {
    it('should update member role', () => {
      const alice = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Team', alice.id);
      orgDb.addMember(org.id, bob.id, 'member');
      const updated = orgDb.updateMember(org.id, bob.id, { role: 'admin' });
      expect(updated.role).toBe('admin');
      expect(orgDb.getMember(org.id, bob.id).role).toBe('admin');
    });

    it('should update allowed dirs', () => {
      const alice = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Team', alice.id);
      orgDb.addMember(org.id, bob.id);
      orgDb.updateMember(org.id, bob.id, { allowedDirs: ['/home/bob/a', '/home/bob/b'] });
      const member = orgDb.getMember(org.id, bob.id);
      expect(JSON.parse(member.allowed_dirs)).toEqual(['/home/bob/a', '/home/bob/b']);
    });

    it('should update token limit', () => {
      const alice = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Team', alice.id);
      orgDb.addMember(org.id, bob.id);
      orgDb.updateMember(org.id, bob.id, { monthlyTokenLimit: 50000 });
      expect(orgDb.getMember(org.id, bob.id).monthly_token_limit).toBe(50000);
    });

    it('should return null for non-existent member', () => {
      const alice = createUser('alice');
      const org = orgDb.create('Team', alice.id);
      expect(orgDb.updateMember(org.id, 'fake_user', { role: 'admin' })).toBeNull();
    });

    it('should preserve unchanged fields', () => {
      const alice = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Team', alice.id);
      orgDb.addMember(org.id, bob.id, 'member', { monthlyTokenLimit: 10000, monthlyInstanceLimit: 5 });
      orgDb.updateMember(org.id, bob.id, { role: 'admin' });
      const m = orgDb.getMember(org.id, bob.id);
      expect(m.role).toBe('admin');
      expect(m.monthly_token_limit).toBe(10000);
      expect(m.monthly_instance_limit).toBe(5);
    });
  });

  describe('removeMember', () => {
    it('should remove a member', () => {
      const alice = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Team', alice.id);
      orgDb.addMember(org.id, bob.id);
      orgDb.removeMember(org.id, bob.id);
      expect(orgDb.getMember(org.id, bob.id)).toBeNull();
    });
  });

  // =========================================================================
  // Token Tracking
  // =========================================================================
  describe('incrementTokens', () => {
    it('should increment token usage', () => {
      const alice = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Team', alice.id);
      orgDb.addMember(org.id, bob.id);
      orgDb.incrementTokens(org.id, bob.id, 1000);
      expect(orgDb.getMember(org.id, bob.id).tokens_used).toBe(1000);
      orgDb.incrementTokens(org.id, bob.id, 500);
      expect(orgDb.getMember(org.id, bob.id).tokens_used).toBe(1500);
    });

    it('should ignore zero or negative delta', () => {
      const alice = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Team', alice.id);
      orgDb.addMember(org.id, bob.id);
      orgDb.incrementTokens(org.id, bob.id, 0);
      orgDb.incrementTokens(org.id, bob.id, -100);
      expect(orgDb.getMember(org.id, bob.id).tokens_used).toBe(0);
    });
  });

  describe('resetTokensIfNeeded', () => {
    it('should reset tokens when no reset has occurred', () => {
      const alice = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Team', alice.id);
      orgDb.addMember(org.id, bob.id);
      orgDb.incrementTokens(org.id, bob.id, 5000);
      // First reset should zero out and set reset_at
      orgDb.resetTokensIfNeeded(org.id, bob.id);
      const member = orgDb.getMember(org.id, bob.id);
      expect(member.tokens_used).toBe(0);
      expect(member.tokens_reset_at).toBeGreaterThan(0);
    });

    it('should not reset tokens within the same month', () => {
      const alice = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Team', alice.id);
      orgDb.addMember(org.id, bob.id);
      // First reset sets the timestamp
      orgDb.resetTokensIfNeeded(org.id, bob.id);
      // Accumulate some tokens
      orgDb.incrementTokens(org.id, bob.id, 3000);
      // Second reset within same month should NOT reset
      orgDb.resetTokensIfNeeded(org.id, bob.id);
      expect(orgDb.getMember(org.id, bob.id).tokens_used).toBe(3000);
    });
  });

  // =========================================================================
  // Agent Sharing
  // =========================================================================
  describe('addAgent', () => {
    it('should create an agent with generated secret', () => {
      const owner = createUser('alice');
      const org = orgDb.create('Agent Org', owner.id);
      const agent = orgDb.addAgent(org.id, { safeMode: true, baseDir: '/home/shared' });
      expect(agent.agent_secret).toBeTruthy();
      expect(agent.agent_secret.length).toBe(64); // 32 bytes hex
      expect(agent.safe_mode).toBe(1);
      expect(agent.base_dir).toBe('/home/shared');
    });

    it('should create agent with defaults', () => {
      const owner = createUser('alice');
      const org = orgDb.create('Org', owner.id);
      const agent = orgDb.addAgent(org.id);
      expect(agent.safe_mode).toBe(1);
      expect(agent.base_dir).toBeNull();
    });
  });

  describe('getAgentBySecret', () => {
    it('should find agent by secret', () => {
      const owner = createUser('alice');
      const org = orgDb.create('Org', owner.id);
      const agent = orgDb.addAgent(org.id, { baseDir: '/data' });
      const found = orgDb.getAgentBySecret(agent.agent_secret);
      expect(found).not.toBeNull();
      expect(found.org_id).toBe(org.id);
      expect(found.base_dir).toBe('/data');
    });

    it('should return null for unknown secret', () => {
      expect(orgDb.getAgentBySecret('nonexistent_secret')).toBeNull();
    });

    it('should return null for null/empty secret', () => {
      expect(orgDb.getAgentBySecret(null)).toBeNull();
      expect(orgDb.getAgentBySecret('')).toBeNull();
    });
  });

  describe('getAgents', () => {
    it('should return all agents for an org', () => {
      const owner = createUser('alice');
      const org = orgDb.create('Multi Agent', owner.id);
      orgDb.addAgent(org.id, { baseDir: '/a' });
      orgDb.addAgent(org.id, { baseDir: '/b' });
      const agents = orgDb.getAgents(org.id);
      expect(agents).toHaveLength(2);
    });
  });

  describe('removeAgent', () => {
    it('should remove an agent', () => {
      const owner = createUser('alice');
      const org = orgDb.create('Org', owner.id);
      const agent = orgDb.addAgent(org.id);
      orgDb.removeAgent(org.id, agent.agent_secret);
      expect(orgDb.getAgentBySecret(agent.agent_secret)).toBeNull();
    });
  });

  // =========================================================================
  // Quota Checks
  // =========================================================================
  describe('isWithinTokenLimit', () => {
    it('should return true when limit is 0 (unlimited)', () => {
      const alice = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Team', alice.id);
      orgDb.addMember(org.id, bob.id, 'member', { monthlyTokenLimit: 0 });
      orgDb.incrementTokens(org.id, bob.id, 999999);
      expect(orgDb.isWithinTokenLimit(org.id, bob.id)).toBe(true);
    });

    it('should return true when under limit', () => {
      const alice = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Team', alice.id);
      orgDb.addMember(org.id, bob.id, 'member', { monthlyTokenLimit: 10000 });
      // Reset first so tokens_used = 0 and reset_at is this month
      orgDb.resetTokensIfNeeded(org.id, bob.id);
      orgDb.incrementTokens(org.id, bob.id, 5000);
      expect(orgDb.isWithinTokenLimit(org.id, bob.id)).toBe(true);
    });

    it('should return false when at or over limit', () => {
      const alice = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Team', alice.id);
      orgDb.addMember(org.id, bob.id, 'member', { monthlyTokenLimit: 10000 });
      orgDb.resetTokensIfNeeded(org.id, bob.id);
      orgDb.incrementTokens(org.id, bob.id, 10000);
      expect(orgDb.isWithinTokenLimit(org.id, bob.id)).toBe(false);
    });

    it('should return true for non-existent member', () => {
      const alice = createUser('alice');
      const org = orgDb.create('Team', alice.id);
      expect(orgDb.isWithinTokenLimit(org.id, 'fake_user')).toBe(true);
    });
  });

  describe('isWithinInstanceLimit', () => {
    it('should return true when limit is 0 (unlimited)', () => {
      const alice = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Team', alice.id);
      orgDb.addMember(org.id, bob.id, 'member', { monthlyInstanceLimit: 0 });
      expect(orgDb.isWithinInstanceLimit(org.id, bob.id)).toBe(true);
    });

    it('should return true when under instance limit', () => {
      const alice = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Team', alice.id);
      orgDb.addMember(org.id, bob.id, 'member', { monthlyInstanceLimit: 3 });
      // No active sessions — should be within limit
      expect(orgDb.isWithinInstanceLimit(org.id, bob.id)).toBe(true);
    });

    it('should return false when at instance limit', () => {
      const alice = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Team', alice.id);
      const agent = orgDb.addAgent(org.id);
      orgDb.addMember(org.id, bob.id, 'member', { monthlyInstanceLimit: 2 });

      // Create active sessions
      for (let i = 0; i < 2; i++) {
        sessionDb.create(`sess_${i}`, agent.agent_secret, 'test-agent', '/work', null, null, bob.id);
        orgDb.setSessionOrgId(`sess_${i}`, org.id);
      }

      expect(orgDb.isWithinInstanceLimit(org.id, bob.id)).toBe(false);
    });
  });

  describe('countActiveInstances', () => {
    it('should count active sessions for user in org', () => {
      const alice = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Team', alice.id);
      const agent = orgDb.addAgent(org.id);

      // Create 3 sessions, deactivate one
      for (let i = 0; i < 3; i++) {
        sessionDb.create(`sess_${i}`, agent.agent_secret, 'test-agent', '/work', null, null, bob.id);
        orgDb.setSessionOrgId(`sess_${i}`, org.id);
      }
      sessionDb.setActive('sess_2', false);

      expect(orgDb.countActiveInstances(bob.id, org.id)).toBe(2);
    });
  });

  // =========================================================================
  // Helpers
  // =========================================================================
  describe('isAdmin', () => {
    it('should return true for org owner', () => {
      const alice = createUser('alice');
      const org = orgDb.create('Team', alice.id);
      expect(orgDb.isAdmin(org.id, alice.id)).toBe(true);
    });

    it('should return true for admin member', () => {
      const alice = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Team', alice.id);
      orgDb.addMember(org.id, bob.id, 'admin');
      expect(orgDb.isAdmin(org.id, bob.id)).toBe(true);
    });

    it('should return false for regular member', () => {
      const alice = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Team', alice.id);
      orgDb.addMember(org.id, bob.id, 'member');
      expect(orgDb.isAdmin(org.id, bob.id)).toBe(false);
    });

    it('should return false for non-member', () => {
      const alice = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Team', alice.id);
      expect(orgDb.isAdmin(org.id, bob.id)).toBe(false);
    });

    it('should return false for non-existent org', () => {
      expect(orgDb.isAdmin('org_fake', 'user_fake')).toBe(false);
    });
  });

  describe('isMember', () => {
    it('should return true for member', () => {
      const alice = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Team', alice.id);
      orgDb.addMember(org.id, bob.id);
      expect(orgDb.isMember(org.id, bob.id)).toBe(true);
    });

    it('should return true for owner (auto-member)', () => {
      const alice = createUser('alice');
      const org = orgDb.create('Team', alice.id);
      expect(orgDb.isMember(org.id, alice.id)).toBe(true);
    });

    it('should return false for non-member', () => {
      const alice = createUser('alice');
      const bob = createUser('bob');
      const org = orgDb.create('Team', alice.id);
      expect(orgDb.isMember(org.id, bob.id)).toBe(false);
    });
  });

  // =========================================================================
  // Edge Cases
  // =========================================================================
  describe('edge cases', () => {
    it('should handle multiple orgs per user', () => {
      const alice = createUser('alice');
      const bob = createUser('bob');
      const org1 = orgDb.create('Org1', alice.id);
      const org2 = orgDb.create('Org2', bob.id);
      orgDb.addMember(org1.id, bob.id);
      orgDb.addMember(org2.id, alice.id);
      expect(orgDb.getByUser(alice.id)).toHaveLength(2);
      expect(orgDb.getByUser(bob.id)).toHaveLength(2);
    });

    it('should handle org with many agents', () => {
      const alice = createUser('alice');
      const org = orgDb.create('Many Agents', alice.id);
      for (let i = 0; i < 10; i++) {
        orgDb.addAgent(org.id, { baseDir: `/dir/${i}` });
      }
      expect(orgDb.getAgents(org.id)).toHaveLength(10);
    });

    it('should generate unique secrets for each org agent', () => {
      const alice = createUser('alice');
      const org = orgDb.create('Unique Secrets', alice.id);
      const secrets = new Set();
      for (let i = 0; i < 20; i++) {
        const agent = orgDb.addAgent(org.id);
        secrets.add(agent.agent_secret);
      }
      expect(secrets.size).toBe(20);
    });

    it('should allow same user in multiple orgs with different settings', () => {
      const alice = createUser('alice');
      const bob = createUser('bob');
      const org1 = orgDb.create('Org1', alice.id);
      const org2 = orgDb.create('Org2', alice.id);
      orgDb.addMember(org1.id, bob.id, 'member', { monthlyTokenLimit: 10000, allowedDirs: ['/a'] });
      orgDb.addMember(org2.id, bob.id, 'admin', { monthlyTokenLimit: 50000, allowedDirs: ['/b'] });
      const m1 = orgDb.getMember(org1.id, bob.id);
      const m2 = orgDb.getMember(org2.id, bob.id);
      expect(m1.role).toBe('member');
      expect(m1.monthly_token_limit).toBe(10000);
      expect(m2.role).toBe('admin');
      expect(m2.monthly_token_limit).toBe(50000);
    });
  });
});
