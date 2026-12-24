// D:\Software\Magpie\agent-space-manager\manager.mjs
// Central Agent Space Management Engine for Magpie
// Cross-platform, zero-hardcoded path detection for open-source GitHub distribution.

import fs from "fs";
import path from "path";
import os from "os";
import http from "node:http";
import net from "node:net";
import { createHash } from "node:crypto";
import { spawn, execSync, execFileSync, execFile, exec } from "child_process";
import {
  AGENT_PROFILES,
  inferAgentType,
  listAgentProfilesForUi,
  getHomeDir,
  getAppDataDir,
  expandHomePath,
} from "./agents.mjs";
import {
  getStateDir,
  loadOwnershipState,
  saveOwnershipState,
  deleteOwnershipState,
  listAllOwnershipStates,
  isTargetInsideHub,
  isAsmOwnedDirectory,
  materializeSkillDir,
  materializePluginBundle,
  syncPluginBundles,
  collectEnabledComponents,
  syncFlattenedSkills,
  syncSkillSlashCommands,
  syncJsonMcpServers,
  pruneDuplicateBundleMcpEntries,
  syncTomlMcpServers,
  syncMarkdownRulesBlock,
  syncOwnedFiles,
  syncJsonHooks,
  syncApps,
  writeHubCommunicationFiles,
  ensureGitInfoExclude,
  parseMarkdownFrontmatter,
} from "./adapters.mjs";
import {
  resolveEffectiveAgentPaths,
  resolveEffectiveProjectPaths,
} from "./agents.mjs";

export {
  AGENT_PROFILES,
  inferAgentType,
  listAgentProfilesForUi,
  expandHomePath,
  deleteOwnershipState,
  listAllOwnershipStates,
  writeHubCommunicationFiles,
  resolveEffectiveAgentPaths,
  resolveEffectiveProjectPaths,
};

import {
  stripBom,
  resolveHubRoot,
  DEFAULT_HUB_ROOT,
  DEFAULT_CONFIG_FILE,
  ensureDir,
  getEffectiveHubRoot,
  listFilesRecursiveRel,
} from "./lib/hub-utils.mjs";
import {
  loadLinkedComponents,
  resolveLinkedComponentIds,
  attachLinkedComponentsToPlugins,
  applyLinkedComponentsAutoEnable,
  applyLinkedComponentsToConfig,
} from "./lib/linked-components.mjs";
import {
  getSnapshotFilePath,
  saveComponentsStorageSnapshot,
  loadComponentsStorageSnapshot,
  getComponentsStorageSnapshot,
  diffComponentsStorageSnapshots,
  checkComponentsModifications,
} from "./lib/snapshot.mjs";
import {
  removeComponentUpdateMechanisms,
  getWeekMonday,
  isWeeklyMondayCheckDue,
  extractComponentUpstream,
  collectAllComponentsUpstreamWithScanner,
  getCentralUpdateStateFilePath,
  loadCentralizedUpstreamUpdateState,
  saveCentralizedUpstreamUpdateState,
  checkCentralizedUpstreamUpdatesWithScanner,
} from "./lib/central-updater.mjs";

export {
  stripBom,
  resolveHubRoot,
  DEFAULT_HUB_ROOT,
  DEFAULT_CONFIG_FILE,
  ensureDir,
  getEffectiveHubRoot,
  listFilesRecursiveRel,
  loadLinkedComponents,
  resolveLinkedComponentIds,
  attachLinkedComponentsToPlugins,
  applyLinkedComponentsAutoEnable,
  applyLinkedComponentsToConfig,
  getSnapshotFilePath,
  saveComponentsStorageSnapshot,
  loadComponentsStorageSnapshot,
  getComponentsStorageSnapshot,
  diffComponentsStorageSnapshots,
  checkComponentsModifications,
  removeComponentUpdateMechanisms,
  getWeekMonday,
  isWeeklyMondayCheckDue,
  extractComponentUpstream,
  getCentralUpdateStateFilePath,
  loadCentralizedUpstreamUpdateState,
  saveCentralizedUpstreamUpdateState,
};

/**
 * Dynamically detects the accurate configuration / plugin / skill link directory
 * for any given Agent IDE or binary across Windows, macOS, and Linux.
 * Delegates to the canonical AGENT_PROFILES registry.
 */
export function detectAgentConfigPath(name = "", exePath = "") {
  const home = getHomeDir();
  const appData = getAppDataDir(home);
  const agentType = inferAgentType(name, exePath);

  if (agentType === "opencode" && exePath && fs.existsSync(exePath)) {
    try {
      let cliExe = exePath;
      if (exePath.endsWith("OpenCode.exe") || exePath.endsWith("OpenCode")) {
        const siblingCli = path.join(path.dirname(exePath), "resources", "opencode-cli.exe");
        if (fs.existsSync(siblingCli)) cliExe = siblingCli;
      }
      const out = execFileSync(cliExe, ["debug", "paths"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
      for (const line of out.split("\n")) {
        if (line.trim().startsWith("config")) {
          const parts = line.trim().split(/\s+/);
          if (parts[1]) {
            return path.join(parts.slice(1).join(" "), "skills");
          }
        }
      }
    } catch {}
  }

  const profile = AGENT_PROFILES[agentType] || AGENT_PROFILES.custom;
  const resolved = profile.resolvePaths(home, appData, name);
  return resolved.primary;
}

/**
 * Infers a clean IDE name directly from the executable name.
 * Avoids substring collision bugs (e.g. opencode contains "code").
 */
export function inferNameFromExe(filePath) {
  if (!filePath) return "Agent";
  const base = path.basename(String(filePath).replace(/\\/g, "/")).replace(/\.(exe|lnk|app|cmd|bat)$/i, "");
  const lower = base.toLowerCase();

  if (lower === "opencode" || lower.startsWith("opencode")) return "OpenCode";
  if (lower === "codex" || lower.startsWith("codex")) return "Codex CLI";
  if (lower === "code" || lower === "vscode" || lower === "visualstudiocode") return "VS Code";
  if (lower === "cursor") return "Cursor";
  if (lower === "windsurf") return "Windsurf";
  if (lower === "agy" || lower.includes("antigravity")) return "Antigravity";
  if (lower === "gemini" || lower === "gemini-cli") return "Gemini CLI";
  if (lower === "claude") return "Claude Code";
  if (lower === "cline") return "Cline";
  if (lower === "roo" || lower === "roo-code") return "Roo Code";
  if (lower === "kiro") return "Kiro";
  if (lower === "vscodium" || lower === "codium") return "VSCodium";
  if (lower === "zed") return "Zed";

  return base.charAt(0).toUpperCase() + base.slice(1);
}

/**
 * Resolves a Windows shortcut (.lnk) to its real target path.
 */
export function resolveShortcutTarget(lnkPath) {
  if (process.platform !== "win32") return lnkPath;
  try {
    const escaped = lnkPath.replace(/'/g, "''");
    const psCmd = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; (New-Object -ComObject WScript.Shell).CreateShortcut('${escaped}').TargetPath`;
    const target = execFileSync("powershell", ["-NoProfile", "-Command", psCmd], { encoding: "utf8" }).trim();
    if (target && fs.existsSync(target)) return target;
  } catch {}
  return lnkPath;
}

/**
 * Searches Desktop, Start Menu, LocalAppData, and standard directories
 * for a dropped executable or shortcut when the browser sandbox omits the absolute path.
 */
export function findFileOnSystem(fileName) {
  if (!fileName) return null;
  const userProfile = getHomeDir();
  const localAppData = process.env.LOCALAPPDATA || path.join(userProfile, "AppData", "Local");
  const appData = getAppDataDir(userProfile);

  const cleanName = path.basename(fileName).trim().replace(/^["']|["']$/g, "");
  const baseNoExt = cleanName.replace(/\.(exe|lnk|cmd|bat)$/i, "").toLowerCase();

  if (baseNoExt.includes("opencode")) {
    const candidates = [
      path.join(localAppData, "Programs", "ai.opencode.desktop", "OpenCode.exe"),
      path.join(userProfile, "Desktop", "OpenCode.lnk"),
      path.join(userProfile, "OneDrive", "Desktop", "OpenCode.lnk"),
      path.join(appData, "Microsoft", "Windows", "Start Menu", "Programs", "OpenCode.lnk"),
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) {
        return c.toLowerCase().endsWith(".lnk") ? resolveShortcutTarget(c) : c;
      }
    }
  }

  if (baseNoExt === "code" || baseNoExt.includes("vscode")) {
    const candidates = [
      path.join(localAppData, "Programs", "Microsoft VS Code", "Code.exe"),
      "C:\\Program Files\\Microsoft VS Code\\Code.exe",
      path.join(userProfile, "Desktop", "Visual Studio Code.lnk"),
      path.join(userProfile, "OneDrive", "Desktop", "Visual Studio Code.lnk"),
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) {
        return c.toLowerCase().endsWith(".lnk") ? resolveShortcutTarget(c) : c;
      }
    }
  }

  if (baseNoExt.includes("cursor")) {
    const c = path.join(localAppData, "Programs", "cursor", "Cursor.exe");
    if (fs.existsSync(c)) return c;
  }

  if (baseNoExt.includes("windsurf")) {
    const c = path.join(localAppData, "Programs", "Windsurf", "Windsurf.exe");
    if (fs.existsSync(c)) return c;
  }

  if (baseNoExt.includes("agy") || baseNoExt.includes("antigravity")) {
    const c = path.join(userProfile, ".gemini", "bin", "agy.cmd");
    if (fs.existsSync(c)) return c;
  }

  const searchNames = [cleanName];
  if (!cleanName.includes(".")) {
    searchNames.push(`${cleanName}.exe`, `${cleanName}.lnk`);
  }

  const directDirs = [
    path.join(userProfile, "Desktop"),
    path.join(userProfile, "OneDrive", "Desktop"),
    "C:\\Users\\Public\\Desktop",
    path.join(appData, "Microsoft", "Windows", "Start Menu", "Programs"),
    "C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs",
    path.join(localAppData, "Programs"),
  ];

  for (const dir of directDirs) {
    if (!fs.existsSync(dir)) continue;
    for (const sName of searchNames) {
      const candidate = path.join(dir, sName);
      try {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return candidate.toLowerCase().endsWith(".lnk") ? resolveShortcutTarget(candidate) : candidate;
        }
      } catch {}
    }
  }

  const deepDirs = [
    path.join(localAppData, "Programs"),
    path.join(appData, "Microsoft", "Windows", "Start Menu", "Programs"),
    path.join(userProfile, "Desktop"),
    path.join(userProfile, "OneDrive", "Desktop"),
  ];

  for (const root of deepDirs) {
    if (!fs.existsSync(root)) continue;
    try {
      const stack = [root];
      while (stack.length > 0) {
        const curr = stack.pop();
        const entries = fs.readdirSync(curr, { withFileTypes: true });
        for (const e of entries) {
          const full = path.join(curr, e.name);
          if (e.isDirectory()) {
            if (!e.name.startsWith(".") && e.name !== "node_modules") {
              stack.push(full);
            }
          } else if (e.isFile()) {
            const eLower = e.name.toLowerCase();
            for (const sName of searchNames) {
              if (eLower === sName.toLowerCase()) {
                return full.toLowerCase().endsWith(".lnk") ? resolveShortcutTarget(full) : full;
              }
            }
          }
        }
      }
    } catch {}
  }

  try {
    const out = execFileSync("where.exe", [cleanName], { encoding: "utf8" }).trim();
    const firstLine = out.split("\n")[0]?.trim();
    if (firstLine && fs.existsSync(firstLine) && fs.statSync(firstLine).isFile()) {
      return firstLine;
    }
  } catch {}

  return null;
}

/**
 * Searches common workspace drives and folders for a project directory
 * when the browser sandbox omits the absolute folder path.
 */
export function findFolderOnSystem(folderName) {
  if (!folderName) return null;
  const clean = path.basename(folderName).trim().replace(/^["']|["']$/g, "").toLowerCase();
  const userProfile = getHomeDir();
  const hubParent = path.dirname(resolveHubRoot());

  const searchRoots = [
    hubParent,
    path.join(userProfile, "Projects"),
    path.join(userProfile, "source", "repos"),
    path.join(userProfile, "Desktop"),
    path.join(userProfile, "OneDrive", "Desktop"),
    path.join(userProfile, "Downloads"),
  ].filter(Boolean);

  for (const root of searchRoots) {
    if (!fs.existsSync(root)) continue;

    const direct = path.join(root, folderName);
    try {
      if (fs.existsSync(direct) && fs.statSync(direct).isDirectory()) {
        return direct;
      }
    } catch {}

    try {
      const queue = [{ dir: root, depth: 1 }];
      while (queue.length > 0) {
        const { dir, depth } = queue.shift();
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const e of entries) {
          if (!e.isDirectory() || e.name.startsWith(".") || e.name === "node_modules" || e.name === "$RECYCLE.BIN") continue;
          const full = path.join(dir, e.name);
          if (e.name.toLowerCase() === clean) {
            return full;
          }
          if (depth < 3) {
            queue.push({ dir: full, depth: depth + 1 });
          }
        }
      }
    } catch {}
  }
  return null;
}

/**
 * Resolves a dropped file/folder name or raw path into its real, absolute filesystem target,
 * resolving .lnk shortcuts and extracting clean IDE / project names.
 */
export function resolveDroppedTarget(rawNameOrPath, mode = "ide") {
  if (!rawNameOrPath) return { success: false, error: "Empty path" };
  let clean = rawNameOrPath.trim().replace(/^["']|["']$/g, "");

  if (mode === "ide") {
    let candidatePath = clean;
    let found = null;
    if (fs.existsSync(candidatePath) && fs.statSync(candidatePath).isFile()) {
      found = candidatePath;
    } else {
      found = findFileOnSystem(clean);
    }

    if (!found) {
      return { success: false, error: `Could not find executable for '${clean}' on system` };
    }

    let realExe = found;
    if (found.toLowerCase().endsWith(".lnk")) {
      realExe = resolveShortcutTarget(found);
    }

    const name = inferNameFromExe(realExe);
    const agentType = inferAgentType(name, realExe);
    const configPath = detectAgentConfigPath(name, realExe);

    return {
      success: true,
      realPath: realExe,
      name,
      agentType,
      configPath,
      isShortcut: found.toLowerCase().endsWith(".lnk"),
    };
  }

  if (mode === "project") {
    let candidateFolder = clean;
    let found = null;
    if (fs.existsSync(candidateFolder) && fs.statSync(candidateFolder).isDirectory()) {
      found = candidateFolder;
    } else {
      found = findFolderOnSystem(clean);
    }

    if (!found) {
      return { success: false, error: `Could not find project directory for '${clean}' on system` };
    }

    return {
      success: true,
      realPath: found,
      name: path.basename(found),
    };
  }

  return { success: false, error: "Unknown mode" };
}

/**
 * Opens native Windows file or folder dialog asynchronously and resolves the chosen target.
 */
export function browseFileSystem(type = "file") {
  if (process.platform !== "win32") {
    return Promise.resolve({ cancelled: true, error: "Native dialog only supported on Windows" });
  }

  return new Promise((resolve) => {
    let psScript = "";
    if (type === "folder" || type === "directory") {
      psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$app = New-Object -ComObject Shell.Application
$folder = $app.BrowseForFolder(0, "Select Folder", 0x50, 0)
if ($folder) {
  Write-Output $folder.Self.Path
}
`;
    } else {
      psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
$dialog = New-Object System.Windows.Forms.OpenFileDialog
$dialog.Filter = "Agent Executables & Shortcuts (*.exe;*.lnk)|*.exe;*.lnk|All Files (*.*)|*.*"
$dialog.Title = "Select Agent Executable or Shortcut"
$dialog.ShowHelp = $false
$dialog.RestoreDirectory = $true
if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
  Write-Output $dialog.FileName
}
`;
    }

    const b64 = Buffer.from(psScript, "utf16le").toString("base64");
    execFile(
      "powershell.exe",
      ["-NoProfile", "-OutputFormat", "Text", "-STA", "-EncodedCommand", b64],
      { encoding: "utf8", timeout: 60000 },
      (err, stdout) => {
        if (err) {
          return resolve({ cancelled: true, error: err.message });
        }
        const cleaned = stdout.replace(/#< CLIXML[\s\S]*?<\/Objs>/g, "").trim();
        if (!cleaned) {
          return resolve({ cancelled: true });
        }

        if (type === "folder" || type === "directory") {
          return resolve({
            cancelled: false,
            realPath: cleaned,
            name: path.basename(cleaned),
          });
        }

        let realExe = cleaned;
        if (cleaned.toLowerCase().endsWith(".lnk")) {
          realExe = resolveShortcutTarget(cleaned);
        }
        const name = inferNameFromExe(realExe);
        const agentType = inferAgentType(name, realExe);
        const configPath = detectAgentConfigPath(name, realExe);

        return resolve({
          cancelled: false,
          realPath: realExe,
          name,
          agentType,
          configPath,
        });
      }
    );
  });
}

/**
 * Normalizes and migrates an IDE configuration entry so `agentType` is always populated
 * and leading `~` / `$HOME` / `%USERPROFILE%` paths are expanded to real OS paths.
 */
export function normalizeIdeEntry(ide) {
  if (!ide || typeof ide !== "object") return ide;
  const agentType = inferAgentType(ide);
  const rawConfigPath = ide.configPath || detectAgentConfigPath(agentType, ide.exePath || "");
  let configPath = expandHomePath(rawConfigPath);

  if (agentType === "antigravity" && configPath) {
    const base = path.basename(configPath).toLowerCase();
    const parentBase = path.basename(path.dirname(configPath)).toLowerCase();
    if (base === "config" && parentBase === ".gemini") {
      configPath = path.join(configPath, "plugins");
    } else if (base === ".gemini") {
      configPath = path.join(configPath, "config", "plugins");
    }
  } else if (agentType === "opencode" && configPath) {
    const base = path.basename(configPath).toLowerCase();
    if (base === "opencode") {
      configPath = path.join(configPath, "skills");
    }
  }

  const exePath = ide.exePath ? expandHomePath(ide.exePath) : ide.exePath || "";
  const componentPaths = ide.componentPaths && typeof ide.componentPaths === "object"
    ? { ...ide.componentPaths }
    : {};
  for (const [k, v] of Object.entries(componentPaths)) {
    if (typeof v === "string" && v.trim()) {
      componentPaths[k] = expandHomePath(v.trim());
    }
  }

  return {
    ...ide,
    agentType,
    exePath,
    configPath,
    componentPaths,
    enabled: ide.enabled !== false,
    plugins: ide.plugins && typeof ide.plugins === "object" ? ide.plugins : {},
  };
}

/**
 * Loads hub configuration or returns default structure
 */
export function loadHubConfig(configFile = null) {
  const effectiveFile = configFile || path.join(resolveHubRoot(), "hub-config.json");
  try {
    if (fs.existsSync(effectiveFile)) {
      const data = fs.readFileSync(effectiveFile, "utf8");
      const parsed = JSON.parse(data);
      if (Array.isArray(parsed.ides)) {
        parsed.ides = parsed.ides.map(normalizeIdeEntry);
      } else {
        const defaultHome = getHomeDir();
        parsed.ides = [
          normalizeIdeEntry({
            id: "antigravity",
            name: "Antigravity (Google Gemini)",
            agentType: "antigravity",
            exePath: path.join(defaultHome, ".gemini", "bin", process.platform === "win32" ? "agy.cmd" : "agy"),
            configPath: detectAgentConfigPath("antigravity"),
            enabled: true,
            plugins: {},
          }),
        ];
      }
      if (!Array.isArray(parsed.projects)) {
        parsed.projects = [];
      }
      if (!parsed.hubRoot || parsed.hubRoot.trim() === "") {
        parsed.hubRoot = resolveHubRoot();
      }
      parsed.defaultHubRoot = resolveHubRoot();
      return parsed;
    }
  } catch (err) {
    console.error("Failed to read hub-config.json:", err);
  }

  const defaultHome = getHomeDir();
  const defaultHub = resolveHubRoot();
  return {
    hubRoot: defaultHub,
    defaultHubRoot: defaultHub,
    smartMiddleware: {
      enabled: true,
      maxTools: 96,
      autoFilter: true,
      logFailures: true,
    },
    ides: [
      {
        id: "antigravity",
        name: "Antigravity (Google Gemini)",
        agentType: "antigravity",
        exePath: path.join(defaultHome, ".gemini", "bin", process.platform === "win32" ? "agy.cmd" : "agy"),
        configPath: detectAgentConfigPath("antigravity"),
        enabled: true,
        plugins: {},
      },
    ],
    projects: [],
  };
}

/**
 * Deduplicates an array of IDE entries in-place, merging component selections
 * and ensuring only one canonical entry exists per agent type or config path.
 *
 * @param {Array<object>} ides - Array of IDE configuration entries.
 * @returns {Array<object>} Deduplicated array of normalized IDE entries.
 */
export function deduplicateIdes(ides = []) {
  if (!Array.isArray(ides)) return [];
  const seenIds = new Set();
  const seenTargets = new Set();
  const result = [];

  for (const raw of ides) {
    if (!raw) continue;
    const ide = normalizeIdeEntry(raw);
    const idKey = ide.id;
    const normConfig = ide.configPath ? path.resolve(expandHomePath(ide.configPath)) : "";
    const targetKey = `${ide.agentType}::${normConfig}`;

    const existing = result.find((item) => {
      if (item.id === idKey) return true;
      if (idKey && item.id && (item.id.replace(/-\d{10,}$/, "") === idKey.replace(/-\d{10,}$/, ""))) return true;
      if (normConfig && item.agentType === ide.agentType) {
        const itemConfig = item.configPath ? path.resolve(expandHomePath(item.configPath)) : "";
        if (itemConfig === normConfig) return true;
      }
      return false;
    });

    if (existing) {
      // Merge preferences into canonical entry
      existing.plugins = { ...(existing.plugins || {}), ...(ide.plugins || {}) };
      if (ide.componentPaths) {
        existing.componentPaths = { ...(existing.componentPaths || {}), ...ide.componentPaths };
      }
      if (ide.exePath && !existing.exePath) existing.exePath = ide.exePath;
      if (ide.name && (!existing.name || existing.name === existing.id)) existing.name = ide.name;
      continue;
    }

    seenIds.add(idKey);
    if (normConfig) seenTargets.add(targetKey);
    result.push(ide);
  }
  return result;
}

/**
 * Saves hub configuration to file (UTF-8 without BOM) with automated IDE deduplication.
 */
export function saveHubConfig(config, configFile = null) {
  const effectiveFile = configFile || path.join(resolveHubRoot(), "hub-config.json");
  if (config && Array.isArray(config.ides)) {
    config.ides = deduplicateIdes(config.ides);
  }
  ensureDir(path.dirname(effectiveFile));
  const serialized = JSON.stringify(config, null, 2);
  const tmpFile = `${effectiveFile}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmpFile, serialized, "utf8");
    fs.renameSync(tmpFile, effectiveFile);
  } catch {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {}
    fs.writeFileSync(effectiveFile, serialized, "utf8");
  }
}

/**
 * Normalizes an upstream repository URL for reliable duplicate matching.
 */
function normalizeUpstreamUrl(url = "") {
  return String(url || "")
    .trim()
    .replace(/\.git$/i, "")
    .replace(/\/+$/, "")
    .toLowerCase();
}

/**
 * Extracts and normalizes the `upstream` frontmatter URL from a markdown file.
 */
function extractMarkdownUpstream(filePath) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return "";
    const raw = fs.readFileSync(filePath, "utf8");
    const { frontmatter } = parseMarkdownFrontmatter(raw);
    return normalizeUpstreamUrl(frontmatter?.upstream || "");
  } catch {
    return "";
  }
}

/**
 * Checks whether a standalone component name/upstream duplicates a plugin-bundled component.
 */
function matchesPluginComponent(standaloneName, standaloneUpstream, pluginEntries = []) {
  const cleanBase = String(standaloneName || "").replace(/\.(md|mdc)$/i, "").toLowerCase();
  const normUp = normalizeUpstreamUrl(standaloneUpstream);
  for (const entry of pluginEntries) {
    if (normUp && entry.upstream && normUp === entry.upstream) {
      return entry;
    }
    const compBase = String(entry.name || "").replace(/\.(md|mdc)$/i, "").toLowerCase();
    if (!compBase || !cleanBase) continue;
    if (compBase === cleanBase) return entry;
    if (cleanBase.length >= 6 && compBase.endsWith(`-${cleanBase}`)) return entry;
  }
  return null;
}

/**
 * Builds normalized plugin component metadata for duplicate-standalone detection.
 */
function collectPluginComponentIndex(plugins = [], enabledMap = null) {
  const skillEntries = [];
  const ruleEntries = [];
  const agentEntries = [];
  for (const p of plugins) {
    if (!p || p.isRootSkills || !p.path) continue;
    if (enabledMap && enabledMap[p.id] !== true) continue;
    const pluginUp = normalizeUpstreamUrl(p.upstream || "");
    for (const s of p.skills || []) {
      const skillUp = extractMarkdownUpstream(path.join(p.path, "skills", s, "SKILL.md")) || pluginUp;
      skillEntries.push({ name: s, upstream: skillUp, pluginId: p.id });
    }
    for (const r of p.rules || []) {
      const ruleUp = extractMarkdownUpstream(path.join(p.path, "rules", r)) || pluginUp;
      ruleEntries.push({ name: r, upstream: ruleUp, pluginId: p.id });
    }
    for (const a of p.agents || []) {
      const agentUp = extractMarkdownUpstream(path.join(p.path, "agents", a)) || pluginUp;
      agentEntries.push({ name: a, upstream: agentUp, pluginId: p.id });
    }
  }
  return { skillEntries, ruleEntries, agentEntries };
}

/**
 * Detects pre-existing non-ASM-owned standalone skills, rules, or agents in target IDE
 * directories that duplicate components already provided by enabled plugins.
 */
export function detectDuplicateStandalones(
  allPlugins = [],
  enabledMap = {},
  targetDirs = {},
  ownedFiles = [],
  ownedLinks = []
) {
  const conflicts = [];
  const { skillEntries, ruleEntries, agentEntries } = collectPluginComponentIndex(allPlugins, enabledMap);
  const ownedFileSet = new Set((ownedFiles || []).map((f) => path.resolve(f)));
  const ownedLinkSet = new Set((ownedLinks || []).map((l) => path.resolve(l)));

  const scanDirForDuplicates = (dir, category, pluginEntries) => {
    if (!dir || !fs.existsSync(dir) || pluginEntries.length === 0) return;
    try {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const fullPath = path.join(dir, ent.name);
        const resolved = path.resolve(fullPath);
        if (category === "skill") {
          if (ownedLinkSet.has(resolved) || isAsmOwnedDirectory(fullPath)) continue;
          const isDir = ent.isDirectory() || (ent.isSymbolicLink() && (() => {
            try { return fs.statSync(fullPath).isDirectory(); } catch { return false; }
          })());
          if (!isDir) continue;
          const up = extractMarkdownUpstream(path.join(fullPath, "SKILL.md"));
          const match = matchesPluginComponent(ent.name, up, pluginEntries);
          if (match) {
            conflicts.push({
              type: "duplicate-standalone",
              category,
              name: ent.name,
              existingPath: fullPath,
              pluginId: match.pluginId,
              pluginComponent: match.name,
              reason: `standalone skill duplicates plugin "${match.pluginId}" (${match.name})`,
            });
          }
        } else {
          if (!ent.name.endsWith(".md") && !ent.name.endsWith(".mdc")) continue;
          if (ownedFileSet.has(resolved)) continue;
          const up = extractMarkdownUpstream(fullPath);
          const match = matchesPluginComponent(ent.name, up, pluginEntries);
          if (match) {
            conflicts.push({
              type: "duplicate-standalone",
              category,
              name: ent.name,
              existingPath: fullPath,
              pluginId: match.pluginId,
              pluginComponent: match.name,
              reason: `standalone ${category} duplicates plugin "${match.pluginId}" (${match.name})`,
            });
          }
        }
      }
    } catch {}
  };

  scanDirForDuplicates(targetDirs.skillsDir, "skill", skillEntries);
  scanDirForDuplicates(targetDirs.rulesDir, "rule", ruleEntries);
  scanDirForDuplicates(targetDirs.agentsDir, "agent", agentEntries);

  // Detect any remaining standalone MCP entries in mcp_config.json that collide with installed/enabled plugin bundles
  if (targetDirs.mcpFile && fs.existsSync(targetDirs.mcpFile)) {
    try {
      const mcpDoc = JSON.parse(fs.readFileSync(targetDirs.mcpFile, "utf8"));
      const mcpContainer = mcpDoc?.mcpServers || mcpDoc?.servers || {};
      const mcpOwnerMap = new Map(); // serverName -> pluginId
      for (const p of allPlugins) {
        if (!p || p.isRootSkills || p.isApp) continue;
        if (enabledMap && enabledMap[p.id] !== true) continue;
        for (const mName of p.mcps || []) {
          mcpOwnerMap.set(mName, p.id);
        }
      }
      if (targetDirs.bundleDir && fs.existsSync(targetDirs.bundleDir)) {
        for (const ent of fs.readdirSync(targetDirs.bundleDir, { withFileTypes: true })) {
          const bMcp = path.join(targetDirs.bundleDir, ent.name, "mcp_config.json");
          if (!fs.existsSync(bMcp)) continue;
          try {
            const bDoc = JSON.parse(fs.readFileSync(bMcp, "utf8"));
            for (const mName of Object.keys(bDoc?.mcpServers || bDoc?.servers || {})) {
              if (!mcpOwnerMap.has(mName)) mcpOwnerMap.set(mName, ent.name);
            }
          } catch {}
        }
      }
      for (const srvName of Object.keys(mcpContainer)) {
        const pluginId = mcpOwnerMap.get(srvName);
        if (pluginId) {
          conflicts.push({
            type: "duplicate-standalone",
            category: "mcp",
            name: srvName,
            existingPath: targetDirs.mcpFile,
            pluginId,
            pluginComponent: srvName,
            reason: `standalone MCP "${srvName}" duplicates plugin "${pluginId}"`,
          });
        }
      }
    } catch {}
  }

  return conflicts;
}

/**
 * Builds a comprehensive categorized registry of Plugins, MCPs, Hooks, Skills, Agents, and Rules.
 */
export function buildCategoriesRegistry(plugins = [], hubRoot = "") {
  const categories = {
    plugins: [],
    mcps: [],
    hooks: [],
    skills: [],
    agents: [],
    rules: [],
    apps: [],
  };

  const seenSkills = new Set();
  const seenMcps = new Set();
  const seenHooks = new Set();
  const seenAgents = new Set();
  const seenRules = new Set();
  const seenApps = new Set();

  for (const p of plugins) {
    categories.plugins.push({
      id: p.id,
      name: p.name,
      version: p.version,
      path: p.path,
      description: p.description,
      componentType: p.isApp ? "app" : "plugin",
      isApp: Boolean(p.isApp),
      hasApp: Boolean(p.hasApp || p.isApp),
      appsCount: p.isApp ? 1 : (p.apps || []).length,
      skillsCount: (p.skills || []).length,
      filesCount: (p.files || []).length,
      hasMcp: p.hasMcp,
      hasHooks: p.hasHooks,
    });

    if (p.isApp) {
      const appKey = p.id || p.name;
      if (!seenApps.has(appKey)) {
        seenApps.add(appKey);
        categories.apps.push({
          id: p.id,
          name: p.name,
          version: p.version,
          pluginId: p.id,
          pluginName: p.name,
          description: p.description,
          sourcePath: p.path,
          upstream: p.upstream || null,
        });
      }
    } else {
      for (const a of p.apps || []) {
        const appKey = `${p.id}/${a}`;
        if (!seenApps.has(appKey)) {
          seenApps.add(appKey);
          const appDir = fs.existsSync(path.join(p.path, "apps", a))
            ? path.join(p.path, "apps", a)
            : path.join(p.path, "app", a);
          categories.apps.push({
            id: appKey,
            name: a,
            pluginId: p.id,
            pluginName: p.name,
            sourcePath: appDir,
          });
        }
      }
    }

    for (const s of p.skills || []) {
      if (!seenSkills.has(s)) {
        seenSkills.add(s);
        const relSkill = p.skillPaths?.[s] || s;
        categories.skills.push({
          name: s,
          pluginId: p.id,
          pluginName: p.name,
          sourcePath: p.isRootSkills ? path.join(p.path, relSkill) : path.join(p.path, "skills", relSkill),
        });
      }
    }

    for (const m of p.mcps || []) {
      if (!seenMcps.has(m)) {
        seenMcps.add(m);
        categories.mcps.push({
          name: m,
          pluginId: p.id,
          pluginName: p.name,
          sourcePath: path.join(p.path, "mcp_config.json"),
        });
      }
    }

    if (p.hasHooks) {
      const hookId = `${p.id}-hooks`;
      if (!seenHooks.has(hookId)) {
        seenHooks.add(hookId);
        categories.hooks.push({
          name: `${p.name} Hooks`,
          pluginId: p.id,
          pluginName: p.name,
          sourcePath: path.join(p.path, "hooks.json"),
        });
      }
    }

    for (const a of p.agents || []) {
      if (!seenAgents.has(a)) {
        seenAgents.add(a);
        categories.agents.push({
          name: a,
          pluginId: p.id,
          pluginName: p.name,
          sourcePath: path.join(p.path, "agents", a),
        });
      }
    }

    for (const r of p.rules || []) {
      if (!seenRules.has(r)) {
        seenRules.add(r);
        categories.rules.push({
          name: r,
          pluginId: p.id,
          pluginName: p.name,
          sourcePath: path.join(p.path, "rules", r),
        });
      }
    }
  }

  if (hubRoot && fs.existsSync(hubRoot)) {
    const { ruleEntries, agentEntries } = collectPluginComponentIndex(plugins);
    const rootAgentsDir = path.join(hubRoot, "agents");
    if (fs.existsSync(rootAgentsDir)) {
      try {
        for (const a of fs.readdirSync(rootAgentsDir)) {
          if (!a.endsWith(".md") || seenAgents.has(a)) continue;
          const aPath = path.join(rootAgentsDir, a);
          if (matchesPluginComponent(a, extractMarkdownUpstream(aPath), agentEntries)) continue;
          seenAgents.add(a);
          categories.agents.push({
            name: a,
            pluginId: "root",
            pluginName: "Root Agents",
            sourcePath: aPath,
          });
        }
      } catch {}
    }

    const rootRulesDir = path.join(hubRoot, "rules");
    if (fs.existsSync(rootRulesDir)) {
      try {
        for (const r of fs.readdirSync(rootRulesDir)) {
          if (!r.endsWith(".md") || seenRules.has(r)) continue;
          const rPath = path.join(rootRulesDir, r);
          if (matchesPluginComponent(r, extractMarkdownUpstream(rPath), ruleEntries)) continue;
          seenRules.add(r);
          categories.rules.push({
            name: r,
            pluginId: "root",
            pluginName: "Root Rules",
            sourcePath: rPath,
          });
        }
      } catch {}
    }
  }

  return categories;
}

/**
 * Shallow file/folder listing for standalone App directories (avoids recursing hundreds of browser/binary files).
 */
function listShallowAppFiles(appDir) {
  if (!appDir || !fs.existsSync(appDir)) return [];
  const results = [];
  try {
    for (const e of fs.readdirSync(appDir, { withFileTypes: true })) {
      if (e.name === ".git" || e.name === "node_modules" || e.name === ".asm-owned.json") continue;
      const full = path.join(appDir, e.name);
      try {
        const st = fs.statSync(full);
        if (st.isDirectory()) {
          results.push({ name: `${e.name}/`, relPath: `${e.name}/`, size: 0, mtime: Math.round(st.mtimeMs), isDir: true });
        } else {
          results.push({ name: e.name, relPath: e.name, size: st.size, mtime: Math.round(st.mtimeMs) });
        }
      } catch {
        results.push({ name: e.name, relPath: e.name, size: 0, mtime: 0 });
      }
    }
  } catch {}
  return results;
}

/**
 * Discovers standalone skills inside a root skills/ directory, supporting both flat
 * (<skills>/<skill>/SKILL.md) and nested category subfolders (<skills>/<group>/<skill>/SKILL.md).
 * Returns flattened skill names plus a skillPaths map (name -> relative POSIX path from rootSkillsDir).
 */
function discoverStandaloneSkills(rootSkillsDir, pluginSkillSet = new Set(), skillEntries = []) {
  const skills = [];
  const skillPaths = {};
  if (!rootSkillsDir || !fs.existsSync(rootSkillsDir)) return { skills, skillPaths };

  const rawCandidates = [];
  const visitedReal = new Set();

  const walk = (dir, parentParts, depth) => {
    if (depth > 6) return 0;
    try {
      const rp = fs.realpathSync(dir);
      if (visitedReal.has(rp)) return 0;
      visitedReal.add(rp);
    } catch {
      return 0;
    }

    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return 0;
    }

    let foundCount = 0;
    for (const se of entries) {
      if (se.name.startsWith(".") || se.name === "node_modules") continue;
      const fullPath = path.join(dir, se.name);
      let isDir = false;
      try {
        isDir = se.isDirectory() || (se.isSymbolicLink() && fs.statSync(fullPath).isDirectory());
      } catch {}
      if (!isDir) continue;

      const relParts = [...parentParts, se.name];
      const relPath = relParts.join("/");
      const hasSkillMd = fs.existsSync(path.join(fullPath, "SKILL.md"));

      if (hasSkillMd) {
        rawCandidates.push({ baseName: se.name, relPath, fullPath, parentParts });
        foundCount++;
      } else {
        const nestedFound = walk(fullPath, relParts, depth + 1);
        if (nestedFound > 0) {
          foundCount += nestedFound;
        } else if (depth === 0) {
          // Preserve backward compatibility for top-level standalone skill folders without SKILL.md
          rawCandidates.push({ baseName: se.name, relPath, fullPath, parentParts });
          foundCount++;
        }
      }
    }
    return foundCount;
  };

  walk(rootSkillsDir, [], 0);

  const baseNameCounts = new Map();
  for (const c of rawCandidates) {
    baseNameCounts.set(c.baseName, (baseNameCounts.get(c.baseName) || 0) + 1);
  }

  const usedNames = new Set();
  for (const c of rawCandidates) {
    if (pluginSkillSet.has(c.baseName)) continue;
    const up = extractMarkdownUpstream(path.join(c.fullPath, "SKILL.md"));
    if (matchesPluginComponent(c.baseName, up, skillEntries)) continue;

    let finalName = c.baseName;
    if ((baseNameCounts.get(c.baseName) || 0) > 1 && c.parentParts.length > 0) {
      finalName = `${c.parentParts.join("-")}-${c.baseName}`;
    }
    if (usedNames.has(finalName) || pluginSkillSet.has(finalName)) {
      let idx = 1;
      while (usedNames.has(`${finalName}-${idx}`) || pluginSkillSet.has(`${finalName}-${idx}`)) {
        idx++;
      }
      finalName = `${finalName}-${idx}`;
    }

    usedNames.add(finalName);
    skills.push(finalName);
    skillPaths[finalName] = c.relPath;
  }

  return { skills, skillPaths };
}

/**
 * Scans plugins directory for all standard plugin packages and root standalone components.
 */
export function scanPlugins(hubRoot = resolveHubRoot()) {
  if (!hubRoot || typeof hubRoot !== "string") return [];
  const cleanHub = expandHomePath(hubRoot.trim());
  if (!cleanHub || !fs.existsSync(cleanHub)) return [];

  const rootManifestPath = path.join(cleanHub, "plugin.json");
  const rootAppManifestPath = path.join(cleanHub, "app.json");
  const rootSkillMdPath = path.join(cleanHub, "SKILL.md");
  const hasDirectPluginsFolder = fs.existsSync(path.join(cleanHub, "plugins"));
  const hasDirectAppFolder = fs.existsSync(path.join(cleanHub, "app"));

  // 0. Single standalone App package directly at hubRoot
  if (!hasDirectPluginsFolder && !hasDirectAppFolder && fs.existsSync(rootAppManifestPath)) {
    const entryName = path.basename(cleanHub);
    let manifest = { name: entryName, version: "1.0.0", description: "" };
    try {
      manifest = JSON.parse(stripBom(fs.readFileSync(rootAppManifestPath, "utf8")));
    } catch {
      manifest.description = "Invalid app.json";
    }
    const files = listShallowAppFiles(cleanHub);
    return [
      {
        id: manifest.id || entryName,
        name: manifest.name || entryName,
        version: manifest.version || "1.0.0",
        description: manifest.description || `Standalone app component (${entryName})`,
        path: cleanHub,
        upstream: manifest.upstream || (typeof manifest.repository === "string" ? manifest.repository : manifest.repository?.url) || manifest.homepage || manifest.url || manifest.source || null,
        componentType: "app",
        isApp: true,
        hasApp: true,
        apps: [entryName],
        appName: entryName,
        appEnv: manifest.env || null,
        appExecutable: manifest.executable || manifest.bin || null,
        hasMcp: false,
        hasHooks: false,
        mcps: [],
        hooks: [],
        skills: [],
        rules: [],
        agents: [],
        files,
      },
    ];
  }

  // 1. Single plugin or standalone skill package directly at hubRoot
  if (!hasDirectPluginsFolder && !hasDirectAppFolder && (fs.existsSync(rootManifestPath) || fs.existsSync(rootSkillMdPath))) {
    const entryName = path.basename(cleanHub);
    let manifest = { name: entryName, version: "1.0.0", description: "" };
    if (fs.existsSync(rootManifestPath)) {
      try {
        const raw = fs.readFileSync(rootManifestPath, "utf8");
        manifest = JSON.parse(stripBom(raw));
      } catch {
        manifest.description = "Invalid plugin.json";
      }
    }
    const hasMcp = fs.existsSync(path.join(cleanHub, "mcp_config.json"));
    const hasHooks = fs.existsSync(path.join(cleanHub, "hooks.json"));

    let mcps = [];
    if (hasMcp) {
      try {
        const raw = fs.readFileSync(path.join(cleanHub, "mcp_config.json"), "utf8");
        const mcpData = JSON.parse(stripBom(raw));
        if (mcpData.mcpServers) mcps = Object.keys(mcpData.mcpServers);
      } catch {}
      if (mcps.length === 0) mcps = [entryName];
    }

    let hooks = [];
    if (hasHooks) {
      try {
        const raw = fs.readFileSync(path.join(cleanHub, "hooks.json"), "utf8");
        const hookData = JSON.parse(stripBom(raw));
        if (Array.isArray(hookData)) hooks = hookData;
        else if (hookData.hooks) hooks = Object.keys(hookData.hooks);
      } catch {}
      if (hooks.length === 0) hooks = ["smart-tools"];
    }

    const skillsDir = path.join(cleanHub, "skills");
    const skills = [];
    if (fs.existsSync(skillsDir)) {
      try {
        for (const s of fs.readdirSync(skillsDir, { withFileTypes: true })) {
          let isDir = false;
          try {
            isDir = s.isDirectory() || (s.isSymbolicLink() && fs.statSync(path.join(skillsDir, s.name)).isDirectory());
          } catch {}
          if (isDir) skills.push(s.name);
        }
      } catch {}
    } else if (fs.existsSync(rootSkillMdPath)) {
      skills.push(entryName);
    }

    const rulesDir = path.join(cleanHub, "rules");
    const rules = [];
    if (fs.existsSync(rulesDir)) {
      try {
        for (const r of fs.readdirSync(rulesDir, { withFileTypes: true })) {
          if (r.isFile() && r.name.endsWith(".md")) rules.push(r.name);
        }
      } catch {}
    }

    const agentsDir = path.join(cleanHub, "agents");
    const agents = [];
    if (fs.existsSync(agentsDir)) {
      try {
        for (const a of fs.readdirSync(agentsDir, { withFileTypes: true })) {
          if (a.isFile() && a.name.endsWith(".md")) agents.push(a.name);
        }
      } catch {}
    }

    const files = listFilesRecursiveRel(cleanHub, cleanHub);
    return [
      {
        id: entryName,
        name: manifest.name || entryName,
        version: manifest.version || "1.0.0",
        description: manifest.description || "",
        path: cleanHub,
        upstream: manifest.upstream || (typeof manifest.repository === "string" ? manifest.repository : manifest.repository?.url) || manifest.homepage || manifest.url || manifest.source || null,
        hasMcp,
        hasHooks,
        mcps,
        hooks,
        skills,
        rules,
        agents,
        files,
      },
    ];
  }

  // 2. Direct standalone skills directory (e.g. user typed a path to a skills folder)
  if (!hasDirectPluginsFolder && path.basename(cleanHub).toLowerCase() === "skills") {
    const { skills: rootSkills, skillPaths: rootSkillPaths } = discoverStandaloneSkills(cleanHub);
    if (rootSkills.length > 0) {
      const rootSkillFiles = listFilesRecursiveRel(cleanHub, cleanHub);
      return [
        {
          id: "workspace-skills",
          name: "Workspace Skills",
          version: "1.0.0",
          description: `Standalone skills collection (${rootSkills.length} skills)`,
          path: cleanHub,
          isRootSkills: true,
          hasMcp: false,
          hasHooks: false,
          mcps: [],
          hooks: [],
          skills: rootSkills,
          skillPaths: rootSkillPaths,
          rules: [],
          agents: [],
          files: rootSkillFiles,
        },
      ];
    }
  }

  // 3. Multi-plugin directory with plugins/ subfolder or direct plugin subdirectories
  let pluginsDir = path.join(cleanHub, "plugins");
  let isDirectHub = false;
  if (!fs.existsSync(pluginsDir)) {
    if (fs.existsSync(cleanHub)) {
      try {
        const sub = fs.readdirSync(cleanHub);
        const hasManifest = sub.some((name) => {
          const itemPath = path.join(cleanHub, name);
          try {
            if (!fs.statSync(itemPath).isDirectory()) return false;
            return (
              fs.existsSync(path.join(itemPath, "plugin.json")) ||
              fs.existsSync(path.join(itemPath, "SKILL.md")) ||
              fs.existsSync(path.join(itemPath, "skills")) ||
              fs.existsSync(path.join(itemPath, "rules")) ||
              fs.existsSync(path.join(itemPath, "agents")) ||
              fs.existsSync(path.join(itemPath, "mcp_config.json"))
            );
          } catch {
            return false;
          }
        });
        if (hasManifest) {
          pluginsDir = cleanHub;
          isDirectHub = true;
        } else if (!fs.existsSync(path.join(cleanHub, "skills")) && !fs.existsSync(path.join(cleanHub, "app"))) {
          return [];
        }
      } catch {
        return [];
      }
    } else {
      return [];
    }
  }

  let entries = [];
  try {
    if (fs.existsSync(pluginsDir)) {
      entries = fs.readdirSync(pluginsDir);
    }
  } catch {
    entries = [];
  }
  const plugins = [];

  for (const entryName of entries) {
    const pluginDir = path.join(pluginsDir, entryName);
    try {
      if (!fs.statSync(pluginDir).isDirectory()) continue;
    } catch {
      continue;
    }
    const manifestPath = path.join(pluginDir, "plugin.json");

    let manifest = { name: entryName, version: "1.0.0", description: "" };
    if (fs.existsSync(manifestPath)) {
      try {
        const raw = fs.readFileSync(manifestPath, "utf8");
        manifest = JSON.parse(stripBom(raw));
      } catch {
        manifest.description = "Invalid plugin.json";
      }
    } else {
      const hasSkills = fs.existsSync(path.join(pluginDir, "skills"));
      const hasRules = fs.existsSync(path.join(pluginDir, "rules"));
      const hasMcp = fs.existsSync(path.join(pluginDir, "mcp_config.json"));
      if (!hasSkills && !hasRules && !hasMcp) continue;
    }

    const hasMcp = fs.existsSync(path.join(pluginDir, "mcp_config.json"));
    const hasHooks = fs.existsSync(path.join(pluginDir, "hooks.json"));

    let mcps = [];
    if (hasMcp) {
      try {
        const raw = fs.readFileSync(path.join(pluginDir, "mcp_config.json"), "utf8");
        const mcpData = JSON.parse(stripBom(raw));
        if (mcpData.mcpServers) mcps = Object.keys(mcpData.mcpServers);
      } catch {}
      if (mcps.length === 0) mcps = [entryName];
    }

    let hooks = [];
    if (hasHooks) {
      try {
        const raw = fs.readFileSync(path.join(pluginDir, "hooks.json"), "utf8");
        const hookData = JSON.parse(stripBom(raw));
        if (Array.isArray(hookData)) hooks = hookData;
        else if (hookData.hooks) hooks = Object.keys(hookData.hooks);
      } catch {}
      if (hooks.length === 0) hooks = ["smart-tools"];
    }

    const skillsDir = path.join(pluginDir, "skills");
    const skills = [];
    if (fs.existsSync(skillsDir)) {
      try {
        for (const s of fs.readdirSync(skillsDir, { withFileTypes: true })) {
          let isDir = false;
          try {
            isDir = s.isDirectory() || (s.isSymbolicLink() && fs.statSync(path.join(skillsDir, s.name)).isDirectory());
          } catch {}
          if (isDir) skills.push(s.name);
        }
      } catch {}
    }

    const rulesDir = path.join(pluginDir, "rules");
    const rules = [];
    if (fs.existsSync(rulesDir)) {
      try {
        for (const r of fs.readdirSync(rulesDir, { withFileTypes: true })) {
          if (r.isFile() && r.name.endsWith(".md")) rules.push(r.name);
        }
      } catch {}
    }

    const agentsDir = path.join(pluginDir, "agents");
    const agents = [];
    if (fs.existsSync(agentsDir)) {
      try {
        for (const a of fs.readdirSync(agentsDir, { withFileTypes: true })) {
          if (a.isFile() && a.name.endsWith(".md")) agents.push(a.name);
        }
      } catch {}
    }

    const pluginApps = [];
    for (const subAppFolder of ["apps", "app"]) {
      const pAppsDir = path.join(pluginDir, subAppFolder);
      if (fs.existsSync(pAppsDir)) {
        try {
          for (const aEnt of fs.readdirSync(pAppsDir, { withFileTypes: true })) {
            if (aEnt.isDirectory() || aEnt.isSymbolicLink()) {
              pluginApps.push(aEnt.name);
            }
          }
        } catch {}
      }
    }

    const files = listFilesRecursiveRel(pluginDir, pluginDir);

    plugins.push({
      id: entryName,
      name: manifest.name || entryName,
      version: manifest.version || "1.0.0",
      description: manifest.description || "",
      path: pluginDir,
      upstream: manifest.upstream || (typeof manifest.repository === "string" ? manifest.repository : manifest.repository?.url) || manifest.homepage || manifest.url || manifest.source || null,
      hasMcp,
      hasHooks,
      hasApp: pluginApps.length > 0,
      mcps,
      hooks,
      skills,
      rules,
      agents,
      apps: pluginApps,
      files,
    });
  }

  // Also discover standalone root skills/ if present (e.g. <hubRoot>/skills),
  // supporting both flat (<skills>/<skill>/SKILL.md) and nested category subfolders (<skills>/<group>/<skill>/SKILL.md),
  // excluding duplicates that already belong to a discovered plugin in <hubRoot>/plugins/*.
  if (pluginsDir !== cleanHub || !isDirectHub) {
    const rootSkillsDir = path.join(cleanHub, "skills");
    if (fs.existsSync(rootSkillsDir)) {
      try {
        const pluginSkillSet = new Set(plugins.flatMap((p) => p.skills || []));
        const { skillEntries } = collectPluginComponentIndex(plugins);
        const { skills: rootSkills, skillPaths: rootSkillPaths } = discoverStandaloneSkills(
          rootSkillsDir,
          pluginSkillSet,
          skillEntries
        );
        if (rootSkills.length > 0) {
          const rootSkillFiles = listFilesRecursiveRel(rootSkillsDir, rootSkillsDir);
          plugins.push({
            id: "workspace-skills",
            name: "Workspace Skills (Root Hub)",
            version: "1.0.0",
            description: `Standalone skills collection (${rootSkills.length} skills) located in root skills/ folder`,
            path: rootSkillsDir,
            isRootSkills: true,
            hasMcp: false,
            hasHooks: false,
            mcps: [],
            hooks: [],
            skills: rootSkills,
            skillPaths: rootSkillPaths,
            rules: [],
            agents: [],
            files: rootSkillFiles,
          });
        }
      } catch {}
    }

    // Discover standalone App components in <hubRoot>/app/<app-name>/
    const rootAppDir = path.join(cleanHub, "app");
    if (fs.existsSync(rootAppDir)) {
      try {
        const existingIds = new Set(plugins.map((p) => p.id));
        for (const ae of fs.readdirSync(rootAppDir, { withFileTypes: true })) {
          if (ae.name.startsWith(".") || ae.name === "node_modules") continue;
          const appPath = path.join(rootAppDir, ae.name);
          let isDir = false;
          try {
            isDir = ae.isDirectory() || (ae.isSymbolicLink() && fs.statSync(appPath).isDirectory());
          } catch {}
          if (!isDir) continue;

          const appManifestPath = path.join(appPath, "app.json");
          const fallbackPluginJson = path.join(appPath, "plugin.json");
          let manifest = { name: ae.name, version: "1.0.0", description: `Standalone app component (${ae.name})` };
          if (fs.existsSync(appManifestPath)) {
            try {
              manifest = JSON.parse(stripBom(fs.readFileSync(appManifestPath, "utf8")));
            } catch {
              manifest.description = "Invalid app.json";
            }
          } else if (fs.existsSync(fallbackPluginJson)) {
            try {
              manifest = JSON.parse(stripBom(fs.readFileSync(fallbackPluginJson, "utf8")));
            } catch {}
          }

          let appId = manifest.id || ae.name;
          if (existingIds.has(appId)) {
            appId = `app-${appId}`;
          }
          existingIds.add(appId);

          const appUpstream =
            manifest.upstream ||
            (typeof manifest.repository === "string" ? manifest.repository : manifest.repository?.url) ||
            manifest.homepage ||
            manifest.url ||
            manifest.source ||
            extractComponentUpstream(appPath, "app", manifest) ||
            null;

          const appFiles = listShallowAppFiles(appPath);
          plugins.push({
            id: appId,
            name: manifest.name || ae.name,
            version: manifest.version || "1.0.0",
            description: manifest.description || `Standalone app component (${ae.name})`,
            path: appPath,
            upstream: appUpstream,
            componentType: "app",
            isApp: true,
            hasApp: true,
            apps: [ae.name],
            appName: ae.name,
            appEnv: manifest.env || null,
            appExecutable: manifest.executable || manifest.bin || null,
            hasMcp: false,
            hasHooks: false,
            mcps: [],
            hooks: [],
            skills: [],
            rules: [],
            agents: [],
            files: appFiles,
          });
        }
      } catch {}
    }
  }

  return attachLinkedComponentsToPlugins(plugins, loadLinkedComponents(cleanHub));
}


/**
 * Safely creates a directory junction (Windows) or symlink (macOS/Linux).
 * Refuses to delete any real, user-owned directory or file at `linkPath`.
 */
export function createJunction(sourcePath, linkPath) {
  try {
    if (!sourcePath || !fs.existsSync(sourcePath)) {
      return { success: false, error: `Source path does not exist: ${sourcePath}` };
    }

    if (path.resolve(sourcePath) === path.resolve(linkPath)) {
      return { success: true, message: "Source and link path are identical" };
    }

    try {
      const stats = fs.lstatSync(linkPath);
      if (stats.isSymbolicLink()) {
        try {
          const currentTarget = fs.readlinkSync(linkPath);
          if (path.resolve(currentTarget) === path.resolve(sourcePath)) {
            return { success: true, message: "Link already exists and is correct" };
          }
        } catch {}
        removeJunction(linkPath);
      } else {
        // Real directory or file exists at linkPath — NEVER delete user-owned data!
        return {
          success: false,
          error: `Conflict: user-owned directory or file already exists at ${linkPath}`,
        };
      }
    } catch {
      // linkPath doesn't exist yet, proceed
    }

    ensureDir(path.dirname(linkPath));
    fs.symlinkSync(sourcePath, linkPath, process.platform === "win32" ? "junction" : "dir");
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

/**
 * Safely removes a directory junction or symlink without touching target files
 * and without deleting real directories.
 */
export function removeJunction(linkPath) {
  try {
    let stats;
    try {
      stats = fs.lstatSync(linkPath);
    } catch {
      return { success: true }; // does not exist
    }

    if (stats.isSymbolicLink()) {
      if (process.platform === "win32") {
        try {
          fs.rmdirSync(linkPath);
          return { success: true };
        } catch {
          try {
            fs.unlinkSync(linkPath);
            return { success: true };
          } catch {}
        }
      } else {
        fs.unlinkSync(linkPath);
        return { success: true };
      }
    } else {
      return {
        success: false,
        error: `Refusing to remove non-symlink path: ${linkPath}`,
      };
    }
  } catch (err) {
    return { success: false, error: err.message };
  }
  return { success: true };
}

/**
 * Helper to filter previously owned files belonging to a specific target directory and optional file suffix.
 */
function filterOwnedFilesForSpec(allFiles = [], spec) {
  if (!spec) return [];
  const dir = path.resolve(typeof spec === "string" ? spec : spec.dir);
  const suffix = typeof spec === "object" && spec.suffix ? spec.suffix.toLowerCase() : null;
  return (allFiles || []).filter((f) => {
    const res = path.resolve(f);
    if (path.dirname(res) !== dir) return false;
    if (!suffix) return true;
    const lower = res.toLowerCase();
    if (suffix === ".md") {
      return (
        lower.endsWith(".md") &&
        !lower.endsWith(".prompt.md") &&
        !lower.endsWith(".instructions.md") &&
        !lower.endsWith(".agent.md")
      );
    }
    return lower.endsWith(suffix);
  });
}

/**
 * Syncs components for an IDE based on its Agent Profile (`bundle` vs `convert` mode)
 * and persists the ownership manifest so only tool-owned items are ever pruned.
 */
/**
 * Proactively sanitizes and guards an agent configuration directory against corrupted
 * or schema-violating stub files (e.g. 0-byte JSONs, empty {} projects without id, empty ghost folders).
 * Ensures background Language Servers and file watchers never enter crash loops for any connected agent.
 */
export function sanitizeAgentConfigDirectory(configDir, agentType = "general") {
  if (!configDir || !fs.existsSync(configDir)) return;
  try {
    // 1. Sanitize projects / workspace manifests (e.g. ~/.gemini/config/projects/)
    const projDir = path.join(configDir, "projects");
    if (fs.existsSync(projDir)) {
      for (const ent of fs.readdirSync(projDir)) {
        if (!ent.endsWith(".json")) continue;
        const p = path.join(projDir, ent);
        try {
          const st = fs.statSync(p);
          if (st.size === 0) {
            fs.unlinkSync(p);
            continue;
          }
          const content = fs.readFileSync(p, "utf8").trim();
          if (content === "{}" || content === "") {
            fs.unlinkSync(p);
            continue;
          }
          try {
            const parsed = JSON.parse(content);
            if (parsed && typeof parsed === "object" && !parsed.id) {
              fs.unlinkSync(p);
            }
          } catch {
            try { fs.unlinkSync(p); } catch {}
          }
        } catch {}
      }
    }

    // 2. Sanitize empty ghost directories left behind in plugins / skills / apps
    for (const sub of ["plugins", "skills", "apps"]) {
      const subDir = path.join(configDir, sub);
      if (fs.existsSync(subDir)) {
        for (const ent of fs.readdirSync(subDir)) {
          const itemPath = path.join(subDir, ent);
          try {
            const st = fs.lstatSync(itemPath);
            if (st.isDirectory()) {
              const children = fs.readdirSync(itemPath);
              if (children.length === 0) {
                fs.rmSync(itemPath, { recursive: true, force: true });
              }
            }
          } catch {}
        }
      }
    }
  } catch {}
}

export function syncIdePlugins(ide, allPlugins = []) {
  if (!ide) return { success: false, message: "No IDE provided" };
  const normalized = normalizeIdeEntry(ide);
  const agentType = normalized.agentType;
  const profile = AGENT_PROFILES[agentType] || AGENT_PROFILES.custom;
  const home = getHomeDir();
  const appData = getAppDataDir(home);
  const paths = resolveEffectiveAgentPaths(normalized, home, appData);
  const primaryDir = expandHomePath(paths.primary || paths.bundle || paths.skills || normalized.configPath);

  if (!primaryDir) {
    return { success: false, message: "No config path specified" };
  }

  // Universal Safety Fallback: sanitize config directories before syncing
  sanitizeAgentConfigDirectory(primaryDir, agentType);
  sanitizeAgentConfigDirectory(path.dirname(primaryDir), agentType);

  const ownerKey = `ide-${normalized.id || agentType}`;
  const prevState = loadOwnershipState(ownerKey);

  // Mode 1: Bundle Agent (Antigravity)
  if (profile.mode === "bundle") {
    const bundleDir = paths.bundle || primaryDir;
    ensureDir(bundleDir);

    const activePluginMap = new Map();
    for (const plugin of allPlugins) {
      const isEnabled = Boolean(normalized.plugins && normalized.plugins[plugin.id] === true);
      if (isEnabled && plugin.path && fs.existsSync(plugin.path) && !plugin.isRootSkills && !plugin.isApp) {
        activePluginMap.set(plugin.id, plugin.path);
      }
    }

    const prevLinksSet = new Set((prevState.links || []).map((p) => path.resolve(p)));
    const bundleLinks = [];
    const results = [];

    // Use syncPluginBundles which uses real-directory materialization on Windows
    // to bypass Go os.ReadDir IsDir() == false bug on junctions!
    const bundleRes = syncPluginBundles(
      bundleDir,
      activePluginMap,
      prevState.links || [],
      createJunction,
      removeJunction,
      allPlugins,
      ownerKey
    );
    bundleLinks.push(...bundleRes.bundleLinks);
    results.push(...bundleRes.results);

    // 3. Antigravity ~/.gemini/config harmonization:
    //    - Link ALL enabled skills into ~/.gemini/config/skills/<skill-name> so `/` slash commands work for all plugins & root skills
    //    - Sync enabled rules into ~/.gemini/config/rules/ and subagents into ~/.gemini/config/agents/ for `@` mentions
    //    - Clean any stray hub junctions directly under ~/.gemini/config/
    //    - Harmonize skills.json without wiping user's non-hub entries
    const isGeminiIde = agentType === "antigravity" || primaryDir.toLowerCase().includes(".gemini");
    let skillLinks = [];
    let appLinks = [];
    let nextFiles = [];
    const nextJsonKeys = {};
    const nextBlocks = [];
    const components = collectEnabledComponents(allPlugins, normalized.plugins);
    const appsTargetDir = paths.apps || path.join(path.dirname(bundleDir), "apps");

    if (isGeminiIde) {
      const geminiConfigDir = path.dirname(bundleDir);
      const geminiSkillsDir = paths.skills || path.join(geminiConfigDir, "skills");
      const geminiRulesSpec = paths.rules || paths.rulesDir || { dir: path.join(geminiConfigDir, "rules"), suffix: ".md" };
      const geminiAgentsSpec = paths.agents || paths.agentsDir || { dir: path.join(geminiConfigDir, "agents"), suffix: ".md" };
      const geminiSkillsJson = paths.skillsJson || path.join(geminiConfigDir, "skills.json");

      // Clean any stray plugin junctions that were mistakenly created directly in geminiConfigDir
      try {
        if (fs.existsSync(geminiConfigDir)) {
          for (const entryName of fs.readdirSync(geminiConfigDir)) {
            if (entryName === "plugins" || entryName === "skills" || entryName === "rules" || entryName === "agents" || entryName === "apps") {
              continue;
            }
            const entryPath = path.join(geminiConfigDir, entryName);
            try {
              const st = fs.lstatSync(entryPath);
              if (st.isSymbolicLink()) {
                const tgt = fs.readlinkSync(entryPath);
                if (prevLinksSet.has(path.resolve(entryPath)) || isTargetInsideHub(tgt, allPlugins)) {
                  removeJunction(entryPath);
                }
              }
            } catch {}
          }
        }
      } catch {}

      // Clean any prevState.links from old/changed configPath directories (e.g. unexpanded `~` directories)
      const prevSkillLinks = (prevState.links || []).filter(
        (l) => path.dirname(path.resolve(l)) === path.resolve(geminiSkillsDir)
      );
      const prevAppLinks = (prevState.links || []).filter(
        (l) => path.dirname(path.resolve(l)) === path.resolve(appsTargetDir)
      );
      for (const oldLink of prevState.links || []) {
        const oldParent = path.dirname(path.resolve(oldLink));
        if (
          oldParent !== path.resolve(bundleDir) &&
          oldParent !== path.resolve(geminiSkillsDir) &&
          oldParent !== path.resolve(appsTargetDir)
        ) {
          removeJunction(oldLink);
        }
      }

      // In bundle mode (e.g. Antigravity), skills that belong to an enabled plugin bundle
      // are already discovered from bundleDir/<plugin>/skills/<skill-name>.
      // Linking them AGAIN into geminiSkillsDir causes them to appear twice in Antigravity!
      // Therefore, only standalone root skills (not bundled inside an enabled plugin) should be flattened into geminiSkillsDir.
      const standaloneSkills = components.skills.filter((s) => {
        const parentPlugin = allPlugins.find((p) => p.id === s.pluginId);
        return !parentPlugin || Boolean(parentPlugin.isRootSkills);
      });

      // Sync standalone skills into ~/.gemini/config/skills/<skill-name>
      const skillSync = syncFlattenedSkills(
        standaloneSkills,
        geminiSkillsDir,
        prevSkillLinks,
        createJunction,
        removeJunction,
        allPlugins,
        ownerKey
      );
      skillLinks = skillSync.nextLinks;

      // Ensure outside-of-project.json is never created with empty object which breaks LS project reader
      try {
        const projDir = path.join(geminiConfigDir, "projects");
        const defaultProjFile = path.join(projDir, "outside-of-project.json");
        if (fs.existsSync(defaultProjFile)) {
          const content = fs.readFileSync(defaultProjFile, "utf8").trim();
          if (content === "{}" || content === "") {
            fs.unlinkSync(defaultProjFile);
          }
        }
      } catch {}

      // Sync rules & subagents into ~/.gemini/config/rules and ~/.gemini/config/agents
      const prevRuleFiles = filterOwnedFilesForSpec(prevState.files, geminiRulesSpec);
      const prevAgentFiles = filterOwnedFilesForSpec(prevState.files, geminiAgentsSpec);
      const rFiles = syncOwnedFiles(components.rules, geminiRulesSpec, prevRuleFiles);
      const aFiles = syncOwnedFiles(components.agents, geminiAgentsSpec, prevAgentFiles);
      nextFiles.push(...rFiles.nextFiles, ...aFiles.nextFiles);

      if (fs.existsSync(geminiSkillsJson)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(geminiSkillsJson, "utf8"));
          if (parsed && Array.isArray(parsed.entries)) {
            const filtered = parsed.entries.filter((entry) => {
              const entryPath = typeof entry === "string" ? entry : entry?.path;
              return !isTargetInsideHub(entryPath, allPlugins, resolveHubRoot());
            });
            fs.writeFileSync(geminiSkillsJson, JSON.stringify({ ...parsed, entries: filtered }, null, 2), "utf8");
          }
        } catch {}
      }
    }

    // In bundle mode (e.g. Antigravity), MCP servers and hooks belonging to an enabled plugin
    // bundle are already discovered natively from bundleDir/<plugin>/mcp_config.json (and hooks.json).
    // Writing them again to ~/.gemini/config/mcp_config.json causes Antigravity to launch duplicate
    // MCP server processes (and breaks relative script paths like cdp_launcher.mjs).
    const standaloneMcpServers = {};
    const mcpSources = components.mcpServerPlugins || {};
    for (const [srvName, srvDef] of Object.entries(components.mcpServers || {})) {
      const sourcePluginId = mcpSources[srvName];
      if (!sourcePluginId || !activePluginMap.has(sourcePluginId)) {
        standaloneMcpServers[srvName] = srvDef;
      }
    }
    const standaloneHooks = (components.hooks || []).filter(
      (h) => !h?.pluginId || !activePluginMap.has(h.pluginId)
    );

    if (paths.mcp) {
      const prevKeys = (prevState.jsonKeys && prevState.jsonKeys[paths.mcp.file]) || [];
      const jsonRes = syncJsonMcpServers(paths.mcp, standaloneMcpServers, prevKeys);
      if (jsonRes.ownedKeys.length > 0) nextJsonKeys[paths.mcp.file] = jsonRes.ownedKeys;
      if (isGeminiIde) {
        pruneDuplicateBundleMcpEntries(paths.mcp, bundleDir, allPlugins, activePluginMap);
      }
    }
    if (paths.hooks) {
      const prevHooks = (prevState.jsonKeys && prevState.jsonKeys[paths.hooks.file]) || [];
      const hookRes = syncJsonHooks(paths.hooks, standaloneHooks, prevHooks);
      if (hookRes.ownedKeys.length > 0) nextJsonKeys[paths.hooks.file] = hookRes.ownedKeys;
    }

    // Sync App components (e.g. ms-playwright) via directory junctions
    if (appsTargetDir) {
      const prevAppLinks = (prevState.links || []).filter(
        (l) => path.dirname(path.resolve(l)) === path.resolve(appsTargetDir)
      );
      const appSync = syncApps(
        components.apps,
        appsTargetDir,
        prevAppLinks,
        createJunction,
        removeJunction,
        allPlugins,
        ownerKey
      );
      appLinks = appSync.nextLinks;
    }

    const allOwnedLinks = [...bundleLinks, ...skillLinks, ...appLinks];
    if (isGeminiIde) {
      const geminiConfigDir = path.dirname(bundleDir);
      const dupes = detectDuplicateStandalones(
        allPlugins,
        normalized.plugins,
        {
          skillsDir: paths.skills || path.join(geminiConfigDir, "skills"),
          rulesDir: (paths.rules?.dir || paths.rulesDir?.dir || path.join(geminiConfigDir, "rules")),
          agentsDir: (paths.agents?.dir || paths.agentsDir?.dir || path.join(geminiConfigDir, "agents")),
          mcpFile: paths.mcp?.file || path.join(geminiConfigDir, "mcp_config.json"),
          bundleDir,
        },
        nextFiles,
        allOwnedLinks
      );
      components.conflicts.push(...dupes);
    }
    saveOwnershipState(ownerKey, { links: allOwnedLinks, files: nextFiles, jsonKeys: nextJsonKeys, blocks: nextBlocks });
    return {
      success: true,
      agentType,
      mode: "bundle",
      summary: {
        plugins: bundleLinks.length,
        skills: skillLinks.length,
        rules: components.rules.length,
        agents: components.agents.length,
        apps: appLinks.length,
        conflicts: components.conflicts.length,
      },
      conflicts: components.conflicts,
      results,
    };
  }

  // Mode 2: Native-Format Converted Agent (Claude Code, Codex, OpenCode, Copilot, Cursor, Windsurf, Gemini CLI, Cline, Roo, Kiro, Universal, Custom)
  const components = collectEnabledComponents(allPlugins, normalized.plugins);
  const skillsTargetDir = paths.skills || primaryDir;
  const appsTargetDir = paths.apps || path.join(path.dirname(skillsTargetDir), "apps");

  const prevSkillLinks = (prevState.links || []).filter(
    (l) => path.dirname(path.resolve(l)) === path.resolve(skillsTargetDir)
  );
  const prevAppLinks = (prevState.links || []).filter(
    (l) => path.dirname(path.resolve(l)) === path.resolve(appsTargetDir)
  );
  for (const oldLink of prevState.links || []) {
    const oldParent = path.dirname(path.resolve(oldLink));
    if (oldParent !== path.resolve(skillsTargetDir) && oldParent !== path.resolve(appsTargetDir)) {
      removeJunction(oldLink);
    }
  }

  // 1. Link flattened skills (<skillsTargetDir>/<skill-name>/SKILL.md)
  const skillSync = syncFlattenedSkills(
    components.skills,
    skillsTargetDir,
    prevSkillLinks,
    createJunction,
    removeJunction,
    allPlugins,
    ownerKey
  );

  // 1b. Link enabled App components (<appsTargetDir>/<app-name>)
  const appSync = syncApps(
    components.apps,
    appsTargetDir,
    prevAppLinks,
    createJunction,
    removeJunction,
    allPlugins,
    ownerKey
  );

  // 2. Sync `/` quick-action slash command files (commands/, global_workflows/, prompts/, etc.)
  let nextFiles = [];
  let commandsSyncedCount = 0;
  if (paths.commandsDir) {
    const prevCmdFiles = filterOwnedFilesForSpec(prevState.files, paths.commandsDir);
    const cmdRes = syncSkillSlashCommands(components.skills, paths.commandsDir, prevCmdFiles);
    nextFiles.push(...cmdRes.nextFiles);
    commandsSyncedCount = cmdRes.nextFiles.length;
  }

  // 3. Sync MCP Servers into native JSON or TOML config
  const nextJsonKeys = {};
  const nextBlocks = [];
  let mcpSyncedCount = 0;

  if (paths.mcp) {
    if (paths.mcp.format === "toml-block") {
      const hadBlock = (prevState.blocks || []).includes(paths.mcp.file);
      const tomlRes = syncTomlMcpServers(paths.mcp.file, components.mcpServers, hadBlock);
      if (tomlRes.hasBlock) {
        nextBlocks.push(paths.mcp.file);
        mcpSyncedCount = Object.keys(components.mcpServers).length;
      }
    } else {
      const prevKeys = (prevState.jsonKeys && prevState.jsonKeys[paths.mcp.file]) || [];
      const jsonRes = syncJsonMcpServers(paths.mcp, components.mcpServers, prevKeys);
      if (jsonRes.ownedKeys.length > 0) {
        nextJsonKeys[paths.mcp.file] = jsonRes.ownedKeys;
      }
      mcpSyncedCount = jsonRes.ownedKeys.length;
    }
  }

  // 4. Sync Rules (either Markdown block in CLAUDE.md/AGENTS.md/GEMINI.md or file copies in rulesDir)
  let rulesSyncedCount = 0;
  if (paths.rules) {
    const hadBlock = (prevState.blocks || []).includes(paths.rules.file);
    const mdRes = syncMarkdownRulesBlock(paths.rules, components.rules, hadBlock);
    if (mdRes.hasBlock) {
      nextBlocks.push(paths.rules.file);
      rulesSyncedCount = components.rules.length;
    }
  }

  if (paths.rulesDir) {
    const prevRuleFiles = filterOwnedFilesForSpec(prevState.files, paths.rulesDir);
    const rFiles = syncOwnedFiles(components.rules, paths.rulesDir, prevRuleFiles);
    nextFiles.push(...rFiles.nextFiles);
    rulesSyncedCount = rFiles.nextFiles.length;
  }

  // 5. Sync Subagents (`@` mentions in ~/.claude/agents, ~/.config/opencode/agents, Cursor agents, or VS Code prompts)
  let agentsSyncedCount = 0;
  const agentTargetSpec = paths.agents || paths.agentsDir;
  if (agentTargetSpec) {
    const prevAgentFiles = filterOwnedFilesForSpec(prevState.files, agentTargetSpec);
    const aFiles = syncOwnedFiles(components.agents, agentTargetSpec, prevAgentFiles);
    nextFiles.push(...aFiles.nextFiles);
    agentsSyncedCount = aFiles.nextFiles.length;
  }

  // 6. Sync Hooks (e.g. ~/.claude/hooks.json)
  if (paths.hooks) {
    const prevHooks = (prevState.jsonKeys && prevState.jsonKeys[paths.hooks.file]) || [];
    const hookRes = syncJsonHooks(paths.hooks, components.hooks, prevHooks);
    if (hookRes.ownedKeys.length > 0) {
      nextJsonKeys[paths.hooks.file] = hookRes.ownedKeys;
    }
  }

  const allMode2Links = [...skillSync.nextLinks, ...appSync.nextLinks];
  const dupes = detectDuplicateStandalones(
    allPlugins,
    normalized.plugins,
    {
      skillsDir: skillsTargetDir,
      rulesDir: typeof paths.rules === "object" ? paths.rules?.dir : undefined,
      agentsDir: typeof paths.agents === "object" ? paths.agents?.dir : undefined,
    },
    nextFiles,
    allMode2Links
  );
  components.conflicts.push(...dupes);

  saveOwnershipState(ownerKey, {
    links: allMode2Links,
    files: nextFiles,
    jsonKeys: nextJsonKeys,
    blocks: nextBlocks,
  });

  return {
    success: true,
    agentType,
    mode: "convert",
    summary: {
      skills: skillSync.nextLinks.length,
      apps: appSync.nextLinks.length,
      commands: commandsSyncedCount,
      mcp: mcpSyncedCount,
      rules: rulesSyncedCount,
      agents: agentsSyncedCount,
      conflicts: components.conflicts.length,
    },
    conflicts: components.conflicts,
    results: skillSync.results,
  };
}

/**
 * Syncs project-level plugin overrides into a repository workspace and adds entries to `.git/info/exclude`.
 */
export function syncProjectOverrides(project, ide, allPlugins = []) {
  const repoPath = project?.repoPath ? expandHomePath(project.repoPath) : "";
  if (!project || !repoPath || !fs.existsSync(repoPath)) {
    return { success: false, message: "Project repository path does not exist" };
  }

  const agentType = inferAgentType(ide || project.ideId || "antigravity");
  const projPaths = resolveEffectiveProjectPaths(project, ide);

  // Merge IDE global plugin map with project-specific override map
  const mergedPluginMap = {
    ...(ide?.plugins || {}),
    ...(project.plugins || {}),
  };

  const ownerKey = `project-${project.id || path.basename(repoPath)}`;
  const prevState = loadOwnershipState(ownerKey);
  const components = collectEnabledComponents(allPlugins, mergedPluginMap);

  const skillSync = syncFlattenedSkills(
    components.skills,
    projPaths.skills,
    prevState.links || [],
    createJunction,
    removeJunction,
    allPlugins,
    ownerKey
  );

  const nextJsonKeys = {};
  const nextBlocks = [];
  if (projPaths.mcp) {
    if (projPaths.mcp.format === "toml-block") {
      const hadBlock = (prevState.blocks || []).includes(projPaths.mcp.file);
      const tomlRes = syncTomlMcpServers(projPaths.mcp.file, components.mcpServers, hadBlock);
      if (tomlRes.hasBlock) nextBlocks.push(projPaths.mcp.file);
    } else {
      const prevKeys = (prevState.jsonKeys && prevState.jsonKeys[projPaths.mcp.file]) || [];
      const jsonRes = syncJsonMcpServers(projPaths.mcp, components.mcpServers, prevKeys);
      if (jsonRes.ownedKeys.length > 0) nextJsonKeys[projPaths.mcp.file] = jsonRes.ownedKeys;
    }
  }

  if (projPaths.rules) {
    const hadBlock = (prevState.blocks || []).includes(projPaths.rules.file);
    const mdRes = syncMarkdownRulesBlock(projPaths.rules, components.rules, hadBlock);
    if (mdRes.hasBlock) nextBlocks.push(projPaths.rules.file);
  }

  if (projPaths.hooks) {
    const prevHooks = (prevState.jsonKeys && prevState.jsonKeys[projPaths.hooks.file]) || [];
    const hookRes = syncJsonHooks(projPaths.hooks, components.hooks, prevHooks);
    if (hookRes.ownedKeys.length > 0) nextJsonKeys[projPaths.hooks.file] = hookRes.ownedKeys;
  }

  let nextFiles = [];
  if (projPaths.commandsDir) {
    const prevCmdFiles = filterOwnedFilesForSpec(prevState.files, projPaths.commandsDir);
    const cmdRes = syncSkillSlashCommands(components.skills, projPaths.commandsDir, prevCmdFiles);
    nextFiles.push(...cmdRes.nextFiles);
  }
  if (projPaths.agents) {
    const prevAgentFiles = filterOwnedFilesForSpec(prevState.files, projPaths.agents);
    const aFiles = syncOwnedFiles(components.agents, projPaths.agents, prevAgentFiles);
    nextFiles.push(...aFiles.nextFiles);
  }

  if (projPaths.excludeRel) {
    ensureGitInfoExclude(repoPath, projPaths.excludeRel);
  }

  saveOwnershipState(ownerKey, {
    links: skillSync.nextLinks,
    files: nextFiles,
    jsonKeys: nextJsonKeys,
    blocks: nextBlocks,
  });

  return {
    success: true,
    project: project.name,
    agentType,
    skillsLinked: skillSync.nextLinks.length,
    results: skillSync.results,
  };
}

/**
 * Safely terminates running processes matching the agent's executable path or process names.
 * Ensures component removal takes effect immediately without requiring a computer reboot.
 */
export function killAgentProcesses(ide) {
  if (!ide) return { success: true };
  if (process.env.NODE_ENV === "test" || process.env.ASM_TEST === "1") {
    return { success: true, skipped: "test-environment" };
  }
  const normalized = normalizeIdeEntry(ide);
  const type = normalized.agentType || inferAgentType(normalized);

  // Protected Primary GUI Editors: All modern AI IDEs hot-reload configuration on disk.
  // Forcefully killing them terminates developer sessions and unsaved work.
  const PROTECTED_GUI_AGENTS = new Set([
    "antigravity",
    "cursor",
    "windsurf",
    "vscode",
    "vscode-copilot",
    "vscodium",
    "opencode",
    "kiro",
    "gemini-cli",
    "cline",
    "roo-code",
  ]);

  if (PROTECTED_GUI_AGENTS.has(type) && !normalized.forceKill) {
    return { success: true, skipped: "gui-editor-hot-reload-protected" };
  }

  // Never kill known editor executables even if custom agent names are passed
  const PROTECTED_EXECUTABLES = new Set([
    "antigravity.exe",
    "antigravity ide.exe",
    "agy.exe",
    "cursor.exe",
    "windsurf.exe",
    "code.exe",
    "codium.exe",
    "vscodium.exe",
    "opencode.exe",
    "electron.exe",
    "devenv.exe",
    "idea64.exe",
  ]);

  const targets = new Set();
  if (normalized.exePath) {
    const exeName = path.basename(normalized.exePath).toLowerCase();
    if (!PROTECTED_EXECUTABLES.has(exeName)) {
      targets.add(exeName);
    }
  }

  let killedAny = false;
  for (const procName of targets) {
    if (!procName) continue;
    try {
      if (process.platform === "win32") {
        // Use graceful termination rather than forceful /F /T
        execSync(`taskkill /IM "${procName}"`, { stdio: "ignore" });
        killedAny = true;
      } else {
        execSync(`pkill -f "${procName}"`, { stdio: "ignore" });
        killedAny = true;
      }
    } catch {}
  }

  return { success: true, killed: killedAny };
}

/**
 * Severs all owned junctions, MCP keys, rule blocks, and copied files for a given IDE when removed.
 */
export function unlinkAllForIde(ide, killProcesses = false) {
  if (!ide) return { success: true };
  const normalized = normalizeIdeEntry(ide);
  const ownerKey = `ide-${normalized.id || normalized.agentType}`;
  // Passing empty allPlugins cleanly unlinks and prunes all owned links, files, MCP keys, hooks, blocks!
  syncIdePlugins(normalized, []);
  deleteOwnershipState(ownerKey);
  if (killProcesses) {
    killAgentProcesses(normalized);
  }
  return { success: true };
}

/**
 * Severs all owned junctions, MCP keys, rule blocks, and copied files for a given Project when removed.
 */
export function unlinkAllForProject(project, ide = null) {
  if (!project) return { success: true };
  const ownerKey = `project-${project.id || path.basename(project.repoPath || "")}`;
  syncProjectOverrides({ ...project, plugins: {} }, ide, []);
  deleteOwnershipState(ownerKey);
  return { success: true };
}

/**
 * Finds all indices in hubConfig.ides matching a target IDE by:
 * 1. Exact ID match (case-insensitive)
 * 2. Base ID match (stripping trailing timestamp suffixes)
 * 3. Normalized configPath match (resolving ~ and symlinks)
 * 4. Standard agentType match (for non-custom single-instance agents)
 *
 * @param {Array<object>} ides - Array of configured IDE objects.
 * @param {object} targetIde - The normalized target IDE object.
 * @returns {Array<number>} Matching indices in ides array.
 */
export function findMatchingIdeIndices(ides = [], targetIde = {}) {
  if (!Array.isArray(ides) || !targetIde) return [];

  const targetId = String(targetIde.id || "").trim().toLowerCase();
  const targetType = String(targetIde.agentType || "").trim().toLowerCase();
  const targetBaseId = targetId.replace(/-\d{10,}$/, "");
  const targetConfig = targetIde.configPath
    ? path.resolve(expandHomePath(targetIde.configPath)).toLowerCase()
    : "";

  const matches = [];

  for (let idx = 0; idx < ides.length; idx++) {
    const entry = ides[idx];
    if (!entry || typeof entry !== "object") continue;

    const entryId = String(entry.id || "").trim().toLowerCase();
    const entryBaseId = entryId.replace(/-\d{10,}$/, "");
    const entryType = String(entry.agentType || "").trim().toLowerCase();
    const entryConfig = entry.configPath
      ? path.resolve(expandHomePath(entry.configPath)).toLowerCase()
      : "";

    // Match 1: Exact ID match
    if (targetId && entryId && entryId === targetId) {
      matches.push(idx);
      continue;
    }

    // Match 2: Base ID match (e.g. "antigravity-1730188045123" vs "antigravity")
    if (targetBaseId && entryBaseId && entryBaseId === targetBaseId) {
      matches.push(idx);
      continue;
    }

    // Match 3: Config path match (same physical directory on disk)
    if (targetConfig && entryConfig && entryConfig === targetConfig) {
      matches.push(idx);
      continue;
    }

    // Match 4: Standard agentType match (for built-in agents like cursor, windsurf, antigravity)
    if (
      targetType &&
      targetType !== "custom" &&
      (entryType === targetType || entryId === targetType || entryBaseId === targetType)
    ) {
      matches.push(idx);
      continue;
    }
  }

  return matches;
}

/**
 * Connects or reconnects an agent IDE, replacing any existing bridge for that agent
 * rather than creating duplicate bridges. Guarantees in-place deduplication,
 * ownership manifest aggregation, clean differential teardown, and safety invariant compliance.
 *
 * @param {object} hubConfig - The current hub configuration object.
 * @param {object} targetIde - The IDE entry to connect (with updated plugins map).
 * @param {object} [options] - Additional connection options:
 *   - customPlugins: Array of pre-scanned plugin objects.
 *   - allPlugins: Alias for customPlugins.
 *   - effHub: Effective hub root directory path.
 *   - configFile: Custom path to hub-config.json.
 *   - skipSave: Whether to skip saving hubConfig.
 * @returns {object} { success: boolean, hubConfig: object, result: object, sync: object, bridge: object, activeAgents: Array, ide: object }
 */
export function connectAgent(hubConfig, targetIde, options = {}) {
  if (!targetIde || typeof targetIde !== "object") {
    return {
      success: false,
      error: "Target IDE is required",
      hubConfig: hubConfig || null,
      result: null,
    };
  }

  // Ensure valid hubConfig object
  const config = hubConfig || loadHubConfig(options.configFile);
  if (!Array.isArray(config.ides)) {
    config.ides = [];
  }

  const effectiveHub = options.effHub || getEffectiveHubRoot(config);
  const plugins = options.customPlugins || options.allPlugins || scanPlugins(effectiveHub);

  // 1. Normalize target IDE definition
  const normTarget = normalizeIdeEntry(targetIde);
  const targetType = normTarget.agentType || inferAgentType(normTarget);
  normTarget.agentType = targetType;

  // 2. Identify matching entries in hubConfig.ides
  const matchingIndices = findMatchingIdeIndices(config.ides, normTarget);

  // Determine canonical ID (clean string without timestamp suffix)
  let canonicalId = String(normTarget.id || "").trim();
  if (matchingIndices.length > 0) {
    const cleanExisting = matchingIndices
      .map((idx) => config.ides[idx])
      .find((entry) => entry && entry.id && !/-\d{10,}$/.test(entry.id));

    if (cleanExisting) {
      canonicalId = cleanExisting.id;
    } else {
      canonicalId = (canonicalId || targetType || "custom").replace(/-\d{10,}$/, "");
    }
  } else {
    canonicalId = (canonicalId || targetType || "custom").replace(/-\d{10,}$/, "");
  }
  if (!canonicalId) canonicalId = targetType || "custom";
  normTarget.id = canonicalId;

  // 3. Track duplicate IDs for ownership aggregation and handoff cleanup
  const removedDuplicateIds = new Set();
  if (targetIde.id && targetIde.id !== canonicalId) {
    removedDuplicateIds.add(targetIde.id);
  }

  // 4. In-Place Deduplication of config.ides
  let updatedIde = null;

  if (matchingIndices.length > 0) {
    const primaryIdx = matchingIndices[0];
    const existingEntry = config.ides[primaryIdx] || {};

    if (existingEntry.id && existingEntry.id !== canonicalId) {
      removedDuplicateIds.add(existingEntry.id);
    }

    // Collect IDs of any duplicate matching entries
    for (let k = 1; k < matchingIndices.length; k++) {
      const dupEntry = config.ides[matchingIndices[k]];
      if (dupEntry && dupEntry.id && dupEntry.id !== canonicalId) {
        removedDuplicateIds.add(dupEntry.id);
      }
    }

    const prevPlugins = existingEntry.plugins ? { ...existingEntry.plugins } : {};
    const rawNewPlugins = targetIde.plugins !== undefined && targetIde.plugins !== null
      ? (typeof targetIde.plugins === "object" ? { ...targetIde.plugins } : {})
      : prevPlugins;
    const { plugins: newPlugins } = targetIde.plugins !== undefined && targetIde.plugins !== null
      ? applyLinkedComponentsAutoEnable(prevPlugins, rawNewPlugins, effectiveHub, plugins)
      : { plugins: rawNewPlugins };

    updatedIde = normalizeIdeEntry({
      ...existingEntry,
      ...normTarget,
      id: canonicalId,
      agentType: targetType,
      enabled: true,
      plugins: newPlugins,
    });

    config.ides[primaryIdx] = updatedIde;

    // Remove any additional duplicate entries from config.ides
    if (matchingIndices.length > 1) {
      const dupSet = new Set(matchingIndices.slice(1));
      config.ides = config.ides.filter((_, idx) => !dupSet.has(idx));
    }
  } else {
    // New agent connection
    const rawInitialPlugins = targetIde.plugins && typeof targetIde.plugins === "object" ? { ...targetIde.plugins } : {};
    const { plugins: initialPlugins } = applyLinkedComponentsAutoEnable({}, rawInitialPlugins, effectiveHub, plugins);
    updatedIde = normalizeIdeEntry({
      ...normTarget,
      id: canonicalId,
      agentType: targetType,
      enabled: true,
      plugins: initialPlugins,
    });
    config.ides.push(updatedIde);
  }

  // 5. Aggregate legacy timestamped ownership manifests into ide-<canonicalId>.json
  const canonicalOwnerKey = `ide-${canonicalId}`;
  const canonicalState = loadOwnershipState(canonicalOwnerKey);
  const stateDir = getStateDir();

  if (fs.existsSync(stateDir)) {
    try {
      const stateFiles = fs.readdirSync(stateDir).filter((f) => f.endsWith(".json"));
      for (const filename of stateFiles) {
        const ownerId = filename.slice(0, -5);
        if (ownerId === canonicalOwnerKey) continue;

        let isMatch = false;

        // Condition A: Matches an explicit duplicate ID removed from config.ides
        for (const dupId of removedDuplicateIds) {
          if (ownerId === `ide-${dupId}` || ownerId === dupId) {
            isMatch = true;
            break;
          }
        }

        // Condition B: Matches timestamped pattern ide-<canonicalId>-<timestamp>
        if (!isMatch) {
          const canonPrefix = `ide-${canonicalId}-`;
          const typePrefix = targetType && targetType !== "custom" ? `ide-${targetType}-` : null;
          if (ownerId.startsWith(canonPrefix) || (typePrefix && ownerId.startsWith(typePrefix))) {
            isMatch = true;
          }
        }

        if (isMatch) {
          const legacyState = loadOwnershipState(ownerId);

          // Merge links
          for (const link of legacyState.links || []) {
            if (!canonicalState.links.includes(link)) {
              canonicalState.links.push(link);
            }
          }

          // Merge files
          for (const file of legacyState.files || []) {
            if (!canonicalState.files.includes(file)) {
              canonicalState.files.push(file);
            }
          }

          // Merge JSON keys
          if (legacyState.jsonKeys && typeof legacyState.jsonKeys === "object") {
            for (const [keyPath, keys] of Object.entries(legacyState.jsonKeys)) {
              if (!canonicalState.jsonKeys[keyPath]) {
                canonicalState.jsonKeys[keyPath] = Array.isArray(keys) ? [...keys] : [];
              } else {
                const mergedKeySet = new Set(canonicalState.jsonKeys[keyPath]);
                for (const k of keys || []) mergedKeySet.add(k);
                canonicalState.jsonKeys[keyPath] = Array.from(mergedKeySet);
              }
            }
          }

          // Merge demarcated blocks
          for (const block of legacyState.blocks || []) {
            if (!canonicalState.blocks.includes(block)) {
              canonicalState.blocks.push(block);
            }
          }

          // Delete obsolete state file from disk
          deleteOwnershipState(ownerId);
        }
      }
    } catch {}
  }

  // Persist aggregated state so syncIdePlugins diffs against all prior artifacts
  saveOwnershipState(canonicalOwnerKey, canonicalState);

  // Auto-enable components from Components Storage Path if explicitly requested (e.g. on agent add)
  if (options.autoEnable === true) {
    autoEnableHubComponents(updatedIde, config, plugins);
  }

  // Pre-sync directory sanitization (Safety Invariant 2)
  const primaryDir = updatedIde.configPath ? expandHomePath(updatedIde.configPath) : "";
  if (primaryDir && fs.existsSync(primaryDir)) {
    sanitizeAgentConfigDirectory(primaryDir, updatedIde.agentType);
  }

  // 6. Differential Sync: syncIdePlugins tears down unselected components & creates selected ones
  const syncResult = syncIdePlugins(updatedIde, plugins);

  // Post-sync directory sanitization
  if (primaryDir && fs.existsSync(primaryDir)) {
    sanitizeAgentConfigDirectory(primaryDir, updatedIde.agentType);
  }

  // 7. Persist configuration and regenerate communication bridge files
  if (options.skipSave !== true) {
    try {
      saveHubConfig(config, options.configFile);
    } catch {}
  }

  try {
    writeHubCommunicationFiles(effectiveHub, config, plugins, { ides: [syncResult] });
  } catch {}

  try {
    const currentSnap = getComponentsStorageSnapshot(effectiveHub);
    saveComponentsStorageSnapshot(effectiveHub, currentSnap);
  } catch {}

  // 8. Prune stale handoff directories on disk for removed duplicate IDs
  for (const dupId of removedDuplicateIds) {
    if (dupId && dupId !== canonicalId) {
      const staleHandoff = path.join(effectiveHub, "shared", "handoff", dupId);
      try {
        if (fs.existsSync(staleHandoff)) {
          fs.rmSync(staleHandoff, { recursive: true, force: true });
        }
      } catch {}
    }
  }

  // 9. Read fresh bridge payload
  let bridge = null;
  let activeAgents = [];
  try {
    const bridgeFile = path.join(effectiveHub, "agent-space-bridge.json");
    if (fs.existsSync(bridgeFile)) {
      bridge = JSON.parse(fs.readFileSync(bridgeFile, "utf8"));
      activeAgents = bridge.activeAgents || [];
    }
  } catch {}

  return {
    success: syncResult.success !== false,
    hubConfig: config,
    result: syncResult,
    sync: syncResult,
    bridge: bridge || {},
    activeAgents: activeAgents.length > 0 ? activeAgents : (bridge?.activeAgents || []),
    ide: updatedIde,
  };
}

/**
 * Synchronizes all configured IDEs and Project Overrides against the given hubConfig or plugin list.
 * Automatically reconciles and unlinks any removed IDEs/projects, and updates hub communication files.
 */
export function syncAllIdes(hubConfig, customPlugins = null) {
  if (!hubConfig) return { success: true, results: [], projectResults: [] };
  const effectiveHub = getEffectiveHubRoot(hubConfig);
  const plugins = customPlugins !== null ? customPlugins : scanPlugins(effectiveHub);
  const syncResults = [];
  const projectResults = [];

  const ides = Array.isArray(hubConfig.ides) ? hubConfig.ides : [];
  const projects = Array.isArray(hubConfig.projects) ? hubConfig.projects : [];

  // 1. Reconcile deleted / removed IDEs and Projects from ownership states
  const activeOwnerIds = new Set([
    ...ides.filter((i) => i.enabled !== false).map((i) => `ide-${i.id || inferAgentType(i)}`),
    ...projects.map((p) => `project-${p.id || path.basename(p.repoPath || "")}`),
  ]);

  try {
    const allStates = listAllOwnershipStates();
    for (const st of allStates) {
      if (!activeOwnerIds.has(st.ownerId)) {
        for (const link of st.links || []) {
          removeJunction(link);
          try {
            if (fs.existsSync(link)) {
              const ls = fs.lstatSync(link);
              if (ls.isSymbolicLink()) fs.unlinkSync(link);
              else if (isAsmOwnedDirectory(link)) fs.rmSync(link, { recursive: true, force: true });
            }
          } catch {}
        }
        for (const file of st.files || []) {
          try {
            if (fs.existsSync(file)) fs.unlinkSync(file);
          } catch {}
        }
        deleteOwnershipState(st.ownerId);
      }
    }
  } catch {}

  // 2. Sync all active IDEs
  for (const ide of ides) {
    if (ide.enabled !== false && (ide.configPath || ide.componentPaths)) {
      const res = syncIdePlugins(ide, plugins);
      syncResults.push({ ide: ide.name, ideId: ide.id, ...res });
    } else {
      unlinkAllForIde(ide);
    }
  }

  // 3. Sync all project overrides
  for (const proj of projects) {
    if (proj.repoPath) {
      const parentIde = ides.find((i) => i.id === proj.ideId) || ides[0] || null;
      const pRes = syncProjectOverrides(proj, parentIde, plugins);
      projectResults.push(pRes);
    }
  }

  // 4. Update cross-agent communication files in D:\Software\AI Agent Space
  try {
    writeHubCommunicationFiles(effectiveHub, hubConfig, plugins, { ides: syncResults, projects: projectResults });
  } catch {}

  // 5. Update components storage snapshot to reflect current sync state
  try {
    const currentSnap = getComponentsStorageSnapshot(effectiveHub);
    saveComponentsStorageSnapshot(effectiveHub, currentSnap);
  } catch {}

  return { success: true, results: syncResults, projectResults };
}

export function collectAllComponentsUpstream(hubRoot = resolveHubRoot()) {
  return collectAllComponentsUpstreamWithScanner(hubRoot, scanPlugins);
}

export function checkCentralizedUpstreamUpdates(hubRoot = resolveHubRoot(), options = {}) {
  return checkCentralizedUpstreamUpdatesWithScanner(hubRoot, options, scanPlugins);
}

/**
 * Universal startup check & auto-reconnect function:
 * Checks for any modification differences in the Components Storage Path on startup,
 * and if differences are detected (or forced), automatically reconnects / re-synchronizes
 * all configured connected agents.
 * Also performs centralized weekly Monday upstream update checks.
 */
export function checkAndAutoReconnectOnStartup(customHubConfig = null, options = {}) {
  const cfg = customHubConfig || loadHubConfig();
  const effHub = getEffectiveHubRoot(cfg);
  const { force = false } = options;

  // 1. Decentralized update mechanism cleanup & Centralized weekly Monday update check
  let centralUpdates = null;
  try {
    centralUpdates = checkCentralizedUpstreamUpdates(effHub, {
      force,
      now: options.now || new Date(),
    });
  } catch (err) {
    centralUpdates = { checked: false, error: err.message };
  }

  const currentSnapshot = getComponentsStorageSnapshot(effHub);
  const prevSnapshot = loadComponentsStorageSnapshot(effHub);
  const diff = diffComponentsStorageSnapshots(prevSnapshot, currentSnapshot);

  const plugins = scanPlugins(effHub);
  const preCheck = recheckConnectedAgentsStatus(cfg, plugins, options);

  // If force is requested, component modifications were detected, OR enabled components are missing on disk:
  // auto-reconnect connected agents!
  if (diff.hasChanges || force || preCheck.hasMissingComponents) {
    const categories = buildCategoriesRegistry(plugins, effHub);
    const syncRes = syncAllIdes(cfg, plugins);
    const postSyncSnapshot = getComponentsStorageSnapshot(effHub);
    saveComponentsStorageSnapshot(effHub, postSyncSnapshot);

    const postCheck = recheckConnectedAgentsStatus(cfg, plugins, options);
    const connectedAgents = (cfg.ides || []).filter((i) => i.enabled !== false).map((i) => i.name || i.id);

    return {
      success: true,
      startup: true,
      hasChanges: Boolean(diff.hasChanges || preCheck.hasMissingComponents),
      autoReconnected: true,
      hubRoot: effHub,
      diff,
      connectedAgentsCount: connectedAgents.length,
      connectedAgents,
      sync: syncRes,
      statusByIde: postCheck.statusByIde,
      statusByProject: postCheck.statusByProject,
      verifiedAgents: postCheck.verifiedAgents,
      centralUpdates,
      summary: diff.hasChanges
        ? diff.summary
        : (preCheck.hasMissingComponents ? "Restored missing plugin components in connected agents" : diff.summary),
    };
  }

  return {
    success: true,
    startup: true,
    hasChanges: false,
    autoReconnected: false,
    hubRoot: effHub,
    diff,
    connectedAgentsCount: (cfg.ides || []).filter((i) => i.enabled !== false).length,
    connectedAgents: (cfg.ides || []).filter((i) => i.enabled !== false).map((i) => i.name || i.id),
    statusByIde: preCheck.statusByIde,
    statusByProject: preCheck.statusByProject,
    verifiedAgents: preCheck.verifiedAgents,
    centralUpdates,
    summary: diff.summary,
  };
}

/**
 * Verifies on-disk physical presence of component files and directories
 * for an enabled plugin in a connected agent IDE.
 */
export function verifyPluginWorkabilityOnDisk(plugin, ide, options = {}) {
  const base = evaluateComponentAgentWorkability(plugin, ide, { ...options, checkDisk: false });
  if (!base.workable) {
    return base;
  }

  if (options.checkDisk === false) {
    return base;
  }

  try {
    const normalized = normalizeIdeEntry(ide);
    const home = getHomeDir();
    const appData = getAppDataDir(home);
    const paths = resolveEffectiveAgentPaths(normalized, home, appData);
    const primaryDir = expandHomePath(paths.primary || paths.bundle || paths.skills || normalized.configPath);

    if (!primaryDir || !fs.existsSync(primaryDir)) {
      return {
        ...base,
        workable: false,
        color: "red",
        status: "missing_on_disk",
        summary: `Target directory missing for ${ide.name || ide.id}`,
        tooltip: `🔴 Connection failed / Missing directory: Target path "${primaryDir || "undefined"}" does not exist on disk.`,
        reason: `Target directory "${primaryDir || "undefined"}" does not exist on disk`,
      };
    }

    const profile = AGENT_PROFILES[normalized.agentType] || AGENT_PROFILES.custom;

    // 0. App Component Check (standalone app in <hubRoot>/app/<app-name>)
    if (plugin.isApp) {
      const appsDir = paths.apps || path.join(path.dirname(primaryDir), "apps");
      const appName = plugin.appName || plugin.id;
      const appLinkPath = path.join(appsDir, appName);
      if (!plugin.path || !fs.existsSync(plugin.path)) {
        return {
          ...base,
          workable: false,
          color: "red",
          status: "missing_on_disk",
          summary: `App source missing for "${appName}"`,
          tooltip: `🔴 Connection failed / Missing source: App directory "${plugin.path || appName}" does not exist on disk.`,
          reason: `App source directory "${plugin.path || appName}" not found`,
        };
      }
      if (!fs.existsSync(appLinkPath)) {
        return {
          ...base,
          workable: false,
          color: "red",
          status: "missing_on_disk",
          summary: `App "${appName}" missing on disk in ${ide.name || ide.id}`,
          tooltip: `🔴 Connection failed / Missing on disk: App "${appName}" is not linked in "${appsDir}".`,
          reason: `App "${appName}" is not deployed in "${appsDir}"`,
        };
      }
    } else if (profile.mode === "bundle") {
      // 1. Bundle Mode (e.g. Antigravity)
      const bundleDir = paths.bundle || primaryDir;
      const pluginBundleDir = path.join(bundleDir, plugin.id);
      if (!fs.existsSync(pluginBundleDir)) {
        return {
          ...base,
          workable: false,
          color: "red",
          status: "missing_on_disk",
          summary: `Plugin bundle missing in ${ide.name || ide.id}`,
          tooltip: `🔴 Connection failed / Missing on disk: Plugin bundle "${plugin.id}" is not deployed in "${bundleDir}".`,
          reason: `Plugin bundle "${plugin.id}" is not deployed in "${bundleDir}"`,
        };
      }
    } else {
      // 2. Converted / Native Mode (Claude Code, Codex, OpenCode, VS Code Copilot, Cursor, Windsurf, etc.)
      if (Array.isArray(plugin.skills) && plugin.skills.length > 0) {
        const skillsDir = paths.skills || primaryDir;
        for (const s of plugin.skills) {
          const sName = typeof s === "string" ? s : s.name;
          const sPath1 = path.join(skillsDir, sName);
          const sPath2 = path.join(skillsDir, sName, "SKILL.md");
          if (!fs.existsSync(sPath1) && !fs.existsSync(sPath2)) {
            return {
              ...base,
              workable: false,
              color: "red",
              status: "missing_on_disk",
              summary: `Skill "${sName}" missing on disk in ${ide.name || ide.id}`,
              tooltip: `🔴 Connection failed / Missing on disk: Skill "${sName}" is enabled but not found in "${skillsDir}".`,
              reason: `Skill "${sName}" is missing in "${skillsDir}"`,
            };
          }
        }
      }
    }

    return {
      ...base,
      workable: true,
      color: "green",
      status: "workable",
      verifiedOnDisk: true,
      tooltip: base.tooltip ? base.tooltip.replace("Connected & ready.", "Connected & ready (verified on disk).") : base.tooltip,
    };
  } catch {
    return base;
  }
}

/**
 * Verifies on-disk physical presence for project override components.
 */
export function verifyProjectPluginWorkabilityOnDisk(plugin, project, parentIde = null) {
  if (!project || !project.repoPath) {
    return { workable: false, color: "red", status: "failed", features: {}, summary: "Project repository path missing", tooltip: "🔴 Connection failed: Repository path does not exist" };
  }
  const isEnabled = project.plugins && project.plugins[plugin.id] !== undefined
    ? project.plugins[plugin.id] === true
    : Boolean(parentIde?.plugins && parentIde.plugins[plugin.id] === true);
  if (!isEnabled) {
    return { workable: false, color: "red", status: "disabled", features: {}, summary: `Disabled for project "${project.name}"`, tooltip: `🔴 Connection failed / Disabled: Component is toggled OFF for project "${project.name}"` };
  }
  if (!fs.existsSync(project.repoPath)) {
    return { workable: false, color: "red", status: "missing_on_disk", features: {}, summary: "Project path not found on disk", tooltip: `🔴 Connection failed / Missing on disk: Project repository "${project.repoPath}" not found on disk.` };
  }
  return { workable: true, color: "green", status: "workable", verifiedOnDisk: true, summary: `Workable in ${project.name}`, tooltip: `🟢 Workable in Project "${project.name}": Repository linked & protected (.git/info/exclude).` };
}

/**
 * Rechecks the workability status dot for each enabled plugin across all connected agents and projects.
 */
export function recheckConnectedAgentsStatus(hubConfig = null, plugins = null, options = {}) {
  const cfg = hubConfig || loadHubConfig();
  const effHub = getEffectiveHubRoot(cfg);
  const allPlugins = plugins || scanPlugins(effHub);

  const statusByIde = {};
  const statusByProject = {};
  let totalChecked = 0;
  let hasMissingComponents = false;
  const verifiedAgents = [];

  const connectedIdes = (cfg.ides || []).filter((i) => i && i.enabled !== false);

  for (const ide of connectedIdes) {
    const ideKey = ide.id || ide.agentType || "ide";
    statusByIde[ideKey] = {};
    verifiedAgents.push(ideKey);

    for (const plugin of allPlugins) {
      const isEnabled = Boolean(ide.plugins && ide.plugins[plugin.id] === true);
      const res = verifyPluginWorkabilityOnDisk(plugin, ide, options);
      statusByIde[ideKey][plugin.id] = res;
      totalChecked++;

      if (isEnabled && res.status === "missing_on_disk") {
        hasMissingComponents = true;
      }
    }
  }

  for (const proj of (cfg.projects || [])) {
    statusByProject[proj.id] = {};
    const parentIde = (cfg.ides || []).find((i) => i.id === proj.ideId) || null;
    for (const plugin of allPlugins) {
      const res = verifyProjectPluginWorkabilityOnDisk(plugin, proj, parentIde);
      statusByProject[proj.id][plugin.id] = res;
    }
  }

  return {
    success: true,
    timestamp: Date.now(),
    hubRoot: effHub,
    totalChecked,
    hasMissingComponents,
    verifiedAgents,
    statusByIde,
    statusByProject,
  };
}

/**
 * Evaluates whether a component / plugin is workable in a given connected agent (IDE),
 * determining the status dot color (green vs red) and detecting `@` mention or `/` slash quick actions.
 */
export function evaluateComponentAgentWorkability(plugin, ide, options = {}) {
  if (options.verifiedStatus && plugin?.id && options.verifiedStatus[plugin.id]) {
    return options.verifiedStatus[plugin.id];
  }
  if (options.checkDisk === true && plugin && ide) {
    return verifyPluginWorkabilityOnDisk(plugin, ide, { ...options, checkDisk: undefined });
  }
  if (!plugin) {
    return {
      workable: false,
      color: "red",
      status: "failed",
      quickActions: { slashCommands: [], mentions: [], hasSlash: false, hasMention: false, hasMcp: false, hasRules: false },
      summary: "No component provided",
      tooltip: "🔴 Error: No component provided",
      reason: "No component provided",
    };
  }

  if (!ide) {
    return {
      workable: false,
      color: "red",
      status: "failed",
      quickActions: { slashCommands: [], mentions: [], hasSlash: false, hasMention: false, hasMcp: false, hasRules: false },
      summary: "No connected agent selected",
      tooltip: "🔴 Connection failed: No connected agent selected. Click an agent on the left to inspect workability.",
      reason: "No connected agent selected",
    };
  }

  // 1. Agent disabled in settings
  if (ide.enabled === false) {
    return {
      workable: false,
      color: "red",
      status: "disabled",
      quickActions: { slashCommands: [], mentions: [], hasSlash: false, hasMention: false, hasMcp: false, hasRules: false },
      summary: `Agent "${ide.name || ide.id}" is disabled`,
      tooltip: `🔴 Connection failed: Agent "${ide.name || ide.id}" is disabled in settings`,
      reason: `Agent "${ide.name || ide.id}" is disabled in settings`,
    };
  }

  // 2. Agent target configuration / link path missing
  const configPath = ide.configPath || (ide.componentPaths && (ide.componentPaths.skills || ide.componentPaths.bundle));
  if (!configPath || String(configPath).trim() === "") {
    return {
      workable: false,
      color: "red",
      status: "failed",
      quickActions: { slashCommands: [], mentions: [], hasSlash: false, hasMention: false, hasMcp: false, hasRules: false },
      summary: `Agent "${ide.name || ide.id}" has no configuration path`,
      tooltip: `🔴 Connection failed: Target link path for "${ide.name || ide.id}" is not configured`,
      reason: `Target link path for "${ide.name || ide.id}" is not configured`,
    };
  }

  // 3. Component toggled OFF / unselected for this specific agent (default is disabled/unselected)
  const isEnabled = Boolean(ide.plugins && ide.plugins[plugin.id] === true);
  if (!isEnabled) {
    return {
      workable: false,
      color: "red",
      status: "disabled",
      quickActions: { slashCommands: [], mentions: [], hasSlash: false, hasMention: false, hasMcp: false, hasRules: false },
      summary: `Disabled for ${ide.name || ide.id}`,
      tooltip: `🔴 Connection failed / Disabled: Component is toggled OFF for "${ide.name || ide.id}". Turn on toggle switch to connect.`,
      reason: `Component is toggled OFF for "${ide.name || ide.id}"`,
    };
  }

  // 4. Sync error check if provided in options
  if (options.lastSync && options.lastSync.success === false) {
    const errMsg = options.lastSync.error || options.lastSync.message || "Sync error";
    return {
      workable: false,
      color: "red",
      status: "failed",
      quickActions: { slashCommands: [], mentions: [], hasSlash: false, hasMention: false, hasMcp: false, hasRules: false },
      summary: `Connection failed: ${errMsg}`,
      tooltip: `🔴 Connection failed to "${ide.name || ide.id}": ${errMsg}`,
      reason: errMsg,
    };
  }

  // 5. Granular per-feature check:
  // Identify component types ACTUALLY INSIDE the plugin.
  // Explicitly SKIP any component type that is NOT present in the plugin.
  const rawSkills = Array.isArray(plugin.skills) ? plugin.skills : [];
  const hasSkillsInside = rawSkills.length > 0;

  const rawAgents = Array.isArray(plugin.agents) ? plugin.agents : [];
  const hasAgentsInside = rawAgents.length > 0;

  const rawMcps = Array.isArray(plugin.mcps) ? plugin.mcps : [];
  const hasMcpInside = Boolean(plugin.hasMcp || rawMcps.length > 0);

  const rawRules = Array.isArray(plugin.rules) ? plugin.rules : [];
  const hasRulesInside = rawRules.length > 0;

  const rawHooks = Array.isArray(plugin.hooks) ? plugin.hooks : [];
  const hasHooksInside = Boolean(plugin.hasHooks || rawHooks.length > 0);

  const rawApps = Array.isArray(plugin.apps) ? plugin.apps : [];
  const hasAppInside = Boolean(plugin.isApp || plugin.hasApp || rawApps.length > 0);

  const hasAnyFeature = hasSkillsInside || hasAgentsInside || hasMcpInside || hasRulesInside || hasHooksInside || hasAppInside || (plugin.filesCount && plugin.filesCount > 0);
  if (!hasAnyFeature && !plugin.path) {
    return {
      workable: false,
      color: "red",
      status: "failed",
      features: {},
      quickActions: { slashCommands: [], mentions: [], hasSlash: false, hasMention: false, hasMcp: false, hasRules: false, hasHooks: false, hasApp: false },
      summary: "Empty component (no skills, MCP, rules, agents, or apps found)",
      tooltip: `🔴 Connection failed: No workable components discovered in "${plugin.name || plugin.id}"`,
      reason: "No workable components discovered in plugin",
    };
  }

  // Resolve agent profile capabilities
  const agentType = String(ide.agentType || ide.id || "").toLowerCase();
  const profile = AGENT_PROFILES[agentType] || AGENT_PROFILES.custom;
  const isBundle = profile?.mode === "bundle";
  const customPaths = ide.componentPaths || {};

  const capabilities = {
    skills: isBundle || customPaths.skills ? true : (profile?.capabilities?.skills ?? true),
    mcp: isBundle || customPaths.mcp ? true : (profile?.capabilities?.mcp ?? true),
    rules: isBundle || customPaths.rules ? true : (profile?.capabilities?.rules ?? true),
    agents: isBundle || customPaths.agents ? true : (profile?.capabilities?.agents ?? true),
    hooks: isBundle || customPaths.hooks ? true : (profile?.capabilities?.hooks ?? true),
    apps: isBundle || customPaths.apps ? true : (profile?.capabilities?.apps ?? true),
  };

  const features = {};
  const actionParts = [];
  const detailedTooltipLines = [];
  let workableCount = 0;
  let presentTypeCount = 0;

  // 1. Skills Check (only if present inside plugin)
  let slashCommands = [];
  if (hasSkillsInside) {
    presentTypeCount++;
    slashCommands = rawSkills.map((s) => (typeof s === "string" ? `/${s}` : `/${s.name}`));
    const isSupported = capabilities.skills === true;
    if (isSupported) {
      workableCount++;
      actionParts.push(`Quick action: ${slashCommands.join(" ")}`);
      detailedTooltipLines.push(`✓ Skills (${slashCommands.length}): ${slashCommands.join(" ")}`);
    } else {
      detailedTooltipLines.push(`✗ Skills (${slashCommands.length}): Skipped (unsupported by ${ide.name || ide.id})`);
    }
    features.skills = {
      present: true,
      count: slashCommands.length,
      workable: isSupported,
      items: slashCommands,
      reason: isSupported ? "Active" : `Unsupported by ${ide.name || ide.id}`,
    };
  }

  // 2. Agents / Subagents Check (only if present inside plugin)
  let mentions = [];
  if (hasAgentsInside) {
    presentTypeCount++;
    mentions = rawAgents.map((a) => {
      const rawName = typeof a === "string" ? a : a.name || "";
      return `@${rawName.replace(/\.md$/i, "")}`;
    });
    const isSupported = capabilities.agents === true;
    if (isSupported) {
      workableCount++;
      actionParts.push(`Quick action: ${mentions.join(" ")}`);
      detailedTooltipLines.push(`✓ Agents (${mentions.length}): ${mentions.join(" ")}`);
    } else {
      detailedTooltipLines.push(`✗ Agents (${mentions.length}): Skipped (unsupported by ${ide.name || ide.id})`);
    }
    features.agents = {
      present: true,
      count: mentions.length,
      workable: isSupported,
      items: mentions,
      reason: isSupported ? "Active" : `Unsupported by ${ide.name || ide.id}`,
    };
  }

  // 3. MCP Servers Check (only if present inside plugin)
  if (hasMcpInside) {
    presentTypeCount++;
    const mcpNames = rawMcps.length > 0 ? rawMcps : [plugin.id || "mcp"];
    const isSupported = capabilities.mcp === true;
    if (isSupported) {
      workableCount++;
      actionParts.push("MCP tools active");
      detailedTooltipLines.push(`✓ MCP (${mcpNames.length}): ${mcpNames.join(", ")} active`);
    } else {
      detailedTooltipLines.push(`✗ MCP (${mcpNames.length}): Skipped (unsupported by ${ide.name || ide.id})`);
    }
    features.mcp = {
      present: true,
      count: mcpNames.length,
      workable: isSupported,
      items: mcpNames,
      reason: isSupported ? "Active" : `Unsupported by ${ide.name || ide.id}`,
    };
  }

  // 4. Rules Check (only if present inside plugin)
  if (hasRulesInside) {
    presentTypeCount++;
    const ruleNames = rawRules.map((r) => (typeof r === "string" ? r : r.name || ""));
    const isSupported = capabilities.rules === true;
    if (isSupported) {
      workableCount++;
      actionParts.push("Rules active");
      detailedTooltipLines.push(`✓ Rules (${ruleNames.length}): ${ruleNames.join(", ")} active`);
    } else {
      detailedTooltipLines.push(`✗ Rules (${ruleNames.length}): Skipped (unsupported by ${ide.name || ide.id})`);
    }
    features.rules = {
      present: true,
      count: ruleNames.length,
      workable: isSupported,
      items: ruleNames,
      reason: isSupported ? "Active" : `Unsupported by ${ide.name || ide.id}`,
    };
  }

  // 5. Hooks Check (only if present inside plugin)
  if (hasHooksInside) {
    presentTypeCount++;
    const hookCount = rawHooks.length > 0 ? rawHooks.length : 1;
    const isSupported = capabilities.hooks === true;
    if (isSupported) {
      workableCount++;
      actionParts.push("Hooks active");
      detailedTooltipLines.push(`✓ Hooks (${hookCount}): Active`);
    } else {
      detailedTooltipLines.push(`✗ Hooks (${hookCount}): Skipped (unsupported by ${ide.name || ide.id})`);
    }
    features.hooks = {
      present: true,
      count: hookCount,
      workable: isSupported,
      items: rawHooks,
      reason: isSupported ? "Active" : `Unsupported by ${ide.name || ide.id}`,
    };
  }

  // 6. Apps Check (only if present inside component)
  if (hasAppInside) {
    presentTypeCount++;
    const appNames = rawApps.length > 0 ? rawApps : [plugin.appName || plugin.name || plugin.id];
    const isSupported = capabilities.apps === true;
    if (isSupported) {
      workableCount++;
      actionParts.push(`App: ${appNames.join(", ")}`);
      detailedTooltipLines.push(`✓ App (${appNames.length}): ${appNames.join(", ")} active`);
    } else {
      detailedTooltipLines.push(`✗ App (${appNames.length}): Skipped (unsupported by ${ide.name || ide.id})`);
    }
    features.apps = {
      present: true,
      count: appNames.length,
      workable: isSupported,
      items: appNames,
      reason: isSupported ? "Active" : `Unsupported by ${ide.name || ide.id}`,
    };
  }

  // If component has types present but NONE of them are supported by this agent
  if (presentTypeCount > 0 && workableCount === 0) {
    return {
      workable: false,
      color: "red",
      status: "unsupported",
      features,
      quickActions: {
        slashCommands,
        mentions,
        hasSlash: false,
        hasMention: false,
        hasMcp: false,
        hasRules: false,
        hasHooks: false,
        hasApp: false,
      },
      summary: `Incompatible with ${ide.name || ide.id}`,
      tooltip: `🔴 Incompatible with ${ide.name || ide.id}: All component types in "${plugin.name || plugin.id}" are unsupported.`,
      reason: `All component types in "${plugin.name || plugin.id}" are unsupported by ${ide.name || ide.id}`,
    };
  }

  const hasSlash = slashCommands.length > 0 && capabilities.skills === true;
  const hasMention = mentions.length > 0 && capabilities.agents === true;
  const hasMcp = hasMcpInside && capabilities.mcp === true;
  const hasRules = hasRulesInside && capabilities.rules === true;
  const hasHooks = hasHooksInside && capabilities.hooks === true;
  const hasApp = hasAppInside && capabilities.apps === true;

  const summary = `Workable in ${ide.name || ide.id}${actionParts.length > 0 ? " · " + actionParts.join(" · ") : ""}`;
  const baseTooltip = `🟢 Workable in ${ide.name || ide.id}: Connected & ready.${actionParts.length > 0 ? " Can be used with " + actionParts.join(" | ") : ""}`;
  const tooltip = detailedTooltipLines.length > 0 ? `${baseTooltip}\n${detailedTooltipLines.join("\n")}` : baseTooltip;

  return {
    workable: true,
    color: "green",
    status: "workable",
    features,
    quickActions: {
      slashCommands,
      mentions,
      hasSlash,
      hasMention,
      hasMcp,
      hasRules,
      hasHooks,
      hasApp,
    },
    summary,
    tooltip,
    reason: "",
  };
}

// --- OmniRoute AI Gateway Functions ---

export function getOmniroutePort(hubConfig = null) {
  if (hubConfig?.omniroute?.port && Number.isInteger(Number(hubConfig.omniroute.port))) {
    return Number(hubConfig.omniroute.port);
  }
  try {
    const envPath = path.join(getHomeDir(), ".omniroute", ".env");
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, "utf8");
      for (const line of content.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed.startsWith("PORT=") || trimmed.startsWith("OMNIROUTE_PORT=")) {
          const val = parseInt(trimmed.split("=")[1]?.trim(), 10);
          if (val && !isNaN(val)) return val;
        }
      }
    }
  } catch {}
  return 20128;
}

export function isOmnirouteInstalled() {
  try {
    const dataDir = path.join(getHomeDir(), ".omniroute");
    if (fs.existsSync(dataDir)) return true;
    if (process.platform === "win32") {
      const npmGlobal = path.join(process.env.APPDATA || "", "npm", "omniroute.cmd");
      if (fs.existsSync(npmGlobal)) return true;
      const res = execSync("where omniroute 2>nul", { encoding: "utf8" });
      if (res && res.trim().length > 0) return true;
    } else {
      const res = execSync("which omniroute 2>/dev/null", { encoding: "utf8" });
      if (res && res.trim().length > 0) return true;
    }
  } catch {}
  return false;
}

export async function checkOmnirouteStatus(customPort = null, hubConfig = null) {
  const port = customPort || getOmniroutePort(hubConfig);
  const installed = isOmnirouteInstalled();

  // Fast TCP connectivity check to avoid hanging or slow probing when port is closed
  const isTcpReachable = (host) =>
    new Promise((resolve) => {
      const socket = net.createConnection({ port, host, timeout: 400 });
      socket.on("connect", () => {
        socket.destroy();
        resolve(true);
      });
      socket.on("timeout", () => {
        socket.destroy();
        resolve(false);
      });
      socket.on("error", () => {
        resolve(false);
      });
    });

  // Test reachability quickly on 127.0.0.1 and localhost
  const [tcpIpv4, tcpLocal] = await Promise.all([
    isTcpReachable("127.0.0.1"),
    isTcpReachable("localhost"),
  ]);

  if (!tcpIpv4 && !tcpLocal) {
    return {
      installed,
      running: false,
      port,
      url: `http://localhost:${port}`,
      statusCode: null,
    };
  }

  const checkHostAndPath = (host, testPath) =>
    new Promise((resolve) => {
      const req = http.get(`http://${host}:${port}${testPath}`, { timeout: 1200 }, (res) => {
        res.resume();
        resolve({
          ok: res.statusCode >= 200 && res.statusCode < 600,
          statusCode: res.statusCode,
        });
      });

      req.on("timeout", () => {
        req.destroy();
        resolve({ ok: false, error: "timeout" });
      });

      req.on("error", (err) => {
        resolve({ ok: false, error: err.message });
      });
    });

  const hostsToProbe = tcpIpv4 ? ["127.0.0.1", "localhost"] : ["localhost", "127.0.0.1"];
  const pathsToProbe = ["/api/health", "/login", "/", "/v1/models"];

  let probe = { ok: false };
  for (const host of hostsToProbe) {
    for (const testPath of pathsToProbe) {
      probe = await checkHostAndPath(host, testPath);
      if (probe.ok) break;
    }
    if (probe.ok) break;
  }

  const running = Boolean(probe.ok);
  return {
    installed,
    running,
    port,
    url: `http://localhost:${port}`,
    statusCode: probe.statusCode || null,
  };
}

export function findNodeBinary() {
  // If current process is node (and not bun), use it
  if (process.execPath && !process.execPath.toLowerCase().includes("bun") && fs.existsSync(process.execPath)) {
    return process.execPath;
  }
  // Standard Windows install locations
  if (process.platform === "win32") {
    const standardPaths = [
      "C:\\Program Files\\nodejs\\node.exe",
      "C:\\Program Files (x86)\\nodejs\\node.exe",
      path.join(process.env.LOCALAPPDATA || "", "Programs", "node", "node.exe"),
      path.join(process.env.APPDATA || "", "npm", "node.exe"),
    ];
    for (const p of standardPaths) {
      if (fs.existsSync(p)) return p;
    }
  }
  const envPath = process.env.PATH || "";
  for (const dir of envPath.split(path.delimiter)) {
    if (!dir) continue;
    const p = path.join(dir, process.platform === "win32" ? "node.exe" : "node");
    if (fs.existsSync(p)) return p;
  }
  return "node";
}

export function findOmnirouteCliPath() {
  const home = getHomeDir();
  const candidates = [
    path.join(process.env.APPDATA || "", "npm", "node_modules", "omniroute", "bin", "omniroute.mjs"),
    path.join(home, "AppData", "Roaming", "npm", "node_modules", "omniroute", "bin", "omniroute.mjs"),
    path.join(home, ".omniroute", "node_modules", "omniroute", "bin", "omniroute.mjs"),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  const envPath = process.env.PATH || "";
  for (const dir of envPath.split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, "node_modules", "omniroute", "bin", "omniroute.mjs");
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

let lastOmnirouteStartAttemptTimestamp = 0;

export function recordOmnirouteStartAttempt() {
  lastOmnirouteStartAttemptTimestamp = Date.now();
}

export function resetOmnirouteStartAttemptForTest() {
  lastOmnirouteStartAttemptTimestamp = 0;
}

export function getLastOmnirouteStartAttempt() {
  return lastOmnirouteStartAttemptTimestamp;
}

let activeOmnirouteStartPromise = null;

let activeOmnirouteTerminalPid = null;

function getTerminalPidFilePath() {
  try {
    const base = getHomeDir();
    return path.join(base, ".omniroute-terminal-pid");
  } catch {
    return null;
  }
}

export function recordOmnirouteTerminalPid(pid) {
  if (!pid || isNaN(pid)) return;
  activeOmnirouteTerminalPid = Number(pid);
  try {
    const file = getTerminalPidFilePath();
    if (file) {
      fs.writeFileSync(file, String(pid), "utf8");
    }
  } catch {}
}

export function getOmnirouteTerminalPid() {
  if (activeOmnirouteTerminalPid) return activeOmnirouteTerminalPid;
  try {
    const file = getTerminalPidFilePath();
    if (file && fs.existsSync(file)) {
      const content = fs.readFileSync(file, "utf8").trim();
      const num = parseInt(content, 10);
      if (!isNaN(num) && num > 0) {
        activeOmnirouteTerminalPid = num;
        return num;
      }
    }
  } catch {}
  return null;
}

export function clearOmnirouteTerminalPid() {
  activeOmnirouteTerminalPid = null;
  try {
    const file = getTerminalPidFilePath();
    if (file && fs.existsSync(file)) {
      fs.unlinkSync(file);
    }
  } catch {}
}

export function closeOmnirouteTerminalWindow() {
  const pid = getOmnirouteTerminalPid();
  clearOmnirouteTerminalPid();

  if (process.platform === "win32") {
    // 1. Terminate tracked terminal process tree
    if (pid) {
      try {
        execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore", timeout: 4000 });
      } catch {}
    }
    // 2. Terminate any remaining command prompt window with OmniRoute title
    try {
      execSync('taskkill /FI "WINDOWTITLE eq OmniRoute (Magpie)*" /T /F', { stdio: "ignore", timeout: 4000 });
    } catch {}
  } else if (pid) {
    try {
      process.kill(-pid, "SIGTERM");
    } catch {
      try {
        process.kill(pid, "SIGTERM");
      } catch {}
    }
  }
}

export function findPidByPort(port) {
  if (process.platform === "win32") {
    try {
      const out = execSync("netstat -ano -p tcp", { encoding: "utf8", timeout: 3000 });
      const lines = out.split(/\r?\n/);
      for (const line of lines) {
        if (line.includes(`:${port}`) && line.includes("LISTENING")) {
          const parts = line.trim().split(/\s+/);
          const pid = parseInt(parts[parts.length - 1], 10);
          if (!isNaN(pid) && pid > 0) return pid;
        }
      }
    } catch {}
  }
  return null;
}

export function startOmniroute(customPort = null, hubConfig = null) {
  if (activeOmnirouteStartPromise) {
    return activeOmnirouteStartPromise;
  }
  activeOmnirouteStartPromise = (async () => {
    recordOmnirouteStartAttempt();
    const port = customPort || getOmniroutePort(hubConfig);
    const statusBefore = await checkOmnirouteStatus(port, hubConfig);
    if (statusBefore.running) {
      return { success: true, running: true, port, url: statusBefore.url, alreadyRunning: true };
    }

    try {
      const cliPath = findOmnirouteCliPath();
      const nodeBin = findNodeBinary();
      const home = getHomeDir();
      let child;

      // Command Prompt Terminal execution:
      // Spawns visible cmd.exe terminal running 'omniroute serve --no-open'
      // - Window title set to 'OmniRoute (Magpie)'
      // - Tracked via PID and window title so that when Magpie closes, the terminal window is also closed
      const portFlag = port && port !== 20128 ? ` --port ${port}` : "";
      const cmdToRun = `omniroute serve${portFlag} --no-open --no-recovery`;
      const terminalTitle = "OmniRoute (Magpie)";

      if (process.platform === "win32") {
        let launchedInTerminal = false;
        try {
          const psScript = `$p = Start-Process cmd.exe -ArgumentList '/k title ${terminalTitle} & ${cmdToRun}' -WindowStyle Normal -PassThru; $p.Id`;
          const out = execSync(`powershell.exe -NoProfile -Command "${psScript}"`, { encoding: "utf8", timeout: 8000 });
          const terminalPid = parseInt(out.trim(), 10);
          if (!isNaN(terminalPid) && terminalPid > 0) {
            recordOmnirouteTerminalPid(terminalPid);
            launchedInTerminal = true;
          }
        } catch {}

        if (!launchedInTerminal) {
          try {
            const childProc = spawn("cmd.exe", ["/c", "start", terminalTitle, "cmd.exe", "/k", `title ${terminalTitle} & ${cmdToRun}`], {
              cwd: home,
              detached: true,
              stdio: "ignore",
              windowsHide: false,
            });
            if (childProc) {
              if (childProc.pid) {
                recordOmnirouteTerminalPid(childProc.pid);
              }
              childProc.unref();
              launchedInTerminal = true;
            }
          } catch {}
        }

        // Direct node/cli spawn fallback
        if (!launchedInTerminal) {
          if (cliPath && fs.existsSync(cliPath)) {
            child = spawn(nodeBin, [
              cliPath,
              "serve",
              "--port", String(port),
              "--no-open",
              "--no-tray",
              "--no-recovery",
            ], {
              cwd: home,
              detached: true,
              stdio: "ignore",
              env: { ...process.env, PORT: String(port) },
            });
          } else {
            child = spawn("cmd.exe", ["/c", "omniroute", "serve", "--port", String(port), "--no-open", "--no-tray", "--no-recovery"], {
              cwd: home,
              detached: true,
              stdio: "ignore",
              env: { ...process.env, PORT: String(port) },
            });
          }
        }
      } else if (cliPath && fs.existsSync(cliPath)) {
        child = spawn(nodeBin, [
          cliPath,
          "serve",
          "--port", String(port),
          "--no-open",
          "--no-tray",
          "--no-recovery",
        ], {
          cwd: home,
          detached: true,
          stdio: "ignore",
          env: { ...process.env, PORT: String(port) },
        });
      } else {
        const cmd = "omniroute";
        child = spawn(cmd, ["serve", "--port", String(port), "--no-open", "--no-tray", "--no-recovery"], {
          cwd: home,
          detached: true,
          stdio: "ignore",
          env: { ...process.env, PORT: String(port) },
        });
      }

      let spawnErr = null;
      if (child) {
        child.on("error", (err) => {
          spawnErr = err;
        });
        child.unref();
      }

      const startTime = Date.now();
      while (Date.now() - startTime < 25000) {
        if (spawnErr) {
          return { success: false, running: false, port, error: spawnErr.message };
        }
        await new Promise((r) => setTimeout(r, 400));
        const s = await checkOmnirouteStatus(port, hubConfig);
        if (s.running) {
          if (process.platform === "win32") {
            const listeningPid = findPidByPort(port);
            if (listeningPid) recordOmnirouteTerminalPid(listeningPid);
          }
          return { success: true, running: true, port, url: s.url };
        }
        if (child && child.exitCode !== null && child.exitCode !== 0) {
          // Recheck once in case process spawned a worker daemon before exiting
          const doubleCheck = await checkOmnirouteStatus(port, hubConfig);
          if (doubleCheck.running) {
            return { success: true, running: true, port, url: doubleCheck.url };
          }
          return { success: false, running: false, port, error: `Omniroute process exited with code ${child.exitCode}` };
        }
      }
    } catch (err) {
      return { success: false, running: false, port, error: err.message };
    }

    return { success: false, running: false, port, error: "Omniroute failed to start within timeout" };
  })().finally(() => {
    activeOmnirouteStartPromise = null;
  });

  return activeOmnirouteStartPromise;
}

export function stopOmnirouteSync(customPort = null, hubConfig = null) {
  const port = customPort || getOmniroutePort(hubConfig);
  try {
    closeOmnirouteTerminalWindow();
  } catch {}
  try {
    const cliPath = findOmnirouteCliPath();
    const nodeBin = findNodeBinary();
    if (cliPath && fs.existsSync(cliPath)) {
      execFileSync(nodeBin, [cliPath, "stop", "--port", String(port)], { stdio: "ignore", timeout: 8000 });
      return true;
    }
    const cmd = process.platform === "win32" ? "omniroute.cmd" : "omniroute";
    execFileSync(cmd, ["stop", "--port", String(port)], { stdio: "ignore", timeout: 8000 });
    return true;
  } catch {
    return false;
  }
}

export async function stopOmniroute(customPort = null, hubConfig = null) {
  const port = customPort || getOmniroutePort(hubConfig);
  stopOmnirouteSync(port, hubConfig);
  await new Promise((r) => setTimeout(r, 400));
  return checkOmnirouteStatus(port, hubConfig);
}

let lastTasklistProbeTime = 0;
let lastTasklistProbeResult = false;

export async function isMagpieRunning() {
  if (process.env.ASM_MOCK_MAGPIE === "1") return true;
  if (process.env.ASM_MOCK_MAGPIE === "0") return false;

  // 1. If executing as a child process of Magpie (e.g. magpie-bun spawned by magpie host)
  if (process.execPath && /magpie/i.test(process.execPath) && process.ppid && process.ppid > 0) {
    try {
      process.kill(process.ppid, 0);
      return true;
    } catch {
      // Parent process may have terminated or this daemon outlived it; fall through to port 3425 and process checks
    }
  }

  // 2. Fast in-memory TCP socket check to port 3425 (Magpie host internal API server)
  const portReachable = await new Promise((resolve) => {
    const socket = net.createConnection({ port: 3425, host: "127.0.0.1", timeout: 600 });
    socket.on("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.on("timeout", () => {
      socket.destroy();
      resolve(false);
    });
    socket.on("error", () => {
      resolve(false);
    });
  });
  if (portReachable) return true;

  // 3. Fallback check for running Magpie GUI process (throttled to >= 10s to avoid Antivirus process reconnaissance alarms)
  const now = Date.now();
  if (now - lastTasklistProbeTime < 10000) {
    return lastTasklistProbeResult;
  }
  lastTasklistProbeTime = now;

  try {
    if (process.platform === "win32") {
      const out = execFileSync("tasklist.exe", ["/NH", "/FI", "IMAGENAME eq magpie*"], { encoding: "utf8", timeout: 2000 });
      lastTasklistProbeResult = /(magpie-windows|magpie\.exe)/i.test(out);
      return lastTasklistProbeResult;
    } else {
      const out = execSync("pgrep -l -f magpie 2>/dev/null || ps -ef | grep magpie", { encoding: "utf8", timeout: 2000 });
      lastTasklistProbeResult = /(magpie-linux|magpie-darwin|magpie)/i.test(out) && !/magpie-bun/i.test(out);
      return lastTasklistProbeResult;
    }
  } catch {
    lastTasklistProbeResult = false;
  }

  return false;
}

export function openUrlInBrowser(url) {
  if (!url) return false;
  try {
    if (process.platform === "win32") {
      let launched = false;
      // 1. Direct rundll32 FileProtocolHandler (most reliable on Windows without shell quoting quirks)
      try {
        const r = spawn("rundll32.exe", ["url.dll,FileProtocolHandler", url], {
          detached: true,
          stdio: "ignore",
        });
        r.unref();
        launched = true;
      } catch {}

      // 2. Windows cmd.exe start
      if (!launched) {
        try {
          const child = spawn("cmd.exe", ["/c", "start", "", url], {
            detached: true,
            stdio: "ignore",
          });
          child.unref();
          launched = true;
        } catch {}
      }

      // 3. PowerShell Start-Process fallback
      if (!launched) {
        try {
          const ps = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `Start-Process "${url}"`], {
            detached: true,
            stdio: "ignore",
          });
          ps.unref();
          launched = true;
        } catch {}
      }
      return launched;
    } else if (process.platform === "darwin") {
      spawn("open", [url], { detached: true, stdio: "ignore" }).unref();
      return true;
    } else {
      spawn("xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
      return true;
    }
  } catch {
    return false;
  }
}

// --- Foreign Components Scanning, Cleaning & Auto-Enabling ---

export function scanAgentForeignComponents(agentDef, hubConfig = null, plugins = null) {
  if (!agentDef) return { hasForeign: false, foreignComponents: [], hubComponents: [] };

  const config = hubConfig || loadHubConfig();
  const effHub = getEffectiveHubRoot(config);
  const allPlugins = plugins || scanPlugins(effHub);

  const normIde = normalizeIdeEntry(agentDef);
  const agentType = normIde.agentType || inferAgentType(normIde);
  const home = getHomeDir();
  const appData = getAppDataDir(home);
  const profile = AGENT_PROFILES[agentType] || AGENT_PROFILES.custom;
  const paths = profile.resolvePaths ? profile.resolvePaths(home, appData, normIde.name) : { primary: normIde.configPath };

  const checkDirs = new Set();
  if (normIde.configPath && fs.existsSync(normIde.configPath)) checkDirs.add(normIde.configPath);
  if (paths.primary && fs.existsSync(paths.primary)) checkDirs.add(paths.primary);
  if (paths.skills && fs.existsSync(paths.skills)) checkDirs.add(paths.skills);
  if (paths.apps && fs.existsSync(paths.apps)) checkDirs.add(paths.apps);
  if (paths.rules && fs.existsSync(paths.rules)) checkDirs.add(paths.rules);
  if (paths.agents && fs.existsSync(paths.agents)) checkDirs.add(paths.agents);

  // Parent directories for plugins, skills, rules, agents, apps subfolders
  for (const d of Array.from(checkDirs)) {
    const parent = path.dirname(d);
    for (const sub of ["plugins", "skills", "rules", "agents", "apps"]) {
      const subPath = path.join(parent, sub);
      if (fs.existsSync(subPath)) checkDirs.add(subPath);
    }
  }

  const foreignComponents = [];
  const hubComponents = [];
  const seenPaths = new Set();

  const SYSTEM_DEFAULT_FILENAMES = new Set([
    ".asm-owned.json",
    ".git",
    ".gitignore",
    ".gitkeep",
    "desktop.ini",
    ".ds_store",
    "thumbs.db",
    "skills.json",
    "settings.json",
    "mcp_config.json",
    "mcp.json",
    "config.toml",
    "opencode.json",
    "claude_desktop_config.json",
    "cline_mcp_settings.json",
  ]);

  for (const dir of checkDirs) {
    try {
      if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) continue;
      const entries = fs.readdirSync(dir);
      for (const ent of entries) {
        if (SYSTEM_DEFAULT_FILENAMES.has(ent.toLowerCase())) continue;
        const fullPath = path.join(dir, ent);
        if (seenPaths.has(fullPath)) continue;
        seenPaths.add(fullPath);

        let isSym = false;
        let symTarget = "";
        try {
          const lstat = fs.lstatSync(fullPath);
          isSym = lstat.isSymbolicLink();
          if (isSym) symTarget = fs.readlinkSync(fullPath);
        } catch {}

        const insideHub = (isSym && isTargetInsideHub(symTarget, allPlugins, effHub)) ||
          isTargetInsideHub(fullPath, allPlugins, effHub) ||
          isAsmOwnedDirectory(fullPath);

        const matchingPlugin = allPlugins.find((p) =>
          p.id === ent ||
          p.name === ent ||
          (Array.isArray(p.skills) && p.skills.includes(ent)) ||
          (Array.isArray(p.rules) && (p.rules.includes(ent) || p.rules.some((r) => r.name === ent || path.basename(r.file || "", ".md") === ent)))
        );

        if (insideHub || matchingPlugin) {
          hubComponents.push({
            id: matchingPlugin?.id || ent,
            name: matchingPlugin?.name || ent,
            path: fullPath,
            type: isSym ? "link" : "directory",
          });
        } else {
          let isDir = false;
          try {
            isDir = fs.statSync(fullPath).isDirectory();
          } catch {}
          foreignComponents.push({
            name: ent,
            path: fullPath,
            type: isSym ? "foreign-link" : (isDir ? "directory" : "file"),
          });
        }
      }
    } catch {}
  }

  return {
    hasForeign: foreignComponents.length > 0,
    foreignComponents,
    hubComponents,
  };
}

export function cleanAgentForeignComponents(componentList = []) {
  const removed = [];
  for (const comp of componentList) {
    const p = typeof comp === "string" ? comp : comp?.path;
    if (!p || !fs.existsSync(p)) continue;
    try {
      const st = fs.lstatSync(p);
      if (st.isSymbolicLink() || !st.isDirectory()) {
        fs.unlinkSync(p);
        removed.push(p);
      } else if (st.isDirectory()) {
        fs.rmSync(p, { recursive: true, force: true });
        removed.push(p);
      }
    } catch (err) {
      console.warn("Failed to remove foreign component:", p, err);
    }
  }
  return { success: true, removedCount: removed.length, removed };
}

export function autoEnableHubComponents(agentDef, hubConfig = null, plugins = null) {
  if (!agentDef) return { enabledCount: 0, enabledIds: [] };
  const config = hubConfig || loadHubConfig();
  const effHub = getEffectiveHubRoot(config);
  const allPlugins = plugins || scanPlugins(effHub);

  const scanRes = scanAgentForeignComponents(agentDef, config, allPlugins);
  const enabledIds = [];

  if (!agentDef.plugins) agentDef.plugins = {};

  for (const hc of scanRes.hubComponents) {
    if (hc.id && !agentDef.plugins[hc.id]) {
      agentDef.plugins[hc.id] = true;
      enabledIds.push(hc.id);
    }
  }

  return { enabledCount: enabledIds.length, enabledIds };
}
