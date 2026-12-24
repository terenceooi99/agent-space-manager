// D:\Software\Magpie\agent-space-manager\page\app.js
// Universal Agent Space Manager with Draggable Reordering, Project Forking, and Dropzones

(async () => {
  const $ = (id) => document.getElementById(id);

  // Default configuration state
  const DEFAULTS = {
    hubRoot: "",
    smartMiddleware: { enabled: true, maxTools: 96 },
    ides: null,
    projects: [],
  };

  const {
    ensurePluginFiles,
    getPluginComponentFiles,
    getMagpieApi,
    createApiClient,
  } = globalThis.__ASM_CLIENT__;

  // Non-blocking toast notifications (Desktop WebView2 Dialog Safety Invariant)
  function showToast(message, type = "info", duration = 4000, options = {}) {
    try {
      let container = $("toastContainer");
      if (!container) {
        container = document.createElement("div");
        container.id = "toastContainer";
        container.style.cssText = "position: fixed; bottom: 20px; right: 20px; z-index: 99999; display: flex; flex-direction: column; gap: 8px; pointer-events: none;";
        document.body.appendChild(container);
      }
      const toast = document.createElement("div");
      toast.className = `toast toast-${type}`;
      const bg = type === "error" ? "#dc2626" : type === "success" ? "#16a34a" : "#2563eb";
      toast.style.cssText = `background: ${bg}; color: #ffffff; padding: 10px 16px; border-radius: 6px; font-size: 13px; font-weight: 500; box-shadow: 0 4px 12px rgba(0,0,0,0.25); pointer-events: auto; transition: opacity 0.3s ease, transform 0.3s ease; opacity: 0; transform: translateY(8px); display: flex; align-items: center; gap: 8px;`;

      const isOmniroute = options.noEmoji === true || String(message || "").toLowerCase().includes("omniroute");
      let iconHtml = "";
      if (!isOmniroute) {
        const icon = type === "error" ? "⚠️" : type === "success" ? "✓" : "ℹ️";
        iconHtml = `<span>${icon}</span>`;
      }
      toast.innerHTML = `${iconHtml}<span>${escapeHtml(message)}</span>`;
      container.appendChild(toast);

      requestAnimationFrame(() => {
        toast.style.opacity = "1";
        toast.style.transform = "translateY(0)";
      });

      setTimeout(() => {
        toast.style.opacity = "0";
        toast.style.transform = "translateY(8px)";
        setTimeout(() => {
          toast.remove();
          if (container.children.length === 0) container.remove();
        }, 300);
      }, duration);
    } catch (err) {
      console.warn("Toast error:", err);
    }
  }

  // Zero hardcoded plugins - always discovered dynamically from active filesystem
  const {
    apiClient,
    FALLBACK_AGENT_PROFILES,
    DEFAULT_PLUGINS,
    API_BASE,
    normalizePathForCompare,
    reloadPluginsCacheScript,
  } = createApiClient({
    getHubConfig: () => hubConfig,
    getOmniroutePort: () => omniroutePort,
    computeEffectiveHubPath: () => computeEffectiveHubPath(),
    setDiscoveredCategories: (v) => { discoveredCategories = v; },
    setDiscoveredLinkedComponents: (v) => { discoveredLinkedComponents = v; },
  });

  let agentProfiles = [...FALLBACK_AGENT_PROFILES];
  let lastSyncByIde = {};
  let verifiedStatusByIde = {};
  let verifiedStatusByProject = {};

  let hubConfig = { ...DEFAULTS };
  let discoveredPlugins = [];
  let discoveredCategories = { plugins: [], mcps: [], hooks: [], skills: [], agents: [], rules: [] };
  let discoveredLinkedComponents = [];
  let omniroutePort = 20128;
  let isOmnirouteRunning = false;
  let expandedFiles = new Set();
  let allFilesExpanded = false;
  let activeCategoryTab = "all";
  let categorySearchFilter = "";
  let currentSelection = { type: "ide", id: "antigravity" };
  const pendingConnectTargets = new Set();
  let storageModifiedPending = false;
  let lastKnownStorageHash = "";
  let isCheckingStorageMods = false;
  const DEFAULT_CONNECT_HINT = 'Toggle components to configure preferences. Click "Connect" to link and synchronize components with the active target agent.';
  const PENDING_CONNECT_HINT = 'Click "Connect". Manually restart active target agent.';

  function getSelectionKey() {
    return `${currentSelection.type}:${currentSelection.id}`;
  }

  function updateConnectPendingUI() {
    const isDirty = storageModifiedPending || pendingConnectTargets.has(getSelectionKey());
    const btn = $("connectBtn");
    const hint = $("connectHintText");
    if (btn) btn.classList.toggle("needs-connect", isDirty);
    if (hint) {
      hint.classList.toggle("needs-connect", isDirty);
      hint.textContent = isDirty ? PENDING_CONNECT_HINT : DEFAULT_CONNECT_HINT;
    }
  }

  async function checkStorageModificationsForConnect() {
    if (isCheckingStorageMods) return;
    isCheckingStorageMods = true;
    try {
      const effective = computeEffectiveHubPath();
      const targetPath = effective?.path || "";
      let hasChanges = false;
      let currentHash = "";

      const res = await apiClient.checkModifications(targetPath);
      if (res && typeof res === "object") {
        hasChanges = Boolean(res.hasChanges && !res.diff?.isInitial);
        currentHash = res.currentSnapshot?.hash || "";
      } else {
        // CSP sandbox fallback: reload plugins-cache.js written by background watcher
        await reloadPluginsCacheScript();
        const cache = globalThis.__PLUGINS_CACHE__;
        if (cache && typeof cache === "object") {
          hasChanges = Boolean(cache.storageModified);
          currentHash = cache.storageHash || "";
        }
      }

      if (hasChanges) {
        const hashChanged = Boolean(currentHash && currentHash !== lastKnownStorageHash);
        const wasPending = storageModifiedPending;
        storageModifiedPending = true;
        updateConnectPendingUI();
        if (!wasPending || hashChanged) {
          lastKnownStorageHash = currentHash || lastKnownStorageHash;
          await reloadPluginsFromHub(true);
          renderAll();
        }
      } else if (currentHash) {
        lastKnownStorageHash = currentHash;
      }
    } catch { } finally {
      isCheckingStorageMods = false;
    }
  }
  let autoSyncTimer = null;
  let draggedItem = null;

  const statusCheckingUI = {
    show(stepText = "Auditing connected agents & enabled plugins...", pct = 25) {
      const modal = $("statusCheckingModal");
      if (!modal) return;
      modal.style.display = "flex";
      if ($("statusCheckingTitle")) $("statusCheckingTitle").textContent = "Checking Component Status...";
      if ($("statusCheckingStep")) $("statusCheckingStep").textContent = stepText;
      if ($("statusCheckingPct")) $("statusCheckingPct").textContent = `${pct}%`;
      if ($("statusCheckingProgressBar")) $("statusCheckingProgressBar").style.width = `${pct}%`;
      if ($("statusCheckingSummary")) $("statusCheckingSummary").style.display = "none";
      if ($("btnDoneStatusCheck")) $("btnDoneStatusCheck").style.display = "none";
      if ($("btnBackgroundStatusCheck")) $("btnBackgroundStatusCheck").style.display = "inline-block";
      if ($("statusCheckingSpinner")) $("statusCheckingSpinner").style.display = "inline-block";
      if ($("statusCheckingFooterNote")) $("statusCheckingFooterNote").textContent = "Checking status dots in background...";

      this.renderAgentItems();
    },

    update(stepText, pct) {
      const modal = $("statusCheckingModal");
      if (!modal || modal.style.display !== "flex") return;
      if (stepText && $("statusCheckingStep")) $("statusCheckingStep").textContent = stepText;
      if (pct !== undefined) {
        if ($("statusCheckingPct")) $("statusCheckingPct").textContent = `${pct}%`;
        if ($("statusCheckingProgressBar")) $("statusCheckingProgressBar").style.width = `${pct}%`;
      }
      this.renderAgentItems();
    },

    finish(summaryText = "Status Check Complete! Verified all enabled plugins.") {
      const modal = $("statusCheckingModal");
      if (!modal || modal.style.display !== "flex") return;
      if ($("statusCheckingTitle")) $("statusCheckingTitle").textContent = "Component Status Verified";
      if ($("statusCheckingStep")) $("statusCheckingStep").textContent = "✓ Status verification complete";
      if ($("statusCheckingPct")) $("statusCheckingPct").textContent = "100%";
      if ($("statusCheckingProgressBar")) $("statusCheckingProgressBar").style.width = "100%";
      if ($("statusCheckingSpinner")) $("statusCheckingSpinner").style.display = "none";
      if ($("statusCheckingSummary")) {
        $("statusCheckingSummary").style.display = "block";
        $("statusCheckingSummary").innerHTML = `<strong>Status Check Complete!</strong> ${escapeHtml(summaryText)}`;
      }
      if ($("statusCheckingFooterNote")) $("statusCheckingFooterNote").textContent = "All component status dots up to date.";
      if ($("btnDoneStatusCheck")) $("btnDoneStatusCheck").style.display = "inline-block";
      if ($("btnBackgroundStatusCheck")) $("btnBackgroundStatusCheck").style.display = "none";

      this.renderAgentItems();

      setTimeout(() => {
        if (modal.style.display === "flex") {
          modal.style.display = "none";
        }
      }, 1200);
    },

    hide() {
      const modal = $("statusCheckingModal");
      if (modal) modal.style.display = "none";
    },

    renderAgentItems() {
      const container = $("statusCheckingAgentList");
      if (!container) return;
      const agents = (hubConfig.ides || []).filter((i) => i && i.enabled !== false);
      if (agents.length === 0) {
        container.innerHTML = `<div style="color:var(--magpie-muted); padding:4px;">No connected agents to verify.</div>`;
        return;
      }

      container.innerHTML = agents.map((ide) => {
        const enabledCount = Object.values(ide.plugins || {}).filter((v) => v === true).length;
        const verifiedMap = verifiedStatusByIde[ide.id] || {};
        const isVerified = Object.keys(verifiedMap).length > 0;
        const statusBadge = isVerified
          ? `<span style="font-size:10.5px; padding:2px 8px; border-radius:4px; background:rgba(34,197,94,0.15); color:#22c55e; font-weight:600;">🟢 Verified</span>`
          : `<span style="font-size:10.5px; padding:2px 8px; border-radius:4px; background:rgba(96,165,250,0.15); color:#60a5fa; font-weight:600;">Checking...</span>`;
        return `
          <div style="display:flex; justify-content:space-between; align-items:center; padding:6px 10px; border-radius:6px; background:var(--magpie-surface-alt, rgba(255,255,255,0.02)); border:1px solid var(--magpie-border, #333);">
            <div>
              <span style="font-weight:600;">${escapeHtml(ide.name || ide.id)}</span>
              <span style="font-size:11px; color:var(--magpie-muted); margin-left:6px;">(${enabledCount} enabled plugins)</span>
            </div>
            ${statusBadge}
          </div>
        `;
      }).join("");
    }
  };

  // 1. Handshake with Magpie bridge safely
  try {
    if (globalThis.magpie?.ready) {
      await Promise.race([
        globalThis.magpie.ready,
        new Promise((resolve) => setTimeout(resolve, 800)),
      ]);
    }
  } catch (err) {
    console.warn("Magpie bridge handshake timeout/skip:", err);
  }

  // 2. Read saved config from local API server first
  try {
    const backendConfig = await apiClient.getConfig();
    if (backendConfig?.ides && Array.isArray(backendConfig.ides)) {
      hubConfig = backendConfig;
    }
  } catch (err) {
    console.warn("Failed to load hubConfig from API server:", err);
  }

  // 3. Read saved options from Magpie
  try {
    if (globalThis.magpie?.options?.get) {
      const saved = await globalThis.magpie.options.get();
      if (saved && typeof saved === "object") {
        if (saved.hubConfig) hubConfig = saved.hubConfig;
        if (saved.smartMiddlewareEnabled !== undefined) {
          if (!hubConfig.smartMiddleware) hubConfig.smartMiddleware = {};
          hubConfig.smartMiddleware.enabled = Boolean(saved.smartMiddlewareEnabled);
        }
        if (saved.maxTools !== undefined && Number.isInteger(saved.maxTools)) {
          if (!hubConfig.smartMiddleware) hubConfig.smartMiddleware = {};
          hubConfig.smartMiddleware.maxTools = saved.maxTools;
        }
        if (saved.toolsRoot !== undefined) {
          hubConfig.hubRoot = saved.toolsRoot;
        }
      }
    }
  } catch (err) {
    console.warn("Failed to load options from Magpie:", err);
  }

  // Read from localStorage fallback
  try {
    const local = localStorage.getItem("magpie_agent_space_config");
    if (local && !Array.isArray(hubConfig.ides)) {
      const parsed = JSON.parse(local);
      if (parsed?.ides) hubConfig = parsed;
    }
  } catch { }

  // Ensure default Antigravity IDE is present ONLY on first run if ides was never configured
  if (!Array.isArray(hubConfig.ides)) {
    hubConfig.ides = [
      {
        id: "antigravity",
        name: "Antigravity (Google Gemini)",
        agentType: "antigravity",
        exePath: "",
        configPath: "",
        enabled: true,
        plugins: {},
      },
    ];
  }

  // 4. Query live agent profiles and plugins from active storage path
  try {
    const liveProfiles = await apiClient.getAgentProfiles();
    if (Array.isArray(liveProfiles) && liveProfiles.length > 0) {
      agentProfiles = liveProfiles;
    }
  } catch { }
  await reloadPluginsFromHub();

  // 4b. On startup: check for modification difference in Components Storage Path and recheck status dots for each enabled plugin in each connected agent!
  let startupSyncResult = null;
  statusCheckingUI.show("Auditing connected agents & enabled plugin status dots...", 25);
  try {
    startupSyncResult = await apiClient.startupSync(hubConfig);
    statusCheckingUI.update("Inspecting component files & directories on disk...", 75);
    if (startupSyncResult?.statusByIde) {
      verifiedStatusByIde = startupSyncResult.statusByIde;
    }
    if (startupSyncResult?.statusByProject) {
      verifiedStatusByProject = startupSyncResult.statusByProject;
    }
    if (startupSyncResult?.sync?.results && Array.isArray(startupSyncResult.sync.results)) {
      for (const r of startupSyncResult.sync.results) {
        if (r.ideId) lastSyncByIde[r.ideId] = r;
      }
    }
    if (startupSyncResult?.hasChanges && startupSyncResult?.autoReconnected) {
      await reloadPluginsFromHub(true);
    }
    if (startupSyncResult?.currentSnapshot?.hash) {
      lastKnownStorageHash = startupSyncResult.currentSnapshot.hash;
    } else if (globalThis.__PLUGINS_CACHE__?.storageHash) {
      lastKnownStorageHash = globalThis.__PLUGINS_CACHE__.storageHash;
    }
    if (startupSyncResult?.hasChanges && !startupSyncResult?.autoReconnected) {
      storageModifiedPending = true;
    }
    statusCheckingUI.finish(
      startupSyncResult?.autoReconnected
        ? "Auto-reconnected and verified all enabled plugin status dots across connected agents."
        : "Verified all enabled plugin status dots across connected agents."
    );
  } catch (err) {
    console.warn("Startup modification check/reconnect failed:", err);
    statusCheckingUI.hide();
  }

  let editingIdeId = null;
  let editingProjectId = null;

  function populateComponentPathsInputs(agentType, componentPaths = null) {
    const prof = agentProfiles.find((p) => p.id === agentType) || agentProfiles[0];
    const defaults = prof?.defaultComponentPaths || {};
    const current = componentPaths || {};

    if ($("cpBundleInput")) $("cpBundleInput").value = current.bundle || (prof?.mode === "bundle" ? (prof?.defaultConfigPath || "") : "");
    if ($("cpSkillsInput")) $("cpSkillsInput").value = current.skills || defaults.skills || (prof?.mode !== "bundle" ? (prof?.defaultConfigPath || "") : "");
    if ($("cpCommandsInput")) $("cpCommandsInput").value = current.commands || defaults.commands || "";
    if ($("cpMcpInput")) $("cpMcpInput").value = current.mcp || defaults.mcp || "";
    if ($("cpRulesInput")) $("cpRulesInput").value = current.rules || defaults.rules || "";
    if ($("cpAgentsInput")) $("cpAgentsInput").value = current.agents || defaults.agents || "";
    if ($("cpHooksInput")) $("cpHooksInput").value = current.hooks || defaults.hooks || "";
    if ($("cpAppsInput")) $("cpAppsInput").value = current.apps || defaults.apps || "";
  }

  function collectComponentPathsFromInputs() {
    const res = {};
    const b = $("cpBundleInput")?.value?.trim();
    const s = $("cpSkillsInput")?.value?.trim();
    const c = $("cpCommandsInput")?.value?.trim();
    const m = $("cpMcpInput")?.value?.trim();
    const r = $("cpRulesInput")?.value?.trim();
    const a = $("cpAgentsInput")?.value?.trim();
    const h = $("cpHooksInput")?.value?.trim();
    const ap = $("cpAppsInput")?.value?.trim();
    if (b) res.bundle = b;
    if (s) res.skills = s;
    if (c) res.commands = c;
    if (m) res.mcp = m;
    if (r) res.rules = r;
    if (a) res.agents = a;
    if (h) res.hooks = h;
    if (ap) res.apps = ap;
    return res;
  }

  function renderSelectedAgentMeta(agentId) {
    const prof = agentProfiles.find((p) => p.id === agentId) || agentProfiles[0];
    if (!prof) return;
    const chipsEl = $("agentCapabilityChips");
    if (chipsEl) {
      const caps = [
        { key: "skills", label: "Skills" },
        { key: "mcp", label: "MCP" },
        { key: "rules", label: "Rules" },
        { key: "agents", label: "Subagents" },
        { key: "hooks", label: "Hooks" },
        { key: "apps", label: "Apps" },
      ];
      chipsEl.innerHTML = caps.map((c) => {
        const ok = prof.capabilities?.[c.key];
        const bg = ok ? "rgba(22,163,74,0.14)" : "rgba(128,128,128,0.1)";
        const fg = ok ? "#16a34a" : "var(--magpie-muted)";
        return `<span style="font-size:10.5px; font-weight:600; padding:2px 7px; border-radius:4px; background:${bg}; color:${fg};">${c.label} ${ok ? "✓" : "–"}</span>`;
      }).join("");
    }
    const pathsEl = $("agentTargetPaths");
    if (pathsEl) {
      pathsEl.textContent = prof.description || `Default link path: ${prof.defaultConfigPath}`;
    }
    if (!editingIdeId) {
      populateComponentPathsInputs(agentId);
    }
  }

  function setComponentPathsCollapsed(collapsed) {
    const body = $("componentPathsBody");
    const toggleBtn = $("btnToggleComponentPaths");
    const toggleIcon = $("componentPathsToggleIcon");
    const resetBtn = $("btnResetComponentPaths");
    if (!body) return;
    if (collapsed) {
      body.style.display = "none";
      if (toggleBtn) toggleBtn.textContent = "▶ Expand";
      if (toggleIcon) toggleIcon.textContent = "▶";
      if (resetBtn) resetBtn.style.display = "none";
    } else {
      body.style.display = "block";
      if (toggleBtn) toggleBtn.textContent = "▲ Minimize";
      if (toggleIcon) toggleIcon.textContent = "▼";
      if (resetBtn) resetBtn.style.display = "inline-block";
    }
  }

  function openEditIdeModal(ide) {
    editingIdeId = ide.id;
    if ($("addIdeModal")) $("addIdeModal").style.display = "flex";
    const titleEl = $("addIdeModal")?.querySelector(".modal-head h3");
    if (titleEl) titleEl.textContent = `Edit Agent IDE (${ide.name})`;
    if ($("saveIdeBtn")) $("saveIdeBtn").textContent = "Save Changes";

    if ($("ideNameInput")) $("ideNameInput").value = ide.name || "";
    if ($("ideExeInput")) $("ideExeInput").value = ide.exePath || "";
    if ($("agentTypeSelect")) $("agentTypeSelect").value = ide.agentType || "antigravity";
    if ($("ideConfigInput")) {
      $("ideConfigInput").value = ide.configPath || "";
      $("ideConfigInput").readOnly = false;
    }
    if ($("autoDetectConfigToggle")) $("autoDetectConfigToggle").checked = false;
    if ($("autoDetectLabel")) {
      $("autoDetectLabel").textContent = "Auto-detect: OFF (Custom)";
      $("autoDetectLabel").style.color = "var(--magpie-muted)";
    }
    renderSelectedAgentMeta(ide.agentType || "antigravity");
    populateComponentPathsInputs(ide.agentType, ide.componentPaths);

    const hasCustomPaths = ide.componentPaths && Object.values(ide.componentPaths).some((v) => Boolean(v));
    setComponentPathsCollapsed(!hasCustomPaths);
  }

  function openEditProjectModal(proj) {
    editingProjectId = proj.id;
    if ($("addProjectModal")) $("addProjectModal").style.display = "flex";
    if ($("projectModalTitle")) $("projectModalTitle").textContent = `Edit Project Repository (${proj.name})`;
    if ($("saveProjectBtn")) $("saveProjectBtn").textContent = "Save Changes";
    if ($("projectNameInput")) $("projectNameInput").value = proj.name || "";
    if ($("projectPathInput")) $("projectPathInput").value = proj.repoPath || "";

    const select = $("projectIdeSelect");
    if (select) {
      select.innerHTML = "";
      hubConfig.ides.forEach((ide) => {
        const opt = document.createElement("option");
        opt.value = ide.id;
        opt.textContent = ide.name;
        if (ide.id === proj.ideId) opt.selected = true;
        select.appendChild(opt);
      });
    }
  }

  // 5. Render initial view and setup listeners
  renderAll();
  setupEventListeners();
  renderStartupReconnectStatus(startupSyncResult);
  setupOmnirouteCapsule();
  checkOmniroute(false);

  // 6. Post-Startup Status Dot Rechecker:
  // Rechecks the workability status dot for each enabled plugin across all connected agents after startup,
  // ensuring that after Magpie is closed or task-killed, live status dots accurately reflect on-disk state.
  function updateStatusDotsInDom() {
    const tableBody = $("pluginTableBody");
    if (!tableBody) return;
    const rows = tableBody.querySelectorAll("tr");
    rows.forEach((row) => {
      const toggle = row.querySelector(".plugin-toggle");
      if (!toggle) return;
      const pluginId = toggle.dataset.plugin;
      const plugin = discoveredPlugins.find((p) => p.id === pluginId);
      if (!plugin) return;
      const workability = evaluateComponentWorkability(plugin);
      const dot = row.querySelector(".component-status-dot");
      if (dot) {
        dot.className = `component-status-dot dot-${workability.color}`;
        dot.title = workability.tooltip;
        dot.setAttribute("aria-label", workability.summary);
      }
    });
  }

  let isRecheckingStatusDots = false;
  async function recheckAllStatusDots(updateDom = true, showProgress = false) {
    if (isRecheckingStatusDots) return;
    isRecheckingStatusDots = true;
    if (showProgress) {
      statusCheckingUI.show("Auditing connected agents & enabled plugin status dots...", 35);
    }
    try {
      const res = await apiClient.recheckStatus(hubConfig);
      if (res?.statusByIde) {
        verifiedStatusByIde = res.statusByIde;
      }
      if (res?.statusByProject) {
        verifiedStatusByProject = res.statusByProject;
      }
      if (updateDom) {
        updateStatusDotsInDom();
      }
      if (showProgress) {
        statusCheckingUI.finish(`Verified ${res?.totalChecked || 0} component status dots across connected agents.`);
      }
    } catch {
      if (showProgress) statusCheckingUI.hide();
    } finally {
      isRecheckingStatusDots = false;
    }
  }

  // Trigger post-startup status rechecks (runs during and after startup initialization)
  setTimeout(() => recheckAllStatusDots(true), 150);
  setTimeout(() => recheckAllStatusDots(true), 1200);

  // Recheck status dots when Magpie window gains focus or visibility (e.g. after Magpie was reopened or un-minimized)
  window.addEventListener("focus", () => {
    recheckAllStatusDots(true);
    checkOmniroute(false);
    checkStorageModificationsForConnect();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      recheckAllStatusDots(true);
      checkOmniroute(false);
      checkStorageModificationsForConnect();
    }
  });

  // Background status dot & storage modification watcher (throttled to >= 2000ms conforming to Safety Invariant 7)
  const statusWatcherInterval = setInterval(() => {
    recheckAllStatusDots(true);
    checkOmniroute(false);
    checkStorageModificationsForConnect();
  }, 5000);
  if (typeof statusWatcherInterval.unref === "function") {
    statusWatcherInterval.unref();
  }

  async function reloadPluginsFromHub(forceReloadScript = false) {
    const effective = computeEffectiveHubPath();
    const targetPath = effective.path;
    discoveredCategories = { plugins: [], mcps: [], hooks: [], skills: [], agents: [], rules: [], apps: [] };
    discoveredLinkedComponents = [];
    const plugins = await apiClient.getPlugins(targetPath, forceReloadScript);
    discoveredPlugins = Array.isArray(plugins) ? plugins : [];
    if (discoveredPlugins.length === 0) {
      discoveredCategories = { plugins: [], mcps: [], hooks: [], skills: [], agents: [], rules: [], apps: [] };
    } else if (!discoveredCategories.plugins || discoveredCategories.plugins.length === 0) {
      discoveredCategories = buildClientCategoriesRegistry(discoveredPlugins);
    }
  }

  function getFirstIdeConfigPath() {
    if (hubConfig.ides && hubConfig.ides.length > 0 && hubConfig.ides[0].configPath) {
      return hubConfig.ides[0].configPath;
    }
    return "";
  }

  function computeEffectiveHubPath() {
    if (hubConfig.hubRoot && hubConfig.hubRoot.trim() !== "") {
      const cleaned = hubConfig.hubRoot.trim().replace(/^["']+|["']+$/g, "").trim();
      return { path: cleaned, isAuto: false };
    }
    const fallback = (hubConfig.defaultHubRoot || "~/AI-Agent-Space").trim().replace(/^["']+|["']+$/g, "").trim();
    return { path: fallback, isAuto: true };
  }

  function computeComponentCounts() {
    let plugins = discoveredPlugins.length;
    let mcps = 0;
    let hooks = 0;
    let skills = 0;
    let agents = 0;
    let rules = 0;
    let apps = 0;

    discoveredPlugins.forEach((p) => {
      if (p.hasMcp) mcps += (p.mcps?.length || 1);
      if (p.hasHooks) hooks += (p.hooks?.length || 1);
      skills += (p.skills || []).length;
      agents += (p.agents || []).length;
      rules += (p.rules || []).length;
      if (p.isApp) apps += 1;
      else if (Array.isArray(p.apps)) apps += p.apps.length;
    });

    return { plugins, mcps, hooks, skills, agents, rules, apps };
  }

  function buildClientCategoriesRegistry(plugins = []) {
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
      ensurePluginFiles(p);
      categories.plugins.push({
        id: p.id,
        name: p.name,
        version: p.version,
        path: p.path,
        description: p.description,
        isApp: Boolean(p.isApp),
        hasApp: Boolean(p.hasApp || p.isApp),
        appsCount: p.isApp ? 1 : (p.apps || []).length,
        skillsCount: (p.skills || []).length,
        filesCount: (p.files || []).length,
        files: p.files,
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
          });
        }
      } else {
        for (const ap of (p.apps || [])) {
          const appKey = `${p.id}/${ap}`;
          if (!seenApps.has(appKey)) {
            seenApps.add(appKey);
            categories.apps.push({
              id: appKey,
              name: ap,
              pluginId: p.id,
              pluginName: p.name,
              sourcePath: `${p.path}\\apps\\${ap}`,
            });
          }
        }
      }

      for (const s of (p.skills || [])) {
        if (!seenSkills.has(s)) {
          seenSkills.add(s);
          const relS = (p.skillPaths && p.skillPaths[s]) ? p.skillPaths[s].replace(/\//g, "\\") : s;
          categories.skills.push({
            name: s,
            pluginId: p.id,
            pluginName: p.name,
            sourcePath: p.isRootSkills ? `${p.path}\\${relS}` : `${p.path}\\skills\\${relS}`,
          });
        }
      }

      for (const m of (p.mcps || (p.hasMcp ? [p.id] : []))) {
        if (!seenMcps.has(m)) {
          seenMcps.add(m);
          categories.mcps.push({
            name: m,
            pluginId: p.id,
            pluginName: p.name,
            sourcePath: `${p.path}\\mcp_config.json`,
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
            sourcePath: `${p.path}\\hooks.json`,
          });
        }
      }

      for (const a of (p.agents || [])) {
        if (!seenAgents.has(a)) {
          seenAgents.add(a);
          categories.agents.push({
            name: a,
            pluginId: p.id,
            pluginName: p.name,
            sourcePath: `${p.path}\\agents\\${a}`,
          });
        }
      }

      for (const r of (p.rules || [])) {
        if (!seenRules.has(r)) {
          seenRules.add(r);
          categories.rules.push({
            name: r,
            pluginId: p.id,
            pluginName: p.name,
            sourcePath: `${p.path}\\rules\\${r}`,
          });
        }
      }
    }

    return categories;
  }

  function renderCategoryBrowser() {
    const cats = (discoveredCategories && typeof discoveredCategories === "object" && Array.isArray(discoveredCategories.plugins) && discoveredCategories.plugins.length > 0)
      ? discoveredCategories
      : buildClientCategoriesRegistry(discoveredPlugins);

    const pLen = (cats.plugins || []).length;
    const mLen = (cats.mcps || []).length;
    const hLen = (cats.hooks || []).length;
    const sLen = (cats.skills || []).length;
    const aLen = (cats.agents || []).length;
    const rLen = (cats.rules || []).length;
    const apLen = (cats.apps || []).length;
    const totalCount = (pLen + mLen + hLen + sLen + aLen + rLen + apLen);

    if ($("cat-cnt-total")) $("cat-cnt-total").textContent = totalCount;
    if ($("cat-cnt-all")) $("cat-cnt-all").textContent = totalCount;
    if ($("cat-cnt-plugins")) $("cat-cnt-plugins").textContent = pLen;
    if ($("cat-cnt-mcps")) $("cat-cnt-mcps").textContent = mLen;
    if ($("cat-cnt-hooks")) $("cat-cnt-hooks").textContent = hLen;
    if ($("cat-cnt-skills")) $("cat-cnt-skills").textContent = sLen;
    if ($("cat-cnt-agents")) $("cat-cnt-agents").textContent = aLen;
    if ($("cat-cnt-rules")) $("cat-cnt-rules").textContent = rLen;
    if ($("cat-cnt-apps")) $("cat-cnt-apps").textContent = apLen;

    const container = $("categoryItemsContainer");
    if (!container) return;

    if (totalCount === 0) {
      container.innerHTML = `<div style="text-align:center; padding:16px; color:var(--magpie-muted);">No components discovered in this storage path.</div>`;
      return;
    }

    let items = [];
    if (activeCategoryTab === "all" || activeCategoryTab === "plugins") {
      items.push(...cats.plugins.map(p => ({
        type: p.isApp ? "app" : "plugin",
        badge: p.isApp ? "📦 App" : "🧩 Plugin",
        name: p.name,
        sub: p.version ? `v${p.version}` : "",
        path: p.path,
        desc: p.description,
      })));
    }
    if (activeCategoryTab === "all" || activeCategoryTab === "mcps") {
      items.push(...cats.mcps.map(m => ({
        type: "mcp",
        badge: "⚡ MCP Server",
        name: m.name,
        sub: m.pluginName ? `from ${m.pluginName}` : "",
        path: m.sourcePath,
        desc: "Model Context Protocol Server",
      })));
    }
    if (activeCategoryTab === "all" || activeCategoryTab === "hooks") {
      items.push(...cats.hooks.map(h => ({
        type: "hook",
        badge: "🪝 Hook",
        name: h.name,
        sub: h.pluginName ? `from ${h.pluginName}` : "",
        path: h.sourcePath,
        desc: "Execution Lifecycle Middleware Hook",
      })));
    }
    if (activeCategoryTab === "all" || activeCategoryTab === "skills") {
      items.push(...cats.skills.map(s => ({
        type: "skill",
        badge: "🎯 Skill",
        name: s.name,
        sub: s.pluginName ? `from ${s.pluginName}` : "",
        path: s.sourcePath,
        desc: "Agent Skill Instruction / SKILL.md",
      })));
    }
    if (activeCategoryTab === "all" || activeCategoryTab === "agents") {
      items.push(...cats.agents.map(a => ({
        type: "agent",
        badge: "🤖 Agent",
        name: a.name,
        sub: a.pluginName ? `from ${a.pluginName}` : "",
        path: a.sourcePath,
        desc: "Subagent Definition Template",
      })));
    }
    if (activeCategoryTab === "all" || activeCategoryTab === "rules") {
      items.push(...cats.rules.map(r => ({
        type: "rule",
        badge: "📜 Rule",
        name: r.name,
        sub: r.pluginName ? `from ${r.pluginName}` : "",
        path: r.sourcePath,
        desc: "System Instruction & Rule Spec",
      })));
    }
    if (activeCategoryTab === "all" || activeCategoryTab === "apps") {
      items.push(...(cats.apps || []).map(ap => ({
        type: "app",
        badge: "📦 App",
        name: ap.name,
        sub: ap.version ? `v${ap.version}` : (ap.pluginName && ap.pluginName !== ap.name ? `from ${ap.pluginName}` : ""),
        path: ap.sourcePath,
        desc: ap.description || "Standalone Application Runtime",
      })));
    }

    if (categorySearchFilter) {
      const q = categorySearchFilter.toLowerCase();
      items = items.filter(it =>
        it.name.toLowerCase().includes(q) ||
        it.sub.toLowerCase().includes(q) ||
        (it.path && it.path.toLowerCase().includes(q))
      );
    }

    if (items.length === 0) {
      container.innerHTML = `<div style="text-align:center; padding:16px; color:var(--magpie-muted);">No items match the selected filter.</div>`;
      return;
    }

    container.innerHTML = items.map(it => `
      <div class="cat-item-row">
        <div class="cat-item-title">
          <span style="font-size:10.5px; font-weight:600; padding:2px 6px; border-radius:4px; background:rgba(37,99,235,0.12); color:#2563eb;">${escapeHtml(it.badge)}</span>
          <span><strong>${escapeHtml(it.name)}</strong></span>
          ${it.sub ? `<span style="font-size:11px; opacity:0.75;">(${escapeHtml(it.sub)})</span>` : ""}
        </div>
        <div class="cat-item-meta" title="${escapeHtml(it.path || "")}">
          ${escapeHtml(it.path ? it.path.split(/[/\\]/).slice(-2).join("/") : "")}
        </div>
      </div>
    `).join("");
  }

  function renderAll() {
    const isSmEnabled = hubConfig.smartMiddleware?.enabled !== false;
    const currentCap = Number(hubConfig.smartMiddleware?.maxTools) || 96;

    if ($("smartMiddlewareToggle")) $("smartMiddlewareToggle").checked = isSmEnabled;
    if ($("middlewareStatusLabel")) {
      $("middlewareStatusLabel").textContent = isSmEnabled
        ? "Smart Middleware: Active"
        : "Smart Middleware: Bypassed";
      $("middlewareStatusLabel").className = `toggle-label ${isSmEnabled ? "" : "disabled"}`;
    }
    if ($("gatewayStatus")) {
      $("gatewayStatus").textContent = isSmEnabled ? "Active" : "Disabled";
    }
    if ($("maxToolsInput")) {
      $("maxToolsInput").value = currentCap;
    }
    if ($("capSubtitle")) {
      $("capSubtitle").textContent = isSmEnabled
        ? `Capping at ${currentCap} safe tools for Smart Middleware`
        : "Optimization bypassed";
    }

    // Hub Storage Path rendering
    const effectiveHub = computeEffectiveHubPath();
    if ($("hubPathInput")) {
      if (document.activeElement !== $("hubPathInput")) {
        $("hubPathInput").value = hubConfig.hubRoot || "";
      }
      $("hubPathInput").placeholder = `Default Hub: ${effectiveHub.path}`;
    }
    if ($("hubPathBadge")) {
      if (hubConfig.hubRoot && hubConfig.hubRoot.trim() !== "") {
        if (discoveredPlugins.length === 0) {
          $("hubPathBadge").textContent = "Invalid / 0 Components";
          $("hubPathBadge").className = "hub-path-badge disabled";
        } else {
          $("hubPathBadge").textContent = "Custom Path";
          $("hubPathBadge").className = "hub-path-badge";
        }
      } else {
        $("hubPathBadge").textContent = "Default Hub";
        $("hubPathBadge").className = "hub-path-badge auto";
      }
    }
    if ($("hubPathHint")) {
      if (hubConfig.hubRoot && hubConfig.hubRoot.trim() !== "") {
        $("hubPathHint").textContent = discoveredPlugins.length === 0
          ? `⚠️ Directory not found or contains 0 components: ${effectiveHub.path}`
          : `Active components storage: ${effectiveHub.path}`;
      } else {
        $("hubPathHint").textContent = `Using central Hub root: ${effectiveHub.path}`;
      }
    }

    // Metric tiles - 7 lines breakdown
    const counts = computeComponentCounts();
    if ($("cnt-plugins")) $("cnt-plugins").textContent = String(counts.plugins);
    if ($("cnt-mcps")) $("cnt-mcps").textContent = String(counts.mcps);
    if ($("cnt-hooks")) $("cnt-hooks").textContent = String(counts.hooks);
    if ($("cnt-skills")) $("cnt-skills").textContent = String(counts.skills);
    if ($("cnt-agents")) $("cnt-agents").textContent = String(counts.agents);
    if ($("cnt-rules")) $("cnt-rules").textContent = String(counts.rules);
    if ($("cnt-apps")) $("cnt-apps").textContent = String(counts.apps);

    if ($("ideCount")) $("ideCount").textContent = String(hubConfig.ides?.length || 0);
    if ($("projectCount")) $("projectCount").textContent = String(hubConfig.projects?.length || 0);

    renderIdeList();
    renderProjectList();
    renderPluginTable();
    renderCategoryBrowser();
  }

  function renderIdeList() {
    const listEl = $("ideList");
    if (!listEl) return;
    listEl.innerHTML = "";

    if (!hubConfig.ides || hubConfig.ides.length === 0) {
      listEl.innerHTML = `<div class="hint">No IDEs registered. Click "+ Add IDE" to add one.</div>`;
      return;
    }

    hubConfig.ides.forEach((ide, index) => {
      const isSelected = currentSelection.type === "ide" && currentSelection.id === ide.id;
      const item = document.createElement("div");
      item.className = `target-item ${isSelected ? "active" : ""}`;
      item.draggable = true;
      item.dataset.index = index;
      item.dataset.type = "ide";

      const prof = agentProfiles.find((p) => p.id === ide.agentType) ||
        agentProfiles.find((p) => ide.id?.includes(p.id) || ide.name?.toLowerCase().includes(p.id)) ||
        agentProfiles[0];
      const modeBadge = prof?.mode === "bundle"
        ? `<span style="font-size:9.5px; padding:1px 5px; border-radius:4px; background:rgba(16,185,129,0.15); color:#10b981; margin-left:6px;">Bundle</span>`
        : `<span style="font-size:9.5px; padding:1px 5px; border-radius:4px; background:rgba(59,130,246,0.15); color:#3b82f6; margin-left:6px;">Native Adapter</span>`;

      const syncInfo = lastSyncByIde[ide.id];
      let syncSubtitle = "";
      if (syncInfo?.summary) {
        const s = syncInfo.summary;
        if (syncInfo.mode === "bundle") {
          const conflictSuffix = s.conflicts ? ` · <span style="color:#f59e0b;">${s.conflicts} conflicts</span>` : "";
          syncSubtitle = `<div style="font-size:10px; color:#10b981; margin-top:2px;">Synced: ${s.plugins || 0} plugin bundles${conflictSuffix}</div>`;
        } else {
          const parts = [];
          if (s.skills !== undefined) parts.push(`${s.skills} skills`);
          if (s.mcp) parts.push(`${s.mcp} MCP`);
          if (s.rules) parts.push(`${s.rules} rules`);
          if (s.agents) parts.push(`${s.agents} agents`);
          if (s.conflicts) parts.push(`${s.conflicts} conflicts`);
          syncSubtitle = `<div style="font-size:10px; color:#3b82f6; margin-top:2px;">Synced: ${parts.join(" · ") || "0 items"}</div>`;
        }
      }

      item.innerHTML = `
        <div style="display:flex; align-items:center; flex:1; min-width:0;">
          <span class="drag-handle" title="Drag to reorder">⋮⋮</span>
          <div style="flex:1; min-width:0;">
            <div class="target-title">
              <span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:#22c55e;"></span>
              ${escapeHtml(ide.name)}
              ${modeBadge}
            </div>
            <div class="target-path">${escapeHtml(truncate(ide.configPath, 42))}</div>
            ${syncSubtitle}
          </div>
        </div>
        <div class="target-item-actions">
          <button type="button" class="btn-edit-text edit-ide-btn" data-id="${escapeHtml(ide.id)}" title="Edit this IDE info & custom paths">Edit</button>
          <button type="button" class="btn-danger-text delete-ide-btn" data-id="${escapeHtml(ide.id)}" title="Remove this IDE">Remove</button>
        </div>
      `;

      item.addEventListener("click", (e) => {
        if (e.target.closest(".delete-ide-btn") || e.target.closest(".edit-ide-btn")) return;
        currentSelection = { type: "ide", id: ide.id };
        renderAll();
        if (typeof recheckAllStatusDots === "function") {
          recheckAllStatusDots(true);
        }
      });

      const editBtn = item.querySelector(".edit-ide-btn");
      if (editBtn) {
        editBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          openEditIdeModal(ide);
        });
      }

      // Drag and drop reordering
      item.addEventListener("dragstart", (e) => {
        draggedItem = { type: "ide", index };
        item.classList.add("dragging");
        e.dataTransfer.effectAllowed = "move";
      });
      item.addEventListener("dragend", () => {
        item.classList.remove("dragging");
        draggedItem = null;
      });
      item.addEventListener("dragover", (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
      });
      item.addEventListener("drop", (e) => {
        e.preventDefault();
        if (!draggedItem || draggedItem.type !== "ide" || draggedItem.index === index) return;
        const moved = hubConfig.ides.splice(draggedItem.index, 1)[0];
        hubConfig.ides.splice(index, 0, moved);
        triggerAutoSync();
        renderAll();
      });

      // Direct, reliable removal: unlinks all owned components and cleans state
      const removeBtn = item.querySelector(".delete-ide-btn");
      if (removeBtn) {
        let confirmTimer = null;
        removeBtn.addEventListener("click", async (e) => {
          e.preventDefault();
          e.stopPropagation();

          const targetId = ide.id;

          // Step 1: Inline confirmation (immune to WebView2/Electron modal dialog suppression)
          if (removeBtn.dataset.confirming !== "true") {
            removeBtn.dataset.confirming = "true";
            removeBtn.textContent = "Click to Confirm";
            removeBtn.style.color = "#ef4444";
            removeBtn.style.fontWeight = "bold";

            if (confirmTimer) clearTimeout(confirmTimer);
            confirmTimer = setTimeout(() => {
              if (removeBtn) {
                delete removeBtn.dataset.confirming;
                removeBtn.textContent = "Remove";
                removeBtn.style.color = "";
                removeBtn.style.fontWeight = "";
              }
            }, 4000);
            return;
          }

          // Step 2: Confirmed removal
          if (confirmTimer) clearTimeout(confirmTimer);
          delete removeBtn.dataset.confirming;
          removeBtn.disabled = true;
          removeBtn.textContent = "Removing...";

          try {
            await apiClient.removeIde(targetId, false);
          } catch (err) {
            console.warn("apiClient.removeIde error:", err);
          }

          hubConfig.ides = (hubConfig.ides || []).filter((i) => i.id !== targetId);
          hubConfig.projects = (hubConfig.projects || []).filter((p) => p.ideId !== targetId);

          if (currentSelection.id === targetId) {
            currentSelection = { type: "ide", id: hubConfig.ides[0]?.id || "" };
          }

          await persistConfig();
          renderAll();
        });
      }

      listEl.appendChild(item);
    });
  }

  function renderProjectList() {
    const listEl = $("projectList");
    if (!listEl) return;
    listEl.innerHTML = "";

    if (!hubConfig.projects || hubConfig.projects.length === 0) {
      listEl.innerHTML = `<div class="hint">No specific project overrides. All projects inherit global IDE configuration.</div>`;
      return;
    }

    hubConfig.projects.forEach((proj, index) => {
      const isSelected = currentSelection.type === "project" && currentSelection.id === proj.id;
      const associatedIde = hubConfig.ides.find((i) => i.id === proj.ideId);
      const ideLabel = associatedIde ? associatedIde.name : "Unassigned IDE";

      const item = document.createElement("div");
      item.className = `target-item ${isSelected ? "active" : ""}`;
      item.draggable = true;
      item.dataset.index = index;
      item.dataset.type = "project";

      item.innerHTML = `
        <div style="display:flex; align-items:center; flex:1; min-width:0;">
          <span class="drag-handle" title="Drag to reorder">⋮⋮</span>
          <div style="flex:1; min-width:0;">
            <div class="target-title">
              <span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:#3b82f6;"></span>
              ${escapeHtml(proj.name)}
              <span style="font-size:10px;color:var(--magpie-muted);margin-left:4px;">[${escapeHtml(ideLabel)}]</span>
            </div>
            <div class="target-path">${escapeHtml(truncate(proj.repoPath, 42))}</div>
          </div>
        </div>
        <div class="target-item-actions">
          <button type="button" class="btn-edit-text edit-proj-btn" data-id="${escapeHtml(proj.id)}" title="Edit project info">Edit</button>
          <button type="button" class="btn-action-text copy-proj-btn" title="Copy info and assign to another IDE">Clone / Fork</button>
          <button type="button" class="btn-danger-text delete-proj-btn" data-id="${escapeHtml(proj.id)}" title="Remove project override">Remove</button>
        </div>
      `;

      item.addEventListener("click", (e) => {
        if (e.target.closest(".delete-proj-btn") || e.target.closest(".copy-proj-btn") || e.target.closest(".edit-proj-btn")) return;
        currentSelection = { type: "project", id: proj.id };
        renderAll();
        if (typeof recheckAllStatusDots === "function") {
          recheckAllStatusDots(true);
        }
      });

      const editBtn = item.querySelector(".edit-proj-btn");
      if (editBtn) {
        editBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          openEditProjectModal(proj);
        });
      }

      // Drag and drop reordering
      item.addEventListener("dragstart", (e) => {
        draggedItem = { type: "project", index };
        item.classList.add("dragging");
        e.dataTransfer.effectAllowed = "move";
      });
      item.addEventListener("dragend", () => {
        item.classList.remove("dragging");
        draggedItem = null;
      });
      item.addEventListener("dragover", (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
      });
      item.addEventListener("drop", (e) => {
        e.preventDefault();
        if (!draggedItem || draggedItem.type !== "project" || draggedItem.index === index) return;
        const moved = hubConfig.projects.splice(draggedItem.index, 1)[0];
        hubConfig.projects.splice(index, 0, moved);
        triggerAutoSync();
        renderAll();
      });

      // Clone / Fork project info to easily switch associated IDE
      const copyBtn = item.querySelector(".copy-proj-btn");
      if (copyBtn) {
        copyBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          openCloneProjectModal(proj);
        });
      }

      // Remove button: unlinks all owned project links and removes state
      // Direct, reliable removal for project overrides
      const deleteProjBtn = item.querySelector(".delete-proj-btn");
      if (deleteProjBtn) {
        let confirmProjTimer = null;
        deleteProjBtn.addEventListener("click", async (e) => {
          e.preventDefault();
          e.stopPropagation();

          const targetId = proj.id;

          // Step 1: Inline confirmation (immune to WebView2/Electron modal dialog suppression)
          if (deleteProjBtn.dataset.confirming !== "true") {
            deleteProjBtn.dataset.confirming = "true";
            deleteProjBtn.textContent = "Click to Confirm";
            deleteProjBtn.style.color = "#ef4444";
            deleteProjBtn.style.fontWeight = "bold";

            if (confirmProjTimer) clearTimeout(confirmProjTimer);
            confirmProjTimer = setTimeout(() => {
              if (deleteProjBtn) {
                delete deleteProjBtn.dataset.confirming;
                deleteProjBtn.textContent = "Remove";
                deleteProjBtn.style.color = "";
                deleteProjBtn.style.fontWeight = "";
              }
            }, 4000);
            return;
          }

          // Step 2: Confirmed removal
          if (confirmProjTimer) clearTimeout(confirmProjTimer);
          delete deleteProjBtn.dataset.confirming;
          deleteProjBtn.disabled = true;
          deleteProjBtn.textContent = "Removing...";

          try {
            await apiClient.removeProject(targetId);
          } catch (err) {
            console.warn("apiClient.removeProject error:", err);
          }

          hubConfig.projects = (hubConfig.projects || []).filter((p) => p.id !== targetId);
          if (currentSelection.type === "project" && currentSelection.id === targetId) {
            currentSelection = { type: "ide", id: hubConfig.ides[0]?.id || "" };
          }

          await persistConfig();
          renderAll();
        });
      }

      listEl.appendChild(item);
    });
  }

  function evaluateComponentAgentWorkability(plugin, ide, options = {}) {
    if (!plugin) {
      return { workable: false, color: "red", status: "failed", features: {}, summary: "No component", tooltip: "🔴 Error: No component provided" };
    }
    if (!ide) {
      return { workable: false, color: "red", status: "failed", features: {}, summary: "No connected agent selected", tooltip: "🔴 Connection failed: No connected agent selected. Click an agent on the left to inspect workability." };
    }
    if (ide.enabled === false) {
      return { workable: false, color: "red", status: "disabled", features: {}, summary: `Agent "${ide.name || ide.id}" is disabled`, tooltip: `🔴 Connection failed: Agent "${ide.name || ide.id}" is disabled in settings` };
    }
    const configPath = ide.configPath || (ide.componentPaths && (ide.componentPaths.skills || ide.componentPaths.bundle));
    if (!configPath || String(configPath).trim() === "") {
      return { workable: false, color: "red", status: "failed", features: {}, summary: `Agent "${ide.name || ide.id}" has no configuration path`, tooltip: `🔴 Connection failed: Target link path for "${ide.name || ide.id}" is not configured` };
    }
    const isEnabled = Boolean(ide.plugins && ide.plugins[plugin.id] === true);
    if (!isEnabled) {
      return { workable: false, color: "red", status: "disabled", features: {}, summary: `Disabled for ${ide.name || ide.id}`, tooltip: `🔴 Connection failed / Disabled: Component is toggled OFF for "${ide.name || ide.id}". Turn on the toggle switch to connect.` };
    }
    if (options.lastSync && options.lastSync.success === false) {
      const errMsg = options.lastSync.error || options.lastSync.message || "Sync error";
      return { workable: false, color: "red", status: "failed", features: {}, summary: `Connection failed: ${errMsg}`, tooltip: `🔴 Connection failed to "${ide.name || ide.id}": ${errMsg}` };
    }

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
      return { workable: false, color: "red", status: "failed", features: {}, summary: "Empty component", tooltip: `🔴 Connection failed: No workable components discovered in "${plugin.name || plugin.id}"` };
    }

    // Resolve agent profile capabilities
    const agentType = String(ide.agentType || ide.id || "").toLowerCase();
    const profile = agentProfiles.find((p) => p.id === agentType) || { capabilities: { skills: true, mcp: true, rules: true, agents: true, hooks: true, apps: true } };
    const isBundle = profile?.mode === "bundle" || agentType === "antigravity";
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
        quickActions: { slashCommands, mentions, hasSlash: false, hasMention: false, hasMcp: false, hasRules: false, hasHooks: false, hasApp: false },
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
    };
  }

  function evaluateComponentProjectWorkability(plugin, project, parentIde) {
    if (!project || !project.repoPath) {
      return { workable: false, color: "red", status: "failed", features: {}, summary: "Project repository path missing", tooltip: "🔴 Connection failed: Repository path does not exist" };
    }
    const isEnabled = project.plugins && project.plugins[plugin.id] !== undefined
      ? project.plugins[plugin.id] === true
      : Boolean(parentIde?.plugins && parentIde.plugins[plugin.id] === true);
    if (!isEnabled) {
      return { workable: false, color: "red", status: "disabled", features: {}, summary: `Disabled for project "${project.name}"`, tooltip: `🔴 Connection failed / Disabled: Component is toggled OFF for project "${project.name}"` };
    }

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
      return { workable: false, color: "red", status: "failed", features: {}, summary: "Empty component", tooltip: `🔴 Connection failed: No workable components discovered in "${plugin.name || plugin.id}"` };
    }

    const agentType = String(parentIde?.agentType || parentIde?.id || "").toLowerCase();
    const profile = agentProfiles.find((p) => p.id === agentType) || { capabilities: { skills: true, mcp: true, rules: true, agents: true, hooks: true } };
    const capabilities = {
      skills: true,
      mcp: true,
      rules: true,
      agents: profile?.capabilities?.agents ?? true,
      hooks: profile?.capabilities?.hooks ?? false,
    };

    const features = {};
    const actionParts = [];
    const detailedTooltipLines = [];

    // 1. Skills
    if (hasSkillsInside) {
      const slashCommands = rawSkills.map((s) => (typeof s === "string" ? `/${s}` : `/${s.name}`));
      actionParts.push(`Quick action: ${slashCommands.join(" ")}`);
      detailedTooltipLines.push(`✓ Skills (${slashCommands.length}): ${slashCommands.join(" ")}`);
      features.skills = { present: true, count: slashCommands.length, workable: true, items: slashCommands, reason: "Active" };
    }

    // 2. Agents
    if (hasAgentsInside) {
      const mentions = rawAgents.map((a) => {
        const rawName = typeof a === "string" ? a : a.name || "";
        return `@${rawName.replace(/\.md$/i, "")}`;
      });
      const isSupported = capabilities.agents === true;
      if (isSupported) {
        actionParts.push(`Quick action: ${mentions.join(" ")}`);
        detailedTooltipLines.push(`✓ Agents (${mentions.length}): ${mentions.join(" ")}`);
      } else {
        detailedTooltipLines.push(`✗ Agents (${mentions.length}): Skipped (unsupported in workspace repository)`);
      }
      features.agents = { present: true, count: mentions.length, workable: isSupported, items: mentions, reason: isSupported ? "Active" : "Unsupported" };
    }

    // 3. MCP
    if (hasMcpInside) {
      const mcpNames = rawMcps.length > 0 ? rawMcps : [plugin.id || "mcp"];
      actionParts.push("MCP tools active");
      detailedTooltipLines.push(`✓ MCP (${mcpNames.length}): ${mcpNames.join(", ")} active`);
      features.mcp = { present: true, count: mcpNames.length, workable: true, items: mcpNames, reason: "Active" };
    }

    // 4. Rules
    if (hasRulesInside) {
      const ruleNames = rawRules.map((r) => (typeof r === "string" ? r : r.name || ""));
      actionParts.push("Rules active");
      detailedTooltipLines.push(`✓ Rules (${ruleNames.length}): ${ruleNames.join(", ")} active`);
      features.rules = { present: true, count: ruleNames.length, workable: true, items: ruleNames, reason: "Active" };
    }

    // 5. Hooks
    if (hasHooksInside) {
      const hookCount = rawHooks.length > 0 ? rawHooks.length : 1;
      const isSupported = capabilities.hooks === true;
      if (isSupported) {
        actionParts.push("Hooks active");
        detailedTooltipLines.push(`✓ Hooks (${hookCount}): Active`);
      } else {
        detailedTooltipLines.push(`✗ Hooks (${hookCount}): Skipped (unsupported in workspace repo)`);
      }
      features.hooks = { present: true, count: hookCount, workable: isSupported, items: rawHooks, reason: isSupported ? "Active" : "Unsupported" };
    }

    // 6. Apps
    if (hasAppInside) {
      const appNames = rawApps.length > 0 ? rawApps : [plugin.appName || plugin.name || plugin.id];
      actionParts.push(`App: ${appNames.join(", ")}`);
      detailedTooltipLines.push(`✓ App (${appNames.length}): ${appNames.join(", ")} active`);
      features.apps = { present: true, count: appNames.length, workable: true, items: appNames, reason: "Active" };
    }

    const summary = `Workable in ${project.name}${actionParts.length > 0 ? " · " + actionParts.join(" · ") : ""}`;
    const baseTooltip = `🟢 Workable in Project "${project.name}": Repository linked & protected (.git/info/exclude).${actionParts.length > 0 ? " Can be used with " + actionParts.join(" | ") : ""}`;
    const tooltip = detailedTooltipLines.length > 0 ? `${baseTooltip}\n${detailedTooltipLines.join("\n")}` : baseTooltip;

    return { workable: true, color: "green", status: "workable", features, summary, tooltip };
  }

  function evaluateComponentWorkability(plugin) {
    if (currentSelection.type === "ide") {
      const selectedIde = hubConfig.ides.find((i) => i.id === currentSelection.id);
      if (selectedIde && verifiedStatusByIde[selectedIde.id]?.[plugin.id]) {
        return verifiedStatusByIde[selectedIde.id][plugin.id];
      }
      return evaluateComponentAgentWorkability(plugin, selectedIde, { lastSync: selectedIde ? lastSyncByIde[selectedIde.id] : null });
    } else if (currentSelection.type === "project") {
      const selectedProj = hubConfig.projects.find((p) => p.id === currentSelection.id);
      if (selectedProj && verifiedStatusByProject[selectedProj.id]?.[plugin.id]) {
        return verifiedStatusByProject[selectedProj.id][plugin.id];
      }
      const parentIde = selectedProj ? hubConfig.ides.find((i) => i.id === selectedProj.ideId) : null;
      return evaluateComponentProjectWorkability(plugin, selectedProj, parentIde);
    }
    return {
      workable: false,
      color: "red",
      status: "failed",
      summary: "No target selected",
      tooltip: "🔴 Connection failed: No connected agent selected",
    };
  }

  function renderPluginTable() {
    const tableBody = $("pluginTableBody");
    if (!tableBody) return;
    tableBody.innerHTML = "";

    let targetTitle = "Global Platform";
    let badgeText = "Global IDE";
    let activeMap = {};

    if (currentSelection.type === "ide") {
      const ide = hubConfig.ides.find((i) => i.id === currentSelection.id);
      if (ide) {
        targetTitle = ide.name;
        badgeText = "Global Platform";
        activeMap = ide.plugins || {};
      }
    } else if (currentSelection.type === "project") {
      const proj = hubConfig.projects.find((p) => p.id === currentSelection.id);
      if (proj) {
        targetTitle = proj.name;
        badgeText = "Project Override";
        activeMap = proj.plugins || {};
      }
    }

    if ($("activeContextText")) {
      $("activeContextText").innerHTML = `Target: <strong>${escapeHtml(targetTitle)}</strong>`;
    }
    if ($("activeContextBadge")) {
      $("activeContextBadge").textContent = badgeText;
    }

    if (discoveredPlugins.length === 0) {
      tableBody.innerHTML = `
        <tr>
          <td colspan="4" style="text-align: center; padding: 32px 16px; color: var(--magpie-muted);">
            No plugin components discovered in this storage path.<br>
            <span style="font-size: 11px; opacity: 0.8;">Active Path: ${escapeHtml(computeEffectiveHubPath().path)}</span>
          </td>
        </tr>
      `;
      return;
    }

  function getLinkedComponentIdsFor(pluginId) {
    if (!pluginId) return [];
    const availableIds = new Set();
    const refToId = new Map();
    const pluginById = new Map();
    for (const p of discoveredPlugins) {
      if (!p?.id) continue;
      availableIds.add(p.id);
      pluginById.set(p.id, p);
      refToId.set(p.id.toLowerCase(), p.id);
      if (p.name) refToId.set(String(p.name).toLowerCase(), p.id);
      for (const s of p.skills || []) {
        const sLow = String(s).toLowerCase();
        if (!refToId.has(sLow)) refToId.set(sLow, p.id);
      }
    }

    const norm = (ref) => {
      const clean = String(ref || "").trim();
      return clean ? (refToId.get(clean.toLowerCase()) || clean) : "";
    };

    const startId = norm(pluginId);
    const visited = new Set([startId]);
    const queue = [startId];

    while (queue.length > 0) {
      const curr = queue.shift();
      const pObj = pluginById.get(curr);
      if (pObj && Array.isArray(pObj.linkedComponents)) {
        for (const r of pObj.linkedComponents) {
          const nid = norm(r);
          if (nid && !visited.has(nid)) {
            visited.add(nid);
            queue.push(nid);
          }
        }
      }
      for (const g of discoveredLinkedComponents || []) {
        const comps = Array.from(new Set((g.components || []).map(norm).filter(Boolean)));
        const trig = g.trigger ? norm(g.trigger) : null;
        const reqs = Array.from(new Set((g.requires || []).map(norm).filter(Boolean)));
        let neighbors = [];
        if (g.bidirectional !== false) {
          if (comps.includes(curr)) neighbors = comps;
        } else {
          const src = trig || comps[0];
          const targets = reqs.length > 0 ? reqs : comps.slice(1);
          if (src === curr) neighbors = targets;
        }
        for (const n of neighbors) {
          if (n && !visited.has(n)) {
            visited.add(n);
            queue.push(n);
          }
        }
      }
    }

    visited.delete(startId);
    return Array.from(visited).filter((id) => availableIds.has(id)).sort();
  }

    discoveredPlugins.forEach((plugin) => {
      const isEnabled = activeMap[plugin.id] === true;
      const isFilesExpanded = expandedFiles.has(plugin.id);
      const workability = evaluateComponentWorkability(plugin);
      const linkedIds = getLinkedComponentIdsFor(plugin.id);
      const row = document.createElement("tr");

      let badges = "";
      if (plugin.isApp || plugin.hasApp || (plugin.apps && plugin.apps.length > 0)) {
        badges += `<span class="badge badge-app">App</span>`;
      }
      if (plugin.hasMcp) badges += `<span class="badge badge-mcp">MCP</span>`;
      if (plugin.skills?.length > 0) badges += `<span class="badge badge-skills">${plugin.skills.length} Skills</span>`;
      if (plugin.rules?.length > 0) badges += `<span class="badge badge-rules">Rules</span>`;
      if (plugin.hasHooks) badges += `<span class="badge" style="background:rgba(234,88,12,0.15);color:#ea580c;">Hooks</span>`;
      if (linkedIds.length > 0) {
        badges += `<span class="badge badge-linked" title="Toggling auto-syncs linked components: ${escapeHtml(linkedIds.join(", "))}">Linked (${linkedIds.length})</span>`;
      }

      ensurePluginFiles(plugin);
      const componentFiles = getPluginComponentFiles(plugin);
      const filesCount = componentFiles.length;
      let filesListHtml = "";
      if (isFilesExpanded) {
        if (filesCount > 0) {
          const fileRows = componentFiles.map((it) => {
            let badgeBg = "rgba(100,116,139,0.12)";
            let badgeColor = "#64748b";
            if (it.type === "skill") {
              badgeBg = "rgba(37,99,235,0.12)";
              badgeColor = "#2563eb";
            } else if (it.type === "mcp") {
              badgeBg = "rgba(234,179,8,0.15)";
              badgeColor = "#ca8a04";
            } else if (it.type === "rule") {
              badgeBg = "rgba(168,85,247,0.15)";
              badgeColor = "#9333ea";
            } else if (it.type === "agent") {
              badgeBg = "rgba(236,72,153,0.15)";
              badgeColor = "#db2777";
            } else if (it.type === "hook") {
              badgeBg = "rgba(234,88,12,0.15)";
              badgeColor = "#ea580c";
            } else if (it.type === "app") {
              badgeBg = "rgba(139,92,246,0.15)";
              badgeColor = "#7c3aed";
            } else if (it.type === "manifest") {
              badgeBg = "rgba(16,185,129,0.12)";
              badgeColor = "#059669";
            } else if (it.type === "docs") {
              badgeBg = "rgba(5,150,105,0.12)";
              badgeColor = "#059669";
            }

            let workabilityBadge = "";
            if (workability.workable) {
              if (it.type === "skill") {
                const isW = workability.features?.skills?.workable ?? true;
                workabilityBadge = isW
                  ? `<span style="font-size:9.5px; color:#10b981; font-weight:600;" title="Skill active via slash command">✓ Workable</span>`
                  : `<span style="font-size:9.5px; color:#f59e0b; font-weight:600;" title="Agent does not support skills">⚠️ Unsupported</span>`;
              } else if (it.type === "mcp") {
                const isW = workability.features?.mcp?.workable ?? true;
                workabilityBadge = isW
                  ? `<span style="font-size:9.5px; color:#10b981; font-weight:600;" title="MCP server active">✓ Workable</span>`
                  : `<span style="font-size:9.5px; color:#f59e0b; font-weight:600;" title="Agent does not support MCP tools">⚠️ Unsupported</span>`;
              } else if (it.type === "agent") {
                const isW = workability.features?.agents?.workable ?? true;
                workabilityBadge = isW
                  ? `<span style="font-size:9.5px; color:#10b981; font-weight:600;" title="Subagent active via @ mention">✓ Workable</span>`
                  : `<span style="font-size:9.5px; color:#f59e0b; font-weight:600;" title="Agent does not support subagents">⚠️ Unsupported</span>`;
              } else if (it.type === "rule") {
                const isW = workability.features?.rules?.workable ?? true;
                workabilityBadge = isW
                  ? `<span style="font-size:9.5px; color:#10b981; font-weight:600;" title="Rule active in agent memory">✓ Workable</span>`
                  : `<span style="font-size:9.5px; color:#f59e0b; font-weight:600;" title="Agent does not support rules">⚠️ Unsupported</span>`;
              } else if (it.type === "hook") {
                const isW = workability.features?.hooks?.workable ?? true;
                workabilityBadge = isW
                  ? `<span style="font-size:9.5px; color:#10b981; font-weight:600;" title="Lifecycle hook active">✓ Workable</span>`
                  : `<span style="font-size:9.5px; color:#f59e0b; font-weight:600;" title="Agent does not support lifecycle hooks">⚠️ Unsupported</span>`;
              } else if (it.type === "app") {
                const isW = workability.features?.apps?.workable ?? true;
                workabilityBadge = isW
                  ? `<span style="font-size:9.5px; color:#10b981; font-weight:600;" title="App runtime linked and active">✓ Workable</span>`
                  : `<span style="font-size:9.5px; color:#f59e0b; font-weight:600;" title="Agent does not support apps">⚠️ Unsupported</span>`;
              }
            }

            return `
              <div class="cat-item-row file-tree-item" style="display:flex; justify-content:space-between; align-items:center; padding:3.5px 8px; border-radius:4px; margin-bottom:2px; font-size:11px; background:var(--magpie-surface, rgba(128,128,128,0.04));">
                <div class="cat-item-title" style="display:flex; align-items:center; gap:6px; overflow:hidden;">
                  <span style="font-size:10px; font-weight:600; padding:1.5px 5px; border-radius:3px; background:${badgeBg}; color:${badgeColor}; flex-shrink:0;">${it.badge}</span>
                  <span style="font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(it.name)}</span>
                  ${it.sub ? `<span style="opacity:0.65; font-size:10px; flex-shrink:0;">(${escapeHtml(it.sub)})</span>` : ""}
                </div>
                <div class="cat-item-meta" style="display:flex; align-items:center; gap:8px; opacity:0.85; font-size:10px; flex-shrink:0; margin-left:12px;">
                  ${workabilityBadge}
                  <span>${escapeHtml(it.relPath)}</span>
                  ${it.sizeStr ? `<span>${it.sizeStr}</span>` : ""}
                </div>
              </div>
            `;
          }).join("");

          filesListHtml = `
            <div class="file-tree-container" style="margin-top:8px; padding:8px 10px; border-radius:6px; border:1px solid var(--magpie-border, rgba(128,128,128,0.2)); background:var(--magpie-bg, rgba(0,0,0,0.02)); max-height:260px; overflow-y:auto;">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; font-size:11px; font-weight:600; opacity:0.85;">
                <span>Discovered Components &amp; Files in ${escapeHtml(plugin.name)} (${filesCount} total):</span>
              </div>
              ${fileRows}
            </div>
          `;
        } else {
          filesListHtml = `
            <div class="file-tree-container" style="margin-top:6px; padding:8px 10px; border-radius:6px; border:1px solid var(--magpie-border, rgba(128,128,128,0.2));">
              <div style="font-size:11px; opacity:0.7; padding:4px 0;">No components or files discovered in ${escapeHtml(plugin.name)}.</div>
            </div>
          `;
        }
      }

      row.innerHTML = `
        <td style="vertical-align:top; padding-top:12px;">
          <label class="switch">
            <input type="checkbox" class="plugin-toggle" data-plugin="${escapeHtml(plugin.id)}" ${isEnabled ? "checked" : ""}>
            <span class="slider"></span>
          </label>
        </td>
        <td style="vertical-align:top; padding-top:10px;">
          <div><strong>${escapeHtml(plugin.name)}</strong> ${plugin.version ? `<span style="font-size:10.5px; opacity:0.7;">v${escapeHtml(plugin.version)}</span>` : ""}</div>
          <button type="button" class="btn-files-toggle" data-plugin-files="${escapeHtml(plugin.id)}">
            <span>${isFilesExpanded ? "▲ Hide" : "View"} (${filesCount})</span>
          </button>
          ${filesListHtml}
        </td>
        <td style="vertical-align:top; padding-top:12px;">${badges || `<span style="color:var(--magpie-muted);font-size:11px;">Standard</span>`}</td>
        <td style="vertical-align:top; padding-top:12px; color:var(--magpie-muted);">
          <div class="desc-status-cell">
            <span class="component-status-dot dot-${workability.color}" title="${escapeHtml(workability.tooltip)}" aria-label="${escapeHtml(workability.summary)}"></span>
            <span class="desc-text">${escapeHtml(plugin.description || "-")}</span>
          </div>
        </td>
      `;

      const fileToggleBtn = row.querySelector(".btn-files-toggle");
      if (fileToggleBtn) {
        fileToggleBtn.addEventListener("click", (e) => {
          e.preventDefault();
          if (expandedFiles.has(plugin.id)) {
            expandedFiles.delete(plugin.id);
          } else {
            expandedFiles.add(plugin.id);
          }
          renderPluginTable();
        });
      }

      row.querySelector(".plugin-toggle").addEventListener("change", (e) => {
        const checked = e.target.checked;
        let targetPlugins = null;
        if (currentSelection.type === "ide") {
          const ide = hubConfig.ides.find((i) => i.id === currentSelection.id);
          if (ide) {
            if (!ide.plugins) ide.plugins = {};
            ide.plugins[plugin.id] = checked;
            targetPlugins = ide.plugins;
          }
        } else if (currentSelection.type === "project") {
          const proj = hubConfig.projects.find((p) => p.id === currentSelection.id);
          if (proj) {
            if (!proj.plugins) proj.plugins = {};
            proj.plugins[plugin.id] = checked;
            targetPlugins = proj.plugins;
          }
        }

        pendingConnectTargets.add(getSelectionKey());
        updateConnectPendingUI();

        const clearVerified = (compId) => {
          if (currentSelection.type === "ide" && verifiedStatusByIde[currentSelection.id]) {
            delete verifiedStatusByIde[currentSelection.id][compId];
          } else if (currentSelection.type === "project" && verifiedStatusByProject[currentSelection.id]) {
            delete verifiedStatusByProject[currentSelection.id][compId];
          }
        };
        clearVerified(plugin.id);

        // Auto-enable or auto-disable related linked components in real time
        const autoSyncedIds = [];
        const relatedIds = targetPlugins ? getLinkedComponentIdsFor(plugin.id) : [];
        if (targetPlugins && relatedIds.length > 0) {
          for (const relId of relatedIds) {
            if (checked) {
              if (targetPlugins[relId] !== true) {
                targetPlugins[relId] = true;
                clearVerified(relId);
                autoSyncedIds.push(relId);
              }
            } else {
              const wasActive =
                targetPlugins[relId] === true ||
                (targetPlugins[relId] === undefined && activeMap[relId] === true);
              if (wasActive) {
                targetPlugins[relId] = false;
                clearVerified(relId);
                autoSyncedIds.push(relId);
              }
            }
          }
        }

        // Live update checkbox & status dot for this component and all linked rows in real time
        const linkedSet = new Set(relatedIds);
        const affectedSet = new Set([plugin.id, ...relatedIds]);
        tableBody.querySelectorAll("tr").forEach((tr) => {
          const tog = tr.querySelector(".plugin-toggle");
          if (!tog) return;
          const pid = tog.dataset.plugin;
          if (!affectedSet.has(pid)) return;
          if (linkedSet.has(pid)) {
            tog.checked = checked;
          }
          const pObj = discoveredPlugins.find((p) => p.id === pid);
          if (!pObj) return;
          const newWorkability = evaluateComponentWorkability(pObj);
          const dot = tr.querySelector(".component-status-dot");
          if (dot) {
            dot.className = `component-status-dot dot-${newWorkability.color}`;
            dot.title = newWorkability.tooltip;
            dot.setAttribute("aria-label", newWorkability.summary);
          }
        });

        if (autoSyncedIds.length > 0) {
          const names = autoSyncedIds.map((id) => {
            const pObj = discoveredPlugins.find((p) => p.id === id);
            return pObj?.name || id;
          });
          showToast(
            `${checked ? "Auto-enabled" : "Auto-disabled"} linked components: ${names.join(", ")}`,
            "info",
            4000
          );
        }

        triggerSavePreferences();
      });

      tableBody.appendChild(row);
    });
    updateConnectPendingUI();
  }

  // Opens Add Project modal populated with an existing project's info
  function openCloneProjectModal(proj) {
    if ($("projectModalTitle")) $("projectModalTitle").textContent = "Clone Project to Another IDE";
    if ($("projectNameInput")) $("projectNameInput").value = `${proj.name} (Copy)`;
    if ($("projectPathInput")) $("projectPathInput").value = proj.repoPath;

    const select = $("projectIdeSelect");
    if (select) {
      select.innerHTML = "";
      hubConfig.ides.forEach((ide) => {
        const opt = document.createElement("option");
        opt.value = ide.id;
        opt.textContent = ide.name;
        // Pre-select another IDE if available
        if (ide.id !== proj.ideId) opt.selected = true;
        select.appendChild(opt);
      });
    }

    if ($("addProjectModal")) $("addProjectModal").style.display = "flex";
  }

  // Dynamically detect accurate Configuration Link Directory across any user or platform
  async function detectDefaultConfigPath(nameOrAgentType, exePath) {
    try {
      const detected = await apiClient.detectConfigPath(nameOrAgentType, exePath);
      if (detected) return detected;
    } catch { }

    const prof = agentProfiles.find((p) => p.id === nameOrAgentType || p.label.toLowerCase() === String(nameOrAgentType || "").toLowerCase());
    if (prof && prof.defaultConfigPath) {
      return prof.defaultConfigPath;
    }

    const combined = `${nameOrAgentType || ""} ${exePath || ""}`.toLowerCase();
    for (const p of agentProfiles) {
      if (combined.includes(p.id) || combined.includes(p.label.toLowerCase().split(" ")[0])) {
        return p.defaultConfigPath;
      }
    }

    const clean = nameOrAgentType ? String(nameOrAgentType).toLowerCase().replace(/[^a-z0-9_-]/g, "") : "agent";
    return `~/.${clean}/skills`;
  }

  function inferClientName(baseName) {
    if (!baseName) return "Agent";
    const clean = baseName.replace(/\.(exe|lnk|app|cmd|bat)$/i, "");
    const lower = clean.toLowerCase();

    if (lower === "opencode" || lower.startsWith("opencode")) return "OpenCode";
    if (lower === "code" || lower === "vscode" || lower === "visualstudiocode") return "VS Code";
    if (lower === "cursor") return "Cursor";
    if (lower === "windsurf") return "Windsurf";
    if (lower === "agy" || lower.includes("antigravity")) return "Antigravity";
    if (lower === "claude") return "Claude";
    if (lower === "vscodium" || lower === "codium") return "VSCodium";
    if (lower === "zed") return "Zed";

    return clean.charAt(0).toUpperCase() + clean.slice(1);
  }

  // --- OmniRoute AI Gateway State & Controller ---
  async function checkOmniroute(manual = false) {
    const dot = $("omnirouteStatusDot");
    const portLink = $("omniroutePortLink");

    if (manual && dot) {
      dot.className = "status-dot dot-blue";
      dot.title = "Checking OmniRoute health status...";
    }

    try {
      const res = await apiClient.getOmnirouteStatus(omniroutePort);
      if (res && res.port) {
        omniroutePort = res.port;
        if (portLink) {
          portLink.textContent = String(res.port);
          portLink.href = res.url || `http://localhost:${res.port}`;
          portLink.title = `Open OmniRoute on port ${res.port} in default browser (Default password: CHANGEME)`;
        }
      }

      isOmnirouteRunning = Boolean(res?.running);

      if (dot) {
        if (isOmnirouteRunning) {
          dot.className = "status-dot dot-green";
          dot.title = `OmniRoute is active on port ${omniroutePort} (Default password: CHANGEME) - click to check health`;
        } else {
          dot.className = "status-dot dot-red";
          dot.title = `OmniRoute is stopped / unreachable on port ${omniroutePort} - click to check health`;
        }
      }

      if (manual) {
        if (isOmnirouteRunning) {
          showToast(`OmniRoute: Active on port ${omniroutePort} (Default password: CHANGEME)`, "success", 4000, { noEmoji: true });
        } else {
          showToast(`OmniRoute: Stopped / unreachable on port ${omniroutePort}`, "warning", 4000, { noEmoji: true });
        }
      }
    } catch {
      if (dot) {
        dot.className = "status-dot dot-red";
        dot.title = "OmniRoute health check failed";
      }
    }
  }

  async function copyTextToClipboard(text) {
    if (navigator?.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch { }
    }
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.top = "-9999px";
      ta.style.left = "-9999px";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return Boolean(ok);
    } catch {
      return false;
    }
  }

  function setupOmnirouteCapsule() {
    const dot = $("omnirouteStatusDot");
    const portLink = $("omniroutePortLink");
    const capsule = $("omnirouteCapsule");

    const handleCopyPortLink = async (e) => {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      const targetUrl = `http://localhost:${omniroutePort}`;
      await copyTextToClipboard(targetUrl);
      showToast(`Copied port link to clipboard! Paste into your browser to enter: ${targetUrl}`, "info", 5000, { noEmoji: true });
    };

    if (dot) {
      dot.addEventListener("click", async (e) => {
        e.preventDefault();
        e.stopPropagation();
        checkOmniroute(true);
      });
    }

    if (portLink) {
      portLink.addEventListener("click", (e) => {
        handleCopyPortLink(e);
      });
    }

    if (capsule) {
      capsule.addEventListener("click", async (e) => {
        if (e.target === portLink || e.target === dot) return;
        if (isOmnirouteRunning) {
          showToast(`Opening OmniRoute dashboard on port ${omniroutePort}...`, "info", 3000, { noEmoji: true });
          const res = await apiClient.openOmniroute(omniroutePort);
          if (!res?.opened) {
            window.open(`http://localhost:${omniroutePort}`, "_blank", "noopener,noreferrer");
          }
        } else {
          checkOmniroute(true);
        }
      });
    }

    // Initial health check (periodic 5s polling & focus/visibility rechecks are centralized in statusWatcherInterval)
    checkOmniroute(false);
  }

  // --- Foreign Components Modal Prompt (Invariant 5 Compliant) ---
  function promptForeignComponentsModal(agentName, components) {
    return new Promise((resolve) => {
      const modal = $("foreignComponentsModal");
      const nameEl = $("foreignAgentName");
      const listEl = $("foreignComponentsList");
      const btnDelete = $("btnDeleteForeignComponents");
      const btnCancel = $("btnCancelForeignModal");
      const btnClose = $("closeForeignModal");

      if (!modal || !listEl) return resolve("cancel");

      if (nameEl) nameEl.textContent = agentName || "Agent";
      listEl.innerHTML = (components || [])
        .map(
          (c) => `
        <div style="display:flex; justify-content:space-between; align-items:center; padding:4px 0; border-bottom:1px solid rgba(128,128,128,0.15);">
          <div>
            <strong>${escapeHtml(c.name)}</strong>
            <span style="font-size:10.5px; opacity:0.8; margin-left:4px; padding:1px 5px; border-radius:3px; background:rgba(239,68,68,0.15); color:#ef4444;">${escapeHtml(c.type || "foreign")}</span>
          </div>
          <span style="font-size:11px; color:var(--magpie-muted); max-width:240px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(c.path)}">${escapeHtml(c.path)}</span>
        </div>`
        )
        .join("");

      modal.style.display = "flex";

      const cleanup = () => {
        modal.style.display = "none";
        btnDelete?.removeEventListener("click", handleDelete);
        btnCancel?.removeEventListener("click", handleCancel);
        btnClose?.removeEventListener("click", handleCancel);
      };

      const handleDelete = () => {
        cleanup();
        resolve("delete");
      };

      const handleCancel = () => {
        cleanup();
        resolve("cancel");
      };

      btnDelete?.addEventListener("click", handleDelete);
      btnCancel?.addEventListener("click", handleCancel);
      btnClose?.addEventListener("click", handleCancel);
    });
  }

  function setupEventListeners() {
    // Hub Storage Path manual input with debounce
    let hubInputTimer = null;
    if ($("hubPathInput")) {
      $("hubPathInput").addEventListener("input", (e) => {
        clearTimeout(hubInputTimer);
        const cleanVal = (e.target.value || "").trim().replace(/^["']+|["']+$/g, "").trim();
        hubConfig.hubRoot = cleanVal;
        hubInputTimer = setTimeout(async () => {
          await reloadPluginsFromHub();
          renderAll();
          triggerAutoSync();
        }, 350);
      });
      $("hubPathInput").addEventListener("change", async (e) => {
        clearTimeout(hubInputTimer);
        const cleanVal = (e.target.value || "").trim().replace(/^["']+|["']+$/g, "").trim();
        hubConfig.hubRoot = cleanVal;
        await reloadPluginsFromHub();
        renderAll();
        triggerAutoSync();
      });
    }

    // Native HTML5 folder picker for Components Storage Path
    const hubFolderPicker = $("hubFolderPicker");
    if (hubFolderPicker) {
      hubFolderPicker.addEventListener("change", async (e) => {
        const files = e.target.files;
        if (!files || files.length === 0) return;
        let chosenPath = "";
        if (files[0].path) {
          const first = files[0].path;
          const rel = files[0].webkitRelativePath || "";
          if (rel && first.includes(rel.replace(/\//g, "\\"))) {
            chosenPath = first.substring(0, first.indexOf(rel.replace(/\//g, "\\")) + rel.split(/[/\\]/)[0].length);
          } else {
            const parts = first.split(/[/\\]/);
            parts.pop();
            chosenPath = parts.join("\\");
          }
        }
        if (!chosenPath && files[0].webkitRelativePath) {
          const topFolder = files[0].webkitRelativePath.split("/")[0];
          const resolved = await apiClient.resolveDroppedTarget(topFolder, "project");
          if (resolved && resolved.success && resolved.realPath) {
            chosenPath = resolved.realPath;
          } else {
            chosenPath = topFolder;
          }
        }
        if (chosenPath) {
          hubConfig.hubRoot = chosenPath;
          if ($("hubPathInput")) $("hubPathInput").value = chosenPath;
          await reloadPluginsFromHub();
          renderAll();
          triggerAutoSync();
        }
        hubFolderPicker.value = "";
      });
    }

    // Browse Folder for Components Storage Path
    if ($("btnPickHubFolder")) {
      $("btnPickHubFolder").addEventListener("click", async () => {
        if (hubFolderPicker) {
          try { hubFolderPicker.click(); } catch (err) { }
        }
        try {
          $("btnPickHubFolder").textContent = "Opening...";
          const res = await apiClient.browseFileSystem("folder");
          $("btnPickHubFolder").textContent = "Browse...";
          if (res && !res.cancelled && res.realPath) {
            hubConfig.hubRoot = res.realPath;
            if ($("hubPathInput")) $("hubPathInput").value = res.realPath;
            await reloadPluginsFromHub();
            renderAll();
            triggerAutoSync();
          }
        } catch (err) {
          $("btnPickHubFolder").textContent = "Browse...";
          console.warn("Browse Hub folder error:", err);
        }
      });
    }

    // Reset Default Button -> Resets to 1st connected IDE's config link directory
    if ($("btnBrowseHubPath")) {
      $("btnBrowseHubPath").addEventListener("click", async () => {
        // Clear manual hubRoot so it auto-links to 1st connected IDE's config path
        hubConfig.hubRoot = "";
        if ($("hubPathInput")) $("hubPathInput").value = "";
        await reloadPluginsFromHub();
        renderAll();
        triggerAutoSync();
      });
    }

    // Toggle expandable Discovered Components list (Plugins, MCPs, Hooks, Skills, Agents, Rules)
    const btnToggleComp = $("btnToggleComponentsDetails");
    const compPanel = $("componentsExpandPanel");
    if (btnToggleComp && compPanel) {
      btnToggleComp.addEventListener("click", () => {
        const isHidden = compPanel.style.display === "none" || !compPanel.style.display;
        compPanel.style.display = isHidden ? "block" : "none";
        if ($("expandIcon")) $("expandIcon").textContent = isHidden ? "▲" : "▼";
        if ($("expandLabel")) $("expandLabel").textContent = isHidden ? "Collapse Components List" : "Expand Components List";
        if (isHidden) {
          renderCategoryBrowser();
        }
      });
    }

    // Category Filter Tabs
    const catTabs = document.querySelectorAll(".cat-tab");
    catTabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        catTabs.forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        activeCategoryTab = tab.dataset.cat || "all";
        renderCategoryBrowser();
      });
    });

    // Category search input
    const catSearch = $("catSearchInput");
    if (catSearch) {
      catSearch.addEventListener("input", (e) => {
        categorySearchFilter = e.target.value.toLowerCase().trim();
        renderCategoryBrowser();
      });
    }

    // Expand / Collapse All Files in Components & Plugins table
    const btnToggleAll = $("btnToggleAllFiles");
    if (btnToggleAll) {
      btnToggleAll.addEventListener("click", () => {
        allFilesExpanded = !allFilesExpanded;
        if (allFilesExpanded) {
          discoveredPlugins.forEach((p) => expandedFiles.add(p.id));
          btnToggleAll.textContent = "Collapse All Files";
        } else {
          expandedFiles.clear();
          btnToggleAll.textContent = "Expand All Files";
        }
        renderPluginTable();
      });
    }

    // Smart Middleware Toggle
    if ($("smartMiddlewareToggle")) {
      $("smartMiddlewareToggle").addEventListener("change", async (e) => {
        if (!hubConfig.smartMiddleware) hubConfig.smartMiddleware = {};
        hubConfig.smartMiddleware.enabled = e.target.checked;
        if ($("middlewareStatusLabel")) {
          $("middlewareStatusLabel").textContent = e.target.checked
            ? "Smart Middleware: Active"
            : "Smart Middleware: Bypassed";
          $("middlewareStatusLabel").className = `toggle-label ${e.target.checked ? "" : "disabled"}`;
        }
        if ($("gatewayStatus")) {
          $("gatewayStatus").textContent = e.target.checked ? "Active" : "Disabled";
        }
        triggerAutoSync();
      });
    }

    // Adjustable Tool Cap input
    if ($("maxToolsInput")) {
      $("maxToolsInput").addEventListener("input", (e) => {
        let val = parseInt(e.target.value, 10);
        if (isNaN(val) || val < 1) val = 96;
        if (!hubConfig.smartMiddleware) hubConfig.smartMiddleware = {};
        hubConfig.smartMiddleware.maxTools = val;
        if ($("capSubtitle")) {
          $("capSubtitle").textContent = `Capping at ${val} safe tools for Smart Middleware`;
        }
        triggerAutoSync();
      });
    }

    // Default button (Reset cap to 96)
    if ($("btnResetCap")) {
      $("btnResetCap").addEventListener("click", () => {
        if (!hubConfig.smartMiddleware) hubConfig.smartMiddleware = {};
        hubConfig.smartMiddleware.maxTools = 96;
        if ($("maxToolsInput")) $("maxToolsInput").value = 96;
        if ($("capSubtitle")) $("capSubtitle").textContent = "Capping at 96 safe tools for Smart Middleware";
        triggerAutoSync();
      });
    }

    // Standardize Storage Structure Prompt Copy Button (with version display)
    const STORAGE_PROMPT_VERSION = "V1.12";
    const btnCopyPrompt = $("btnCopyStoragePrompt");
    if (btnCopyPrompt) {
      const originalText = `Copy Prompt (${STORAGE_PROMPT_VERSION})`;
      btnCopyPrompt.textContent = originalText;
      btnCopyPrompt.addEventListener("click", async () => {
        const effectiveHub = computeEffectiveHubPath();
        const storagePath = effectiveHub?.path || "";
        const targetPathHeader = storagePath ? `Components Storage Target Path: ${storagePath}\n\n` : "";

        const promptText = `[Components Storage Specification & Upstream Rules Prompt ${STORAGE_PROMPT_VERSION}]

${targetPathHeader}Enforce this Components Storage layout, rules, and cleanup invariants:

1. Layout (<Components Storage Path>/):
- plugins/<name>/: plugin.json ("upstream"), opt mcp_config.json, hooks.json, skills/<name>/SKILL.md, agents/<name>.md, rules/<name>.md
- app/<name>/: app.json ("id","name","version","description","upstream", opt "env"/"executable") + runtimes (ms-playwright; never in shared/)
- shared/: agent-connectors.json, handoff/<agent-id>/, _upstream_backups/, middleware-intents.json, _linked_components/ (*.json|*.md), joint skill dirs (e.g. stagehand-fastcrw) — preserve always
- skills/: standalone skills only; catalogs: hub-config.json, plugins.json, apps.json, skills.json

2. Collisions, Duplicates & No Auto-Bridging:
- Collisions: Prefix colliding plugin skills (A-plan, B-plan); suffix other duplicates -1, -2.
- No Duplicate Standalone Copies: Keep plugin-owned items out of root skills/, rules/, agents/, and IDE configs (~/.gemini/config/{skills,rules,mcp_config.json,hooks.json}, ~/.cursor/rules/, ~/.claude/); remove old duplicates without adding junctions.
- No Auto-Bridge or Auto-Enable Without Permission: Write only under <Components Storage Path> (plugins/, app/, skills/). Never auto-create IDE links/configs or auto-enable in catalogs; Magpie manages activation.
- Plugin-Scoped MCP Paths: Keep relative script args (cdp_launcher.mjs) in plugins/<name>/mcp_config.json, never top-level IDE mcp_config.json.

3. Linked Components (shared/_linked_components/*.json|*.md):
- Multi-component workflows (/browsernotdefault -> stagehand, fastcrw, lightpanda, ms-playwright): add a group (id, skills, components, bidirectional: true) so toggling one in Magpie auto-enables/disables linked components.

4. Mandatory Upstream Links:
- plugin.json & app.json: "upstream": "https://github.com/<owner>/<repo>".
- SKILL.md, rules/*.md, agents/*.md: upstream: "https://github.com/<owner>/<repo>" in YAML frontmatter.

5. Complete Removal & Cleanup:
- Remove ALL artifacts: plugins/, app/, or skills/ dir, bridged junctions, MCP/hook entries, trim intents in shared/middleware-intents.json, prune IDs in shared/_linked_components/.

6. Automated Upstream Updates, User Mods, Encoding & Stability:
- Automated Upstream Updates: Prohibit/remove local updaters (update_checker.mjs, update_check_state.json). On first-time setup only, ask ONE TIME ONLY for frequency (every 2 days, every 3 days, or 1 day per week) and create ONE native scheduled automation task with manual run to update from upstream; skip asking once already set up.
- Preserve User Mods: Never delete user self-improved/modified items—amend to fit upstream after showing a plan and waiting for "proceed". Tag mods (<!-- user-modified: ... -->) in the component file.
- Strict UTF-8 without BOM. One-Time Rearrangement Stability: never reorganize existing folders unless requested.

7. Smart Middleware Intents & Health Check:
- Initial Run Seeding: Scan plugins/ and skills/ (standalone skills) to seed shared/middleware-intents.json (tool patterns + intent keywords); update on add, trim on removal.
- Health Check (when asked with this skill): Rescan <Components Storage Path>/ & IDE configs to delete leftovers (duplicate standalone copies, dangling junctions, ghost dirs, local updaters, stale _linked_components/ IDs) and amend shared/middleware-intents.json for plugins/ & skills/.

8. Mandatory Persistent Agent Rule:
- Install .agents/rules/components-storage-upstream-rule.md ALWAYS TRIGGERED on addendum, edit, removal, or health check in ${storagePath || "Components Storage Path"}, enforcing Rules 1–7.`;

        let copied = false;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          try {
            await navigator.clipboard.writeText(promptText);
            copied = true;
          } catch { }
        }
        if (!copied) {
          try {
            const ta = document.createElement("textarea");
            ta.value = promptText;
            ta.style.position = "fixed";
            ta.style.opacity = "0";
            document.body.appendChild(ta);
            ta.select();
            document.execCommand("copy");
            document.body.removeChild(ta);
            copied = true;
          } catch { }
        }

        btnCopyPrompt.textContent = copied ? "Copied!" : "Copy Failed";
        btnCopyPrompt.classList.add("copied");
        setTimeout(() => {
          btnCopyPrompt.textContent = originalText;
          btnCopyPrompt.classList.remove("copied");
        }, 2000);
      });
    }

    const agentTypeSelect = $("agentTypeSelect");
    const agentCapabilityChips = $("agentCapabilityChips");
    const agentTargetPaths = $("agentTargetPaths");
    const autoDetectToggle = $("autoDetectConfigToggle");
    const ideConfigInput = $("ideConfigInput");
    const ideExeInput = $("ideExeInput");
    const ideNameInput = $("ideNameInput");
    const autoDetectLabel = $("autoDetectLabel");
    const configHint = $("configHint");

    if ($("btnToggleComponentPaths")) {
      $("btnToggleComponentPaths").addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const body = $("componentPathsBody");
        const isCollapsed = !body || body.style.display === "none";
        setComponentPathsCollapsed(!isCollapsed);
      });
    }
    if ($("componentPathsToggleTitle")) {
      $("componentPathsToggleTitle").addEventListener("click", () => {
        const body = $("componentPathsBody");
        const isCollapsed = !body || body.style.display === "none";
        setComponentPathsCollapsed(!isCollapsed);
      });
    }

    if ($("btnResetComponentPaths")) {
      $("btnResetComponentPaths").addEventListener("click", () => {
        const sel = agentTypeSelect?.value || "antigravity";
        populateComponentPathsInputs(sel);
      });
    }

    // Modal triggers
    if ($("openAddIdeModalBtn")) {
      $("openAddIdeModalBtn").addEventListener("click", () => {
        editingIdeId = null;
        if ($("addIdeModal")) $("addIdeModal").style.display = "flex";
        const titleEl = $("addIdeModal")?.querySelector(".modal-head h3");
        if (titleEl) titleEl.textContent = "Add Agent IDE / Binary Link";
        if ($("saveIdeBtn")) $("saveIdeBtn").textContent = "Add IDE";
        if ($("ideNameInput")) $("ideNameInput").value = "";
        if ($("ideExeInput")) $("ideExeInput").value = "";
        const selType = agentTypeSelect?.value || "claude-code";
        const prof = agentProfiles.find((p) => p.id === selType);
        if (ideNameInput && prof) {
          ideNameInput.value = prof.label;
        }
        renderSelectedAgentMeta(selType);
        updateAutoDetectState();
        setComponentPathsCollapsed(true);
      });
    }
    if ($("closeIdeModal")) $("closeIdeModal").addEventListener("click", () => $("addIdeModal").style.display = "none");
    if ($("cancelIdeBtn")) $("cancelIdeBtn").addEventListener("click", () => $("addIdeModal").style.display = "none");

    async function updateAutoDetectState() {
      if (!autoDetectToggle || !ideConfigInput) return;
      const selectedType = agentTypeSelect?.value || "antigravity";
      const isCustom = selectedType === "custom";
      const isAuto = isCustom ? false : autoDetectToggle.checked;
      ideConfigInput.readOnly = isAuto;
      if (autoDetectLabel) {
        autoDetectLabel.textContent = isAuto ? "Auto-detect: ON" : "Auto-detect: OFF";
        autoDetectLabel.style.color = isAuto ? "#16a34a" : "var(--magpie-muted)";
      }
      if (configHint) {
        configHint.textContent = isAuto
          ? "Automatically resolved for selected Agent Profile. Turn off to type custom path."
          : "Manual input active. Enter full path where skills/plugins should be linked.";
      }
      if (isAuto) {
        const lookupKey = selectedType !== "custom" ? selectedType : (ideNameInput?.value || "agent");
        ideConfigInput.value = await detectDefaultConfigPath(lookupKey, ideExeInput?.value);
      }
    }

    if (agentTypeSelect) {
      agentTypeSelect.addEventListener("change", async () => {
        const sel = agentTypeSelect.value;
        const prof = agentProfiles.find((p) => p.id === sel);
        if (prof && ideNameInput) {
          ideNameInput.value = prof.label;
        }
        if (sel === "custom" && autoDetectToggle) {
          autoDetectToggle.checked = false;
        } else if (autoDetectToggle) {
          autoDetectToggle.checked = true;
        }
        renderSelectedAgentMeta(sel);
        await updateAutoDetectState();
      });
    }

    if (autoDetectToggle) {
      autoDetectToggle.addEventListener("change", updateAutoDetectState);
    }
    if (ideNameInput) {
      ideNameInput.addEventListener("input", () => {
        if (autoDetectToggle?.checked) updateAutoDetectState();
      });
    }
    if (ideExeInput) {
      ideExeInput.addEventListener("input", () => {
        if (autoDetectToggle?.checked) updateAutoDetectState();
      });
    }

    // Native HTML5 file picker for Agent Executable
    const ideExePicker = $("ideExePicker");
    if (ideExePicker) {
      ideExePicker.addEventListener("change", async (e) => {
        const files = e.target.files;
        if (!files || files.length === 0) return;
        const file = files[0];
        const rawPath = file.path || file.name;
        const res = await apiClient.resolveDroppedTarget(rawPath, "ide");
        if (res && res.success && res.realPath) {
          if (ideExeInput) ideExeInput.value = res.realPath;
          if (ideNameInput) ideNameInput.value = res.name;
          if (res.agentType && agentTypeSelect) {
            agentTypeSelect.value = res.agentType;
            renderSelectedAgentMeta(res.agentType);
          }
          if (autoDetectToggle?.checked && ideConfigInput) {
            ideConfigInput.value = res.configPath;
          }
        } else {
          if (ideExeInput) ideExeInput.value = rawPath;
          if (ideNameInput) ideNameInput.value = inferClientName(file.name);
          await updateAutoDetectState();
        }
        ideExePicker.value = "";
      });
    }

    // Browse Button for Agent Binary Path
    if ($("btnBrowseIdeExe")) {
      $("btnBrowseIdeExe").addEventListener("click", async () => {
        if (ideExePicker) {
          try { ideExePicker.click(); } catch (err) { }
        }
        try {
          $("btnBrowseIdeExe").textContent = "Opening...";
          const res = await apiClient.browseFileSystem("file");
          $("btnBrowseIdeExe").textContent = "Browse...";
          if (res && !res.cancelled && res.realPath) {
            if (ideExeInput) ideExeInput.value = res.realPath;
            const resolved = await apiClient.resolveDroppedTarget(res.realPath, "ide");
            if (resolved && resolved.success) {
              if (ideNameInput) ideNameInput.value = resolved.name;
              if (autoDetectToggle?.checked && ideConfigInput) {
                ideConfigInput.value = resolved.configPath;
              }
            } else {
              if (ideNameInput) ideNameInput.value = res.name || inferClientName(res.realPath);
            }
          }
        } catch (err) {
          $("btnBrowseIdeExe").textContent = "Browse...";
          console.warn("Browse IDE binary error:", err);
        }
      });
    }

    // Native HTML5 folder picker for Project Repository
    const projectFolderPicker = $("projectFolderPicker");
    if (projectFolderPicker) {
      projectFolderPicker.addEventListener("change", async (e) => {
        const files = e.target.files;
        if (!files || files.length === 0) return;
        let chosenPath = "";
        if (files[0].path) {
          const first = files[0].path;
          const rel = files[0].webkitRelativePath || "";
          if (rel && first.includes(rel.replace(/\//g, "\\"))) {
            chosenPath = first.substring(0, first.indexOf(rel.replace(/\//g, "\\")) + rel.split(/[/\\]/)[0].length);
          } else {
            const parts = first.split(/[/\\]/);
            parts.pop();
            chosenPath = parts.join("\\");
          }
        }
        if (!chosenPath && files[0].webkitRelativePath) {
          const topFolder = files[0].webkitRelativePath.split("/")[0];
          const resolved = await apiClient.resolveDroppedTarget(topFolder, "project");
          if (resolved && resolved.success && resolved.realPath) {
            chosenPath = resolved.realPath;
          } else {
            chosenPath = topFolder;
          }
        }
        if (chosenPath) {
          if ($("projectPathInput")) $("projectPathInput").value = chosenPath;
          if ($("projectNameInput")) {
            const name = chosenPath.split(/[/\\]/).filter(Boolean).pop();
            if (name) $("projectNameInput").value = name;
          }
        }
        projectFolderPicker.value = "";
      });
    }

    // Browse Button for Project Repository Path
    if ($("btnBrowseProjectPath")) {
      $("btnBrowseProjectPath").addEventListener("click", async () => {
        if (projectFolderPicker) {
          try { projectFolderPicker.click(); } catch (err) { }
        }
        try {
          $("btnBrowseProjectPath").textContent = "Opening...";
          const res = await apiClient.browseFileSystem("folder");
          $("btnBrowseProjectPath").textContent = "Browse...";
          if (res && !res.cancelled && res.realPath) {
            if ($("projectPathInput")) $("projectPathInput").value = res.realPath;
            if ($("projectNameInput")) $("projectNameInput").value = res.name;
          }
        } catch (err) {
          $("btnBrowseProjectPath").textContent = "Browse...";
          console.warn("Browse project repository error:", err);
        }
      });
    }

    if ($("openAddProjectModalBtn")) {
      $("openAddProjectModalBtn").addEventListener("click", () => {
        editingProjectId = null;
        if ($("projectModalTitle")) $("projectModalTitle").textContent = "Add Project Repository";
        if ($("saveProjectBtn")) $("saveProjectBtn").textContent = "Save Project";
        if ($("projectNameInput")) $("projectNameInput").value = "";
        if ($("projectPathInput")) $("projectPathInput").value = "";

        const select = $("projectIdeSelect");
        if (select) {
          select.innerHTML = "";
          hubConfig.ides.forEach((ide) => {
            const opt = document.createElement("option");
            opt.value = ide.id;
            opt.textContent = ide.name;
            select.appendChild(opt);
          });
        }
        if ($("addProjectModal")) $("addProjectModal").style.display = "flex";
      });
    }
    if ($("closeProjectModal")) $("closeProjectModal").addEventListener("click", () => $("addProjectModal").style.display = "none");
    if ($("cancelProjectBtn")) $("cancelProjectBtn").addEventListener("click", () => $("addProjectModal").style.display = "none");

    // Add / Edit IDE save
    if ($("saveIdeBtn")) {
      $("saveIdeBtn").addEventListener("click", async () => {
        const agentType = $("agentTypeSelect")?.value || "custom";
        const prof = agentProfiles.find((p) => p.id === agentType);
        const name = $("ideNameInput")?.value?.trim() || prof?.label || "Agent";
        const exePath = $("ideExeInput")?.value?.trim() || "";
        let configPath = $("ideConfigInput")?.value?.trim();

        if (autoDetectToggle?.checked || !configPath) {
          configPath = await detectDefaultConfigPath(agentType !== "custom" ? agentType : name, exePath);
        }

        if (!name || !configPath) {
          showToast("Please provide an Agent/IDE name and configuration path.", "error");
          return;
        }

        const componentPaths = collectComponentPathsFromInputs();

        const ideCandidate = {
          name,
          agentType,
          exePath,
          configPath,
          componentPaths,
        };

        // Scan connected agent for foreign components not from Components Storage Path
        let foreignScanRes = null;
        try {
          foreignScanRes = await apiClient.scanForeignComponents(ideCandidate);
          if (foreignScanRes && foreignScanRes.hasForeign && foreignScanRes.foreignComponents?.length > 0) {
            const userChoice = await promptForeignComponentsModal(name, foreignScanRes.foreignComponents);
            if (userChoice === "delete") {
              await apiClient.cleanForeignComponents(foreignScanRes.foreignComponents);
              showToast(`Deleted ${foreignScanRes.foreignComponents.length} foreign components from ${name}`, "success");
            }
          }
        } catch (err) {
          console.warn("Foreign components scan error:", err);
        }

        let targetIdeEntry = null;
        if (editingIdeId) {
          const existing = hubConfig.ides.find((i) => i.id === editingIdeId);
          if (existing) {
            existing.name = name;
            existing.agentType = agentType;
            existing.exePath = exePath;
            existing.configPath = configPath;
            existing.componentPaths = componentPaths;
            targetIdeEntry = existing;
          }
        } else {
          const baseId = (agentType !== "custom" ? agentType : name).toLowerCase().replace(/[^a-z0-9]/g, "-");
          const normConfig = (configPath || "").trim().toLowerCase().replace(/\\/g, "/");
          const existing = hubConfig.ides.find((i) =>
            i.id === baseId ||
            (agentType && agentType !== "custom" && i.agentType === agentType) ||
            (normConfig && (i.configPath || "").trim().toLowerCase().replace(/\\/g, "/") === normConfig)
          );

          if (existing) {
            // Update in-place to avoid duplicate agents and bridges (Requirement R3)
            existing.name = name;
            existing.agentType = agentType;
            existing.exePath = exePath;
            existing.configPath = configPath;
            existing.componentPaths = componentPaths;
            currentSelection = { type: "ide", id: existing.id };
            targetIdeEntry = existing;
          } else {
            const newIde = { id: baseId, name, agentType, exePath, configPath, componentPaths, enabled: true, plugins: {} };
            hubConfig.ides.push(newIde);
            currentSelection = { type: "ide", id: baseId };
            targetIdeEntry = newIde;
          }
        }

        // Auto-enable components from Components Storage Path in the Components & Plugins list
        if (targetIdeEntry) {
          if (!targetIdeEntry.plugins) targetIdeEntry.plugins = {};
          let autoEnabledCount = 0;

          if (foreignScanRes && foreignScanRes.hubComponents?.length > 0) {
            for (const hc of foreignScanRes.hubComponents) {
              if (hc.id && !targetIdeEntry.plugins[hc.id]) {
                targetIdeEntry.plugins[hc.id] = true;
                autoEnabledCount++;
              }
            }
          }

          if (discoveredPlugins.length > 0) {
            for (const p of discoveredPlugins) {
              if (targetIdeEntry.plugins[p.id]) continue;
              const pName = p.name || p.id;
              if (foreignScanRes?.hubComponents?.some((hc) => hc.name === pName || hc.id === p.id)) {
                targetIdeEntry.plugins[p.id] = true;
                autoEnabledCount++;
              }
            }
          }

          if (autoEnabledCount > 0) {
            showToast(`Auto-enabled ${autoEnabledCount} component(s) from Components Storage Path for ${name}`, "success");
          }
        }

        if ($("addIdeModal")) $("addIdeModal").style.display = "none";
        editingIdeId = null;
        triggerAutoSync();
        renderAll();
      });
    }

    // Add / Edit Project save
    if ($("saveProjectBtn")) {
      $("saveProjectBtn").addEventListener("click", async () => {
        const name = $("projectNameInput")?.value?.trim();
        const ideId = $("projectIdeSelect")?.value;
        const repoPath = $("projectPathInput")?.value?.trim();

        if (!name || !repoPath) {
          showToast("Please provide project name and repository path.", "error");
          return;
        }

        if (editingProjectId) {
          const existing = hubConfig.projects.find((p) => p.id === editingProjectId);
          if (existing) {
            existing.name = name;
            existing.ideId = ideId;
            existing.repoPath = repoPath;
          }
        } else {
          const id = "proj-" + Date.now();
          hubConfig.projects.push({ id, name, ideId, repoPath, plugins: {} });
        }

        if ($("addProjectModal")) $("addProjectModal").style.display = "none";
        editingProjectId = null;
        triggerAutoSync();
        renderAll();
      });
    }

    // Rescan button & Progress Modal
    if ($("closeRescanModal")) $("closeRescanModal").addEventListener("click", () => $("rescanProgressModal").style.display = "none");
    if ($("btnDoneRescan")) $("btnDoneRescan").addEventListener("click", () => $("rescanProgressModal").style.display = "none");

    // Status Checking Progress Modal
    if ($("closeStatusCheckingModal")) $("closeStatusCheckingModal").addEventListener("click", () => statusCheckingUI.hide());
    if ($("btnBackgroundStatusCheck")) $("btnBackgroundStatusCheck").addEventListener("click", () => statusCheckingUI.hide());
    if ($("btnDoneStatusCheck")) $("btnDoneStatusCheck").addEventListener("click", () => statusCheckingUI.hide());

    // Connect button: Explicit manual connection trigger (Requirements R1, R2, R3)
    const connectBtn = $("connectBtn");
    if (connectBtn) {
      connectBtn.addEventListener("click", async () => {
        let target = null;
        let targetName = "";
        let isProject = false;

        if (currentSelection.type === "ide") {
          target = hubConfig.ides.find((i) => i.id === currentSelection.id);
          targetName = target?.name || target?.id || "Agent";
        } else if (currentSelection.type === "project") {
          isProject = true;
          const proj = hubConfig.projects.find((p) => p.id === currentSelection.id);
          const parentIde = proj ? hubConfig.ides.find((i) => i.id === proj.ideId) : null;
          target = parentIde ? { ...parentIde, project: proj } : { id: proj?.id, agentType: "custom", configPath: proj?.repoPath, plugins: proj?.plugins };
          targetName = proj?.name || "Project";
        }

        if (!target) {
          showToast("No agent or project selected to connect.", "error");
          return;
        }

        connectBtn.disabled = true;
        const origText = "Connect";
        connectBtn.textContent = "Connecting...";
        const indicator = $("syncIndicator");
        if (indicator) {
          indicator.textContent = `Connecting to ${targetName}...`;
          indicator.className = "sync-indicator syncing";
        }

        const connectKey = getSelectionKey();
        try {
          // 1. Ensure current configuration preferences are persisted first and dispatch connect request
          await persistConfig(false, { connect: true, sync: true, connectTarget: target });

          // 2. Execute explicit connection
          let connectRes = null;
          if (isProject) {
            connectRes = await apiClient.connectTarget(target, { isProject: true });
          } else {
            connectRes = await apiClient.connectTarget(target);
          }

          if (connectRes && connectRes.success !== false) {
            pendingConnectTargets.delete(connectKey);
            storageModifiedPending = false;
            try {
              const eff = computeEffectiveHubPath();
              const freshMod = await apiClient.checkModifications(eff?.path || "");
              if (freshMod?.currentSnapshot?.hash) {
                lastKnownStorageHash = freshMod.currentSnapshot.hash;
              }
            } catch { }
            updateConnectPendingUI();
            let syncResult = connectRes.result || connectRes.sync;
            if (connectRes.sync?.results) {
              for (const r of connectRes.sync.results) {
                if (r.ideId) lastSyncByIde[r.ideId] = r;
                if (r.projectId && r.projectId === target.id) syncResult = r;
              }
            } else if (target.id) {
              lastSyncByIde[target.id] = syncResult || { success: true };
            }

            connectBtn.textContent = "✓ Connected";
            connectBtn.style.background = "#16a34a";
            connectBtn.style.borderColor = "transparent";

            if (indicator) {
              indicator.textContent = "Connected";
              indicator.className = "sync-indicator";
            }

            let summaryStr = "Synchronized";
            if (syncResult?.summary) {
              const s = syncResult.summary;
              if (syncResult.mode === "bundle") {
                summaryStr = `${s.plugins || 0} plugin bundle(s)`;
              } else {
                summaryStr = `${s.skills || 0} skills · ${s.mcp || 0} MCP`;
              }
            }
            showToast(`Connected to ${targetName} (${summaryStr})`, "success");

            renderAll();

            setTimeout(() => {
              connectBtn.disabled = false;
              connectBtn.textContent = origText;
              connectBtn.style.background = "";
              connectBtn.style.borderColor = "";
            }, 2500);
          } else {
            const errMsg = connectRes?.error || "Connection failed";
            connectBtn.textContent = "✗ Failed";
            connectBtn.style.background = "#dc2626";
            connectBtn.style.borderColor = "transparent";

            if (indicator) {
              indicator.textContent = "Connection Failed";
              indicator.className = "sync-indicator";
            }

            showToast(`Connection failed to ${targetName}: ${errMsg}`, "error");

            setTimeout(() => {
              connectBtn.disabled = false;
              connectBtn.textContent = origText;
              connectBtn.style.background = "";
              connectBtn.style.borderColor = "";
            }, 3000);
          }
        } catch (err) {
          console.error("Connect error:", err);
          connectBtn.textContent = "✗ Error";
          showToast(`Connect error: ${err.message}`, "error");

          setTimeout(() => {
            connectBtn.disabled = false;
            connectBtn.textContent = origText;
            connectBtn.style.background = "";
            connectBtn.style.borderColor = "";
          }, 3000);
        }
      });
    }

    if ($("rescanBtn")) {
      $("rescanBtn").addEventListener("click", async () => {
        const modal = $("rescanProgressModal");
        const bar = $("rescanProgressBar");
        const step = $("rescanStatusStep");
        const pct = $("rescanStatusPct");
        const banner = $("rescanSummaryBanner");
        const cards = $("rescanCardsContainer");

        if (modal) modal.style.display = "flex";
        if (banner) banner.style.display = "none";
        if (bar) bar.style.width = "15%";
        if (pct) pct.textContent = "15%";
        if (step) step.textContent = "Connecting to Hub components storage path...";
        if (cards) cards.innerHTML = `<div style="font-size:12px; color:var(--magpie-muted); padding:8px;">Initializing scan...</div>`;

        if ($("hubPathInput")) {
          hubConfig.hubRoot = ($("hubPathInput").value || "").trim().replace(/^["']+|["']+$/g, "").trim();
        }
        const effectivePath = computeEffectiveHubPath().path;
        const norm = normalizePathForCompare(effectivePath);
        try {
          localStorage.removeItem("magpie_plugins_" + norm);
        } catch { }

        await new Promise((r) => setTimeout(r, 200));
        if (bar) bar.style.width = "40%";
        if (pct) pct.textContent = "40%";
        if (step) step.textContent = `Scanning plugins & components in ${effectivePath}...`;

        let scanResult = null;
        try {
          const resp = await fetch(`${API_BASE}/api/rescan`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ hubRoot: effectivePath }),
          });
          if (resp.ok) scanResult = await resp.json();
        } catch (err) {
          console.warn("API rescan error, falling back to local sync:", err);
        }

        if (bar) bar.style.width = "75%";
        if (pct) pct.textContent = "75%";
        if (step) step.textContent = "Verifying linking connection status & updating cross-agent communication bridge...";

        await persistConfig(true);
        await reloadPluginsFromHub(true);
        if (scanResult?.storageHash) {
          lastKnownStorageHash = scanResult.storageHash;
        } else if (globalThis.__PLUGINS_CACHE__?.storageHash) {
          lastKnownStorageHash = globalThis.__PLUGINS_CACHE__.storageHash;
        }
        if (scanResult?.hadChanges === true) {
          storageModifiedPending = true;
        }
        renderAll();

        await new Promise((r) => setTimeout(r, 250));
        if (bar) bar.style.width = "100%";
        if (pct) pct.textContent = "100%";
        if (step) step.textContent = "Synchronization & Verification Complete!";
        if (banner) banner.style.display = "block";

        if (cards) {
          cards.innerHTML = "";

          // Hub Status Card
          const hubCard = document.createElement("div");
          hubCard.style.cssText = "padding:10px 12px; border:1px solid var(--magpie-border, #333); border-radius:6px; background:var(--magpie-surface-alt, rgba(255,255,255,0.02)); font-size:12px;";
          hubCard.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
              <span style="font-weight:600;">📁 Hub Storage Path (Components Storage)</span>
              <span style="font-size:11px; padding:2px 8px; border-radius:4px; background:rgba(34,197,94,0.15); color:#22c55e; font-weight:600;">🟢 Connected</span>
            </div>
            <div style="color:var(--magpie-muted); font-size:11px; word-break:break-all;">Path: ${escapeHtml(effectivePath)}</div>
            <div style="font-size:11px; color:#60a5fa; margin-top:2px;">Discovered: ${allPluginsList.length} plugins, ${allPluginsList.reduce((acc, p) => acc + (p.skills?.length || 0), 0)} skills</div>
          `;
          cards.appendChild(hubCard);

          // Cross-Agent Communication Bridge Card
          const bridgeCard = document.createElement("div");
          bridgeCard.style.cssText = "padding:10px 12px; border:1px solid var(--magpie-border, #333); border-radius:6px; background:var(--magpie-surface-alt, rgba(255,255,255,0.02)); font-size:12px;";
          bridgeCard.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
              <span style="font-weight:600;">🔗 Cross-Agent Communication Bridge</span>
              <span style="font-size:11px; padding:2px 8px; border-radius:4px; background:rgba(34,197,94,0.15); color:#22c55e; font-weight:600;">🟢 Active</span>
            </div>
            <div style="color:var(--magpie-muted); font-size:11px;">Bridge Manifest: agent-space-bridge.json · Connectors: shared/agent-connectors.json</div>
            <div style="font-size:11px; color:#10b981; margin-top:2px;">Status: All connected agents synchronized with live handoff inboxes in ${escapeHtml(effectivePath || "Components Storage")}</div>
          `;
          cards.appendChild(bridgeCard);

          // Connected IDE Cards
          hubConfig.ides.forEach((ide) => {
            const ideCard = document.createElement("div");
            ideCard.style.cssText = "padding:10px 12px; border:1px solid var(--magpie-border, #333); border-radius:6px; background:var(--magpie-surface-alt, rgba(255,255,255,0.02)); font-size:12px;";
            const sync = lastSyncByIde[ide.id];
            let summaryText = "";
            if (sync?.summary) {
              const s = sync.summary;
              if (sync.mode === "bundle") {
                summaryText = `${s.plugins || 0} bundles · ${s.skills || 0} skills · ${s.rules || 0} rules · ${s.agents || 0} subagents`;
              } else {
                summaryText = `${s.skills || 0} skills · ${s.commands || 0} commands · ${s.mcp || 0} MCP · ${s.rules || 0} rules · ${s.agents || 0} agents`;
              }
            } else {
              summaryText = "Linking verified";
            }

            ideCard.innerHTML = `
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
                <span style="font-weight:600;">🤖 ${escapeHtml(ide.name)} (${escapeHtml(ide.agentType || "Agent")})</span>
                <span style="font-size:11px; padding:2px 8px; border-radius:4px; background:rgba(34,197,94,0.15); color:#22c55e; font-weight:600;">🟢 Connected & Synced</span>
              </div>
              <div style="color:var(--magpie-muted); font-size:11px; word-break:break-all;">Target: ${escapeHtml(ide.configPath)}</div>
              <div style="font-size:11px; color:#3b82f6; margin-top:2px;">Linked Components: ${escapeHtml(summaryText)}</div>
            `;
            cards.appendChild(ideCard);
          });

          // Connected Project Overrides Cards
          (hubConfig.projects || []).forEach((proj) => {
            const projCard = document.createElement("div");
            projCard.style.cssText = "padding:10px 12px; border:1px solid var(--magpie-border, #333); border-radius:6px; background:var(--magpie-surface-alt, rgba(255,255,255,0.02)); font-size:12px;";
            projCard.innerHTML = `
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
                <span style="font-weight:600;">📂 Project: ${escapeHtml(proj.name)}</span>
                <span style="font-size:11px; padding:2px 8px; border-radius:4px; background:rgba(34,197,94,0.15); color:#22c55e; font-weight:600;">🟢 Synced</span>
              </div>
              <div style="color:var(--magpie-muted); font-size:11px; word-break:break-all;">Repository: ${escapeHtml(proj.repoPath)}</div>
              <div style="font-size:11px; color:#10b981; margin-top:2px;">Git Exclude Protection: Active (.git/info/exclude)</div>
            `;
            cards.appendChild(projCard);
          });
        }
      });
    }

    // Dismiss button for startup auto-reconnect banner
    if ($("btnDismissStartupBanner")) {
      $("btnDismissStartupBanner").addEventListener("click", () => {
        const banner = $("startupReconnectBanner");
        if (banner) banner.style.display = "none";
      });
    }
  }

  function renderStartupReconnectStatus(result) {
    const banner = $("startupReconnectBanner");
    const msg = $("startupReconnectMsg");
    const title = $("startupReconnectTitle");
    const icon = $("startupReconnectIcon");
    const badge = $("hubPathBadge");

    if (!banner || !msg) return;

    if (result?.hasChanges && result?.autoReconnected) {
      banner.style.display = "flex";
      banner.className = "startup-reconnect-banner active";
      if (title) title.textContent = "⚡ Auto-reconnected Connected Agents";
      if (icon) icon.textContent = "⚡";
      let text = `Detected changes in Components Storage Path: ${result.summary}. Auto-reconnected ${result.connectedAgentsCount || 0} agent(s).`;
      if (result.centralUpdates?.checked) {
        text += ` • ${result.centralUpdates.summary}`;
      }
      msg.textContent = text;
      if (badge && !badge.classList.contains("disabled")) {
        badge.textContent = "✓ Auto-Synced on Startup";
        badge.className = "hub-path-badge auto";
      }
    } else if (result?.centralUpdates?.checked) {
      banner.style.display = "flex";
      banner.className = "startup-reconnect-banner active";
      if (title) title.textContent = "📅 Centralized Weekly Upstream Check";
      if (icon) icon.textContent = "📅";
      msg.textContent = `${result.centralUpdates.summary} (Centralized Monday weekly check)`;
      if (badge && !badge.classList.contains("disabled") && (!hubConfig.hubRoot || hubConfig.hubRoot.trim() === "")) {
        badge.textContent = "✓ Upstream Verified";
        badge.className = "hub-path-badge auto";
      }
    } else if (result && result.hasChanges === false) {
      if (badge && !badge.classList.contains("disabled") && (!hubConfig.hubRoot || hubConfig.hubRoot.trim() === "")) {
        badge.textContent = "✓ In Sync with Storage";
        badge.className = "hub-path-badge auto";
      }
    }
  }

  let lastMagpieSetAt = 0;
  let magpieSetTimer = null;

  async function pushOptionsToMagpie(forceRescanNonce = false, connectTarget = null) {
    if (!globalThis.magpie?.options?.set) return;
    const now = Date.now();
    const waitMs = Math.max(0, 1080 - (now - lastMagpieSetAt));
    if (waitMs > 0) {
      await new Promise((r) => {
        clearTimeout(magpieSetTimer);
        magpieSetTimer = setTimeout(r, waitMs);
      });
    }
    try {
      lastMagpieSetAt = Date.now();
      const payload = {
        smartMiddlewareEnabled: hubConfig.smartMiddleware?.enabled !== false,
        maxTools: Number(hubConfig.smartMiddleware?.maxTools) || 96,
        toolsRoot: hubConfig.hubRoot !== undefined ? hubConfig.hubRoot : computeEffectiveHubPath().path,
        hubConfig,
      };
      if (forceRescanNonce) {
        payload.rescanNonce = Date.now();
      }
      if (connectTarget) {
        payload.connectRequest = {
          target: connectTarget,
          nonce: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          timestamp: Date.now(),
        };
      }
      const saved = (await globalThis.magpie.options.get?.()) || {};
      await globalThis.magpie.options.set({ ...saved, ...payload });
    } catch (err) {
      console.warn("Failed to persist options to Magpie:", err);
    }
  }

  let savePreferencesTimer = null;
  // Preference Persistence: Saves user checkbox selections without auto-connecting (Requirements R1 & R2)
  function triggerSavePreferences() {
    const indicator = $("syncIndicator");
    if (indicator) {
      indicator.textContent = "Saving preferences...";
      indicator.className = "sync-indicator syncing";
    }

    clearTimeout(savePreferencesTimer);
    savePreferencesTimer = setTimeout(async () => {
      await persistConfig(false, { connect: false, sync: false });
      if (indicator) {
        indicator.textContent = "Preferences saved";
        indicator.className = "sync-indicator";
      }
    }, 450);
  }

  // Auto-Save configuration without automatic agent connection
  function triggerAutoSync(options = { connect: false, sync: false }) {
    const indicator = $("syncIndicator");
    if (indicator) {
      indicator.textContent = "Saving...";
      indicator.className = "sync-indicator syncing";
    }

    clearTimeout(autoSyncTimer);
    autoSyncTimer = setTimeout(async () => {
      await persistConfig(false, options);
      if (indicator) {
        indicator.textContent = "Saved";
        indicator.className = "sync-indicator";
      }
    }, 450);
  }

  async function persistConfig(forceRescan = false, options = { connect: false, sync: false }) {
    try {
      localStorage.setItem("magpie_agent_space_config", JSON.stringify(hubConfig));
    } catch { }

    // 1. Try direct API server first (works in browser / unrestricted WebView)
    const saveRes = await apiClient.saveConfig(hubConfig, options);
    if (saveRes) {
      if (saveRes.sync?.results && Array.isArray(saveRes.sync.results)) {
        for (const r of saveRes.sync.results) {
          if (r.ideId) lastSyncByIde[r.ideId] = r;
        }
      }
      if (Array.isArray(saveRes.linkedComponents)) {
        discoveredLinkedComponents = saveRes.linkedComponents;
      }
      if (Array.isArray(saveRes.plugins)) {
        discoveredPlugins = saveRes.plugins;
        if (saveRes.categories) {
          discoveredCategories = saveRes.categories;
        } else {
          discoveredCategories = buildClientCategoriesRegistry(discoveredPlugins);
        }
        renderAll();
      }
    }

    // 2. Persist to Magpie options (triggers background daemon plugins.json watcher inside CSP-sandboxed iframe)
    await pushOptionsToMagpie(forceRescan, options?.connectTarget || null);

    // 3. If direct saveRes wasn't reachable (CSP sandbox), wait briefly for daemon to write plugins-cache.js and reload it
    if (!saveRes) {
      await new Promise((r) => setTimeout(r, 450));
      await reloadPluginsFromHub(true);
      renderAll();
    }
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function truncate(str, len) {
    if (!str || str.length <= len) return str;
    return "..." + str.substring(str.length - len + 3);
  }
})();
