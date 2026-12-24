// lib/linked-components.mjs
// Linked-component group loader and auto-enablement resolver backed by `<hubRoot>/shared/_linked_components/`.

import fs from "node:fs";
import path from "node:path";
import { expandHomePath } from "../agents.mjs";
import { parseMarkdownFrontmatter } from "../adapters.mjs";
import { stripBom, resolveHubRoot } from "./hub-utils.mjs";

function parseLinkedYamlList(yamlBlock, key) {
  const results = [];
  const lines = String(yamlBlock || "").split(/\r?\n/);
  const keyRe = new RegExp(`^${key}\\s*:\\s*(.*)$`, "i");
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(keyRe);
    if (!m) continue;
    const rest = m[1].trim();
    if (rest) {
      const cleaned = rest.replace(/^\[/, "").replace(/\]$/, "");
      for (const part of cleaned.split(",")) {
        const item = part.trim().replace(/^["'`]+|["'`]+$/g, "").trim();
        if (item) results.push(item);
      }
    } else {
      for (let j = i + 1; j < lines.length; j++) {
        const sub = lines[j];
        if (!/^\s+-\s+/.test(sub)) {
          if (sub.trim() === "" || /^\s*#/.test(sub)) continue;
          break;
        }
        const item = sub.replace(/^\s+-\s+/, "").trim().replace(/^["'`]+|["'`]+$/g, "").trim();
        if (item) results.push(item);
      }
    }
  }
  return Array.from(new Set(results));
}

function normalizeLinkedGroup(raw, fallbackId, sourceFile) {
  if (!raw || typeof raw !== "object") return null;
  const toList = (v) =>
    Array.isArray(v)
      ? Array.from(new Set(v.map((x) => String(x || "").trim()).filter(Boolean)))
      : [];

  const trigger = raw.trigger ? String(raw.trigger).trim() : null;
  const requires = toList(raw.requires);
  const baseComponents = toList(raw.components || raw.related || raw.linked);
  const components = Array.from(
    new Set([...(trigger ? [trigger] : []), ...baseComponents, ...requires])
  );
  if (components.length < 2) return null;

  const hasExplicitBidi = raw.bidirectional !== undefined;
  const bidirectional = hasExplicitBidi
    ? Boolean(raw.bidirectional)
    : !(trigger && requires.length > 0 && baseComponents.length === 0);

  return {
    id: String(raw.id || fallbackId).trim() || fallbackId,
    name: String(raw.name || raw.id || fallbackId).trim(),
    description: String(raw.description || "").trim(),
    skills: toList(raw.skills),
    components,
    trigger,
    requires,
    bidirectional,
    sourceFile,
  };
}

function parseLinkedMarkdownFile(filePath, fallbackId) {
  const raw = stripBom(fs.readFileSync(filePath, "utf8"));
  const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  const yamlBlock = fmMatch ? fmMatch[1] : "";
  const body = fmMatch ? fmMatch[2] : raw;
  const { frontmatter } = parseMarkdownFrontmatter(raw);

  let components = parseLinkedYamlList(yamlBlock, "components");
  if (components.length === 0) components = parseLinkedYamlList(yamlBlock, "related");
  if (components.length === 0) components = parseLinkedYamlList(yamlBlock, "linked");
  const requires = parseLinkedYamlList(yamlBlock, "requires");
  const skills = parseLinkedYamlList(yamlBlock, "skills");
  const trigger = frontmatter.trigger ? String(frontmatter.trigger).trim() : null;

  if (components.length === 0 && requires.length === 0) {
    const secMatch = body.match(
      /^#{1,3}\s*(?:linked\s+|related\s+)?components\s*\r?\n([\s\S]*?)(?:\r?\n#{1,3}\s|\s*$)/im
    );
    if (secMatch) {
      for (const line of secMatch[1].split(/\r?\n/)) {
        const bm = line.match(/^\s*[-*]\s+`?([a-zA-Z0-9._-]+)`?/);
        if (bm && bm[1]) components.push(bm[1].trim());
      }
      components = Array.from(new Set(components));
    }
  }

  let bidirectional;
  if (frontmatter.bidirectional !== undefined) {
    bidirectional = String(frontmatter.bidirectional).toLowerCase() !== "false";
  }

  const group = normalizeLinkedGroup(
    {
      id: frontmatter.id || fallbackId,
      name: frontmatter.name || frontmatter.title || fallbackId,
      description: frontmatter.description || "",
      skills,
      components,
      trigger,
      requires,
      bidirectional,
    },
    fallbackId,
    filePath
  );
  return group ? [group] : [];
}

/**
 * Loads linked-component group definitions from `<hubRoot>/shared/_linked_components/`
 * supporting both `.json` and `.md` files (UTF-8 No BOM / BOM tolerant).
 */
export function loadLinkedComponents(hubRoot = resolveHubRoot()) {
  if (!hubRoot || typeof hubRoot !== "string") return [];
  const cleanHub = expandHomePath(hubRoot.trim());
  if (!cleanHub) return [];
  const linkedDir = path.join(cleanHub, "shared", "_linked_components");
  if (!fs.existsSync(linkedDir)) return [];

  const groups = [];
  try {
    const entries = fs
      .readdirSync(linkedDir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name));

    for (const ent of entries) {
      if (!ent.isFile() || ent.name.startsWith(".")) continue;
      const ext = path.extname(ent.name).toLowerCase();
      if (ext !== ".json" && ext !== ".md") continue;
      const fullPath = path.join(linkedDir, ent.name);
      const baseId = path.basename(ent.name, ext);

      try {
        if (ext === ".json") {
          const parsed = JSON.parse(stripBom(fs.readFileSync(fullPath, "utf8")));
          const rawList = Array.isArray(parsed)
            ? parsed
            : Array.isArray(parsed?.groups)
              ? parsed.groups
              : Array.isArray(parsed?.linkedComponents)
                ? parsed.linkedComponents
                : [parsed];
          rawList.forEach((item, idx) => {
            const g = normalizeLinkedGroup(
              item,
              rawList.length > 1 ? `${baseId}-${idx + 1}` : baseId,
              fullPath
            );
            if (g) groups.push(g);
          });
        } else if (ext === ".md") {
          groups.push(...parseLinkedMarkdownFile(fullPath, baseId));
        }
      } catch {}
    }
  } catch {}
  return groups;
}

/**
 * Resolves all related component IDs (transitively, cycle-safe) that should be
 * auto-enabled when `componentId` is enabled.
 */
export function resolveLinkedComponentIds(componentId, groups = [], allPlugins = null) {
  if (!componentId || !Array.isArray(groups) || groups.length === 0) return [];

  const hasPluginList = Array.isArray(allPlugins) && allPlugins.length > 0;
  const availableIds = new Set();
  const refToId = new Map();
  if (hasPluginList) {
    for (const p of allPlugins) {
      if (!p || !p.id) continue;
      availableIds.add(p.id);
      refToId.set(p.id.toLowerCase(), p.id);
      if (p.name) refToId.set(String(p.name).toLowerCase(), p.id);
      for (const s of p.skills || []) {
        const sLow = String(s).toLowerCase();
        if (!refToId.has(sLow)) refToId.set(sLow, p.id);
      }
    }
  }

  const normalizeRef = (ref) => {
    const clean = String(ref || "").trim();
    if (!clean) return "";
    return hasPluginList ? (refToId.get(clean.toLowerCase()) || clean) : clean;
  };

  const startId = normalizeRef(componentId);
  if (!startId) return [];

  const visited = new Set([startId]);
  const queue = [startId];

  while (queue.length > 0) {
    const curr = queue.shift();
    for (const g of groups) {
      const comps = Array.from(new Set((g.components || []).map(normalizeRef).filter(Boolean)));
      const trig = g.trigger ? normalizeRef(g.trigger) : null;
      const reqs = Array.from(new Set((g.requires || []).map(normalizeRef).filter(Boolean)));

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
  let result = Array.from(visited);
  if (hasPluginList) {
    result = result.filter((id) => availableIds.has(id));
  }
  return result.sort();
}

/**
 * Attaches `linkedComponents` and `linkedGroups` metadata onto each scanned plugin object.
 */
export function attachLinkedComponentsToPlugins(plugins = [], groups = []) {
  if (!Array.isArray(plugins) || plugins.length === 0) return plugins;
  const normalizedGroups = Array.isArray(groups) ? groups : [];
  const refToId = new Map();
  for (const p of plugins) {
    if (!p?.id) continue;
    refToId.set(p.id.toLowerCase(), p.id);
    if (p.name) refToId.set(String(p.name).toLowerCase(), p.id);
    for (const s of p.skills || []) {
      const sLow = String(s).toLowerCase();
      if (!refToId.has(sLow)) refToId.set(sLow, p.id);
    }
  }

  for (const p of plugins) {
    const linked = resolveLinkedComponentIds(p.id, normalizedGroups, plugins);
    p.linkedComponents = linked;
    p.linkedGroups = normalizedGroups
      .filter((g) =>
        (g.components || []).some((c) => (refToId.get(String(c).toLowerCase()) || c) === p.id)
      )
      .map((g) => ({
        id: g.id,
        name: g.name,
        description: g.description,
        skills: g.skills || [],
        components: g.components || [],
        bidirectional: g.bidirectional !== false,
      }));
  }
  return plugins;
}

/**
 * Syncs newly enabled (false/unset -> true) and newly disabled (true -> false)
 * components across their linked components.
 */
export function applyLinkedComponentsAutoEnable(
  prevPluginsMap = {},
  nextPluginsMap = {},
  hubRootOrGroups = resolveHubRoot(),
  allPlugins = []
) {
  const prev = prevPluginsMap && typeof prevPluginsMap === "object" ? prevPluginsMap : {};
  const updated = { ...(nextPluginsMap && typeof nextPluginsMap === "object" ? nextPluginsMap : {}) };
  const groups = Array.isArray(hubRootOrGroups)
    ? hubRootOrGroups
    : loadLinkedComponents(hubRootOrGroups);
  if (groups.length === 0) {
    return { plugins: updated, autoEnabled: [], autoDisabled: [] };
  }

  const newlyEnabled = Object.keys(updated).filter((k) => updated[k] === true && prev[k] !== true);
  const newlyEnabledSet = new Set(newlyEnabled);
  const newlyDisabled = Object.keys(updated).filter((k) => updated[k] === false && prev[k] === true);
  const newlyDisabledSet = new Set(newlyDisabled);
  const autoEnabled = new Set();
  const autoDisabled = new Set();

  for (const id of newlyEnabled) {
    const related = resolveLinkedComponentIds(id, groups, allPlugins);
    for (const relId of related) {
      if (updated[relId] !== true && !newlyDisabledSet.has(relId)) {
        updated[relId] = true;
        autoEnabled.add(relId);
      }
    }
  }

  for (const id of newlyDisabled) {
    const related = resolveLinkedComponentIds(id, groups, allPlugins);
    for (const relId of related) {
      if (updated[relId] !== false && !newlyEnabledSet.has(relId)) {
        updated[relId] = false;
        autoDisabled.add(relId);
      }
    }
  }

  return {
    plugins: updated,
    autoEnabled: Array.from(autoEnabled).sort(),
    autoDisabled: Array.from(autoDisabled).sort(),
  };
}

/**
 * Applies linked-component auto-enable/disable sync across all IDEs and projects in `nextConfig`
 * by comparing transitions against `prevConfig`.
 */
export function applyLinkedComponentsToConfig(prevConfig, nextConfig, hubRoot, allPlugins = []) {
  const groups = loadLinkedComponents(hubRoot);
  const autoEnabledByIde = {};
  const autoEnabledByProject = {};
  const autoDisabledByIde = {};
  const autoDisabledByProject = {};
  let totalAutoEnabled = 0;
  let totalAutoDisabled = 0;
  if (!nextConfig || groups.length === 0) {
    return {
      autoEnabledByIde,
      autoEnabledByProject,
      autoDisabledByIde,
      autoDisabledByProject,
      totalAutoEnabled,
      totalAutoDisabled,
    };
  }

  const prevIdes = Array.isArray(prevConfig?.ides) ? prevConfig.ides : [];
  for (const ide of nextConfig.ides || []) {
    if (!ide || typeof ide !== "object") continue;
    const prevIde =
      prevIdes.find((i) => i.id === ide.id) ||
      prevIdes.find((i) => i.agentType && i.agentType === ide.agentType);
    const { plugins, autoEnabled, autoDisabled } = applyLinkedComponentsAutoEnable(
      prevIde?.plugins || {},
      ide.plugins || {},
      groups,
      allPlugins
    );
    ide.plugins = plugins;
    if (autoEnabled.length > 0) {
      autoEnabledByIde[ide.id || ide.agentType] = autoEnabled;
      totalAutoEnabled += autoEnabled.length;
    }
    if (autoDisabled.length > 0) {
      autoDisabledByIde[ide.id || ide.agentType] = autoDisabled;
      totalAutoDisabled += autoDisabled.length;
    }
  }

  const prevProjects = Array.isArray(prevConfig?.projects) ? prevConfig.projects : [];
  for (const proj of nextConfig.projects || []) {
    if (!proj || typeof proj !== "object") continue;
    const prevProj = prevProjects.find((p) => p.id === proj.id);
    const { plugins, autoEnabled, autoDisabled } = applyLinkedComponentsAutoEnable(
      prevProj?.plugins || {},
      proj.plugins || {},
      groups,
      allPlugins
    );
    proj.plugins = plugins;
    if (autoEnabled.length > 0) {
      autoEnabledByProject[proj.id] = autoEnabled;
      totalAutoEnabled += autoEnabled.length;
    }
    if (autoDisabled.length > 0) {
      autoDisabledByProject[proj.id] = autoDisabled;
      totalAutoDisabled += autoDisabled.length;
    }
  }

  return {
    autoEnabledByIde,
    autoEnabledByProject,
    autoDisabledByIde,
    autoDisabledByProject,
    totalAutoEnabled,
    totalAutoDisabled,
  };
}
