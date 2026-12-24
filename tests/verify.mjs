// tests/verify.mjs
// Selective, growing feature-mapped verification runner for Agent Space Manager.
// Automatically detects modified files (or accepts --feature / --files) and executes
// ONLY the relevant test files, always including the Copy Prompt sync check on plugin changes.

import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// Growing registry: add new feature keys here as the plugin evolves.
export const FEATURE_SUITES = {
  "copy-prompt": ["tests/copy-prompt-sync.test.mjs"],
  linked: ["tests/linked-components.test.mjs"],
  app: ["tests/app-component.test.mjs"],
  scan: ["tests/scan.test.mjs"],
  config: ["tests/config.test.mjs"],
  detect: ["tests/detect.test.mjs"],
  junction: ["tests/junction.test.mjs"],
  adapters: ["tests/sync-adapters.test.mjs", "tests/sync-bundle.test.mjs"],
  projects: ["tests/projects.test.mjs"],
  connection: ["tests/connection-lifecycle.test.mjs"],
  workability: ["tests/workability-status.test.mjs"],
  startup: ["tests/startup-modifications.test.mjs"],
  updates: ["tests/centralized-updates.test.mjs"],
  omniroute: ["tests/omniroute-and-connected-agent.test.mjs"],
  middleware: ["tests/middleware.test.mjs"],
  server: ["tests/server.test.mjs", "tests/ipc.test.mjs"],
  universal: ["tests/any-condition-usability.test.mjs"],
  stress: ["tests/adversarial-stress.test.mjs"],
};

// Runtime-generated files that should not trigger test runs on their own
const IGNORED_GENERATED_FILES = new Set([
  "page/plugins-cache.json",
  "page/plugins-cache.js",
  "page/connect-status.json",
  "page/connect-status.js",
  "page/omniroute-status.js",
]);

// Map changed symbols/keywords inside manager.mjs diff to narrow feature suites
const MANAGER_DIFF_RULES = [
  { pattern: /linked_components|LinkedComponent/i, features: ["linked", "scan"] },
  { pattern: /app\.json|isApp|syncApps|listShallowAppFiles/i, features: ["app", "scan"] },
  { pattern: /centralized|UpstreamUpdate|removeComponentUpdateMechanisms/i, features: ["updates"] },
  { pattern: /omniroute|MagpieRunning/i, features: ["omniroute"] },
  { pattern: /Workability|recheckConnectedAgentsStatus/i, features: ["workability"] },
  { pattern: /Snapshot|AutoReconnectOnStartup|Modifications/i, features: ["startup"] },
  { pattern: /connectAgent|unlinkAll|scanAgentForeignComponents/i, features: ["connection"] },
  { pattern: /createJunction|removeJunction/i, features: ["junction"] },
  { pattern: /detectAgentConfigPath|resolveDroppedTarget|sanitizeAgentConfigDirectory/i, features: ["detect"] },
  { pattern: /loadHubConfig|saveHubConfig|deduplicateIdes/i, features: ["config"] },
  { pattern: /syncProjectOverrides|project/i, features: ["projects"] },
  { pattern: /scanPlugins|buildCategoriesRegistry|detectDuplicateStandalones/i, features: ["scan"] },
];

function getGitChangedFiles() {
  try {
    const out = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" });
    return out
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const raw = line.replace(/^[MADRCU?!]{1,2}\s+/, "");
        const parts = raw.split(" -> ");
        return parts[parts.length - 1].replace(/^"|"$/g, "").replace(/\\/g, "/");
      });
  } catch {
    return [];
  }
}

function getGitFileDiff(relFile) {
  try {
    return execFileSync("git", ["diff", "HEAD", "--", relFile], { encoding: "utf8" });
  } catch {
    return "";
  }
}

export function selectTestsForFiles(files = [], diffProvider = getGitFileDiff) {
  const selected = new Set();
  const matchedFeatures = new Set();
  const addFeature = (feat) => {
    matchedFeatures.add(feat);
    for (const f of FEATURE_SUITES[feat] || []) {
      if (fs.existsSync(path.resolve(f))) selected.add(f);
    }
  };

  let corePluginTouched = false;

  for (const rawFile of files) {
    const file = String(rawFile || "").replace(/\\/g, "/").replace(/^\.\//, "");
    if (!file || IGNORED_GENERATED_FILES.has(file)) continue;

    // Direct test file edit -> run that test directly
    if (/^tests\/.+\.test\.mjs$/.test(file) && fs.existsSync(path.resolve(file))) {
      selected.add(file);
      continue;
    }

    if (file === "manager.mjs") {
      corePluginTouched = true;
      const diffText = typeof diffProvider === "function" ? diffProvider(file) : "";
      let matchedNarrow = false;
      if (diffText) {
        for (const rule of MANAGER_DIFF_RULES) {
          if (rule.pattern.test(diffText)) {
            rule.features.forEach(addFeature);
            matchedNarrow = true;
          }
        }
      }
      if (!matchedNarrow) {
        ["scan", "config", "connection", "linked", "app"].forEach(addFeature);
      }
    } else if (file === "lib/linked-components.mjs") {
      corePluginTouched = true;
      ["linked", "scan"].forEach(addFeature);
    } else if (file === "lib/central-updater.mjs") {
      corePluginTouched = true;
      addFeature("updates");
    } else if (file === "lib/snapshot.mjs") {
      corePluginTouched = true;
      addFeature("startup");
    } else if (file === "lib/hub-utils.mjs") {
      corePluginTouched = true;
      ["config", "scan", "universal"].forEach(addFeature);
    } else if (file === "adapters.mjs" || file === "agents.mjs") {
      corePluginTouched = true;
      ["adapters", "detect", "app"].forEach(addFeature);
    } else if (file === "smart-tools.middleware.js") {
      corePluginTouched = true;
      addFeature("middleware");
    } else if (file === "server.mjs" || file === "index.mjs") {
      corePluginTouched = true;
      ["server", "linked", "connection"].forEach(addFeature);
    } else if (file.startsWith("page/")) {
      corePluginTouched = true;
      ["copy-prompt", "linked", "app"].forEach(addFeature);
    } else if (file.includes("components-storage-upstream-rule.md")) {
      corePluginTouched = true;
      ["copy-prompt", "updates"].forEach(addFeature);
    } else if (file === "package.json") {
      ["universal", "copy-prompt"].forEach(addFeature);
    } else if (file === "tests/verify.mjs") {
      ["copy-prompt", "universal"].forEach(addFeature);
    }
  }

  // Always verify Copy Prompt sync whenever core plugin code or storage rules change
  if (corePluginTouched) {
    addFeature("copy-prompt");
  }

  // Fallback when working tree has no matched plugin code changes
  if (selected.size === 0) {
    ["copy-prompt", "universal"].forEach(addFeature);
  }

  return {
    tests: Array.from(selected).sort(),
    features: Array.from(matchedFeatures).sort(),
  };
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes("--list")) {
    console.log("Registered verification feature groups:");
    for (const [k, files] of Object.entries(FEATURE_SUITES)) {
      console.log(`  - ${k.padEnd(13)} -> ${files.join(", ")}`);
    }
    return;
  }

  const dryRun = args.includes("--dry-run");
  let testsToRun = [];
  let reason = "";

  const featIdx = args.indexOf("--feature");
  const filesIdx = args.indexOf("--files");

  if (featIdx !== -1 && args[featIdx + 1]) {
    const requested = args[featIdx + 1].split(",").map((s) => s.trim()).filter(Boolean);
    if (requested.includes("all")) {
      testsToRun = fs
        .readdirSync(path.resolve("tests"))
        .filter((f) => f.endsWith(".test.mjs"))
        .map((f) => `tests/${f}`)
        .sort();
      reason = "feature=all";
    } else {
      const set = new Set();
      for (const feat of requested) {
        const list = FEATURE_SUITES[feat];
        if (!list) {
          console.error(`Unknown feature group: "${feat}". Run with --list to see valid groups.`);
          process.exit(1);
        }
        list.forEach((f) => set.add(f));
      }
      testsToRun = Array.from(set).sort();
      reason = `features=[${requested.join(", ")}]`;
    }
  } else if (filesIdx !== -1) {
    const explicitFiles = [];
    for (let i = filesIdx + 1; i < args.length && !args[i].startsWith("--"); i++) {
      explicitFiles.push(args[i]);
    }
    const res = selectTestsForFiles(explicitFiles);
    testsToRun = res.tests;
    reason = `files=[${explicitFiles.join(", ")}] -> features=[${res.features.join(", ")}]`;
  } else {
    const changed = getGitChangedFiles();
    const res = selectTestsForFiles(changed);
    testsToRun = res.tests;
    const meaningful = changed.filter((f) => !IGNORED_GENERATED_FILES.has(f));
    reason = meaningful.length > 0
      ? `git changes (${meaningful.length} file(s)) -> features=[${res.features.join(", ")}]`
      : `clean tree fallback -> features=[${res.features.join(", ")}]`;
  }

  console.log(`[verify] Selected ${testsToRun.length} test file(s) (${reason}):`);
  for (const t of testsToRun) console.log(`  • ${t}`);

  if (dryRun) return;

  const res = spawnSync(
    process.execPath,
    ["--test", "--test-reporter=spec", ...testsToRun],
    {
      stdio: "inherit",
      env: { ...process.env, ASM_TEST: "1", NODE_ENV: "test" },
    }
  );
  process.exit(res.status ?? 1);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
if (isMain) {
  main();
}
