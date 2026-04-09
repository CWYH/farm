# farmOnline 架构分析

## 项目概述

**farmOnline** 是一个基于 Web 的远程 Claude Code CLI 访问平台。它允许用户通过浏览器远程访问部署在多台机器上的 Claude Code，实现 AI 辅助编程、文件管理、终端操作和团队协作。

项目名称中的 "farm" 隐喻了分布式架构：多个 **Agent**（农场工人）分布在不同机器上，由中央 **Server**（农场管理者）统一调度，**Web Client**（远程控制面板）提供用户交互界面。

---

## 技术栈

| 层级 | 技术选型 |
|------|---------|
| 前端 | Vue 3 + Pinia + esbuild |
| 后端 | Express.js + WebSocket (ws) |
| 数据库 | SQLite (better-sqlite3, WAL 模式) |
| 加密 | TweetNaCl (XSalsa20-Poly1305) + gzip |
| 认证 | JWT + Bcrypt + TOTP + 邮箱验证 |
| 终端 | node-pty (Agent) + xterm.js (Web) |
| 代码编辑 | CodeMirror 6 |
| AI 集成 | Claude SDK + MCP 协议 |
| 部署 | Docker 多阶段构建 + docker-compose + Watchtower |
| 测试 | Vitest (单元) + Playwright (E2E) |

---

## 整体架构图

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#E8F4FD', 'primaryTextColor': '#2C3E50', 'primaryBorderColor': '#3498DB', 'lineColor': '#5DADE2', 'secondaryColor': '#FDF2E9', 'tertiaryColor': '#EAFAF1', 'background': '#FAFEFE', 'mainBkg': '#E8F4FD', 'nodeBorder': '#3498DB', 'clusterBkg': '#F8F9FA', 'clusterBorder': '#BDC3C7', 'titleColor': '#2C3E50', 'edgeLabelBackground': '#FFFFFF'}}}%%

graph TB
    subgraph WEB["🖥️ Web Client (Vue 3 SPA)"]
        direction TB
        UI["页面组件<br/>LoginPage / ChatPage"]
        STORE["状态管理 Pinia<br/>chat.js / auth.js"]
        WS_CLIENT["WebSocket 客户端<br/>加密通信"]
        UTILS["工具层<br/>Markdown / i18n / 加密"]
    end

    subgraph SERVER["⚙️ Central Server (Express + WS)"]
        direction TB
        API["REST API 层<br/>路由 + 中间件"]
        AUTH["认证系统<br/>JWT / TOTP / 邮箱"]
        WS_SERVER["WebSocket 服务<br/>ws-agent / ws-client"]
        HANDLERS["消息处理器<br/>handlers/"]
        CTX["内存上下文<br/>context.js"]
        DB["SQLite 数据库<br/>db/"]
        ENC["加密模块<br/>TweetNaCl + gzip"]
        PROXY["端口代理<br/>proxy.js"]
    end

    subgraph AGENT["🤖 Agent Worker (Node.js)"]
        direction TB
        CONN["连接层<br/>connection/"]
        CLAUDE["Claude SDK<br/>claude.js / sdk/"]
        CONV["会话管理<br/>conversation.js"]
        TERM["终端模拟<br/>terminal.js (node-pty)"]
        BENCH["工作台<br/>workbench/"]
        MCP["MCP 服务<br/>mcp.js"]
        SVC["系统服务<br/>service/"]
    end

    subgraph EXTERNAL["☁️ 外部服务"]
        CLAUDE_API["Claude API"]
        MCP_SERVERS["MCP Servers"]
        SMTP["SMTP 邮件"]
    end

    UI --> STORE
    STORE --> WS_CLIENT
    WS_CLIENT -->|"WSS 加密消息"| WS_SERVER

    API --> AUTH
    AUTH --> DB
    WS_SERVER --> HANDLERS
    HANDLERS --> CTX
    CTX --> DB
    WS_SERVER --> ENC
    API --> PROXY

    WS_SERVER -->|"WSS 加密消息"| CONN

    CONN --> CONV
    CONV --> CLAUDE
    CLAUDE --> CLAUDE_API
    CLAUDE --> MCP
    MCP --> MCP_SERVERS
    CONN --> TERM
    CONN --> BENCH

    AUTH -.->|"邮箱验证"| SMTP

    style WEB fill:#E8F4FD,stroke:#3498DB,stroke-width:2px,color:#2C3E50
    style SERVER fill:#FDF2E9,stroke:#E67E22,stroke-width:2px,color:#2C3E50
    style AGENT fill:#EAFAF1,stroke:#27AE60,stroke-width:2px,color:#2C3E50
    style EXTERNAL fill:#F5EEF8,stroke:#8E44AD,stroke-width:2px,color:#2C3E50
```

---

## 三层架构详解

### 1. Web Client（前端）

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#E8F4FD', 'primaryTextColor': '#2C3E50', 'primaryBorderColor': '#3498DB', 'lineColor': '#5DADE2', 'background': '#FAFEFE', 'mainBkg': '#E8F4FD', 'nodeBorder': '#3498DB', 'clusterBkg': '#F0F8FF', 'clusterBorder': '#87CEEB'}}}%%

graph LR
    subgraph PAGES["页面层"]
        LOGIN["LoginPage<br/>登录/注册"]
        CHAT["ChatPage<br/>主工作区"]
    end

    subgraph TABS["功能标签"]
        CHAT_TAB["Chat<br/>AI 对话"]
        FILES_TAB["Files<br/>文件浏览/编辑"]
        TERM_TAB["Terminal<br/>终端模拟"]
        GIT_TAB["Git<br/>版本控制"]
        SETTINGS["Settings<br/>用户设置"]
        DASHBOARD["Dashboard<br/>管理面板"]
        ORG_TAB["Organization<br/>团队管理"]
    end

    subgraph STORES["状态管理 (Pinia)"]
        AUTH_STORE["auth.js<br/>认证状态"]
        CHAT_STORE["chat.js<br/>核心状态"]
    end

    subgraph HELPERS["Store Helpers"]
        WS_HELPER["websocket.js<br/>WS 连接"]
        MSG_HELPER["messages.js<br/>消息格式化"]
        CLAUDE_HELPER["claudeOutput.js<br/>响应解析"]
        CONV_HELPER["conversation.js<br/>会话管理"]
        WATCHDOG["watchdog.js<br/>连接监控"]
    end

    LOGIN --> AUTH_STORE
    CHAT --> CHAT_STORE
    CHAT --> TABS

    CHAT_STORE --> HELPERS
    WS_HELPER -->|"WSS"| SERVER_WS["Server"]

    style PAGES fill:#E8F4FD,stroke:#3498DB,stroke-width:2px,color:#2C3E50
    style TABS fill:#FDF2E9,stroke:#E67E22,stroke-width:1px,color:#2C3E50
    style STORES fill:#EAFAF1,stroke:#27AE60,stroke-width:1px,color:#2C3E50
    style HELPERS fill:#F5EEF8,stroke:#8E44AD,stroke-width:1px,color:#2C3E50
```

**核心组件说明：**

| 组件 | 路径 | 职责 |
|------|------|------|
| `ChatPage` | `web/components/ChatPage.js` | 主布局容器，管理标签切换和面板展示 |
| `ChatInput` | `web/components/ChatInput.js` | 消息输入框，支持文件上传和斜杠命令 |
| `MessageList` | `web/components/MessageList.js` | 聊天历史展示，滚动管理 |
| `AssistantTurn` | `web/components/AssistantTurn.js` | Claude 回复渲染，Markdown + 代码高亮 |
| `FilesTab` | `web/components/FilesTab.js` | 文件浏览器 + CodeMirror 编辑器 |
| `TerminalTab` | `web/components/TerminalTab.js` | xterm.js 终端模拟器 |
| `GitStatusTab` | `web/components/GitStatusTab.js` | Git 状态查看和操作 |
| `chat.js` | `web/stores/chat.js` | 核心 Pinia Store（300+ 行），管理全局状态 |
| `auth.js` | `web/stores/auth.js` | 认证 Store，登录/登出/Token 管理 |

---

### 2. Central Server（服务端）

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#FDF2E9', 'primaryTextColor': '#2C3E50', 'primaryBorderColor': '#E67E22', 'lineColor': '#E67E22', 'background': '#FAFEFE', 'mainBkg': '#FDF2E9', 'nodeBorder': '#E67E22', 'clusterBkg': '#FFF5EB', 'clusterBorder': '#F0C27F'}}}%%

graph TB
    subgraph ENTRY["入口层"]
        INDEX["index.js<br/>HTTP/WS 服务启动"]
        API_ROUTES["api.js<br/>路由注册 + 中间件"]
    end

    subgraph REST["REST API 路由"]
        AUTH_R["auth-routes.js<br/>登录/注册/TOTP"]
        USER_R["user-routes.js<br/>用户资料"]
        SESSION_R["session-routes.js<br/>会话管理"]
        ORG_R["org-routes.js<br/>组织管理"]
        INV_R["invitation-routes.js<br/>邀请码"]
        ADMIN_R["admin-routes.js<br/>管理面板"]
        UPLOAD_R["upload-routes.js<br/>文件上传"]
    end

    subgraph WS_LAYER["WebSocket 层"]
        WS_A["ws-agent.js<br/>Agent 连接处理"]
        WS_C["ws-client.js<br/>Client 连接处理"]
        WS_U["ws-utils.js<br/>消息解析/转发/权限"]
    end

    subgraph HANDLER["消息处理器"]
        HC_CONV["client-conversation.js<br/>Agent 选择/会话生命周期"]
        HC_WORK["client-workbench.js<br/>文件/终端请求"]
        HC_MISC["client-misc.js<br/>杂项操作"]
        HA_CONV["agent-conversation.js<br/>Claude 输出转发"]
        HA_OUT["agent-output.js<br/>流式输出"]
        HA_FILE["agent-file-terminal.js<br/>文件/终端响应"]
        HA_SYNC["agent-sync.js<br/>Agent 状态同步"]
    end

    subgraph AUTH_SYS["认证系统"]
        LOGIN["login.js<br/>密码 + 邮箱验证"]
        REGISTER["register.js<br/>注册 + Agent 验证"]
        TOKEN["token.js<br/>JWT 生成/验证"]
        TOTP_A["totp-auth.js<br/>TOTP 双因素"]
        SESS_STORE["session-store.js<br/>内存 Session"]
    end

    subgraph DATA["数据层"]
        CTX["context.js<br/>内存数据结构"]
        DB_CONN["connection.js<br/>SQLite 初始化"]
        DB_USER["user-db.js<br/>用户 CRUD"]
        DB_SESS["session-db.js<br/>会话存储"]
        DB_MSG["message-db.js<br/>消息历史"]
        DB_ORG["org-db.js<br/>组织管理"]
        DB_INV["invitation-db.js<br/>邀请码"]
        DB_STATS["user-stats-db.js<br/>用户统计"]
    end

    subgraph INFRA["基础设施"]
        ENC["encryption.js<br/>TweetNaCl 加密"]
        PROXY_M["proxy.js<br/>端口代理"]
        EMAIL["email.js<br/>SMTP 邮件"]
        TOTP_M["totp.js<br/>TOTP 生成"]
    end

    INDEX --> API_ROUTES
    INDEX --> WS_LAYER
    API_ROUTES --> REST
    REST --> AUTH_SYS
    REST --> DATA
    WS_LAYER --> HANDLER
    WS_LAYER --> ENC
    HANDLER --> CTX
    HANDLER --> DATA
    AUTH_SYS --> DATA
    AUTH_SYS --> EMAIL
    INDEX --> PROXY_M

    style ENTRY fill:#FDF2E9,stroke:#E67E22,stroke-width:2px,color:#2C3E50
    style REST fill:#FDEBD0,stroke:#F39C12,stroke-width:1px,color:#2C3E50
    style WS_LAYER fill:#FCF3CF,stroke:#F1C40F,stroke-width:1px,color:#2C3E50
    style HANDLER fill:#FADBD8,stroke:#E74C3C,stroke-width:1px,color:#2C3E50
    style AUTH_SYS fill:#D5F5E3,stroke:#27AE60,stroke-width:1px,color:#2C3E50
    style DATA fill:#D6EAF8,stroke:#2980B9,stroke-width:1px,color:#2C3E50
    style INFRA fill:#E8DAEF,stroke:#8E44AD,stroke-width:1px,color:#2C3E50
```

**Server 核心模块说明：**

| 模块 | 职责 |
|------|------|
| **index.js** | 服务入口，创建 HTTP + WebSocket 服务，心跳检测（Agent 30s / Client 90s），定时清理，优雅关闭 |
| **context.js** | 内存数据结构中枢，维护 agents/clients/fileTabs/stats 等 Map |
| **ws-utils.js** | WebSocket 消息的加密/解密/解析/转发，Agent 访问控制和过滤 |
| **encryption.js** | TweetNaCl secretbox 加密 + gzip 压缩（>512B 自动压缩） |
| **proxy.js** | 将 `/agent/{agentId}/{port}/...` 代理到 Agent 机器的 localhost 端口 |

---

### 3. Agent Worker（代理端）

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#EAFAF1', 'primaryTextColor': '#2C3E50', 'primaryBorderColor': '#27AE60', 'lineColor': '#27AE60', 'background': '#FAFEFE', 'mainBkg': '#EAFAF1', 'nodeBorder': '#27AE60', 'clusterBkg': '#F0FFF0', 'clusterBorder': '#90EE90'}}}%%

graph TB
    subgraph ENTRY["入口"]
        CLI["cli.js<br/>CLI 入口"]
        MAIN["index.js<br/>初始化 + 配置加载"]
    end

    subgraph CONNECTION["连接层 connection/"]
        CONN_IDX["index.js<br/>WS 连接 + 认证"]
        BUFFER["buffer.js<br/>消息队列缓冲"]
        HEARTBEAT["heartbeat.js<br/>心跳检测"]
        ROUTER["message-router.js<br/>消息分发"]
        UPGRADE["upgrade.js<br/>服务升级"]
    end

    subgraph AI["AI 层"]
        CLAUDE_M["claude.js<br/>Claude 集成"]
        SDK_Q["sdk/query.js<br/>查询执行"]
        SDK_S["sdk/stream.js<br/>异步输入流"]
        MCP_M["mcp.js<br/>MCP 服务加载"]
    end

    subgraph WORKSPACE["工作台 workbench/"]
        FILE_OPS["file-ops.js<br/>文件读写/列表/增删改"]
        FILE_SEARCH["file-search.js<br/>文件搜索"]
        GIT_OPS["git-ops.js<br/>Git 操作"]
        TRANSFER["transfer.js<br/>文件上传流"]
        W_UTILS["utils.js<br/>路径验证"]
    end

    subgraph RUNTIME["运行时"]
        CONV_M["conversation.js<br/>消息解析/斜杠命令"]
        TERM_M["terminal.js<br/>终端模拟 (node-pty)"]
        CTX_A["context.js<br/>共享状态"]
    end

    subgraph SERVICE["系统服务 service/"]
        SVC_IDX["index.js<br/>服务注册"]
        SVC_LINUX["linux.js<br/>systemd"]
        SVC_MAC["macos.js<br/>launchd"]
        SVC_WIN["windows.js<br/>Windows Service"]
    end

    CLI --> MAIN
    MAIN --> CONNECTION
    MAIN --> CTX_A
    CONN_IDX --> HEARTBEAT
    CONN_IDX --> BUFFER
    ROUTER --> CONV_M
    ROUTER --> TERM_M
    ROUTER --> WORKSPACE
    CONV_M --> AI
    CLAUDE_M --> SDK_Q
    CLAUDE_M --> SDK_S
    CLAUDE_M --> MCP_M
    MAIN --> SERVICE

    style ENTRY fill:#EAFAF1,stroke:#27AE60,stroke-width:2px,color:#2C3E50
    style CONNECTION fill:#D5F5E3,stroke:#2ECC71,stroke-width:1px,color:#2C3E50
    style AI fill:#D6EAF8,stroke:#3498DB,stroke-width:1px,color:#2C3E50
    style WORKSPACE fill:#FCF3CF,stroke:#F1C40F,stroke-width:1px,color:#2C3E50
    style RUNTIME fill:#FADBD8,stroke:#E74C3C,stroke-width:1px,color:#2C3E50
    style SERVICE fill:#E8DAEF,stroke:#8E44AD,stroke-width:1px,color:#2C3E50
```

**Agent 核心模块说明：**

| 模块 | 职责 |
|------|------|
| **connection/** | WebSocket 连接管理：认证挑战流程、消息缓冲队列、心跳保活、消息路由分发 |
| **claude.js + sdk/** | Claude SDK 封装，执行查询、流式传输、工具调用 |
| **conversation.js** | 消息解析、斜杠命令处理 (`/commit`, `/pr` 等)、输出格式化 |
| **terminal.js** | node-pty 终端模拟，管理多终端实例，输入/输出流 |
| **workbench/** | 文件系统操作：读写、搜索、Git 集成、文件传输 |
| **mcp.js** | 加载 `~/.claude.json` 中配置的 MCP 服务器 |
| **service/** | 跨平台系统服务管理：systemd (Linux)、launchd (macOS)、Windows Service |

---

## 核心数据流

### 聊天消息流

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#E8F4FD', 'primaryTextColor': '#2C3E50', 'primaryBorderColor': '#3498DB', 'lineColor': '#5DADE2', 'background': '#FAFEFE'}}}%%

sequenceDiagram
    participant U as 🧑 用户
    participant W as 🖥️ Web Client
    participant S as ⚙️ Server
    participant A as 🤖 Agent
    participant C as ☁️ Claude API

    U->>W: 输入消息
    W->>W: TweetNaCl 加密
    W->>S: WSS 发送加密消息
    S->>S: 解密 → 记录 → 重加密
    S->>A: WSS 转发至 Agent
    A->>A: 解密消息
    A->>C: Claude SDK 查询

    loop 流式响应
        C-->>A: 响应片段
        A->>A: 加密片段
        A-->>S: WSS 流式输出
        S-->>W: WSS 转发
        W-->>W: 解密 + Markdown 渲染
        W-->>U: 实时显示
    end

    S->>S: 保存消息到 SQLite
```

### 文件操作流

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#E8F4FD', 'primaryTextColor': '#2C3E50', 'primaryBorderColor': '#3498DB', 'lineColor': '#5DADE2', 'background': '#FAFEFE'}}}%%

sequenceDiagram
    participant W as 🖥️ Web Client
    participant S as ⚙️ Server
    participant A as 🤖 Agent
    participant FS as 📁 文件系统

    W->>S: file_list / file_content 请求
    S->>A: 转发请求
    A->>FS: 读取文件/目录
    FS-->>A: 文件数据
    A->>A: 加密 + gzip 压缩
    A-->>S: 分块传输 (大文件)
    S->>S: 追踪 fileTab 状态
    S-->>W: 转发文件内容
    W->>W: CodeMirror / 预览渲染
```

### 认证流程

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#E8F4FD', 'primaryTextColor': '#2C3E50', 'primaryBorderColor': '#3498DB', 'lineColor': '#5DADE2', 'background': '#FAFEFE'}}}%%

sequenceDiagram
    participant U as 🧑 用户
    participant W as 🖥️ Web Client
    participant S as ⚙️ Server
    participant DB as 🗄️ SQLite
    participant M as 📧 SMTP

    U->>W: 输入用户名 + 密码
    W->>S: POST /api/auth/login
    S->>DB: 查询用户 + bcrypt 验证

    alt 启用邮箱验证
        S->>M: 发送 6 位验证码
        M-->>U: 邮件
        U->>W: 输入验证码
        W->>S: POST /api/auth/login (含验证码)
    end

    alt 启用 TOTP
        S-->>W: 需要 TOTP
        U->>W: 输入 TOTP 码
        W->>S: POST /api/auth/totp/verify
    end

    S->>S: 生成 JWT + Session Key
    S-->>W: 返回 Token
    W->>W: 存储到 localStorage
    W->>S: WSS 连接 (携带 JWT)
    S->>S: 验证 Token → 建立 WebSocket
```

---

## 数据库设计

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#D6EAF8', 'primaryTextColor': '#2C3E50', 'primaryBorderColor': '#2980B9', 'lineColor': '#2980B9', 'background': '#FAFEFE'}}}%%

erDiagram
    users {
        TEXT id PK
        TEXT username UK
        TEXT password_hash
        TEXT email
        TEXT role "admin/pro/user"
        TEXT totp_secret
        TEXT agent_secret
        TEXT created_at
        TEXT last_login_at
    }

    sessions {
        TEXT id PK
        TEXT agent_id
        TEXT agent_name
        TEXT claude_session_id
        TEXT work_dir
        TEXT title
        TEXT user_id FK
        TEXT created_at
        TEXT updated_at
        INTEGER is_active
    }

    messages {
        TEXT id PK
        TEXT session_id FK
        TEXT role "user/assistant/system"
        TEXT content
        TEXT message_type
        TEXT tool_name
        TEXT tool_input
        TEXT created_at
    }

    organizations {
        TEXT id PK
        TEXT name
        TEXT owner_id FK
        TEXT created_at
    }

    org_members {
        TEXT org_id FK
        TEXT user_id FK
        TEXT role "admin/member"
    }

    invitations {
        TEXT id PK
        TEXT created_by FK
        TEXT used_by FK
        TEXT expires_at
        TEXT role
    }

    user_stats {
        TEXT user_id FK
        INTEGER message_count
        INTEGER session_count
        INTEGER request_count
        INTEGER bytes_sent
        INTEGER bytes_received
    }

    users ||--o{ sessions : "拥有"
    sessions ||--o{ messages : "包含"
    users ||--o{ organizations : "创建"
    organizations ||--o{ org_members : "包含"
    users ||--o{ org_members : "加入"
    users ||--o{ invitations : "创建/使用"
    users ||--|| user_stats : "统计"
```

---

## 安全架构

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#FADBD8', 'primaryTextColor': '#2C3E50', 'primaryBorderColor': '#E74C3C', 'lineColor': '#E74C3C', 'background': '#FAFEFE', 'mainBkg': '#FADBD8', 'nodeBorder': '#E74C3C', 'clusterBkg': '#FFF0F0', 'clusterBorder': '#FFAAAA'}}}%%

graph TB
    subgraph TRANSPORT["传输层加密"]
        TLS["HTTPS / WSS<br/>TLS 传输加密"]
        NACL["TweetNaCl<br/>XSalsa20-Poly1305<br/>消息级加密"]
        GZIP["Gzip 压缩<br/>> 512B 自动压缩"]
    end

    subgraph AUTH_LAYER["认证层"]
        BCRYPT["Bcrypt<br/>密码哈希 (cost 10)"]
        JWT_T["JWT Token<br/>24 小时过期"]
        TOTP_T["TOTP 双因素<br/>±1 时间窗口"]
        EMAIL_V["邮箱验证<br/>6 位数字码, 5 分钟"]
        RATE["速率限制<br/>10 次/IP/15 分钟"]
    end

    subgraph ACCESS["访问控制"]
        ROLES["角色系统<br/>admin / pro / user"]
        AGENT_SECRET["Agent Secret<br/>Agent 连接验证"]
        INV_CODE["邀请码<br/>12 字符 hex"]
        ORG_ISO["组织隔离<br/>目录级数据隔离"]
    end

    TLS --> NACL
    NACL --> GZIP
    BCRYPT --> JWT_T
    JWT_T --> TOTP_T
    TOTP_T --> EMAIL_V
    ROLES --> ORG_ISO

    style TRANSPORT fill:#D6EAF8,stroke:#2980B9,stroke-width:2px,color:#2C3E50
    style AUTH_LAYER fill:#D5F5E3,stroke:#27AE60,stroke-width:2px,color:#2C3E50
    style ACCESS fill:#FCF3CF,stroke:#F1C40F,stroke-width:2px,color:#2C3E50
```

**安全特性总结：**

| 安全层 | 技术 | 说明 |
|--------|------|------|
| 传输加密 | TLS + TweetNaCl | 双重加密，即使 TLS 被中间人攻击，消息仍受 NaCl 保护 |
| 密码存储 | Bcrypt (cost 10) | 抗暴力破解 |
| 会话管理 | JWT (24h) | 无状态 Token，支持主动注销 |
| 双因素 | TOTP + 邮箱 | 可选的二次验证 |
| 访问控制 | RBAC + Agent Secret | 角色分层 + Agent 连接密钥 |
| 速率限制 | 10次/IP/15min | 防暴力登录 |

---

## 目录结构总览

```
farm-online/
├── server/                       # 中央服务器
│   ├── index.js                  # 服务入口，HTTP/WS 启动
│   ├── api.js                    # REST 路由注册
│   ├── config.js                 # 配置加载
│   ├── context.js                # 内存数据结构
│   ├── encryption.js             # 消息加密/解密
│   ├── ws-agent.js               # Agent WS 处理
│   ├── ws-client.js              # Client WS 处理
│   ├── ws-utils.js               # WS 工具函数
│   ├── proxy.js                  # 端口代理
│   ├── email.js                  # 邮件发送
│   ├── db/                       # 数据库模块
│   │   ├── connection.js         #   SQLite 初始化 + Schema
│   │   ├── user-db.js            #   用户 CRUD
│   │   ├── session-db.js         #   会话存储
│   │   ├── message-db.js         #   消息历史
│   │   ├── org-db.js             #   组织管理
│   │   ├── invitation-db.js      #   邀请码管理
│   │   └── user-stats-db.js      #   用户统计
│   ├── auth/                     # 认证模块
│   │   ├── login.js              #   登录逻辑
│   │   ├── register.js           #   注册逻辑
│   │   ├── token.js              #   JWT 管理
│   │   ├── totp-auth.js          #   TOTP 双因素
│   │   └── session-store.js      #   内存 Session
│   ├── handlers/                 # 消息处理器
│   │   ├── client-conversation.js  # 客户端会话处理
│   │   ├── client-workbench.js     # 客户端工作台请求
│   │   ├── agent-conversation.js   # Agent 会话输出
│   │   ├── agent-output.js         # Agent 流式输出
│   │   ├── agent-file-terminal.js  # Agent 文件/终端
│   │   └── agent-sync.js          # Agent 状态同步
│   └── routes/                   # REST API 路由
│       ├── auth-routes.js        #   认证端点
│       ├── user-routes.js        #   用户端点
│       ├── session-routes.js     #   会话端点
│       ├── org-routes.js         #   组织端点
│       ├── admin-routes.js       #   管理端点
│       └── upload-routes.js      #   上传端点
│
├── agent/                        # 远程 Agent
│   ├── index.js                  # Agent 入口
│   ├── cli.js                    # CLI 入口
│   ├── claude.js                 # Claude SDK 集成
│   ├── conversation.js           # 会话管理
│   ├── terminal.js               # 终端模拟
│   ├── mcp.js                    # MCP 服务加载
│   ├── connection/               # 连接层
│   │   ├── index.js              #   WS 连接 + 认证
│   │   ├── buffer.js             #   消息缓冲
│   │   ├── heartbeat.js          #   心跳检测
│   │   ├── message-router.js     #   消息路由
│   │   └── upgrade.js            #   服务升级
│   ├── sdk/                      # Claude SDK 封装
│   │   ├── query.js              #   查询执行
│   │   └── stream.js             #   流式传输
│   ├── workbench/                # 工作台操作
│   │   ├── file-ops.js           #   文件操作
│   │   ├── file-search.js        #   文件搜索
│   │   ├── git-ops.js            #   Git 操作
│   │   └── transfer.js           #   文件传输
│   └── service/                  # 系统服务管理
│       ├── linux.js              #   systemd
│       ├── macos.js              #   launchd
│       └── windows.js            #   Windows Service
│
├── web/                          # 前端 SPA
│   ├── app.js                    # 根组件
│   ├── build.js                  # esbuild 构建
│   ├── components/               # Vue 组件
│   │   ├── LoginPage.js          #   登录页
│   │   ├── ChatPage.js           #   主工作区
│   │   ├── ChatInput.js          #   消息输入
│   │   ├── MessageList.js        #   消息列表
│   │   ├── AssistantTurn.js      #   AI 回复渲染
│   │   ├── FilesTab.js           #   文件管理
│   │   ├── TerminalTab.js        #   终端模拟
│   │   ├── GitStatusTab.js       #   Git 状态
│   │   ├── DashboardTab.js       #   管理面板
│   │   ├── SettingsPanel.js      #   用户设置
│   │   └── OrganizationTab.js    #   团队管理
│   ├── stores/                   # Pinia 状态管理
│   │   ├── chat.js               #   核心状态
│   │   ├── auth.js               #   认证状态
│   │   └── helpers/              #   辅助模块
│   ├── utils/                    # 工具函数
│   │   ├── i18n.js               #   国际化 (中/英)
│   │   ├── encryption.js         #   客户端加密
│   │   └── markdown.js           #   Markdown 渲染
│   └── vendor/                   # 第三方库
│
├── test/                         # 单元测试 (Vitest)
├── e2e/                          # E2E 测试 (Playwright)
├── Dockerfile                    # Docker 多阶段构建
├── docker-compose.yml            # 部署配置
└── package.json                  # npm workspaces 根配置
```

---

## 组件关系与依赖图

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#E8F4FD', 'primaryTextColor': '#2C3E50', 'primaryBorderColor': '#3498DB', 'lineColor': '#5DADE2', 'background': '#FAFEFE', 'mainBkg': '#E8F4FD', 'nodeBorder': '#3498DB'}}}%%

graph LR
    subgraph CLIENT["Web Client"]
        direction TB
        C_UI["UI 组件"]
        C_STORE["Pinia Store"]
        C_WS["WebSocket"]
        C_ENC["加密模块"]
    end

    subgraph SERV["Server"]
        direction TB
        S_HTTP["HTTP/REST"]
        S_WS["WebSocket Hub"]
        S_AUTH["认证系统"]
        S_DB["SQLite DB"]
        S_ENC["加密模块"]
        S_CTX["内存上下文"]
        S_PROXY["端口代理"]
    end

    subgraph AGT["Agent"]
        direction TB
        A_CONN["连接层"]
        A_CLAUDE["Claude SDK"]
        A_WORK["工作台"]
        A_TERM["终端"]
        A_MCP["MCP"]
    end

    C_UI -->|"状态读写"| C_STORE
    C_STORE -->|"发送消息"| C_WS
    C_WS -->|"加密"| C_ENC
    C_ENC -->|"WSS"| S_WS

    S_WS -->|"认证"| S_AUTH
    S_AUTH --> S_DB
    S_WS -->|"状态追踪"| S_CTX
    S_WS -->|"持久化"| S_DB
    S_WS -->|"加解密"| S_ENC
    S_HTTP --> S_AUTH
    S_HTTP --> S_PROXY

    S_ENC -->|"WSS"| A_CONN
    A_CONN -->|"消息路由"| A_CLAUDE
    A_CONN -->|"消息路由"| A_WORK
    A_CONN -->|"消息路由"| A_TERM
    A_CLAUDE --> A_MCP

    style CLIENT fill:#E8F4FD,stroke:#3498DB,stroke-width:2px,color:#2C3E50
    style SERV fill:#FDF2E9,stroke:#E67E22,stroke-width:2px,color:#2C3E50
    style AGT fill:#EAFAF1,stroke:#27AE60,stroke-width:2px,color:#2C3E50
```

---

## 核心设计模式

### 1. 中心辐射型架构 (Hub-and-Spoke)

Server 作为中心节点，所有 Web Client 和 Agent 都通过 WebSocket 连接到 Server。Server 负责：
- **消息路由**：将用户消息转发到正确的 Agent，将 Agent 响应转发到正确的 Client
- **状态协调**：在 `context.js` 中维护全局状态（在线 Agent 列表、活跃会话、文件标签页）
- **数据持久化**：将会话和消息保存到 SQLite

### 2. 端到端加密通信

所有 WebSocket 消息都经过 TweetNaCl 加密，Server 在转发时需要解密再重加密（因为 Client 和 Agent 使用不同的会话密钥）。这确保了：
- 传输层安全（即使 HTTPS 被绕过）
- 消息完整性验证
- 大消息的 gzip 压缩（>512B）

### 3. 流式处理管道

Claude 的流式响应通过以下管道传递：
```
Claude API → Agent SDK Stream → 加密分块 → Server 转发 → Client 解密 → Markdown 渲染
```
每个节点都支持背压控制和消息缓冲。

### 4. 模块化消息处理

消息处理采用分类器模式：
- `message-router.js`（Agent 端）根据消息类型分发到不同处理器
- `handlers/` 目录（Server 端）按功能域划分：conversation / workbench / output / sync

### 5. 跨平台系统服务

Agent 支持作为系统服务运行，通过 `service/` 模块适配不同操作系统：
- Linux: systemd unit
- macOS: launchd plist
- Windows: Windows Service

---

## 部署架构

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#E8F4FD', 'primaryTextColor': '#2C3E50', 'primaryBorderColor': '#3498DB', 'lineColor': '#5DADE2', 'background': '#FAFEFE', 'mainBkg': '#E8F4FD', 'nodeBorder': '#3498DB', 'clusterBkg': '#F8F9FA', 'clusterBorder': '#BDC3C7'}}}%%

graph TB
    subgraph CLOUD["☁️ 云端 / VPS"]
        subgraph DOCKER["Docker Compose"]
            SERVER_C["Server 容器<br/>Node 20 Alpine<br/>Express + SQLite"]
            WATCHTOWER["Watchtower<br/>自动更新"]
        end
    end

    subgraph MACHINES["🖥️ 远程机器群"]
        AGENT1["Agent 1<br/>开发机 (Linux)"]
        AGENT2["Agent 2<br/>测试服务器"]
        AGENT3["Agent 3<br/>生产环境"]
    end

    subgraph USERS["👥 用户"]
        BROWSER1["浏览器 1"]
        BROWSER2["浏览器 2"]
    end

    BROWSER1 -->|"HTTPS / WSS"| SERVER_C
    BROWSER2 -->|"HTTPS / WSS"| SERVER_C
    SERVER_C -->|"WSS"| AGENT1
    SERVER_C -->|"WSS"| AGENT2
    SERVER_C -->|"WSS"| AGENT3
    WATCHTOWER -.->|"监控更新"| SERVER_C

    style CLOUD fill:#D6EAF8,stroke:#2980B9,stroke-width:2px,color:#2C3E50
    style DOCKER fill:#E8F4FD,stroke:#3498DB,stroke-width:1px,color:#2C3E50
    style MACHINES fill:#EAFAF1,stroke:#27AE60,stroke-width:2px,color:#2C3E50
    style USERS fill:#FDF2E9,stroke:#E67E22,stroke-width:2px,color:#2C3E50
```

**部署要点：**
- Server 通过 Docker 多阶段构建部署（阶段一构建前端，阶段二生产运行）
- Agent 以系统服务或直接运行方式部署在各目标机器上
- Watchtower 监控 Docker 镜像更新并自动重启
- SQLite 数据库文件通过卷挂载持久化

---

## 总结

farmOnline 是一个设计精良的分布式 AI 编程辅助平台，其核心价值在于：

1. **远程访问**：通过 Web 浏览器远程使用任意机器上的 Claude Code
2. **安全通信**：双重加密（TLS + NaCl）确保数据安全
3. **团队协作**：组织管理、角色控制、共享 Agent
4. **全功能工作台**：文件编辑、终端、Git——一个浏览器完成所有开发工作
5. **弹性伸缩**：Agent 可分布在任意数量的机器上，按需扩展
