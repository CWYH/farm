import { userDb, orgDb } from '../database.js';
import { CONFIG } from '../config.js';

/**
 * Register organization-related API routes.
 */
export function registerOrgRoutes(app, { requireAuth }) {

  // =========================================================================
  // Helper: resolve current user from JWT username
  // =========================================================================
  function getUser(req, res) {
    if (CONFIG.skipAuth) {
      // In dev mode, use a fixed dev user
      const user = userDb.getByUsername('dev-user');
      if (!user) {
        res.status(400).json({ error: 'Dev user not found' });
        return null;
      }
      return user;
    }
    const user = userDb.getByUsername(req.user.username);
    if (!user) {
      res.status(400).json({ error: 'User not found' });
      return null;
    }
    return user;
  }

  // =========================================================================
  // Organization CRUD
  // =========================================================================

  // Create organization (any authenticated user)
  app.post('/api/orgs', requireAuth, (req, res) => {
    try {
      const user = getUser(req, res);
      if (!user) return;

      const { name } = req.body;
      if (!name || !name.trim()) {
        return res.status(400).json({ error: 'Organization name is required' });
      }

      const org = orgDb.create(name.trim(), user.id);
      res.json(org);
    } catch (err) {
      console.error('Create org error:', err);
      res.status(500).json({ error: 'Failed to create organization' });
    }
  });

  // List my organizations (all orgs I'm a member of)
  app.get('/api/orgs', requireAuth, (req, res) => {
    try {
      const user = getUser(req, res);
      if (!user) return;

      const orgs = orgDb.getByUser(user.id);
      res.json({ orgs });
    } catch (err) {
      console.error('List orgs error:', err);
      res.status(500).json({ error: 'Failed to list organizations' });
    }
  });

  // Get organization detail (must be member)
  app.get('/api/orgs/:id', requireAuth, (req, res) => {
    try {
      const user = getUser(req, res);
      if (!user) return;

      const org = orgDb.get(req.params.id);
      if (!org) {
        return res.status(404).json({ error: 'Organization not found' });
      }
      if (!orgDb.isMember(org.id, user.id)) {
        return res.status(403).json({ error: 'Not a member of this organization' });
      }

      const members = orgDb.getMembers(org.id);
      const myMembership = orgDb.getMember(org.id, user.id);
      res.json({ ...org, members, myRole: myMembership?.role });
    } catch (err) {
      console.error('Get org error:', err);
      res.status(500).json({ error: 'Failed to get organization' });
    }
  });

  // Update organization (admin only)
  app.put('/api/orgs/:id', requireAuth, (req, res) => {
    try {
      const user = getUser(req, res);
      if (!user) return;

      if (!orgDb.isAdmin(req.params.id, user.id)) {
        return res.status(403).json({ error: 'Admin access required' });
      }

      const updated = orgDb.update(req.params.id, req.body);
      if (!updated) {
        return res.status(404).json({ error: 'Organization not found' });
      }
      res.json(updated);
    } catch (err) {
      console.error('Update org error:', err);
      res.status(500).json({ error: 'Failed to update organization' });
    }
  });

  // Delete organization (owner only)
  app.delete('/api/orgs/:id', requireAuth, (req, res) => {
    try {
      const user = getUser(req, res);
      if (!user) return;

      const org = orgDb.get(req.params.id);
      if (!org) {
        return res.status(404).json({ error: 'Organization not found' });
      }
      if (org.owner_id !== user.id) {
        return res.status(403).json({ error: 'Only the owner can delete the organization' });
      }

      orgDb.delete(req.params.id);
      res.json({ success: true });
    } catch (err) {
      console.error('Delete org error:', err);
      res.status(500).json({ error: 'Failed to delete organization' });
    }
  });

  // =========================================================================
  // Member Management
  // =========================================================================

  // List members (admin only)
  app.get('/api/orgs/:id/members', requireAuth, (req, res) => {
    try {
      const user = getUser(req, res);
      if (!user) return;

      if (!orgDb.isAdmin(req.params.id, user.id)) {
        return res.status(403).json({ error: 'Admin access required' });
      }

      const members = orgDb.getMembers(req.params.id);
      res.json({ members });
    } catch (err) {
      console.error('List members error:', err);
      res.status(500).json({ error: 'Failed to list members' });
    }
  });

  // Add member (admin only, by username)
  app.post('/api/orgs/:id/members', requireAuth, (req, res) => {
    try {
      const user = getUser(req, res);
      if (!user) return;

      if (!orgDb.isAdmin(req.params.id, user.id)) {
        return res.status(403).json({ error: 'Admin access required' });
      }

      const { username, role = 'member', allowedDirs = [], monthlyTokenLimit = 0, monthlyInstanceLimit = 3 } = req.body;
      if (!username) {
        return res.status(400).json({ error: 'Username is required' });
      }

      const targetUser = userDb.getByUsername(username);
      if (!targetUser) {
        return res.status(404).json({ error: 'User not found' });
      }

      // Check if already a member
      if (orgDb.getMember(req.params.id, targetUser.id)) {
        return res.status(409).json({ error: 'User is already a member' });
      }

      const member = orgDb.addMember(req.params.id, targetUser.id, role, {
        allowedDirs, monthlyTokenLimit, monthlyInstanceLimit
      });
      res.json({ ...member, username: targetUser.username, display_name: targetUser.display_name });
    } catch (err) {
      console.error('Add member error:', err);
      res.status(500).json({ error: 'Failed to add member' });
    }
  });

  // Update member (admin only)
  app.put('/api/orgs/:id/members/:uid', requireAuth, (req, res) => {
    try {
      const user = getUser(req, res);
      if (!user) return;

      if (!orgDb.isAdmin(req.params.id, user.id)) {
        return res.status(403).json({ error: 'Admin access required' });
      }

      // Cannot demote the owner
      const org = orgDb.get(req.params.id);
      if (org && org.owner_id === req.params.uid && req.body.role && req.body.role !== 'admin') {
        return res.status(400).json({ error: 'Cannot change the owner\'s role' });
      }

      const updated = orgDb.updateMember(req.params.id, req.params.uid, req.body);
      if (!updated) {
        return res.status(404).json({ error: 'Member not found' });
      }
      res.json(updated);
    } catch (err) {
      console.error('Update member error:', err);
      res.status(500).json({ error: 'Failed to update member' });
    }
  });

  // Remove member (admin only)
  app.delete('/api/orgs/:id/members/:uid', requireAuth, (req, res) => {
    try {
      const user = getUser(req, res);
      if (!user) return;

      if (!orgDb.isAdmin(req.params.id, user.id)) {
        return res.status(403).json({ error: 'Admin access required' });
      }

      // Cannot remove the owner
      const org = orgDb.get(req.params.id);
      if (org && org.owner_id === req.params.uid) {
        return res.status(400).json({ error: 'Cannot remove the organization owner' });
      }

      orgDb.removeMember(req.params.id, req.params.uid);
      res.json({ success: true });
    } catch (err) {
      console.error('Remove member error:', err);
      res.status(500).json({ error: 'Failed to remove member' });
    }
  });

  // Get member usage (admin or self)
  app.get('/api/orgs/:id/members/:uid/usage', requireAuth, (req, res) => {
    try {
      const user = getUser(req, res);
      if (!user) return;

      // Allow admin or the member themselves
      if (!orgDb.isAdmin(req.params.id, user.id) && user.id !== req.params.uid) {
        return res.status(403).json({ error: 'Permission denied' });
      }

      const member = orgDb.getMember(req.params.id, req.params.uid);
      if (!member) {
        return res.status(404).json({ error: 'Member not found' });
      }

      res.json({
        tokens_used: member.tokens_used,
        monthly_token_limit: member.monthly_token_limit,
        monthly_instance_limit: member.monthly_instance_limit,
        active_instances: orgDb.countActiveInstances(req.params.uid, req.params.id),
        tokens_reset_at: member.tokens_reset_at
      });
    } catch (err) {
      console.error('Get member usage error:', err);
      res.status(500).json({ error: 'Failed to get usage' });
    }
  });

  // =========================================================================
  // Agent Sharing
  // =========================================================================

  // Share an agent (generate org-specific secret) — admin only
  app.post('/api/orgs/:id/agents', requireAuth, (req, res) => {
    try {
      const user = getUser(req, res);
      if (!user) return;

      if (!orgDb.isAdmin(req.params.id, user.id)) {
        return res.status(403).json({ error: 'Admin access required' });
      }

      const { safeMode = true, baseDir = null } = req.body;
      const orgAgent = orgDb.addAgent(req.params.id, { safeMode, baseDir });
      res.json(orgAgent);
    } catch (err) {
      console.error('Add org agent error:', err);
      res.status(500).json({ error: 'Failed to share agent' });
    }
  });

  // List shared agents — admin only
  app.get('/api/orgs/:id/agents', requireAuth, (req, res) => {
    try {
      const user = getUser(req, res);
      if (!user) return;

      if (!orgDb.isAdmin(req.params.id, user.id)) {
        return res.status(403).json({ error: 'Admin access required' });
      }

      const agents = orgDb.getAgents(req.params.id);
      res.json({ agents });
    } catch (err) {
      console.error('List org agents error:', err);
      res.status(500).json({ error: 'Failed to list shared agents' });
    }
  });

  // Remove shared agent — admin only
  app.delete('/api/orgs/:id/agents/:secret', requireAuth, (req, res) => {
    try {
      const user = getUser(req, res);
      if (!user) return;

      if (!orgDb.isAdmin(req.params.id, user.id)) {
        return res.status(403).json({ error: 'Admin access required' });
      }

      orgDb.removeAgent(req.params.id, req.params.secret);
      res.json({ success: true });
    } catch (err) {
      console.error('Remove org agent error:', err);
      res.status(500).json({ error: 'Failed to remove shared agent' });
    }
  });

  // =========================================================================
  // Usage Statistics (admin only)
  // =========================================================================

  // Org-wide usage summary
  app.get('/api/orgs/:id/usage', requireAuth, (req, res) => {
    try {
      const user = getUser(req, res);
      if (!user) return;

      if (!orgDb.isAdmin(req.params.id, user.id)) {
        return res.status(403).json({ error: 'Admin access required' });
      }

      const members = orgDb.getMembers(req.params.id);
      let totalTokensUsed = 0;
      const memberUsage = members.map(m => {
        totalTokensUsed += m.tokens_used || 0;
        return {
          user_id: m.user_id,
          username: m.username,
          display_name: m.display_name,
          role: m.role,
          tokens_used: m.tokens_used,
          monthly_token_limit: m.monthly_token_limit,
          monthly_instance_limit: m.monthly_instance_limit,
          active_instances: orgDb.countActiveInstances(m.user_id, req.params.id)
        };
      });

      res.json({
        total_tokens_used: totalTokensUsed,
        member_count: members.length,
        members: memberUsage
      });
    } catch (err) {
      console.error('Get org usage error:', err);
      res.status(500).json({ error: 'Failed to get usage statistics' });
    }
  });
}
