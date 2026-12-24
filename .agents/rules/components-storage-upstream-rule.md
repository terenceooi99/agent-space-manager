---
trigger: always_on
description: "Enforces standard plugin layout, mandatory upstream source links, centralized weekly Monday update checks, and complete component cleanup on plugin removal whenever adding, editing, or removing components in Components Storage Path."
---

# Invariant: Components Storage Layout, Upstream Links, Centralized Updates & Removal Cleanup

This rule governs all autonomous additions (`addendum`), creations, edits, refactors, removals, and updates made to any component (plugins, skills, MCP servers, rules, hooks, and agents) within the Components Storage Path (e.g. `D:\Software\AI Agent Space` or configured `hubRoot`).

---

## 1. Trigger Conditions
This rule applies **ALWAYS** and is specifically enforced whenever:
- Adding a new component, skill, plugin, MCP server, rule, or subagent to Components Storage Path.
- Editing, modifying, or refactoring an existing component in Components Storage Path.
- Removing, deleting, or uninstalling a plugin or component from Components Storage Path.
- Migrating or organizing files in Components Storage Path.
- Running a **health check** on Components Storage Path when requested by the user.

---

## 2. Standard Directory & Plugin Structure
Every component stored in the Components Storage Path MUST adhere to the standard specification, which houses plugins, optional standalone skills, hub metadata, and a shared cross-agent communication/data directory:

```
<Components Storage Path>/
├── plugins/          # Standard plugin directory
│   └── <plugin-name>/
│       ├── plugin.json       # Required marker & manifest (must include "upstream" source URL)
│       ├── mcp_config.json   # Optional MCP server definitions
│       ├── hooks.json        # Optional hooks definition
│       ├── skills/           # Optional skills directory
│       │   └── <upstream GitHub name/self (if self created)-skill-name>/
│       │       └── SKILL.md  # Must include upstream: <url> in YAML frontmatter
│       ├── agents/           # Optional subagent definition templates
│       │   └── <upstream GitHub name/self (if self created)-agent-name>.md  # Must include upstream in frontmatter
│       └── rules/            # Optional rules directory
│           └── <upstream GitHub name/self (if self created)-rule-name>.md    # Must include upstream in frontmatter
├── shared/           # Cross-agent IPC, discovery registry, handoff, and shared tools directory
│   ├── agent-connectors.json # Cross-agent messaging and discovery registry (active IDE agents & capabilities)
│   ├── handoff/              # Cross-agent delegation and task handoff inboxes
│   │   └── <agent-id>/       # Target agent inbox queue
│   ├── _upstream_backups/    # Pre-update backups and component snapshots
│   ├── _linked_components/   # Multi-component auto-enable groups (*.json / *.md, e.g. browsernotdefault.json)
│   ├── middleware-intents.json # Dynamic user & agent Smart Middleware intent keyword registry
│   └── <shared-tool-dirs>/   # Shared runtime states, engines, caches; named after joining skills (e.g. stagehand-fastcrw)
├── app/              # Standalone application runtimes, browser binaries & desktop/CLI tools
│   └── <app-name>/
│       ├── app.json          # Required app manifest ("id", "name", "version", "description", "upstream", optional "env"/"executable")
│       └── <runtime-files>/  # Self-contained app binaries, browser builds (e.g. ms-playwright), or runtime assets
├── skills/           # Standalone or migrated skills
├── hub-config.json   # Hub configuration
├── plugins.json      # Discovered/registered plugins index
├── apps.json         # Discovered/registered apps index
└── skills.json       # Discovered/registered skills index
```

### Duplicate Naming, Skill Collision Avoidance, No Duplicate Standalone Copies & No Auto-Bridging
- **Skill Name Collisions Across Plugins**: To avoid skill name collision across plugins, if a skill with the same name exists in two or more different plugins (e.g. a skill called `plan` in plugin `A` and plugin `B`), name the skill in each plugin by prefixing it with the plugin name (e.g. name the skill `plan` in `A` as `A-plan`, and in `B` as `B-plan`) so each skill has a unique, distinct identifier without colliding.
- **Other Component Collisions**: For other components or standalone components that coincidentally share the same name, append `-1`, `-2`, etc. sequentially (e.g. `<name>-1`, `<name>-2`) so every component has a unique name without colliding or overwriting.
- **No Duplicate Standalone Copies**: NEVER leave standalone copies in root `skills/`, `rules/`, `agents/`, or IDE native configs (`~/.gemini/config/{skills,rules,mcp_config.json,hooks.json}`, `~/.cursor/rules/`, `~/.claude/`) when the component belongs to `plugins/<plugin-name>/`. Only remove/migrate pre-existing standalone duplicates—do NOT replace them with new IDE junctions. Keep relative script args (e.g. `cdp_launcher.mjs`) inside `plugins/<plugin-name>/mcp_config.json` and never copy them into top-level IDE `mcp_config.json`.
- **No Auto-Bridge or Auto-Enable Without Permission**: Installing or adding a plugin, app, or skill to Components Storage MUST ONLY place files inside `<Components Storage Path>` (`plugins/`, `app/`, `skills/`). NEVER automatically create directory junctions, symlinks, materialized folders, or config entries inside ANY IDE native config directory (`~/.gemini/config/{plugins,skills,rules,apps,mcp_config.json,hooks.json}`, `~/.cursor/`, `~/.claude/`, `~/.codeium/windsurf/`, `~/.config/opencode/`, `~/.codex/`, etc.), and NEVER enable it in `plugins.json`, `apps.json`, `skills.json`, or `hub-config.json` unless the user explicitly asks to enable/bridge it for that IDE. Magpie (Agent Space Manager) exclusively manages enabling/disabling and bridging components into IDEs.

---

## 3. Shared Directory Specification (`shared/`)
The `<Components Storage Path>/shared` folder serves as the centralized cross-agent IPC, discovery, and shared coordination layer across all supported AI coding agents (Antigravity, Cursor, Windsurf, Claude Code, OpenCode, VS Code Copilot, etc.):
1. **`agent-connectors.json`**: Global registry tracking connected agent profiles, capability flags, root config paths, and communication bridges.
2. **`handoff/`**: Inter-agent handoff queues. Enables asynchronous task delegation and context packet transfers between agents across different IDEs.
3. **`_upstream_backups/`**: Centralized safety backups created prior to weekly upstream component updates or synchronization runs.
4. **`middleware-intents.json`**: Dynamic user and agent Smart Middleware intent keyword registry. Maps tool patterns to user intent keywords so the tool gateway prioritizes domain tools without exceeding context limits.
5. **`_linked_components/`**: Linked-component manifests (`*.json` or `*.md`, e.g. `browsernotdefault.json`) declaring groups of plugins/apps (`id`, `skills`, `components`, `bidirectional`) that must be auto-enabled together in Magpie whenever any one component in the group is enabled.
6. **Shared Tooling & Skill-Naming Convention**: Shared runtime caches, browser automation tools, and routing engines accessible universally across all connected agents without redundant duplication. Any subfolder created in `shared/` for joint or multi-skill tooling **MUST be named after the joining skills** (e.g. `stagehand-fastcrw` representing the joined capability of `stagehand` and `fastcrw`, `omniroute`).
7. **Preservation Invariant**: NEVER treat the `shared/` directory or its internal files as loose components, and never delete or clear user-managed handoffs, shared configs, `_linked_components/`, or `middleware-intents.json` during plugin cleanup.

---

## 4. Mandatory Upstream Links
Whenever saving, installing, or modifying components:
1. **Plugins (`plugins/<plugin-name>/plugin.json`)**:
   Must include an `"upstream"` property containing the official GitHub repository URL, package URL, or source link where the plugin originated:
   ```json
   {
     "name": "plugin-name",
     "version": "1.0.0",
     "description": "...",
     "upstream": "https://github.com/owner/repository"
   }
   ```
2. **Skills (`skills/<skill-name>/SKILL.md`)**:
   Must include `upstream: "https://github.com/owner/repository"` in YAML frontmatter.
3. **Rules (`rules/<rule-name>.md`)**:
   Must include `upstream: "https://github.com/owner/repository"` in YAML frontmatter.
4. **Agents (`agents/<agent-name>.md`)**:
   Must include `upstream: "https://github.com/owner/repository"` in YAML frontmatter.
5. **Apps (`app/<app-name>/app.json`)**:
   Must include `"upstream": "https://github.com/owner/repository"`, `"id"`, `"name"`, `"version"`, and `"description"` (plus optional `"env"` / `"executable"`). Never place standalone binary runtimes like `ms-playwright` inside `shared/`.

---

## 4. Complete Plugin Removal & Cleanup
When the user requests removing, deleting, or uninstalling a plugin:
- **Clean All Associated Components**: All components related to the target plugin MUST also be removed concurrently, leaving no orphaned artifacts:
  1. The plugin directory itself (`plugins/<plugin-name>/`).
  2. All nested skills in `plugins/<plugin-name>/skills/` and any corresponding bridged links in connected agents.
  3. All subagent definitions in `plugins/<plugin-name>/agents/` and bridged definitions.
  4. All rules in `plugins/<plugin-name>/rules/` and bridged rule files or managed rule comment sections.
  5. All MCP servers declared in `plugins/<plugin-name>/mcp_config.json` from agent configurations.
  6. All hooks declared in `plugins/<plugin-name>/hooks.json` from agent configurations.
  7. All Smart Middleware intent entries in `<Components Storage Path>/shared/middleware-intents.json`: trim and remove the target plugin's intent keywords and tool patterns so no dead or stale intent mappings remain.
  8. Any stale component references inside `<Components Storage Path>/shared/_linked_components/`: prune the removed component ID (and delete the group file if fewer than 2 components remain).
- Ensure that no dangling symlinks/junctions, orphaned directories, ghost config entries, or leftover intent keywords remain in Components Storage or connected agents.

---

## 5. Automated Upstream Updates & Preservation of User Modifications
- **Prohibit Decentralized Component Updaters**: NEVER create local, per-component update checking scripts (such as `update_checker.mjs` or `update_check_state.json`) inside component folders or shared directories. Immediately remove legacy local updaters if encountered.
- **Automated Upstream Checking & Cross-Agent Automation Task (First-Time Setup Only)**: Check whether the centralized upstream-update automation task already exists. **On first-time setup only** (if not yet set up), prompt and ask the user **one time only** to choose the update frequency (**every 2 days**, **every 3 days**, or **1 day per week**), then create **one** centralized scheduled automation task with **manual on-demand run** ability using the active agent's native automation feature (e.g. Antigravity's native scheduled automation sidecar so the user can manually click Run/Update anytime, or the host agent's native scheduler/workflow/command trigger on other agents) to check and update all components in Components Storage Path from their recorded upstream links. **If already set up, skip asking and do not recreate it.**
- **Preserve & Amend User Self-Improvements (Plan-Before-Amend Gate)**: When updating any component from upstream, **NEVER delete** user self-improved or modified items. Instead, amend/adapt those modifications to fit the updated upstream component—and **always present an amendment plan first** for the user to manually review and explicitly say **"proceed"** before applying changes.
- **Tag User Modifications**: Whenever the user modifies or self-improves a component relative to its original upstream, leave a clear note/tag (e.g. `<!-- user-modified: <summary> -->`) inside the skill `.md` file or corresponding file in that component's folder so future upstream updates reliably detect and protect the customization.

---

## 6. Mandatory File Encoding: Strict UTF-8 Without BOM (No BOM)
- **Strict Invariant**: ALL manifest and configuration files (`plugin.json`, `mcp_config.json`, `hooks.json`, `SKILL.md`, `*.md`) MUST be saved strictly in standard **UTF-8 without Byte Order Mark (UTF-8 No BOM)**.
- **Prohibition on UTF-8 BOM**: NEVER write files with a UTF-8 BOM (`\uFEFF` / byte sequence `0xEF, 0xBB, 0xBF`). Standard JSON parsers across Node.js, Electron, Go, Python, and AI IDE engines reject strings starting with `\uFEFF`, causing `"Invalid plugin.json"` errors and manifest load failures.
- **Windows PowerShell Prevention**: On Windows PowerShell (5.1), default `Set-Content` and `Out-File` write UTF-8 with BOM by default. Always write files without BOM using Node.js `fs.writeFileSync(file, text, "utf8")`, PowerShell 7 `-Encoding utf8NoBOM`, or `[System.IO.File]::WriteAllText($path, $content, (New-Object System.Text.UTF8Encoding($false)))`.

---

## 7. One-Time Rearrangement Stability
- **Preserve Existing Structure**: If the rearrangement of the file structure in Components Storage Path has already been executed once using the prompt, the agent must **STOP** rearranging, moving, or reorganizing existing directory/file structures on subsequent runs.
- **Explicit Request Exception**: Further restructuring of existing folders or components is strictly forbidden unless the user explicitly and specifically requests a file structure rearrangement.
- **Component Addendum Safety**: New components added afterwards must follow the standard specification without modifying or shifting previously organized components.

---

## 8. Dynamic Smart Middleware Intent Lifecycle (`shared/middleware-intents.json`)
- **Initial Run Seeding**: On the initial run of the prompt (or whenever `<Components Storage Path>/shared/middleware-intents.json` is missing or does not yet include all currently installed components), inspect all existing plugins in `plugins/` (their `plugin.json`, `mcp_config.json`, and skill definitions) **and** all standalone skills in `skills/` (`skills/<skill-name>/SKILL.md`), identify their tool names and capabilities, and generate the initial `shared/middleware-intents.json` personal layer mapping each existing plugin and standalone skill to relevant intent keywords and tool patterns.
- **Intent Registration Invariant**: Whenever adding, creating, or modifying a plugin or standalone skill in `plugins/` or `skills/`, register or update its intent keywords and tool patterns in `<Components Storage Path>/shared/middleware-intents.json`.
- **Uninstallation Trimming**: Whenever removing or uninstalling any plugin, app, or standalone skill, trim and delete its corresponding intent entries from `shared/middleware-intents.json` so no dead or stale tool mappings remain.
- **Format**:
  ```json
  {
    "<component-or-category>": {
      "toolPatterns": ["<tool_prefix>", "<tool_name>"],
      "intentKeywords": ["<keyword1>", "<keyword2>"]
    }
  }
  ```
- **Rationale**: Keeps the Smart Middleware dynamically optimized and personalized for the user's workflow without modifying the core engine code in `smart-tools.middleware.js`, allowing the core middleware to cleanly receive upstream updates from origin without wiping user settings.

---

## 9. Health Check (On User Request)
When the user asks for a **health check** using this skill/rule:
1. **Rescan Components Storage & IDE Configs**: Rescan `<Components Storage Path>/` (`plugins/`, `app/`, `skills/`, `shared/`) and connected IDE config directories.
2. **Detect & Clean Leftovers**: Identify and delete any leftovers needing cleanup:
   - Duplicate standalone copies of plugin-owned skills/rules/agents in root `skills/` or IDE configs.
   - Dangling junctions/symlinks and empty ghost directories.
   - Prohibited local updaters (`update_checker.mjs`, `update_check_state.json`).
   - Stale component IDs in `shared/_linked_components/` (prune removed IDs; delete group files with fewer than 2 remaining components).
   - Unreferenced or orphaned component artifacts.
3. **Audit & Amend Smart Middleware Intents**: Compare `<Components Storage Path>/shared/middleware-intents.json` against the rescanned `plugins/` and `skills/` (standalone skills) directories — add missing entries, update changed components, and trim stale entries for removed plugins or standalone skills.

