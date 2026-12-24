// lib/hub-utils.mjs
// Shared hub path resolution, BOM stripping, directory creation, and recursive file listing.

import fs from "node:fs";
import path from "node:path";
import { expandHomePath, getHomeDir } from "../agents.mjs";

export function stripBom(str) {
  if (typeof str !== "string") return "";
  return str.charCodeAt(0) === 0xFEFF ? str.slice(1) : str;
}

/**
 * Resolves the Hub root dynamically:
 * 1. Environment variables AGENT_TOOLS_ROOT or AI_WORKSPACE_DIR
 * 2. Fallback to ~/AI-Agent-Space (or D:\Software\AI Agent Space if present on host)
 */
export function resolveHubRoot() {
  if (process.env.AGENT_TOOLS_ROOT && fs.existsSync(process.env.AGENT_TOOLS_ROOT)) {
    return path.resolve(process.env.AGENT_TOOLS_ROOT);
  }
  if (process.env.AI_WORKSPACE_DIR && fs.existsSync(process.env.AI_WORKSPACE_DIR)) {
    return path.resolve(process.env.AI_WORKSPACE_DIR);
  }
  const home = getHomeDir();
  const homeHub = path.join(home, "AI-Agent-Space");
  if (fs.existsSync(homeHub)) {
    return homeHub;
  }
  if (!process.env.ASM_HOME_OVERRIDE && process.platform === "win32") {
    try {
      if (fs.existsSync("D:\\Software\\AI Agent Space")) {
        return "D:\\Software\\AI Agent Space";
      }
    } catch {}
  }
  return homeHub;
}

export const DEFAULT_HUB_ROOT = resolveHubRoot();
export const DEFAULT_CONFIG_FILE = path.join(DEFAULT_HUB_ROOT, "hub-config.json");

/**
 * Ensures a directory exists synchronously.
 */
export function ensureDir(dirPath) {
  if (dirPath && !fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

/**
 * Resolves the active effective Hub root from a hubConfig object or string path.
 */
export function getEffectiveHubRoot(configOrPath) {
  if (typeof configOrPath === "string" && configOrPath.trim() !== "") {
    return expandHomePath(configOrPath.trim());
  }
  if (configOrPath && typeof configOrPath === "object") {
    if (configOrPath.hubRoot && configOrPath.hubRoot.trim() !== "") {
      return expandHomePath(configOrPath.hubRoot.trim());
    }
  }
  return resolveHubRoot();
}

/**
 * Recursively lists files in a directory up to maxDepth with relative paths.
 */
export function listFilesRecursiveRel(dir, baseDir = dir, maxDepth = 4, depth = 0) {
  if (depth > maxDepth || !fs.existsSync(dir)) return [];
  const results = [];
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const e of entries) {
      if (e.name.startsWith(".git") || e.name === "node_modules") continue;
      const full = path.join(dir, e.name);
      const rel = path.relative(baseDir, full).replace(/\\/g, "/");
      let isDir = false;
      try {
        isDir = e.isDirectory() || (e.isSymbolicLink() && fs.statSync(full).isDirectory());
      } catch {}

      if (isDir) {
        const sub = listFilesRecursiveRel(full, baseDir, maxDepth, depth + 1);
        results.push(...sub);
      } else {
        try {
          const stats = fs.statSync(full);
          results.push({ name: e.name, relPath: rel, size: stats.size, mtime: Math.round(stats.mtimeMs) });
        } catch {
          results.push({ name: e.name, relPath: rel, size: 0, mtime: 0 });
        }
      }
    }
  } catch {}
  return results;
}
