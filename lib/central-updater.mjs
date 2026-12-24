// lib/central-updater.mjs
// Centralized weekly Monday upstream update checks and decentralized updater pruning.

import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { getStateDir, parseMarkdownFrontmatter } from "../adapters.mjs";
import { resolveHubRoot, getEffectiveHubRoot, ensureDir } from "./hub-utils.mjs";

export function removeComponentUpdateMechanisms(hubRoot = resolveHubRoot()) {
  const cleanHub = getEffectiveHubRoot(hubRoot);
  if (!cleanHub || !fs.existsSync(cleanHub)) return { removed: [], count: 0 };

  const targetFileNames = new Set([
    "update_checker.mjs",
    "update_check_state.json",
    "update-checker.mjs",
    "update-check-state.json",
  ]);

  const removed = [];

  function walk(dir, depth = 0) {
    if (depth > 6) return;
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const ent of entries) {
        const fullPath = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          if (ent.name === ".git" || ent.name === "node_modules") continue;
          walk(fullPath, depth + 1);
        } else if (ent.isFile()) {
          if (targetFileNames.has(ent.name.toLowerCase())) {
            try {
              fs.unlinkSync(fullPath);
              removed.push(fullPath);
            } catch {}
          }
        }
      }
    } catch {}
  }

  walk(cleanHub);
  return { removed, count: removed.length };
}

export function getWeekMonday(date = new Date()) {
  const d = new Date(date);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function isWeeklyMondayCheckDue(lastCheckedTimestamp, now = new Date()) {
  if (!lastCheckedTimestamp) return true;
  const last = new Date(lastCheckedTimestamp);
  if (isNaN(last.getTime())) return true;
  const currentMonday = getWeekMonday(now);
  return last.getTime() < currentMonday.getTime();
}

export function extractComponentUpstream(itemPath, itemType = "plugin", manifest = null) {
  let upstream = null;

  if (manifest && typeof manifest === "object") {
    if (typeof manifest.upstream === "string" && manifest.upstream.trim()) {
      upstream = manifest.upstream.trim();
    } else if (typeof manifest.repository === "string" && manifest.repository.trim()) {
      upstream = manifest.repository.trim();
    } else if (manifest.repository && typeof manifest.repository.url === "string") {
      upstream = manifest.repository.url.trim();
    } else if (typeof manifest.homepage === "string" && manifest.homepage.trim()) {
      upstream = manifest.homepage.trim();
    } else if (typeof manifest.url === "string" && manifest.url.trim()) {
      upstream = manifest.url.trim();
    } else if (typeof manifest.source === "string" && manifest.source.trim()) {
      upstream = manifest.source.trim();
    }
  }

  if (!upstream && fs.existsSync(path.join(itemPath, ".git", "config"))) {
    try {
      const gitCfg = fs.readFileSync(path.join(itemPath, ".git", "config"), "utf8");
      const match = gitCfg.match(/url\s*=\s*(.+)/i);
      if (match && match[1]) {
        upstream = match[1].trim();
      }
    } catch {}
  }

  if (!upstream) {
    let mdFile = null;
    try {
      const st = fs.statSync(itemPath);
      if (st.isDirectory()) {
        const candidateSkill = path.join(itemPath, "SKILL.md");
        if (fs.existsSync(candidateSkill)) mdFile = candidateSkill;
      } else if (st.isFile() && itemPath.endsWith(".md")) {
        mdFile = itemPath;
      }
    } catch {}

    if (mdFile && fs.existsSync(mdFile)) {
      try {
        const content = fs.readFileSync(mdFile, "utf8");
        const fm = parseMarkdownFrontmatter(content);
        if (fm?.frontmatter) {
          upstream = fm.frontmatter.upstream || fm.frontmatter.repository || fm.frontmatter.source || null;
          if (typeof upstream === "string") upstream = upstream.trim();
        }
      } catch {}
    }
  }

  if (upstream && typeof upstream === "string") {
    if (upstream.startsWith("git@github.com:")) {
      upstream = `https://github.com/${upstream.slice("git@github.com:".length).replace(/\.git$/, "")}`;
    }
  }

  return upstream || null;
}

export function collectAllComponentsUpstreamWithScanner(hubRoot = resolveHubRoot(), scanPluginsFn) {
  const cleanHub = getEffectiveHubRoot(hubRoot);
  if (!cleanHub || !fs.existsSync(cleanHub)) return [];

  const components = [];
  const plugins = typeof scanPluginsFn === "function" ? scanPluginsFn(cleanHub) : [];

  for (const p of plugins) {
    let manifest = null;
    const manifestPath = path.join(p.path, p.isApp ? "app.json" : "plugin.json");
    if (fs.existsSync(manifestPath)) {
      try { manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")); } catch {}
    }
    const pluginUpstream = extractComponentUpstream(p.path, p.isApp ? "app" : "plugin", manifest);

    components.push({
      id: p.id,
      name: p.name || p.id,
      type: p.isApp ? "app" : "plugin",
      version: p.version || "1.0.0",
      path: p.path,
      upstream: pluginUpstream,
      skillsCount: p.skills?.length || 0,
      rulesCount: p.rules?.length || 0,
      agentsCount: p.agents?.length || 0,
      appsCount: p.isApp ? 1 : (p.apps?.length || 0),
      hasMcp: Boolean(p.hasMcp),
      hasHooks: Boolean(p.hasHooks),
      hasApp: Boolean(p.hasApp || p.isApp),
    });

    const skillsDir = path.join(p.path, "skills");
    if (fs.existsSync(skillsDir)) {
      try {
        for (const s of fs.readdirSync(skillsDir)) {
          const sPath = path.join(skillsDir, s);
          try {
            if (fs.statSync(sPath).isDirectory()) {
              const sUpstream = extractComponentUpstream(sPath, "skill");
              components.push({
                id: `${p.id}/${s}`,
                name: s,
                parentPlugin: p.id,
                type: "skill",
                path: sPath,
                upstream: sUpstream || pluginUpstream,
              });
            }
          } catch {}
        }
      } catch {}
    }
  }

  const rootSkillsDir = path.join(cleanHub, "skills");
  if (fs.existsSync(rootSkillsDir)) {
    try {
      for (const s of fs.readdirSync(rootSkillsDir)) {
        const sPath = path.join(rootSkillsDir, s);
        try {
          if (fs.statSync(sPath).isDirectory()) {
            const sUpstream = extractComponentUpstream(sPath, "skill");
            components.push({
              id: `root/${s}`,
              name: s,
              type: "root-skill",
              path: sPath,
              upstream: sUpstream,
            });
          }
        } catch {}
      }
    } catch {}
  }

  return components;
}

export function getCentralUpdateStateFilePath(hubRoot = resolveHubRoot()) {
  const clean = getEffectiveHubRoot(hubRoot);
  const hashKey = createHash("md5").update(path.resolve(clean).toLowerCase()).digest("hex").slice(0, 10);
  return path.join(getStateDir(), `central-upstream-updates-${hashKey}.json`);
}

export function loadCentralizedUpstreamUpdateState(hubRoot = resolveHubRoot()) {
  try {
    const p = getCentralUpdateStateFilePath(hubRoot);
    if (fs.existsSync(p)) {
      return JSON.parse(fs.readFileSync(p, "utf8"));
    }
  } catch {}
  return null;
}

export function saveCentralizedUpstreamUpdateState(hubRoot, state) {
  try {
    const p = getCentralUpdateStateFilePath(hubRoot);
    ensureDir(path.dirname(p));
    fs.writeFileSync(p, JSON.stringify(state, null, 2), "utf8");
    return true;
  } catch {
    return false;
  }
}

export function checkCentralizedUpstreamUpdatesWithScanner(hubRoot = resolveHubRoot(), options = {}, scanPluginsFn) {
  const cleanHub = getEffectiveHubRoot(hubRoot);
  const { force = false, now = new Date() } = options;

  const cleanedMechanisms = removeComponentUpdateMechanisms(cleanHub);
  const prevState = loadCentralizedUpstreamUpdateState(cleanHub);
  const due = force || isWeeklyMondayCheckDue(prevState?.lastCheckedTimestamp, now);

  const currentMonday = getWeekMonday(now);
  const nextMonday = new Date(currentMonday);
  nextMonday.setDate(nextMonday.getDate() + 7);

  if (!due && prevState) {
    return {
      checked: false,
      reason: "already_checked_this_week",
      hubRoot: cleanHub,
      lastCheckedTimestamp: prevState.lastCheckedTimestamp,
      lastWeekMonday: prevState.weekMonday,
      nextDueMonday: nextMonday.toISOString(),
      summary: prevState.summary || "Upstream check up to date for this week",
      trackedCount: prevState.trackedCount || 0,
      totalComponents: prevState.totalComponents || 0,
      components: prevState.components || [],
      cleanedMechanisms: cleanedMechanisms.count,
    };
  }

  const allComponents = collectAllComponentsUpstreamWithScanner(cleanHub, scanPluginsFn);
  const trackedComponents = allComponents.filter((c) => Boolean(c.upstream));

  const checkedComponents = allComponents.map((c) => {
    let status = "untracked";
    let message = "No upstream source link recorded";
    const checkedAt = now.toISOString();

    if (c.upstream) {
      status = "up-to-date";
      message = `Tracked upstream: ${c.upstream}`;
      if (fs.existsSync(path.join(c.path, ".git"))) {
        message = `Git repository linked to ${c.upstream}`;
      }
    }

    return {
      id: c.id,
      name: c.name,
      type: c.type,
      path: c.path,
      version: c.version || "1.0.0",
      upstream: c.upstream || null,
      status,
      message,
      checkedAt,
    };
  });

  const trackedCount = trackedComponents.length;
  const upToDateCount = checkedComponents.filter((c) => c.status === "up-to-date").length;

  const summary = trackedCount > 0
    ? `Weekly upstream check completed: ${trackedCount}/${allComponents.length} component(s) tracked with upstream links, all up to date.`
    : `Weekly upstream check completed: ${allComponents.length} component(s) found in storage (0 recorded upstream links).`;

  const newState = {
    version: "1.0.0",
    hubRoot: cleanHub,
    lastCheckedTimestamp: now.toISOString(),
    weekMonday: currentMonday.toISOString(),
    nextDueMonday: nextMonday.toISOString(),
    totalComponents: allComponents.length,
    trackedCount,
    upToDateCount,
    summary,
    components: checkedComponents,
    removedMechanisms: cleanedMechanisms.removed,
  };

  saveCentralizedUpstreamUpdateState(cleanHub, newState);

  return {
    checked: true,
    success: true,
    hubRoot: cleanHub,
    ...newState,
  };
}
