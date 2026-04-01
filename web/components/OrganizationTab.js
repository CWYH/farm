import { useAuthStore } from '../stores/auth.js';

export default {
  name: 'OrganizationTab',
  emits: ['message'],
  template: `
    <div class="org-container">
      <!-- Loading -->
      <div v-if="loading && !loaded" class="db-loading">
        {{ $t('settings.dashboard.loading') }}
      </div>

      <!-- Org Detail View -->
      <template v-else-if="selectedOrg">
        <div class="org-detail">
          <!-- Back + Org Name Header -->
          <div class="org-detail-header">
            <button class="sp-btn sp-btn-muted org-back-btn" @click="selectedOrg = null; selectedOrgMembers = []; selectedOrgAgents = [];">
              <svg viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/></svg>
              {{ $t('org.back') }}
            </button>
            <h3 class="org-detail-name">{{ selectedOrg.name }}</h3>
            <span class="sp-badge sp-role-admin" v-if="selectedOrg.owner_id === authStore.userId">{{ $t('org.owner') }}</span>
            <span class="sp-badge sp-role-pro" v-else-if="isAdminOfSelected">{{ $t('org.admin') }}</span>
            <span class="sp-badge" v-else>{{ $t('org.member') }}</span>
          </div>

          <!-- Members Section -->
          <div class="sp-group" v-if="isAdminOfSelected">
            <div class="sp-group-title">{{ $t('org.members') }}</div>

            <!-- Add Member Row -->
            <div class="org-add-row">
              <input
                type="text"
                v-model="newMemberUsername"
                :placeholder="$t('org.usernamePlaceholder')"
                class="sp-input org-inline-input"
                @keyup.enter="addMember"
              />
              <div class="sp-custom-select org-role-select" :class="{ open: openDropdown === 'newMemberRole' }" v-click-outside="() => closeDropdown('newMemberRole')">
                <button class="sp-custom-select-trigger" @click="toggleDropdown('newMemberRole')">
                  <span>{{ newMemberRole === 'admin' ? $t('org.admin') : $t('org.member') }}</span>
                  <svg class="sp-custom-select-chevron" viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M7 10l5 5 5-5z"/></svg>
                </button>
                <div class="sp-custom-select-menu" v-show="openDropdown === 'newMemberRole'">
                  <div class="sp-custom-select-option" :class="{ active: newMemberRole === 'admin' }" @click="newMemberRole = 'admin'; closeDropdown('newMemberRole')">
                    {{ $t('org.admin') }}
                    <svg v-if="newMemberRole === 'admin'" class="sp-custom-select-check" viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>
                  </div>
                  <div class="sp-custom-select-option" :class="{ active: newMemberRole === 'member' }" @click="newMemberRole = 'member'; closeDropdown('newMemberRole')">
                    {{ $t('org.member') }}
                    <svg v-if="newMemberRole === 'member'" class="sp-custom-select-check" viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>
                  </div>
                </div>
              </div>
              <button class="sp-btn" @click="addMember" :disabled="addingMember || !newMemberUsername.trim()">
                {{ addingMember ? $t('org.adding') : $t('org.add') }}
              </button>
            </div>

            <!-- Members Table -->
            <div class="db-table-wrap" v-if="selectedOrgMembers.length > 0">
              <table class="db-table">
                <thead>
                  <tr>
                    <th>{{ $t('org.username') }}</th>
                    <th>{{ $t('org.role') }}</th>
                    <th>{{ $t('org.allowedDirs') }}</th>
                    <th class="db-cell-num">{{ $t('org.tokenLimit') }}</th>
                    <th class="db-cell-num">{{ $t('org.instanceLimit') }}</th>
                    <th class="db-cell-num">{{ $t('org.tokensUsed') }}</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="m in selectedOrgMembers" :key="m.user_id">
                    <td class="db-cell-name">
                      {{ m.username || m.display_name || m.user_id }}
                      <span class="sp-badge sp-role-admin" style="margin-left:4px;font-size:10px;" v-if="m.user_id === selectedOrg.owner_id">{{ $t('org.owner') }}</span>
                    </td>
                    <td>
                      <div class="sp-custom-select org-role-select-sm" :class="{ open: openDropdown === 'role-' + m.user_id }" v-click-outside="() => closeDropdown('role-' + m.user_id)">
                        <button class="sp-custom-select-trigger" @click="toggleDropdown('role-' + m.user_id)" :disabled="m.user_id === selectedOrg.owner_id">
                          <span>{{ m.role === 'admin' ? $t('org.admin') : $t('org.member') }}</span>
                          <svg class="sp-custom-select-chevron" viewBox="0 0 24 24" width="12" height="12"><path fill="currentColor" d="M7 10l5 5 5-5z"/></svg>
                        </button>
                        <div class="sp-custom-select-menu" v-show="openDropdown === 'role-' + m.user_id">
                          <div class="sp-custom-select-option" :class="{ active: m.role === 'admin' }" @click="updateMemberField(m, 'role', 'admin')">{{ $t('org.admin') }}</div>
                          <div class="sp-custom-select-option" :class="{ active: m.role === 'member' }" @click="updateMemberField(m, 'role', 'member')">{{ $t('org.member') }}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <textarea
                        class="org-dirs-input"
                        :value="formatDirs(m.allowed_dirs)"
                        @change="updateMemberDirs(m, $event.target.value)"
                        :placeholder="$t('org.allowedDirsPlaceholder')"
                        rows="2"
                      ></textarea>
                    </td>
                    <td class="db-cell-num">
                      <input
                        type="number"
                        class="org-num-input"
                        :value="m.monthly_token_limit"
                        @change="updateMemberField(m, 'monthlyTokenLimit', parseInt($event.target.value) || 0)"
                        min="0"
                      />
                    </td>
                    <td class="db-cell-num">
                      <input
                        type="number"
                        class="org-num-input"
                        :value="m.monthly_instance_limit"
                        @change="updateMemberField(m, 'monthlyInstanceLimit', parseInt($event.target.value) || 0)"
                        min="0"
                      />
                    </td>
                    <td class="db-cell-num">
                      {{ formatNumber(m.tokens_used || 0) }}
                    </td>
                    <td>
                      <button
                        class="sp-icon-btn org-remove-btn"
                        @click="removeMember(m)"
                        v-if="m.user_id !== selectedOrg.owner_id"
                        :title="$t('org.remove')"
                      >
                        <svg viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <!-- Mobile Members Cards -->
            <div class="db-card-list">
              <div class="db-user-card" v-for="m in selectedOrgMembers" :key="'m-' + m.user_id">
                <div class="db-user-card-name">
                  {{ m.username || m.display_name || m.user_id }}
                  <span class="sp-badge sp-role-admin" style="margin-left:4px;font-size:10px;" v-if="m.user_id === selectedOrg.owner_id">{{ $t('org.owner') }}</span>
                </div>
                <div class="db-user-card-stats">
                  <span>{{ $t('org.role') }}: {{ m.role === 'admin' ? $t('org.admin') : $t('org.member') }}</span>
                  <span>{{ $t('org.tokensUsed') }}: {{ formatNumber(m.tokens_used || 0) }}</span>
                  <span>{{ $t('org.tokenLimit') }}: {{ m.monthly_token_limit === 0 ? $t('org.unlimited') : formatNumber(m.monthly_token_limit) }}</span>
                </div>
                <button
                  class="sp-icon-btn org-remove-btn"
                  @click="removeMember(m)"
                  v-if="m.user_id !== selectedOrg.owner_id"
                  :title="$t('org.remove')"
                  style="position:absolute;top:8px;right:8px;"
                >
                  <svg viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>
                </button>
              </div>
              <div v-if="selectedOrgMembers.length === 0" class="db-empty">
                {{ $t('org.noOrgs') }}
              </div>
            </div>
          </div>

          <!-- Shared Agents Section -->
          <div class="sp-group" v-if="isAdminOfSelected">
            <div class="sp-group-title">{{ $t('org.sharedAgents') }}</div>

            <!-- Add Agent Row -->
            <div class="org-add-row">
              <input
                type="text"
                v-model="newAgentBaseDir"
                :placeholder="$t('org.baseDirPlaceholder')"
                class="sp-input org-inline-input"
              />
              <label class="org-checkbox-label">
                <input type="checkbox" v-model="newAgentSafeMode" />
                {{ $t('org.safeMode') }}
              </label>
              <button class="sp-btn" @click="addOrgAgent" :disabled="addingAgent">
                {{ addingAgent ? $t('org.adding') : $t('org.addAgent') }}
              </button>
            </div>

            <!-- Agent List -->
            <div class="org-agent-list" v-if="selectedOrgAgents.length > 0">
              <div class="org-agent-item" v-for="a in selectedOrgAgents" :key="a.agent_secret">
                <div class="org-agent-info">
                  <div class="org-agent-secret-row">
                    <span class="sp-label">{{ $t('org.agentSecret') }}:</span>
                    <code class="sp-secret org-secret-code">{{ showAgentSecrets[a.agent_secret] ? a.agent_secret : '••••••••' }}</code>
                    <button class="sp-icon-btn" @click="toggleAgentSecret(a.agent_secret)" :title="showAgentSecrets[a.agent_secret] ? $t('settings.security.hide') : $t('settings.security.show')">
                      <svg v-if="showAgentSecrets[a.agent_secret]" viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z"/></svg>
                      <svg v-else viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M12 7c2.76 0 5 2.24 5 5 0 .65-.13 1.26-.36 1.83l2.92 2.92c1.51-1.26 2.7-2.89 3.43-4.75-1.73-4.39-6-7.5-11-7.5-1.4 0-2.74.25-3.98.7l2.16 2.16C10.74 7.13 11.35 7 12 7zM2 4.27l2.28 2.28.46.46C3.08 8.3 1.78 10.02 1 12c1.73 4.39 6 7.5 11 7.5 1.55 0 3.03-.3 4.38-.84l.42.42L19.73 22 21 20.73 3.27 3 2 4.27zM7.53 9.8l1.55 1.55c-.05.21-.08.43-.08.65 0 1.66 1.34 3 3 3 .22 0 .44-.03.65-.08l1.55 1.55c-.67.33-1.41.53-2.2.53-2.76 0-5-2.24-5-5 0-.79.2-1.53.53-2.2zm4.31-.78l3.15 3.15.02-.16c0-1.66-1.34-3-3-3l-.17.01z"/></svg>
                    </button>
                    <button class="sp-icon-btn" @click="copyText(a.agent_secret)" :title="$t('common.copy')">
                      <svg viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/></svg>
                    </button>
                  </div>
                  <div class="org-agent-meta">
                    <span v-if="a.base_dir">{{ $t('org.baseDir') }}: {{ a.base_dir }}</span>
                    <span>{{ $t('org.safeMode') }}: {{ a.safe_mode ? '✓' : '✗' }}</span>
                    <span :class="a._connected ? 'org-status-on' : 'org-status-off'">
                      {{ a._connected ? $t('org.connected') : $t('org.disconnected') }}
                    </span>
                  </div>
                </div>
                <button class="sp-icon-btn org-remove-btn" @click="removeOrgAgent(a)" :title="$t('org.remove')">
                  <svg viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>
                </button>
              </div>
            </div>
            <p class="sp-desc" v-else>{{ $t('org.noAgents') }}</p>

            <!-- Agent Install Command -->
            <div class="sp-cmd-group" v-if="selectedOrgAgents.length > 0">
              <div class="sp-cmd-row">
                <span class="sp-cmd-label">{{ $t('settings.security.agentCmdInstall') }}</span>
                <code class="sp-cmd">npm install -g farm-online-agent</code>
                <button class="sp-icon-btn" @click="copyText('npm install -g farm-online-agent')" :title="$t('common.copy')">
                  <svg viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/></svg>
                </button>
              </div>
            </div>
          </div>

          <!-- Usage Section -->
          <div class="sp-group" v-if="isAdminOfSelected">
            <div class="sp-group-title">{{ $t('org.usage') }}</div>
            <div class="org-usage-summary">
              <span>{{ $t('org.totalTokens') }}: {{ formatNumber(totalTokensUsed) }} {{ $t('org.tokens') }}</span>
            </div>
          </div>

          <!-- Delete Org -->
          <div class="sp-group" v-if="selectedOrg.owner_id === authStore.userId">
            <button class="sp-btn sp-btn-danger" @click="deleteOrg" :disabled="deletingOrg">
              {{ deletingOrg ? $t('org.saving') : $t('org.deleteOrg') }}
            </button>
          </div>
        </div>
      </template>

      <!-- Org List View -->
      <template v-else>
        <!-- Create Org -->
        <div class="sp-group">
          <div class="sp-group-title">{{ $t('org.createOrg') }}</div>
          <div class="org-add-row">
            <input
              type="text"
              v-model="newOrgName"
              :placeholder="$t('org.orgNamePlaceholder')"
              class="sp-input org-inline-input"
              @keyup.enter="createOrg"
            />
            <button class="sp-btn" @click="createOrg" :disabled="creatingOrg || !newOrgName.trim()">
              {{ creatingOrg ? $t('org.creating') : $t('org.create') }}
            </button>
          </div>
        </div>

        <!-- Org List -->
        <div class="sp-group">
          <div class="sp-group-title">{{ $t('org.myOrgs') }}</div>
          <div v-if="orgs.length === 0" class="sp-desc">{{ $t('org.noOrgs') }}</div>
          <div v-else class="org-list">
            <div
              class="org-list-item"
              v-for="org in orgs"
              :key="org.id"
              @click="selectOrg(org)"
            >
              <div class="org-list-item-info">
                <span class="org-list-item-name">{{ org.name }}</span>
                <span class="sp-badge sp-role-admin" v-if="org.owner_id === authStore.userId">{{ $t('org.owner') }}</span>
                <span class="sp-badge sp-role-pro" v-else>{{ $t('org.member') }}</span>
              </div>
              <svg class="org-list-item-chevron" viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z"/></svg>
            </div>
          </div>
        </div>
      </template>
    </div>
  `,
  directives: {
    'click-outside': {
      mounted(el, binding) {
        el._clickOutside = (e) => {
          if (!el.contains(e.target)) binding.value();
        };
        document.addEventListener('click', el._clickOutside);
      },
      unmounted(el) {
        document.removeEventListener('click', el._clickOutside);
      }
    }
  },
  data() {
    return {
      loading: false,
      loaded: false,
      orgs: [],
      selectedOrg: null,
      selectedOrgMembers: [],
      selectedOrgAgents: [],

      // Create org
      newOrgName: '',
      creatingOrg: false,

      // Add member
      newMemberUsername: '',
      newMemberRole: 'member',
      addingMember: false,

      // Add agent
      newAgentBaseDir: '',
      newAgentSafeMode: true,
      addingAgent: false,

      // Delete org
      deletingOrg: false,

      // UI state
      openDropdown: null,
      showAgentSecrets: {}
    };
  },
  computed: {
    authStore() {
      return useAuthStore();
    },
    chatStore() {
      return Pinia.useChatStore();
    },
    isAdminOfSelected() {
      if (!this.selectedOrg) return false;
      if (this.selectedOrg.owner_id === this.authStore.userId) return true;
      const me = this.selectedOrgMembers.find(m => m.user_id === this.authStore.userId);
      return me?.role === 'admin';
    },
    totalTokensUsed() {
      return this.selectedOrgMembers.reduce((sum, m) => sum + (m.tokens_used || 0), 0);
    }
  },
  mounted() {
    this.loadOrgs();
  },
  methods: {
    getHeaders() {
      const h = { 'Content-Type': 'application/json' };
      if (this.authStore.token) {
        h['Authorization'] = `Bearer ${this.authStore.token}`;
      }
      return h;
    },

    toggleDropdown(name) {
      this.openDropdown = this.openDropdown === name ? null : name;
    },
    closeDropdown(name) {
      if (this.openDropdown === name) this.openDropdown = null;
    },

    toggleAgentSecret(secret) {
      this.showAgentSecrets = {
        ...this.showAgentSecrets,
        [secret]: !this.showAgentSecrets[secret]
      };
    },

    async copyText(text) {
      try {
        await navigator.clipboard.writeText(text);
        this.$emit('message', { text: this.$t('settings.msg.copiedClipboard'), error: false });
      } catch {
        this.$emit('message', { text: this.$t('settings.msg.copyFailed'), error: true });
      }
    },

    formatNumber(n) {
      if (n == null) return '0';
      return n.toLocaleString();
    },

    formatDirs(dirsJson) {
      try {
        const dirs = typeof dirsJson === 'string' ? JSON.parse(dirsJson) : dirsJson;
        return Array.isArray(dirs) ? dirs.join('\n') : '';
      } catch {
        return '';
      }
    },

    // --- Org List ---
    async loadOrgs() {
      this.loading = true;
      try {
        const res = await fetch('/api/orgs', { headers: this.getHeaders() });
        if (res.ok) {
          const data = await res.json();
          this.orgs = data.organizations || [];
        }
        this.loaded = true;
      } catch (e) {
        console.error('Failed to load orgs:', e);
      } finally {
        this.loading = false;
      }
    },

    async createOrg() {
      if (!this.newOrgName.trim()) return;
      this.creatingOrg = true;
      try {
        const res = await fetch('/api/orgs', {
          method: 'POST',
          headers: this.getHeaders(),
          body: JSON.stringify({ name: this.newOrgName.trim() })
        });
        if (res.ok) {
          this.newOrgName = '';
          await this.loadOrgs();
          this.$emit('message', { text: this.$t('org.msg.created'), error: false });
        } else {
          const data = await res.json();
          this.$emit('message', { text: data.error || this.$t('org.msg.error'), error: true });
        }
      } catch (e) {
        this.$emit('message', { text: this.$t('org.msg.error'), error: true });
      } finally {
        this.creatingOrg = false;
      }
    },

    async selectOrg(org) {
      this.selectedOrg = org;
      await this.loadOrgDetail(org.id);
    },

    async loadOrgDetail(orgId) {
      try {
        const headers = this.getHeaders();
        const [membersRes, agentsRes] = await Promise.all([
          fetch(`/api/orgs/${orgId}/members`, { headers }),
          fetch(`/api/orgs/${orgId}/agents`, { headers })
        ]);
        if (membersRes.ok) {
          const data = await membersRes.json();
          this.selectedOrgMembers = data.members || [];
        }
        if (agentsRes.ok) {
          const data = await agentsRes.json();
          // Mark connected status based on chatStore agents
          const connectedSecrets = new Set(
            this.chatStore.agents
              .filter(a => a.online && a.orgId === orgId)
              .map(a => a.id) // agent secret is how they connect
          );
          this.selectedOrgAgents = (data.agents || []).map(a => ({
            ...a,
            _connected: connectedSecrets.size > 0 // Simple heuristic
          }));
        }
      } catch (e) {
        console.error('Failed to load org detail:', e);
      }
    },

    // --- Member Management ---
    async addMember() {
      if (!this.newMemberUsername.trim() || !this.selectedOrg) return;
      this.addingMember = true;
      try {
        const res = await fetch(`/api/orgs/${this.selectedOrg.id}/members`, {
          method: 'POST',
          headers: this.getHeaders(),
          body: JSON.stringify({
            username: this.newMemberUsername.trim(),
            role: this.newMemberRole
          })
        });
        if (res.ok) {
          this.newMemberUsername = '';
          await this.loadOrgDetail(this.selectedOrg.id);
          this.$emit('message', { text: this.$t('org.msg.memberAdded'), error: false });
        } else {
          const data = await res.json();
          this.$emit('message', { text: data.error || this.$t('org.msg.error'), error: true });
        }
      } catch (e) {
        this.$emit('message', { text: this.$t('org.msg.error'), error: true });
      } finally {
        this.addingMember = false;
      }
    },

    async updateMemberField(member, field, value) {
      this.closeDropdown('role-' + member.user_id);
      try {
        const body = {};
        if (field === 'role') body.role = value;
        else if (field === 'monthlyTokenLimit') body.monthlyTokenLimit = value;
        else if (field === 'monthlyInstanceLimit') body.monthlyInstanceLimit = value;
        else if (field === 'allowedDirs') body.allowedDirs = value;

        const res = await fetch(`/api/orgs/${this.selectedOrg.id}/members/${member.user_id}`, {
          method: 'PUT',
          headers: this.getHeaders(),
          body: JSON.stringify(body)
        });
        if (res.ok) {
          await this.loadOrgDetail(this.selectedOrg.id);
          this.$emit('message', { text: this.$t('org.msg.memberUpdated'), error: false });
        } else {
          const data = await res.json();
          this.$emit('message', { text: data.error || this.$t('org.msg.error'), error: true });
        }
      } catch (e) {
        this.$emit('message', { text: this.$t('org.msg.error'), error: true });
      }
    },

    updateMemberDirs(member, textValue) {
      const dirs = textValue.split('\n').map(d => d.trim()).filter(Boolean);
      this.updateMemberField(member, 'allowedDirs', dirs);
    },

    async removeMember(member) {
      if (!confirm(this.$t('org.removeConfirm'))) return;
      try {
        const res = await fetch(`/api/orgs/${this.selectedOrg.id}/members/${member.user_id}`, {
          method: 'DELETE',
          headers: this.getHeaders()
        });
        if (res.ok) {
          await this.loadOrgDetail(this.selectedOrg.id);
          this.$emit('message', { text: this.$t('org.msg.memberRemoved'), error: false });
        } else {
          const data = await res.json();
          this.$emit('message', { text: data.error || this.$t('org.msg.error'), error: true });
        }
      } catch (e) {
        this.$emit('message', { text: this.$t('org.msg.error'), error: true });
      }
    },

    // --- Agent Sharing ---
    async addOrgAgent() {
      if (!this.selectedOrg) return;
      this.addingAgent = true;
      try {
        const res = await fetch(`/api/orgs/${this.selectedOrg.id}/agents`, {
          method: 'POST',
          headers: this.getHeaders(),
          body: JSON.stringify({
            baseDir: this.newAgentBaseDir.trim() || null,
            safeMode: this.newAgentSafeMode
          })
        });
        if (res.ok) {
          this.newAgentBaseDir = '';
          await this.loadOrgDetail(this.selectedOrg.id);
          this.$emit('message', { text: this.$t('org.msg.agentAdded'), error: false });
        } else {
          const data = await res.json();
          this.$emit('message', { text: data.error || this.$t('org.msg.error'), error: true });
        }
      } catch (e) {
        this.$emit('message', { text: this.$t('org.msg.error'), error: true });
      } finally {
        this.addingAgent = false;
      }
    },

    async removeOrgAgent(agent) {
      if (!confirm(this.$t('org.removeConfirm'))) return;
      try {
        const res = await fetch(`/api/orgs/${this.selectedOrg.id}/agents/${encodeURIComponent(agent.agent_secret)}`, {
          method: 'DELETE',
          headers: this.getHeaders()
        });
        if (res.ok) {
          await this.loadOrgDetail(this.selectedOrg.id);
          this.$emit('message', { text: this.$t('org.msg.agentRemoved'), error: false });
        } else {
          const data = await res.json();
          this.$emit('message', { text: data.error || this.$t('org.msg.error'), error: true });
        }
      } catch (e) {
        this.$emit('message', { text: this.$t('org.msg.error'), error: true });
      }
    },

    // --- Delete Org ---
    async deleteOrg() {
      if (!confirm(this.$t('org.deleteOrgConfirm'))) return;
      this.deletingOrg = true;
      try {
        const res = await fetch(`/api/orgs/${this.selectedOrg.id}`, {
          method: 'DELETE',
          headers: this.getHeaders()
        });
        if (res.ok) {
          this.selectedOrg = null;
          this.selectedOrgMembers = [];
          this.selectedOrgAgents = [];
          await this.loadOrgs();
          this.$emit('message', { text: this.$t('org.msg.deleted'), error: false });
        } else {
          const data = await res.json();
          this.$emit('message', { text: data.error || this.$t('org.msg.error'), error: true });
        }
      } catch (e) {
        this.$emit('message', { text: this.$t('org.msg.error'), error: true });
      } finally {
        this.deletingOrg = false;
      }
    }
  }
};
