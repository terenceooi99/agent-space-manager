# Changelog

All notable changes to the Agent Space Manager plugin and its integrated components will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [1.0.9] - 2026-12-25

### Added / Changed
- **Nested Standalone Skills Discovery (`manager.mjs`, `adapters.mjs`, `page/app.js`, `page/api-client.js`, `tests/scan.test.mjs`)**: Added `discoverStandaloneSkills` so standalone skills organized in category subfolders (`<hub>/skills/<group>/<skill>/SKILL.md`) are discovered, collision-prefixed, and bridged flat into each agent's `skills/` directory.
- **Copy Prompt V1.12 & Health Check Wording (`page/index.html`, `page/app.js`)**: Updated the Storage & Upstream Rules tile description to mention **run health checks** alongside standard layouts, upstream links, and rules.

---

## [1.0.8] - 2026-12-25

### Fixed / Added
- **Expand All Files Layout Overflow (`page/style.css`)**: Updated `.grid-two` to `380px minmax(0, 1fr)`, added `min-width: 0; overflow: hidden` to `.card`, `flex-wrap: wrap` to `.card-head`, and horizontal scroll containment to `.file-tree-container` so clicking **Expand All Files** never pushes the `Collapse All Files`, `Rescan Hub`, and `Connect` buttons off-screen.
- **Dashboard Screenshot in Documentation (`assets/screenshot.png`, `README.md`, `README.zh-CN.md`)**: Added a live dashboard preview screenshot to both English and Chinese READMEs.

---

## [1.0.7] - 2026-12-24

### Added / Changed / Fixed
- **Linked Components Auto-Enable & Auto-Disable (`lib/linked-components.mjs`, `server.mjs`, `index.mjs`, `page/app.js`, `page/style.css`)**: Added `<hubRoot>/shared/_linked_components/` support (`.json` and `.md` groups) so toggling one linked component automatically enables/disables related components in real time (with `Linked (N)` badge without emoji and non-blocking toast notifications).
- **Pending Connect State & Storage Modification Detection (`lib/snapshot.mjs`, `manager.mjs`, `server.mjs`, `page/app.js`, `page/index.html`, `page/style.css`)**: Turns the `Connect` button and hint red (`Click "Connect". Manually restart active target agent.`) when components are toggled or files in Components Storage Path change (tracking standalone skills, `app/`, `shared/middleware-intents.json`, and `shared/_linked_components/`), without false positives on `Rescan Hub`.
- **Copy Prompt V1.11 & Persistent Rule (`page/app.js`, `page/index.html`, `.agents/rules/components-storage-upstream-rule.md`)**: Condensed Copy Prompt while adding `shared/_linked_components/`, cross-agent native scheduled automation task (asking **one time only** on first-time setup for `every 2 days`, `every 3 days`, or `1 day per week` with manual on-demand run), plan-before-amend preservation of user modifications (wait for `"proceed"`), and `<!-- user-modified: ... -->` tagging.
- **Security, Reliability & Smart Middleware Fixes (`server.mjs`, `manager.mjs`, `smart-tools.middleware.js`)**: Confined static file serving to `page/` (403 on path traversal), replaced shell-interpolated junction/CLI calls with native `fs.symlinkSync(..., "junction")`, `fs.rmdirSync`, and `execFileSync`, switched `saveHubConfig` to atomic temp-file rename, guarded regex compilation and UTF-8 BOM in Smart Middleware, matched tool descriptions against intents, preserved configured `maxTools` on error fallback, and made `autoSeedMiddlewareIntents` incremental.
- **Modularization, UI Cleanup & Selective Verification (`lib/`, `page/api-client.js`, `tests/verify.mjs`, `tests/copy-prompt-sync.test.mjs`)**: Extracted `lib/hub-utils.mjs`, `lib/linked-components.mjs`, `lib/snapshot.mjs`, `lib/central-updater.mjs`, and `page/api-client.js` (preserving all exports), removed duplicate OmniRoute polling/focus listeners, synced `?v=1.0.7` cache-busters, and added the selective feature-mapped test runner plus Copy Prompt sync/compactness audit.

---

## [1.0.6] - 2026-12-24

### Added / Changed / Fixed
- **Copy Prompt V1.9 & Persistent Rule (`page/app.js`, `page/index.html`, `.agents/rules/components-storage-upstream-rule.md`)**: Added explicit **No Auto-Bridge or Auto-Enable Without Permission** rules prohibiting AI agents from automatically creating IDE directory junctions/symlinks/config entries or enabling newly installed components without explicit user permission or Magpie activation.
- **Marketplace Plugin Icon (`package.json`, `README.md`, `README.zh-CN.md`)**: Updated `magpie.icon` to the raw GitHub URL for `page/icon.svg` and added the plugin icon header to both English and Chinese README introduction pages.

---

## [1.0.5] - 2026-11-27

### Fixed / Changed
- **Bundle-Mode MCP & Hook Deduplication (`adapters.mjs`, `manager.mjs`)**: Excluded MCP servers and hooks belonging to active bundled plugins (`activePluginMap`) from top-level `mcp_config.json` and `hooks.json` in `bundle` mode (Antigravity), and added `pruneDuplicateBundleMcpEntries` + `detectDuplicateStandalones` MCP checks to remove pre-existing duplicate standalone MCP entries while preserving custom user servers.
- **Plugin-Relative MCP Path Resolution (`adapters.mjs`)**: Added `resolvePluginMcpPaths` in `collectEnabledComponents` and `writeHubCommunicationFiles` to resolve relative script/command paths (e.g. `cdp_launcher.mjs`) against `plugin.path` for `convert`-mode agents and hub catalogs.
- **Copy Prompt V1.8 (`page/app.js`, `page/index.html`, `.agents/rules/components-storage-upstream-rule.md`)**: Condensed Copy Prompt to essential rules (`V1.8`) and added explicit invariants against duplicate standalone `mcp_config.json`/`hooks.json` entries and top-level relative plugin-internal script args.

---

## [1.0.4] - 2026-11-17

### Added / Changed
- **App Component Type (`agents.mjs`, `adapters.mjs`, `manager.mjs`)**: Added `App` as a first-class toggleable component type discovered from `<hubRoot>/app/<app-name>/` (`app.json`) and plugin-bundled `apps/`, with directory-junction syncing via `syncApps`, `apps.json` hub catalog, `agent-space-bridge.json` counts, and on-disk workability status verification.
- **Dashboard UI & `App` Tag (`page/index.html`, `page/style.css`, `page/app.js`)**: Added `Apps` metric tile (`#cnt-apps`), `Apps` category filter tab (`#cat-cnt-apps`), `.badge-app` (`App` tag) in Components & Plugins, and `#cpAppsInput` custom target path override.
- **Copy Prompt V1.7 (`page/app.js`, `page/index.html`, `.agents/rules/components-storage-upstream-rule.md`)**: Documented the `<Components Storage Path>/app/` directory layout, required `app.json` manifest structure, upstream/UTF-8 No BOM rules, and IDE `apps/` cleanup invariants.

---

## [1.0.3] - 2026-11-14

### Added / Changed
- **Copy Prompt V1.6 (`page/app.js`, `page/index.html`)**: Added **No Duplicate Standalone Copies** rule and updated `Rule Invariant 1` to prevent leaving duplicate standalone copies in root `skills/`, `rules/`, `agents/`, or IDE native directories when a component belongs to a plugin.
- **Duplicate-Standalone Detection (`manager.mjs`)**: Added `detectDuplicateStandalones` and `upstream`/suffix matching in `scanPlugins`, `buildCategoriesRegistry`, and `syncIde` (bundle and convert modes) to exclude hub-level standalone duplicates and report pre-existing unowned IDE-level duplicates in `conflicts`.

---

## [1.0.2] - 2026-11-14

### Added
- **Smart Middleware Dynamic Intent Layer (`shared/middleware-intents.json`)**: Layered runtime intent keyword engine (`smart-tools.middleware.js`) enabling users and agents to register custom intent keywords and tool patterns without altering core middleware code.
- **Initial Run Auto-Seeding (`autoSeedMiddlewareIntents`)**: Scans existing installed plugins/tools in Components Storage on initial run and seeds the personal intent layer automatically.
- **Uninstallation Intent Trimming (`trimMiddlewareIntent`)**: Concurrently trims and prunes uninstalled plugin tool patterns and intent keywords from `shared/middleware-intents.json` upon component removal.
- **Copy Prompt V1.5 (`page/app.js`, `page/index.html`)**: Bumped Copy Prompt to V1.5 with dynamic Smart Middleware intent lifecycle directives and updated persistent agent rule invariants.

---

## [1.0.1] - 2026-11-12

### Changed
- **Copy Prompt Duplicate Naming Rule (`page/app.js`)**: Updated the Copy Prompt specification and Rule Invariant 1 to disambiguate coincidental duplicate component names by appending `-1`, `-2`, etc. sequentially (`<name>-1`, `<name>-2`).

---

## [1.0.0] - 2026-11-12

### Added
- **Unified Single-Folder Component Management**: Centralized management for all AI component types (**Plugins, MCP Servers, Hooks, Skills, Subagents, and Rules**) in a single Components Storage Path (`~/AI-Agent-Space` or custom directory), with zero file duplication into agent default config folders.
- **Universal Multi-Agent Bridging (13 Built-In Profiles + Custom)**: Native format adaptation and OS junction/symlink linking for Antigravity, Claude Code, Codex CLI, OpenCode, VS Code / GitHub Copilot, Cursor AI, Windsurf, Gemini CLI, Cline, Roo Code, Kiro, Universal (`~/.agents/skills`), and Custom agents.
- **Auto-Detection & Per-Component Target Overrides**: Automatic config path discovery via filesystem probes, executables/shortcuts, environment variables, and CLI tools, plus customizable destination paths for Bundles, Skills, Slash Commands, MCPs, Rules, Subagents, and Hooks.
- **Expandable Discovered Components Registry**: 7-tab category browser (`All`, `Plugins`, `MCPs`, `Hooks`, `Skills`, `Agents`, `Rules`) with live search and 6-type component metrics tiles.
- **Per-Agent & Per-Project Overrides**: Drag-and-drop IDE/project reordering, project `Clone / Fork`, `.git/info/exclude` protection, `Expand All Files`, live `Rescan Hub` & `Connect` progress modals, and `● Agent Status` workability indicators with slash command (`/`) and `@` mention detection.
- **Foreign Components Detection & Cleanup**: Scans connected agent default directories for unmanaged components and provides interactive keep/delete cleanup.
- **Startup Snapshot Fingerprinting & Auto-Reconnect**: SHA-256 canonical storage hashing to detect external changes on startup and automatically re-sync connected agents.
- **Centralized Weekly Upstream Checking**: Monday startup upstream update checks and automatic pruning of decentralized update scripts (`update_checker.mjs`, `update_check_state.json`).
- **Smart Middleware Tool Gateway & OmniRoute Integration**: Intent-based tool filtering (`smart-tools.middleware.js`) with configurable tool cap (`10–256`, default `96`), failure diagnostics (`error.log`, `LAST_ERROR.json`, `STATUS.md`), and OmniRoute port `20128` status capsule.
- **Non-Destructive Ownership & Safety Invariants**: `.asm-owned.json` markers, `~/.agent-space-manager/state/<id>.json` tracking, atomic `.asm-bak` backups, 0-byte/`{}` config sanitization, GUI editor process protection, and WebView2-safe two-step inline confirmations.
- **Plugin Version Badge & Marketplace Publishing**: Displayed `V1.0.0` badge beside the plugin title and added GitHub Actions workflow (`.github/workflows/publish.yml`) for automated testing and npm marketplace publishing.

---

# Prompt Text Changelog

This section tracks all revisions to the standardized instructions copied via the **Copy Prompt** button in the Agent Space Manager dashboard.

## [V1.12] - 2026-12-25

### Features & Invariants
- **Health Check & Cleanup Guidance**: Added health check coverage to the Copy Prompt (`V1.12`) and updated the dashboard prompt description to reference running health checks.

## [V1.11] - 2026-12-24

### Features & Invariants
- **Cross-Agent Automated Upstream Updates (First-Time Setup Only)**: Replaced the Monday-startup rule with instructions to create **one** native scheduled automation task with manual click/on-demand run ability (e.g. Antigravity automation sidecar or host agent's native scheduler/workflow trigger). On first-time setup only (if no upstream automation exists yet), ask the user **one time only** to choose frequency (`every 2 days`, `every 3 days`, or `1 day per week`); skip asking once already set up.
- **Preserve & Amend User Modifications (Plan-Before-Amend)**: Never delete user self-improved/modified items during upstream updates; instead show an amendment plan first and wait for `"proceed"` before adapting them to the updated upstream.
- **User Modification Tagging**: Instructs agents to leave a note/tag (e.g. `<!-- user-modified: ... -->`) in the skill `.md` or corresponding component file whenever modifying a component relative to upstream.
- **Linked Components Bidirectional Toggle**: Clarified that toggling any component in a `shared/_linked_components/` group in Magpie auto-enables/disables its linked components.

## [V1.10] - 2026-12-24

### Features & Invariants
- **Linked Components (`shared/_linked_components/*.json|*.md`)**: Documented linked-component group manifests (`id`, `skills`, `components`, `bidirectional: true`) for multi-component workflows (e.g. `/browsernotdefault` -> `stagehand`, `fastcrw`, `lightpanda`, `ms-playwright`) and pruning removed IDs during complete cleanup.
- **Compactness Optimization**: Condensed prose to stay concise within the `tests/copy-prompt-sync.test.mjs` budget with zero feature loss.

## [V1.9] - 2026-12-24

### Features & Invariants
- **No Auto-Bridge or Auto-Enable Without Permission**: Explicitly prohibited AI agents from automatically creating IDE directory junctions/symlinks/config entries or enabling newly installed components in catalogs without explicit user permission; Magpie exclusively manages activation.

## [V1.8] - 2026-11-27

### Features & Invariants
- **Plugin-Scoped MCP Paths & Bundle Deduplication**: Added explicit invariants against duplicate standalone `mcp_config.json`/`hooks.json` entries and top-level relative plugin-internal script args (e.g. `cdp_launcher.mjs`).

## [V1.7] - 2026-11-17

### Features & Invariants
- **App Component Folder (`app/<name>/app.json`)**: Documented standalone app runtime layout, required `app.json` manifest fields, upstream/UTF-8 No BOM rules, and IDE `apps/` cleanup invariants.

## [V1.6] - 2026-11-14

### Features & Invariants
- **No Duplicate Standalone Copies**: Prohibited leaving standalone copies in root `skills/`, `rules/`, `agents/`, or IDE native directories when a component belongs to `plugins/<name>/`.

## [V1.5] - 2026-11-14

### Features & Invariants
- **Skill Name Collision Avoidance Across Plugins (`page/app.js`, `Rule Invariant 1`)**: Updated the Copy Prompt specification and Rule Invariant 1 to avoid skill name collisions across plugins by prefixing the skill with its parent plugin name (e.g. naming a skill called `plan` in plugin `A` and `B` as `A-plan` and `B-plan`), while continuing to sequentially disambiguate other duplicate component names with `-1`, `-2`.
- **Dynamic Smart Middleware Intent Lifecycle (`shared/middleware-intents.json`)**: Added Rule Invariant 8 directing AI agents to register or update intent keywords and tool patterns whenever installing or modifying MCP tools in Components Storage.
- **Initial Run Seeding**: Mandated that the copy prompt and Smart Middleware automatically scan existing installed plugins/tools in `<Components Storage Path>/plugins/` on initial run and seed the initial `shared/middleware-intents.json` personal layer.
- **Uninstallation Intent Trimming**: Mandated that when a user requests uninstalling or removing a plugin via the copy prompt, the agent concurrently trims and deletes its corresponding intent entries from `shared/middleware-intents.json` so no stale tool mappings remain.
- **Layered Upstream Engine Protection**: Allows Smart Middleware to dynamically prioritize newly installed tools based on user prompt context while preserving origin updates for the core middleware engine.
- **Dashboard UI Update**: Updated the Storage & Upstream Rules tile button to display `Copy Prompt (V1.5)`.

## [V1.4] - 2026-11-12

### Features & Invariants
- **Version Identifier**: Added explicit version tag `[Components Storage Specification & Upstream Rules Prompt V1.0]` at the header of the copied prompt text.
- **Standard Plugin Directory Structure**: Defined standard directory layout:
  ```
  plugins/<plugin-name>/
  ├── plugin.json       # Required manifest (must contain "upstream" URL)
  ├── mcp_config.json   # Optional MCP server definitions
  ├── hooks.json        # Optional hooks definition
  ├── skills/           # Optional skills directory
  ├── agents/           # Optional subagent definitions
  └── rules/            # Optional rules directory
  ```
- **Mandatory Upstream Source Links**: Enforced that all components record the official upstream source repository or registry URL:
  - `plugin.json`: `"upstream": "https://github.com/<owner>/<repo>"`
  - `SKILL.md`: `upstream: "https://github.com/<owner>/<repo>"` in YAML frontmatter
  - Rules (`*.md`): `upstream: "https://github.com/<owner>/<repo>"` in YAML frontmatter
  - Agents (`*.md`): `upstream: "https://github.com/<owner>/<repo>"` in YAML frontmatter
- **Centralized Weekly Monday Checking**: Directed the agent to remove and prohibit local, decentralized update checking scripts (`update_checker.mjs`, `update_check_state.json`), relying on Agent Space Manager's centralized Monday startup update cycle.
- **Persistent Rule Installation**: Instructed the user's AI agent to persist a dedicated rule (`.agents/rules/components-storage-upstream-rule.md` or `.cursor/rules/components-storage-upstream-rule.mdc`) triggered whenever an addendum or edit is performed in the Components Storage Path.
- **Dashboard UI Display**: Updated the dashboard copy button to display `Copy Prompt (V1.0)`.
