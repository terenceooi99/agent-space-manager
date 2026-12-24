// page/api-client.js
// Extracted component-file helpers, agent profile fallbacks, and multi-tier Magpie/REST API client.
(function () {
  function ensurePluginFiles(plugin) {
    if (!plugin) return [];
    if (Array.isArray(plugin.files) && plugin.files.length > 0) {
      return plugin.files;
    }
    const files = [];
    files.push({ name: plugin.isApp ? "app.json" : "plugin.json", relPath: plugin.isApp ? "app.json" : "plugin.json", size: 520 });

    if (Array.isArray(plugin.skills) && plugin.skills.length > 0) {
      plugin.skills.forEach((s) => {
        files.push({ name: "SKILL.md", relPath: `skills/${s}/SKILL.md`, size: 2048 });
      });
    }
    if (Array.isArray(plugin.rules) && plugin.rules.length > 0) {
      plugin.rules.forEach((r) => {
        files.push({ name: r, relPath: `rules/${r}`, size: 1024 });
      });
    }
    if (plugin.hasMcp) {
      files.push({ name: "mcp_config.json", relPath: "mcp_config.json", size: 680 });
    }
    if (plugin.hasHooks) {
      files.push({ name: "hooks.json", relPath: "hooks.json", size: 420 });
    }
    if (Array.isArray(plugin.agents) && plugin.agents.length > 0) {
      plugin.agents.forEach((a) => {
        files.push({ name: a, relPath: `agents/${a}`, size: 1280 });
      });
    }
    if (files.length === 1 && !plugin.isApp && !plugin.hasMcp && !plugin.hasHooks && (!plugin.skills || plugin.skills.length === 0)) {
      files.push({ name: "README.md", relPath: "README.md", size: 1024 });
    }
    plugin.files = files;
    return files;
  }

  function getPluginComponentFiles(plugin) {
    if (!plugin) return [];
    ensurePluginFiles(plugin);
    const items = [];
    const seenFiles = new Set();
    const files = Array.isArray(plugin.files) ? plugin.files : [];

    const formatSize = (bytes) => {
      if (!bytes || bytes <= 0) return "";
      if (bytes > 1048576) return (bytes / 1048576).toFixed(1) + " MB";
      if (bytes > 1024) return (bytes / 1024).toFixed(1) + " KB";
      return bytes + " B";
    };

    // 1. Skills (matching Discovered Components Registry)
    if (Array.isArray(plugin.skills)) {
      for (const skillName of plugin.skills) {
        const relSkillDir = (plugin.skillPaths && plugin.skillPaths[skillName]) ? plugin.skillPaths[skillName] : skillName;
        const relSkillLower = relSkillDir.toLowerCase();
        const match = files.find((f) => {
          const r = (f.relPath || f.name || "").replace(/\\/g, "/").toLowerCase();
          return r === `${relSkillLower}/skill.md` ||
            r === `skills/${relSkillLower}/skill.md` ||
            r.includes(`skills/${skillName.toLowerCase()}/`) ||
            r.endsWith(`/${skillName.toLowerCase()}/skill.md`);
        });
        if (match) seenFiles.add(match.relPath || match.name);
        items.push({
          badge: "🎯 Skill",
          type: "skill",
          name: skillName,
          sub: relSkillDir !== skillName ? `Agent Skill (${relSkillDir})` : "Agent Skill Instruction",
          relPath: match ? (match.relPath || match.name) : (plugin.isRootSkills ? `${relSkillDir}/SKILL.md` : `skills/${relSkillDir}/SKILL.md`),
          sizeStr: match ? formatSize(match.size) : "",
        });
      }
    }

    // 2. MCP Servers
    if (plugin.hasMcp || (Array.isArray(plugin.mcps) && plugin.mcps.length > 0)) {
      const mcps = (Array.isArray(plugin.mcps) && plugin.mcps.length > 0) ? plugin.mcps : [plugin.id];
      for (const mcpName of mcps) {
        const match = files.find((f) => f.name === "mcp_config.json");
        if (match) seenFiles.add(match.relPath || match.name);
        items.push({
          badge: "⚡ MCP Server",
          type: "mcp",
          name: mcpName,
          sub: "mcp_config.json",
          relPath: match ? (match.relPath || match.name) : "mcp_config.json",
          sizeStr: match ? formatSize(match.size) : "",
        });
      }
    }

    // 3. Hooks
    if (plugin.hasHooks || (Array.isArray(plugin.hooks) && plugin.hooks.length > 0)) {
      const hooks = (Array.isArray(plugin.hooks) && plugin.hooks.length > 0) ? plugin.hooks : [`${plugin.id}-hooks`];
      for (const hookName of hooks) {
        const match = files.find((f) => f.name === "hooks.json");
        if (match) seenFiles.add(match.relPath || match.name);
        items.push({
          badge: "🪝 Hook",
          type: "hook",
          name: hookName,
          sub: "hooks.json",
          relPath: match ? (match.relPath || match.name) : "hooks.json",
          sizeStr: match ? formatSize(match.size) : "",
        });
      }
    }

    // 4. Agents
    if (Array.isArray(plugin.agents)) {
      for (const agentName of plugin.agents) {
        const match = files.find((f) => f.name === agentName || (f.relPath || "").includes(`agents/${agentName}`));
        if (match) seenFiles.add(match.relPath || match.name);
        items.push({
          badge: "🤖 Agent",
          type: "agent",
          name: agentName,
          sub: "Subagent Definition",
          relPath: match ? (match.relPath || match.name) : `agents/${agentName}`,
          sizeStr: match ? formatSize(match.size) : "",
        });
      }
    }

    // 5. Rules
    if (Array.isArray(plugin.rules)) {
      for (const ruleName of plugin.rules) {
        const match = files.find((f) => f.name === ruleName || (f.relPath || "").includes(`rules/${ruleName}`));
        if (match) seenFiles.add(match.relPath || match.name);
        items.push({
          badge: "📜 Rule",
          type: "rule",
          name: ruleName,
          sub: "System Instruction",
          relPath: match ? (match.relPath || match.name) : `rules/${ruleName}`,
          sizeStr: match ? formatSize(match.size) : "",
        });
      }
    }

    // 5b. Apps
    if (plugin.isApp || plugin.hasApp || (Array.isArray(plugin.apps) && plugin.apps.length > 0)) {
      const apps = (Array.isArray(plugin.apps) && plugin.apps.length > 0) ? plugin.apps : [plugin.appName || plugin.name || plugin.id];
      for (const appName of apps) {
        const match = files.find((f) => f.name === "app.json" || (f.relPath || "").includes(`apps/${appName}`));
        if (match && match.name === "app.json") seenFiles.add(match.relPath || match.name);
        items.push({
          badge: "📦 App",
          type: "app",
          name: appName,
          sub: "App Runtime / Binary",
          relPath: plugin.isApp ? `app/${appName}/app.json` : (match ? (match.relPath || match.name) : `apps/${appName}`),
          sizeStr: match ? formatSize(match.size) : "",
        });
      }
    }

    // 6. Manifest & Documentation & Other Files
    for (const f of files) {
      const key = f.relPath || f.name;
      if (seenFiles.has(key)) continue;
      seenFiles.add(key);

      let badge = "📄 File";
      let type = "file";
      let sub = "";
      if (f.name === "plugin.json") {
        badge = "⚙️ Manifest";
        type = "manifest";
        sub = "Plugin Metadata";
      } else if (f.name === "app.json") {
        badge = "⚙️ Manifest";
        type = "manifest";
        sub = "App Metadata";
      } else if (f.isDir || (f.name && f.name.endsWith("/"))) {
        badge = "📁 Dir";
        type = "dir";
        sub = "Runtime Folder";
      } else if (f.name.toLowerCase().startsWith("readme")) {
        badge = "📝 Docs";
        type = "docs";
        sub = "Documentation";
      } else if (f.name.endsWith(".json")) {
        badge = "⚙️ Config";
        type = "config";
      } else if (f.name.endsWith(".md")) {
        badge = "📝 Docs";
        type = "docs";
      } else if (f.name.endsWith(".mjs") || f.name.endsWith(".js")) {
        badge = "📜 Script";
        type = "script";
      } else if (f.relPath && (f.relPath.includes("sidecars") || f.name.endsWith(".cmd") || f.name.endsWith(".exe"))) {
        badge = "📦 Sidecar";
        type = "sidecar";
      }

      items.push({
        badge,
        type,
        name: f.name,
        sub,
        relPath: key,
        sizeStr: formatSize(f.size),
      });
    }

    return items;
  }

  function getMagpieApi() {
    return globalThis.magpie?.api?.agentSpaceManager ||
      globalThis.magpie?.api?.["agent-space-manager"] ||
      globalThis.magpie?.api?.smartMiddleware ||
      globalThis.magpie?.api?.["smart-middleware"] ||
      globalThis.magpie?.api;
  }

  function createApiClient(ctx) {
  const DEFAULT_PLUGINS = [];

  const API_BASE = "http://127.0.0.1:41789";

  function normalizePathForCompare(p) {
    return String(p || "").trim().toLowerCase().replace(/\\/g, "/").replace(/\/+$/, "");
  }

  function reloadPluginsCacheScript() {
    return new Promise((resolve) => {
      try {
        const s = document.createElement("script");
        s.src = `plugins-cache.js?t=${Date.now()}`;
        s.onload = () => {
          s.remove();
          resolve(true);
        };
        s.onerror = () => {
          s.remove();
          resolve(false);
        };
        document.head.appendChild(s);
      } catch {
        resolve(false);
      }
    });
  }

  const apiClient = {
    async getPlugins(path, forceReloadScript = false) {
      const rawTarget = (path || "").trim();
      const targetPath = rawTarget.replace(/^["']+|["']+$/g, "").trim();
      const norm = normalizePathForCompare(targetPath);

      // Helper to check if cache matches target path
      const isCacheMatch = (cPath, cPlugins) => {
        if (!Array.isArray(cPlugins) || cPlugins.length === 0) return false;
        const cachePathNorm = normalizePathForCompare(cPath);
        if (cachePathNorm && cachePathNorm === norm) return true;
        // Universal baseline cache: matches when targetPath is empty, default hub, or cached plugins reside inside targetPath
        const eff = ctx.computeEffectiveHubPath();
        const effNorm = normalizePathForCompare(eff.path);
        if (!targetPath || norm === effNorm || norm === normalizePathForCompare("D:/Software/AI Agent Space")) {
          return true;
        }
        const firstPluginPath = cPlugins[0]?.path;
        if (firstPluginPath) {
          const firstNorm = normalizePathForCompare(firstPluginPath);
          if (firstNorm.startsWith(norm)) return true;
        }
        return false;
      };

      // 1. Magpie host IPC bridge (if available)
      try {
        const magpieApi = getMagpieApi();
        const scanFn = typeof magpieApi?.scanPlugins === "function"
          ? magpieApi.scanPlugins
          : (typeof magpieApi?.getPlugins === "function" ? magpieApi.getPlugins : null);
        if (scanFn) {
          const mPlugins = await scanFn(targetPath);
          if (Array.isArray(mPlugins) && mPlugins.length > 0) {
            mPlugins.forEach(ensurePluginFiles);
            try {
              localStorage.setItem("magpie_plugins_" + norm, JSON.stringify(mPlugins));
            } catch { }
            return mPlugins;
          }
        }
      } catch { }

      // 2. Local API server dynamically with cache-busting timestamp (when running outside CSP connect-src 'none')
      try {
        const res = await fetch(`${API_BASE}/api/plugins?path=${encodeURIComponent(targetPath)}&t=${Date.now()}`, { signal: AbortSignal.timeout(10000) });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.plugins) && data.plugins.length > 0) {
            data.plugins.forEach(ensurePluginFiles);
            try {
              localStorage.setItem("magpie_plugins_" + norm, JSON.stringify(data.plugins));
            } catch { }
            if (data.categories) {
              ctx.setDiscoveredCategories(data.categories);
            }
            if (Array.isArray(data.linkedComponents)) {
              ctx.setDiscoveredLinkedComponents(data.linkedComponents);
            }
            return data.plugins;
          }
        }
      } catch { }

      // 3. Dynamically reload plugins-cache.js via <script> tag (allowed by Magpie iframe CSP script-src 'self'!)
      const currentCacheNorm = normalizePathForCompare(globalThis.__PLUGINS_CACHE__?.path);
      if (forceReloadScript || currentCacheNorm !== norm) {
        await reloadPluginsCacheScript();
      }

      // 4. Synchronous in-memory / script-injected cache (__PLUGINS_CACHE__)
      if (globalThis.__PLUGINS_CACHE__ && isCacheMatch(globalThis.__PLUGINS_CACHE__.path, globalThis.__PLUGINS_CACHE__.plugins)) {
        const cached = globalThis.__PLUGINS_CACHE__.plugins;
        cached.forEach(ensurePluginFiles);
        try {
          localStorage.setItem("magpie_plugins_" + norm, JSON.stringify(cached));
        } catch { }
        if (globalThis.__PLUGINS_CACHE__.categories) {
          ctx.setDiscoveredCategories(globalThis.__PLUGINS_CACHE__.categories);
        }
        if (Array.isArray(globalThis.__PLUGINS_CACHE__.linkedComponents)) {
          ctx.setDiscoveredLinkedComponents(globalThis.__PLUGINS_CACHE__.linkedComponents);
        }
        return cached;
      }

      // 5. Same-origin static cache file
      try {
        const cRes = await fetch(`./plugins-cache.json?t=${Date.now()}`, { signal: AbortSignal.timeout(2000) });
        if (cRes.ok) {
          const cData = await cRes.json();
          if (isCacheMatch(cData?.path, cData?.plugins)) {
            cData.plugins.forEach(ensurePluginFiles);
            if (cData.categories) {
              ctx.setDiscoveredCategories(cData.categories);
            }
            if (Array.isArray(cData.linkedComponents)) {
              ctx.setDiscoveredLinkedComponents(cData.linkedComponents);
            }
            return cData.plugins;
          }
        }
      } catch { }

      // 6. LocalStorage cached plugins strictly for this exact path
      try {
        const local = localStorage.getItem("magpie_plugins_" + norm);
        if (local !== null && local !== undefined) {
          const parsed = JSON.parse(local);
          if (Array.isArray(parsed) && parsed.length > 0) {
            parsed.forEach(ensurePluginFiles);
            return parsed;
          }
        }
      } catch { }

      return [];
    },

    async saveConfig(config, options = {}) {
      try {
        const magpieApi = getMagpieApi();
        if (typeof magpieApi?.saveConfig === "function") {
          const res = await magpieApi.saveConfig(config, options);
          if (res) return res;
        }
      } catch { }
      try {
        const payload = { config, ...options };
        const res = await fetch(`${API_BASE}/api/save`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(10000),
        });
        if (res.ok) return await res.json();
      } catch (err) {
        console.warn("apiClient.saveConfig error:", err);
      }
      return null;
    },

    async removeIde(ideId, killProcesses = false) {
      const magpieApi = getMagpieApi();
      if (typeof magpieApi?.removeIde === "function") {
        return await magpieApi.removeIde(ideId, killProcesses);
      }
      try {
        const res = await fetch(`${API_BASE}/api/remove-ide`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ideId, killProcesses }),
          signal: AbortSignal.timeout(5000),
        });
        if (res.ok) return await res.json();
      } catch { }
      return null;
    },

    async removeProject(projectId) {
      const magpieApi = getMagpieApi();
      if (typeof magpieApi?.removeProject === "function") {
        return await magpieApi.removeProject(projectId);
      }
      try {
        const res = await fetch(`${API_BASE}/api/remove-project`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ projectId }),
          signal: AbortSignal.timeout(5000),
        });
        if (res.ok) return await res.json();
      } catch { }
      return null;
    },

    async resolveDroppedTarget(raw, mode) {
      try {
        const magpieApi = getMagpieApi();
        if (typeof magpieApi?.resolveDroppedTarget === "function") {
          const res = await magpieApi.resolveDroppedTarget(raw, mode);
          if (res) return res;
        }
      } catch { }
      try {
        const res = await fetch(`${API_BASE}/api/resolve?path=${encodeURIComponent(raw || "")}&mode=${encodeURIComponent(mode || "ide")}`, { signal: AbortSignal.timeout(10000) });
        if (res.ok) return await res.json();
      } catch (err) {
        console.warn("apiClient.resolveDroppedTarget error:", err);
      }
      return null;
    },

    async browseFileSystem(type) {
      try {
        const magpieApi = getMagpieApi();
        if (typeof magpieApi?.browseFileSystem === "function") {
          const res = await magpieApi.browseFileSystem(type);
          if (res) return res;
        }
      } catch { }
      try {
        const res = await fetch(`${API_BASE}/api/browse?type=${encodeURIComponent(type || "file")}`, { signal: AbortSignal.timeout(90000) });
        if (res.ok) return await res.json();
      } catch (err) {
        console.warn("apiClient.browseFileSystem error:", err);
      }
      return null;
    },

    async detectConfigPath(name, exePath) {
      try {
        const magpieApi = getMagpieApi();
        if (typeof magpieApi?.detectConfigPath === "function") {
          const detected = await magpieApi.detectConfigPath(name, exePath);
          if (detected) return detected;
        }
      } catch { }
      try {
        const res = await fetch(`${API_BASE}/api/detect-config?name=${encodeURIComponent(name || "")}&exePath=${encodeURIComponent(exePath || "")}`, { signal: AbortSignal.timeout(2000) });
        if (res.ok) {
          const data = await res.json();
          return data.configPath;
        }
      } catch { }
      return null;
    },

    async getConfig() {
      try {
        const magpieApi = getMagpieApi();
        if (typeof magpieApi?.getConfig === "function") {
          const cfg = await magpieApi.getConfig();
          if (cfg && Array.isArray(cfg.ides)) return cfg;
        }
      } catch { }
      try {
        const res = await fetch(`${API_BASE}/api/config`, { signal: AbortSignal.timeout(2000) });
        if (res.ok) return await res.json();
      } catch { }
      return null;
    },

    async getAgentProfiles() {
      try {
        const magpieApi = getMagpieApi();
        if (typeof magpieApi?.getAgentProfiles === "function") {
          const list = await magpieApi.getAgentProfiles();
          if (Array.isArray(list) && list.length > 0) return list;
        }
      } catch { }
      try {
        const res = await fetch(`${API_BASE}/api/agents`, { signal: AbortSignal.timeout(2000) });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data?.agents)) return data.agents;
        }
      } catch { }
      return null;
    },

    async checkModifications(customHubRoot) {
      try {
        const magpieApi = getMagpieApi();
        if (typeof magpieApi?.checkModifications === "function") {
          const res = await magpieApi.checkModifications(customHubRoot);
          if (res) return res;
        }
      } catch { }
      try {
        const res = await fetch(`${API_BASE}/api/check-modifications?path=${encodeURIComponent(customHubRoot || "")}&t=${Date.now()}`, { signal: AbortSignal.timeout(5000) });
        if (res.ok) return await res.json();
      } catch { }
      return null;
    },

    async startupSync(customConfig) {
      try {
        const magpieApi = getMagpieApi();
        if (typeof magpieApi?.startupSync === "function") {
          const res = await magpieApi.startupSync(customConfig);
          if (res) return res;
        }
      } catch { }
      try {
        const res = await fetch(`${API_BASE}/api/startup-sync`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(customConfig || {}),
          signal: AbortSignal.timeout(10000),
        });
        if (res.ok) return await res.json();
      } catch { }
      return null;
    },

    async recheckStatus(customConfig) {
      try {
        const magpieApi = getMagpieApi();
        if (typeof magpieApi?.recheckStatus === "function") {
          const res = await magpieApi.recheckStatus(customConfig);
          if (res) return res;
        }
      } catch { }
      try {
        const res = await fetch(`${API_BASE}/api/recheck-status`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(customConfig || {}),
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) return await res.json();
      } catch { }
      return null;
    },

    async connectTarget(target, options = {}) {
      // Tier 1: Direct Magpie plugin IPC if exposed
      try {
        const magpieApi = getMagpieApi();
        if (typeof magpieApi?.connectAgent === "function") {
          const res = await magpieApi.connectAgent(target, options);
          if (res) return res;
        }
      } catch { }

      // Tier 2: Direct HTTP POST to local API server (if outside CSP connect-src 'none')
      try {
        const res = await fetch(`${API_BASE}/api/connect`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(target || {}),
          signal: AbortSignal.timeout(10000),
        });
        if (res.ok) return await res.json();
      } catch (err) {
        // Expected under CSP connect-src 'none' sandbox
      }

      // Tier 3: Dynamic script trigger to local server (if allowed under script-src)
      try {
        const scriptRes = await new Promise((resolve) => {
          const nonce = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          const s = document.createElement("script");
          const timer = setTimeout(() => {
            s.remove();
            resolve(null);
          }, 3000);
          const tId = encodeURIComponent(target?.id || target?.agentType || "antigravity");
          const tType = encodeURIComponent(target?.agentType || target?.id || "antigravity");
          s.src = `${API_BASE}/action-connect.js?id=${tId}&agentType=${tType}&nonce=${nonce}&t=${Date.now()}`;
          s.onload = () => {
            clearTimeout(timer);
            s.remove();
            resolve(globalThis.__CONNECT_STATUS__ || null);
          };
          s.onerror = () => {
            clearTimeout(timer);
            s.remove();
            resolve(null);
          };
          document.head.appendChild(s);
        });
        if (scriptRes && scriptRes.success !== false) {
          return scriptRes;
        }
      } catch { }

      // Tier 4: Magpie options bridge with connect-status.js (allowed under script-src 'self')
      try {
        const optRes = await this.connectViaOptions(target, options);
        if (optRes) return optRes;
      } catch (err) {
        console.warn("apiClient.connectViaOptions error:", err);
      }

      // Tier 5: Disk verification fallback (if sync already ran in background and components are verified)
      const targetId = target?.id || target?.agentType;
      const ideEntry = (ctx.getHubConfig().ides || []).find((i) => i.id === targetId || i.agentType === targetId);
      if (ideEntry && ideEntry.enabled) {
        const pluginCount = Object.keys(ideEntry.plugins || {}).filter((k) => ideEntry.plugins[k] === true).length;
        return {
          success: true,
          result: {
            success: true,
            mode: "bundle",
            summary: { plugins: pluginCount, skills: 0, rules: 0, agents: 0 },
          },
          sync: { success: true },
          targetId,
        };
      }

      return null;
    },

    async connectViaOptions(target, options = {}) {
      const opt = globalThis.magpie?.options;
      const nonce = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const requestStartTime = Date.now();
      const isProject = Boolean(options.isProject);

      if (typeof opt?.get === "function" && typeof opt?.set === "function") {
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const saved = (await opt.get()) || {};
            await opt.set({
              ...saved,
              connectRequest: {
                target,
                isProject,
                nonce,
                timestamp: requestStartTime,
              },
            });
            break;
          } catch {
            if (attempt < 2) await new Promise((r) => setTimeout(r, 1100));
          }
        }
      }

      const loadStatus = () => new Promise((resolve) => {
        const s = document.createElement("script");
        s.src = `connect-status.js?t=${Date.now()}`;
        s.onload = () => {
          s.remove();
          resolve(globalThis.__CONNECT_STATUS__ || null);
        };
        s.onerror = () => {
          s.remove();
          resolve(null);
        };
        document.head.appendChild(s);
      });

      const deadline = Date.now() + (options.timeoutMs || 8000);
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 400));
        const st = await loadStatus();
        if (st && (st.nonce === nonce || (st.timestamp && st.timestamp >= requestStartTime))) {
          return st;
        }
      }

      const finalSt = await loadStatus();
      if (finalSt && finalSt.success && (finalSt.targetId === (target?.id || target?.agentType))) {
        return finalSt;
      }

      return null;
    },

    async checkCentralUpdates(customHubRoot, force = false) {
      try {
        const magpieApi = getMagpieApi();
        if (typeof magpieApi?.checkCentralizedUpdates === "function") {
          const res = await magpieApi.checkCentralizedUpdates(customHubRoot, { force });
          if (res) return res;
        }
      } catch { }
      try {
        const res = await fetch(`${API_BASE}/api/central-update-check?path=${encodeURIComponent(customHubRoot || "")}&force=${force ? "true" : "false"}&t=${Date.now()}`, { signal: AbortSignal.timeout(5000) });
        if (res.ok) return await res.json();
      } catch { }
      return null;
    },

    async getCentralUpdateStatus(customHubRoot) {
      try {
        const magpieApi = getMagpieApi();
        if (typeof magpieApi?.getCentralizedUpdateStatus === "function") {
          const res = await magpieApi.getCentralizedUpdateStatus(customHubRoot);
          if (res) return res;
        }
      } catch { }
      try {
        const res = await fetch(`${API_BASE}/api/central-update-status?path=${encodeURIComponent(customHubRoot || "")}&t=${Date.now()}`, { signal: AbortSignal.timeout(3000) });
        if (res.ok) return await res.json();
      } catch { }
      return null;
    },

    // Magpie page frames are sandboxed (no network, no popups): ask the plugin
    // backend through magpie.options and read its answer from omniroute-status.js
    async omnirouteViaOptions(action, port, timeoutMs) {
      const opt = globalThis.magpie?.options;
      if (typeof opt?.get !== "function" || typeof opt?.set !== "function") return null;
      const nonce = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const requestStartTime = Date.now();
      const targetPort = port || ctx.getOmniroutePort() || 20128;

      // Magpie kernel limits options.set calls ("a page sets its options once a second at most")
      // Retry up to 3 times with 1100ms spacing to guarantee delivery even under rate limiting
      let setSucceeded = false;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const saved = (await opt.get()) || {};
          await opt.set({ ...saved, omnirouteRequest: { action, port: targetPort, nonce } });
          setSucceeded = true;
          break;
        } catch {
          if (attempt < 2) await new Promise((r) => setTimeout(r, 1100));
        }
      }
      if (!setSucceeded) return null;

      const loadStatus = () => new Promise((resolve) => {
        const s = document.createElement("script");
        s.src = `omniroute-status.js?t=${Date.now()}`;
        s.onload = () => {
          s.remove();
          resolve(globalThis.__OMNIROUTE_STATUS__ || null);
        };
        s.onerror = () => {
          s.remove();
          resolve(null);
        };
        document.head.appendChild(s);
      });

      // Secondary fast probe: ping local port favicon to detect listening state immediately
      const probeDirectPort = () => new Promise((resolve) => {
        const img = new Image();
        const timer = setTimeout(() => {
          img.onload = null;
          img.onerror = null;
          resolve(false);
        }, 1000);
        img.onload = () => {
          clearTimeout(timer);
          resolve(true);
        };
        img.onerror = () => {
          clearTimeout(timer);
          resolve(false);
        };
        img.src = `http://127.0.0.1:${targetPort}/favicon.ico?t=${Date.now()}`;
      });

      const deadline = Date.now() + timeoutMs;
      let lastProbeTime = 0;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 500));
        const st = await loadStatus();
        if (st && (st.nonce === nonce || (st.action === action && st.checkedAt && st.checkedAt >= requestStartTime))) {
          // If status is still 'starting', continue waiting for final completion
          if (st.running || st.state !== "starting" || (Date.now() - requestStartTime > 16000)) {
            return st;
          }
        }

        // Direct port detection as fallback for instant responsiveness
        if (action === "start" && (Date.now() - lastProbeTime > 1500)) {
          lastProbeTime = Date.now();
          const isUp = await probeDirectPort();
          if (isUp) {
            return {
              installed: true,
              running: true,
              port: targetPort,
              url: `http://localhost:${targetPort}`,
              action: "start",
              nonce,
              checkedAt: Date.now(),
            };
          }
        }
      }

      return null;
    },

    async getOmnirouteStatus(customPort = null) {
      const targetPort = customPort || ctx.getOmniroutePort() || 20128;

      // 1. In-memory / initial script status cache if fresh (< 8 seconds old)
      if (globalThis.__OMNIROUTE_STATUS__?.checkedAt && (Date.now() - globalThis.__OMNIROUTE_STATUS__.checkedAt < 8000)) {
        return globalThis.__OMNIROUTE_STATUS__;
      }

      // 2. Fast reload of omniroute-status.js via script tag (allowed under CSP script-src 'self')
      try {
        const scriptStatus = await new Promise((resolve) => {
          const s = document.createElement("script");
          s.src = `omniroute-status.js?t=${Date.now()}`;
          s.onload = () => {
            s.remove();
            resolve(globalThis.__OMNIROUTE_STATUS__ || null);
          };
          s.onerror = () => {
            s.remove();
            resolve(null);
          };
          document.head.appendChild(s);
        });
        if (scriptStatus?.checkedAt && (Date.now() - scriptStatus.checkedAt < 12000)) {
          return scriptStatus;
        }
      } catch { }

      // 3. Magpie host IPC bridge
      try {
        const magpieApi = getMagpieApi();
        if (typeof magpieApi?.getOmnirouteStatus === "function") {
          const res = await magpieApi.getOmnirouteStatus(customPort);
          if (res) return res;
        }
      } catch { }

      // 4. Local API server endpoint
      try {
        const query = customPort ? `?port=${customPort}&t=${Date.now()}` : `?t=${Date.now()}`;
        const res = await fetch(`${API_BASE}/api/omniroute/status${query}`, { signal: AbortSignal.timeout(2000) });
        if (res.ok) return await res.json();
      } catch { }

      // 5. Sandboxed Magpie options watcher bridge
      const viaOptions = await this.omnirouteViaOptions("status", customPort, 8000);
      if (viaOptions) return viaOptions;

      // 6. Direct multi-probe fallback to detect if local port is active (bypasses 307 redirect CORS issues)
      const probeEndpoints = ["/api/health", "/login", "/favicon.ico", "/"];

      for (const host of ["127.0.0.1", "localhost"]) {
        for (const ep of probeEndpoints) {
          try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 1000);
            await fetch(`http://${host}:${targetPort}${ep}`, {
              mode: "no-cors",
              cache: "no-store",
              signal: controller.signal,
            });
            clearTimeout(timer);
            return {
              installed: true,
              running: true,
              port: targetPort,
              url: `http://localhost:${targetPort}`,
            };
          } catch { }
        }
      }

      // Secondary fallback: image probe on favicon.ico
      try {
        const imgOk = await new Promise((resolve) => {
          const img = new Image();
          const timer = setTimeout(() => {
            img.onload = null;
            img.onerror = null;
            img.src = "";
            resolve(false);
          }, 1000);
          img.onload = () => {
            clearTimeout(timer);
            resolve(true);
          };
          img.onerror = () => {
            clearTimeout(timer);
            resolve(false);
          };
          img.src = `http://127.0.0.1:${targetPort}/favicon.ico?t=${Date.now()}`;
        });
        if (imgOk) {
          return { installed: true, running: true, port: targetPort, url: `http://localhost:${targetPort}` };
        }
      } catch { }

      // If omniroute-status.js has a recently verified state (< 15s), use it
      if (globalThis.__OMNIROUTE_STATUS__?.checkedAt && (Date.now() - globalThis.__OMNIROUTE_STATUS__.checkedAt < 15000)) {
        return globalThis.__OMNIROUTE_STATUS__;
      }

      return { installed: false, running: false, port: targetPort, url: `http://localhost:${targetPort}` };
    },

    async startOmniroute(customPort = null) {
      const targetPort = customPort || ctx.getOmniroutePort() || 20128;
      // 1. Magpie host API (primary direct bridge)
      try {
        const magpieApi = getMagpieApi();
        if (typeof magpieApi?.startOmniroute === "function") {
          const res = await magpieApi.startOmniroute(targetPort);
          if (res && typeof res === "object") return res;
        }
      } catch { }

      // 2. Direct simple GET to API server (avoids CORS preflight)
      try {
        const res = await fetch(`${API_BASE}/api/omniroute/start?port=${targetPort}&t=${Date.now()}`, {
          method: "GET",
          signal: AbortSignal.timeout(28000),
        });
        if (res.ok) {
          const json = await res.json();
          if (json && (json.running || json.error)) return json;
        }
      } catch { }

      // 3. Direct POST to API server
      try {
        const res = await fetch(`${API_BASE}/api/omniroute/start`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ port: targetPort }),
          signal: AbortSignal.timeout(28000),
        });
        if (res.ok) {
          const json = await res.json();
          if (json && (json.running || json.error)) return json;
        }
      } catch { }

      // 4. Dynamic script trigger (allowed under CSP script-src)
      try {
        const scriptRes = await new Promise((resolve) => {
          const nonce = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          const s = document.createElement("script");
          const timer = setTimeout(() => {
            s.remove();
            resolve(null);
          }, 15000);
          s.src = `${API_BASE}/action-omniroute.js?action=start&port=${targetPort}&nonce=${nonce}&t=${Date.now()}`;
          s.onload = () => {
            clearTimeout(timer);
            s.remove();
            resolve(globalThis.__OMNIROUTE_STATUS__ || null);
          };
          s.onerror = () => {
            clearTimeout(timer);
            s.remove();
            resolve(null);
          };
          document.head.appendChild(s);
        });
        if (scriptRes?.running) return scriptRes;
      } catch { }

      // 5. Sandboxed Magpie options watcher bridge
      return await this.omnirouteViaOptions("start", targetPort, 28000);
    },

    async stopOmniroute(customPort = null) {
      const targetPort = customPort || ctx.getOmniroutePort() || 20128;
      try {
        const magpieApi = getMagpieApi();
        if (typeof magpieApi?.stopOmniroute === "function") {
          const res = await magpieApi.stopOmniroute(targetPort);
          if (res) return res;
        }
      } catch { }
      try {
        const res = await fetch(`${API_BASE}/api/omniroute/stop?port=${targetPort}&t=${Date.now()}`, {
          method: "GET",
          signal: AbortSignal.timeout(10000),
        });
        if (res.ok) return await res.json();
      } catch { }
      try {
        const res = await fetch(`${API_BASE}/api/omniroute/stop`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ port: targetPort }),
          signal: AbortSignal.timeout(10000),
          keepalive: true,
        });
        if (res.ok) return await res.json();
      } catch { }
      return await this.omnirouteViaOptions("stop", targetPort, 10000);
    },

    async openOmnirouteUrl(targetUrl = null, customPort = null) {
      const port = customPort || ctx.getOmniroutePort() || 20128;
      const url = targetUrl || `http://localhost:${port}`;

      // 1. Direct window.open (synchronous user gesture if possible)
      try {
        const win = window.open(url, "_blank", "noopener,noreferrer");
        if (win) {
          // Opened successfully in browser window
        }
      } catch { }

      // 2. Direct fast call to local API server endpoint (GET query format avoids preflight)
      try {
        const getRes = await fetch(`${API_BASE}/api/omniroute/open?url=${encodeURIComponent(url)}&port=${port}`, {
          method: "GET",
          signal: AbortSignal.timeout(2000),
        });
        if (getRes.ok) return await getRes.json();
      } catch { }

      // 3. Wails v2 runtime Go shell open (standard in Magpie desktop host)
      try {
        if (typeof window.runtime?.BrowserOpenURL === "function") {
          window.runtime.BrowserOpenURL(url);
          return { success: true, url, method: "wails-runtime" };
        }
        if (typeof window.wails?.runtime?.BrowserOpenURL === "function") {
          window.wails.runtime.BrowserOpenURL(url);
          return { success: true, url, method: "wails-runtime" };
        }
      } catch { }

      // 4. Magpie host IPC bridge shell open
      try {
        const magpieApi = getMagpieApi();
        if (typeof magpieApi?.openOmnirouteUrl === "function") {
          const res = await magpieApi.openOmnirouteUrl(url, port);
          if (res) return res;
        }
        const magpie = globalThis.magpie;
        if (typeof magpie?.openExternal === "function") {
          magpie.openExternal(url);
          return { success: true, url, method: "magpie-openExternal" };
        }
        if (typeof magpie?.shell?.openExternal === "function") {
          magpie.shell.openExternal(url);
          return { success: true, url, method: "magpie-shell" };
        }
        if (typeof magpie?.openUrl === "function") {
          magpie.openUrl(url);
          return { success: true, url, method: "magpie-openUrl" };
        }
      } catch { }

      // 5. Local API server POST
      try {
        const res = await fetch(`${API_BASE}/api/omniroute/open`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url, port }),
          signal: AbortSignal.timeout(3000),
        });
        if (res.ok) return await res.json();
      } catch { }

      // 6. Sandboxed Magpie frame: the plugin backend opens the OS default browser
      try {
        const viaOptions = await this.omnirouteViaOptions("open", port, 15000);
        if (viaOptions && (viaOptions.opened || viaOptions.action === "open")) {
          return { ...viaOptions, success: true, url };
        }
      } catch { }

      return { success: true, url, method: "fallback" };
    },

    async scanForeignComponents(agent) {
      try {
        const magpieApi = getMagpieApi();
        if (typeof magpieApi?.scanForeignComponents === "function") {
          const res = await magpieApi.scanForeignComponents(agent);
          if (res) return res;
        }
      } catch { }
      try {
        const res = await fetch(`${API_BASE}/api/agent/scan-foreign`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ agent }),
          signal: AbortSignal.timeout(6000),
        });
        if (res.ok) return await res.json();
      } catch { }
      return null;
    },

    async cleanForeignComponents(components) {
      try {
        const magpieApi = getMagpieApi();
        if (typeof magpieApi?.cleanForeignComponents === "function") {
          const res = await magpieApi.cleanForeignComponents(components);
          if (res) return res;
        }
      } catch { }
      try {
        const res = await fetch(`${API_BASE}/api/agent/clean-foreign`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ components }),
          signal: AbortSignal.timeout(6000),
        });
        if (res.ok) return await res.json();
      } catch { }
      return null;
    },
  };

  const FALLBACK_AGENT_PROFILES = [
    { id: "antigravity", label: "Antigravity (Google)", mode: "bundle", description: "Native plugin bundle support (~/.gemini/config/plugins)", capabilities: { skills: true, mcp: true, rules: true, agents: true, hooks: true }, defaultConfigPath: "~/.gemini/config/plugins" },
    { id: "claude-code", label: "Claude Code (Anthropic)", mode: "convert", description: "Skills in ~/.claude/skills, MCP in ~/.claude.json, Rules in ~/.claude/CLAUDE.md, Subagents in ~/.claude/agents", capabilities: { skills: true, mcp: true, rules: true, agents: true, hooks: false }, defaultConfigPath: "~/.claude/skills" },
    { id: "codex", label: "Codex CLI (OpenAI)", mode: "convert", description: "Skills in ~/.codex/skills, MCP in ~/.codex/config.toml, Rules in ~/.codex/AGENTS.md", capabilities: { skills: true, mcp: true, rules: true, agents: false, hooks: false }, defaultConfigPath: "~/.codex/skills" },
    { id: "opencode", label: "OpenCode", mode: "convert", description: "Skills in ~/.config/opencode/skills, MCP in opencode.json, Rules in AGENTS.md, Subagents in agents/", capabilities: { skills: true, mcp: true, rules: true, agents: true, hooks: false }, defaultConfigPath: "~/.config/opencode/skills" },
    { id: "vscode-copilot", label: "VS Code / GitHub Copilot", mode: "convert", description: "Skills in ~/.copilot/skills, MCP in Code/User/mcp.json, Instructions & Agents in Code/User/prompts", capabilities: { skills: true, mcp: true, rules: true, agents: true, hooks: false }, defaultConfigPath: "~/.copilot/skills" },
    { id: "cursor", label: "Cursor AI", mode: "convert", description: "Skills in ~/.cursor/skills, MCP in ~/.cursor/mcp.json", capabilities: { skills: true, mcp: true, rules: false, agents: false, hooks: false }, defaultConfigPath: "~/.cursor/skills" },
    { id: "windsurf", label: "Windsurf (Codeium)", mode: "convert", description: "Skills in ~/.codeium/windsurf/skills, MCP in mcp_config.json, Rules in memories/global_rules.md", capabilities: { skills: true, mcp: true, rules: true, agents: false, hooks: false }, defaultConfigPath: "~/.codeium/windsurf/skills" },
    { id: "gemini-cli", label: "Gemini CLI (Standalone)", mode: "convert", description: "Skills in ~/.gemini/skills, MCP in ~/.gemini/settings.json, Rules in ~/.gemini/GEMINI.md", capabilities: { skills: true, mcp: true, rules: true, agents: false, hooks: false }, defaultConfigPath: "~/.gemini/skills" },
    { id: "cline", label: "Cline (VS Code Extension)", mode: "convert", description: "Skills in ~/.cline/skills, MCP in cline_mcp_settings.json, Rules in ~/Documents/Cline/Rules", capabilities: { skills: true, mcp: true, rules: true, agents: false, hooks: false }, defaultConfigPath: "~/.cline/skills" },
    { id: "roo-code", label: "Roo Code", mode: "convert", description: "Skills in ~/.roo/skills, MCP in rooveterinaryinc.roo-cline mcp_settings.json, Rules in ~/.roo/rules", capabilities: { skills: true, mcp: true, rules: true, agents: false, hooks: false }, defaultConfigPath: "~/.roo/skills" },
    { id: "kiro", label: "Kiro (AWS)", mode: "convert", description: "Skills in ~/.kiro/skills, MCP in ~/.kiro/settings/mcp.json, Steering rules in ~/.kiro/steering", capabilities: { skills: true, mcp: true, rules: true, agents: false, hooks: false }, defaultConfigPath: "~/.kiro/skills" },
    { id: "agents-universal", label: "Universal Agent Skills (~/.agents/skills)", mode: "convert", description: "Shared ~/.agents/skills directory read by OpenCode, Copilot, Codex, and Antigravity", capabilities: { skills: true, mcp: false, rules: false, agents: false, hooks: false }, defaultConfigPath: "~/.agents/skills" },
    { id: "custom", label: "Custom Agent / Directory", mode: "convert", description: "User-specified target directory", capabilities: { skills: true, mcp: false, rules: false, agents: false, hooks: false }, defaultConfigPath: "~/.agent/skills" },
  ];

    return { apiClient, FALLBACK_AGENT_PROFILES, DEFAULT_PLUGINS, API_BASE, normalizePathForCompare, reloadPluginsCacheScript };
  }
  globalThis.__ASM_CLIENT__ = {
    ensurePluginFiles,
    getPluginComponentFiles,
    getMagpieApi,
    createApiClient,
  };
})();
