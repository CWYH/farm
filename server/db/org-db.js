import { stmts, generateOrgId, generateAgentSecret } from './connection.js';
import db from './connection.js';

export const orgDb = {
  // =========================================================================
  // Organization CRUD
  // =========================================================================

  create(name, ownerId, settings = {}) {
    const id = generateOrgId();
    const now = Date.now();
    const settingsJson = JSON.stringify(settings);
    stmts.insertOrg.run(id, name, ownerId, settingsJson, now);
    // Owner is automatically added as admin member
    stmts.insertOrgMember.run(id, ownerId, 'admin', '[]', 0, 0, now);
    return { id, name, owner_id: ownerId, settings: settingsJson, created_at: now };
  },

  get(orgId) {
    return stmts.getOrg.get(orgId) || null;
  },

  getByOwner(ownerId) {
    return stmts.getOrgsByOwner.all(ownerId);
  },

  /**
   * Get all orgs the user is a member of (including owned orgs).
   */
  getByUser(userId) {
    return stmts.getOrgsByUser.all(userId);
  },

  update(orgId, { name, settings }) {
    const org = stmts.getOrg.get(orgId);
    if (!org) return null;
    const newName = name !== undefined ? name : org.name;
    const newSettings = settings !== undefined ? JSON.stringify(settings) : org.settings;
    stmts.updateOrg.run(newName, newSettings, orgId);
    return { ...org, name: newName, settings: newSettings };
  },

  /**
   * Delete org and all members/agents (cascaded by ON DELETE CASCADE).
   */
  delete(orgId) {
    stmts.deleteOrg.run(orgId);
  },

  // =========================================================================
  // Member Management
  // =========================================================================

  addMember(orgId, userId, role = 'member', opts = {}) {
    const {
      allowedDirs = [],
      monthlyTokenLimit = 0,
      monthlyInstanceLimit = 3,
    } = opts;
    const now = Date.now();
    stmts.insertOrgMember.run(
      orgId, userId, role,
      JSON.stringify(allowedDirs),
      monthlyTokenLimit, monthlyInstanceLimit,
      now
    );
    return {
      org_id: orgId, user_id: userId, role,
      allowed_dirs: JSON.stringify(allowedDirs),
      monthly_token_limit: monthlyTokenLimit,
      monthly_instance_limit: monthlyInstanceLimit,
      tokens_used: 0, tokens_reset_at: null,
      joined_at: now
    };
  },

  getMember(orgId, userId) {
    return stmts.getOrgMember.get(orgId, userId) || null;
  },

  /**
   * Get all members with their user info (username, display_name).
   */
  getMembers(orgId) {
    return stmts.getOrgMembers.all(orgId);
  },

  getUserMemberships(userId) {
    return stmts.getUserOrgMemberships.all(userId);
  },

  updateMember(orgId, userId, { role, allowedDirs, monthlyTokenLimit, monthlyInstanceLimit }) {
    const existing = stmts.getOrgMember.get(orgId, userId);
    if (!existing) return null;
    const newRole = role !== undefined ? role : existing.role;
    const newDirs = allowedDirs !== undefined ? JSON.stringify(allowedDirs) : existing.allowed_dirs;
    const newTokenLimit = monthlyTokenLimit !== undefined ? monthlyTokenLimit : existing.monthly_token_limit;
    const newInstanceLimit = monthlyInstanceLimit !== undefined ? monthlyInstanceLimit : existing.monthly_instance_limit;
    stmts.updateOrgMember.run(newRole, newDirs, newTokenLimit, newInstanceLimit, orgId, userId);
    return { ...existing, role: newRole, allowed_dirs: newDirs, monthly_token_limit: newTokenLimit, monthly_instance_limit: newInstanceLimit };
  },

  removeMember(orgId, userId) {
    stmts.deleteOrgMember.run(orgId, userId);
  },

  // =========================================================================
  // Token Tracking
  // =========================================================================

  /**
   * Check if tokens_reset_at is in a different month and reset if so.
   */
  resetTokensIfNeeded(orgId, userId) {
    const member = stmts.getOrgMember.get(orgId, userId);
    if (!member) return;
    const now = new Date();
    const resetDate = member.tokens_reset_at ? new Date(member.tokens_reset_at) : null;
    if (!resetDate || now.getMonth() !== resetDate.getMonth() || now.getFullYear() !== resetDate.getFullYear()) {
      stmts.updateOrgMemberTokens.run(0, Date.now(), orgId, userId);
    }
  },

  /**
   * Add token delta to member's monthly usage.
   */
  incrementTokens(orgId, userId, delta) {
    if (delta <= 0) return;
    stmts.incrementOrgMemberTokens.run(delta, orgId, userId);
  },

  // =========================================================================
  // Agent Sharing
  // =========================================================================

  /**
   * Share an agent with the org. Generates a new unique secret.
   * Returns the new org_agent record including the secret (show once to admin).
   */
  addAgent(orgId, { safeMode = true, baseDir = null } = {}) {
    const secret = generateAgentSecret();
    const now = Date.now();
    stmts.insertOrgAgent.run(orgId, secret, safeMode ? 1 : 0, baseDir, now);
    return { org_id: orgId, agent_secret: secret, safe_mode: safeMode ? 1 : 0, base_dir: baseDir, created_at: now };
  },

  getAgent(orgId, agentSecret) {
    return stmts.getOrgAgent.get(orgId, agentSecret) || null;
  },

  /**
   * Look up org agent by secret — used during Agent authentication.
   */
  getAgentBySecret(secret) {
    if (!secret) return null;
    return stmts.getOrgAgentBySecret.get(secret) || null;
  },

  getAgents(orgId) {
    return stmts.getOrgAgents.all(orgId);
  },

  removeAgent(orgId, agentSecret) {
    stmts.deleteOrgAgent.run(orgId, agentSecret);
  },

  // =========================================================================
  // Quota Checks
  // =========================================================================

  /**
   * Check if user is within their monthly token limit for this org.
   * Returns true if allowed (limit=0 means unlimited).
   */
  isWithinTokenLimit(orgId, userId) {
    this.resetTokensIfNeeded(orgId, userId);
    const member = stmts.getOrgMember.get(orgId, userId);
    if (!member || member.monthly_token_limit === 0) return true;
    return member.tokens_used < member.monthly_token_limit;
  },

  /**
   * Check if user is within their instance (active session) limit for this org.
   * Returns true if allowed (limit=0 means unlimited).
   */
  isWithinInstanceLimit(orgId, userId) {
    const member = stmts.getOrgMember.get(orgId, userId);
    if (!member || member.monthly_instance_limit === 0) return true;
    const { count } = stmts.countActiveSessionsByUserAndOrg.get(userId, orgId);
    return count < member.monthly_instance_limit;
  },

  /**
   * Count active sessions for a user in an org.
   */
  countActiveInstances(userId, orgId) {
    const { count } = stmts.countActiveSessionsByUserAndOrg.get(userId, orgId);
    return count;
  },

  // =========================================================================
  // Helpers
  // =========================================================================

  /**
   * Check if user is admin of the org (either org admin role or org owner).
   */
  isAdmin(orgId, userId) {
    const org = stmts.getOrg.get(orgId);
    if (!org) return false;
    if (org.owner_id === userId) return true;
    const member = stmts.getOrgMember.get(orgId, userId);
    return member?.role === 'admin';
  },

  /**
   * Check if user is a member of the org (any role).
   */
  isMember(orgId, userId) {
    return !!stmts.getOrgMember.get(orgId, userId);
  },
};
