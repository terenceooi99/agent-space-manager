// tests/copy-prompt-sync.test.mjs
// Living audit test verifying that the dashboard Copy Prompt stays in sync with
// current plugin storage/contract features while remaining compact with zero feature loss.
// Grow the FEATURE_CONTRACTS table below whenever a plugin update introduces a new
// Components Storage layout, shared/ artifact, or agent-facing invariant.

process.env.ASM_TEST = "1";
process.env.NODE_ENV = "test";

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const MAX_PROMPT_CHARS = 3700;
const MAX_PROMPT_LINES = 42;

function readRepoFile(...segments) {
  return fs.readFileSync(path.resolve(...segments), "utf8");
}

function extractCopyPrompt(appJs) {
  const verMatch = appJs.match(/const\s+STORAGE_PROMPT_VERSION\s*=\s*"(V\d+\.\d+)"/);
  assert.ok(verMatch, "page/app.js must declare STORAGE_PROMPT_VERSION");
  const version = verMatch[1];

  const promptMatch = appJs.match(/const\s+promptText\s*=\s*`([\s\S]*?)`;/);
  assert.ok(promptMatch, "page/app.js must define promptText template literal");
  const promptText = promptMatch[1]
    .replace(/\\`/g, "`")
    .replace(/\$\{STORAGE_PROMPT_VERSION\}/g, version)
    .replace(/\$\{targetPathHeader\}/g, "")
    .replace(/\$\{storagePath \|\| "Components Storage Path"\}/g, "Components Storage Path");
  return { version, promptText };
}

// Each contract links an active plugin code feature -> required Copy Prompt coverage.
// When a new storage/component feature is added to the plugin, add its detector & tokens here.
const FEATURE_CONTRACTS = [
  {
    name: "Standard plugins/ & skills/ layout",
    detectInCode: (code) => code.manager.includes("plugin.json") && code.manager.includes("skills"),
    requiredInPrompt: ["<Components Storage Path>/", "plugins/", "plugin.json", "skills/", "hub-config.json"],
  },
  {
    name: "Standalone App component (app/<name>/app.json)",
    detectInCode: (code) => code.manager.includes("app.json") && code.manager.includes("isApp"),
    requiredInPrompt: ["app/", "app.json", "ms-playwright"],
  },
  {
    name: "Shared cross-agent directory preservation",
    detectInCode: (code) => code.adapters.includes("agent-connectors.json") && code.adapters.includes("handoff"),
    requiredInPrompt: ["shared/", "agent-connectors.json", "handoff/", "_upstream_backups/", "stagehand-fastcrw"],
  },
  {
    name: "Linked Components auto-enablement (shared/_linked_components/)",
    detectInCode: (code) => code.manager.includes("loadLinkedComponents") && code.manager.includes("_linked_components"),
    requiredInPrompt: ["_linked_components", "bidirectional", "auto-enables"],
  },
  {
    name: "Dynamic Smart Middleware intents (shared/middleware-intents.json for plugins/ & standalone skills/)",
    detectInCode: (code) => code.middleware.includes("middleware-intents.json") && code.middleware.includes("standaloneSkillsDir"),
    requiredInPrompt: ["middleware-intents.json", "Initial Run Seeding", "standalone skills", "trim"],
  },
  {
    name: "Health Check (rescan, leftover cleanup & Smart Middleware Intents audit)",
    detectInCode: (code) => code.middleware.includes("middleware-intents.json"),
    requiredInPrompt: ["Health Check", "Rescan", "leftovers", "shared/middleware-intents.json"],
  },
  {
    name: "Collision avoidance (plugin-prefixed skills & -1/-2)",
    detectInCode: (code) => code.manager.includes("detectDuplicateStandalones"),
    requiredInPrompt: ["A-plan", "B-plan", "-1", "-2"],
  },
  {
    name: "No Duplicate Standalone Copies & Plugin-Scoped MCP Paths",
    detectInCode: (code) =>
      code.manager.includes("detectDuplicateStandalones") && code.adapters.includes("resolvePluginMcpPaths"),
    requiredInPrompt: ["No Duplicate Standalone Copies", "mcp_config.json", "hooks.json", "Plugin-Scoped MCP Paths"],
  },
  {
    name: "No Auto-Bridge or Auto-Enable Without Permission",
    detectInCode: (code) => code.manager.includes("autoEnableHubComponents"),
    requiredInPrompt: ["No Auto-Bridge or Auto-Enable Without Permission", "Magpie"],
  },
  {
    name: "Mandatory Upstream Links (JSON & YAML frontmatter)",
    detectInCode: (code) => code.manager.includes("collectAllComponentsUpstream"),
    requiredInPrompt: ['"upstream": "https://github.com/<owner>/<repo>"', 'upstream: "https://github.com/<owner>/<repo>"'],
  },
  {
    name: "Complete Plugin & App Removal & Cleanup",
    detectInCode: (code) => code.manager.includes("unlinkAllForIde"),
    requiredInPrompt: ["Complete Removal & Cleanup", "shared/middleware-intents.json", "shared/_linked_components"],
  },
  {
    name: "Automated Upstream Updates, One-Time Frequency & User Modification Preservation",
    detectInCode: (code) =>
      code.manager.includes("checkCentralizedUpstreamUpdates") && code.manager.includes("removeComponentUpdateMechanisms"),
    requiredInPrompt: [
      "Automated Upstream Updates",
      "automation task",
      "manual",
      "native",
      "every 2 days",
      "every 3 days",
      "1 day per week",
      "ONE TIME ONLY",
      "first-time setup only",
      "skip asking once already set up",
      "Never delete user self-improved/modified items",
      "proceed",
      "user-modified",
      "update_checker.mjs",
      "update_check_state.json",
    ],
  },
  {
    name: "Strict UTF-8 No BOM & One-Time Rearrangement Stability",
    detectInCode: (code) => code.manager.includes("stripBom"),
    requiredInPrompt: ["UTF-8 without BOM", "One-Time Rearrangement Stability"],
  },
  {
    name: "Mandatory Persistent Agent Rule on addendum/edit/removal",
    detectInCode: () => true,
    requiredInPrompt: ["Mandatory Persistent Agent Rule", "components-storage-upstream-rule.md", "addendum"],
  },
];

describe("Copy Prompt Feature-Sync & Compactness Audit", () => {
  test("Version parity: page/app.js STORAGE_PROMPT_VERSION matches page/index.html button and prompt header", () => {
    const appJs = readRepoFile("page", "app.js");
    const html = readRepoFile("page", "index.html");
    const { version, promptText } = extractCopyPrompt(appJs);

    assert.ok(
      promptText.includes(`[Components Storage Specification & Upstream Rules Prompt ${version}]`),
      `Prompt header must contain version ${version}`
    );
    assert.ok(
      appJs.includes("Copy Prompt (${STORAGE_PROMPT_VERSION})"),
      "app.js button text must interpolate STORAGE_PROMPT_VERSION"
    );
    assert.ok(
      html.includes(`Copy Prompt (${version})`),
      `page/index.html button must match STORAGE_PROMPT_VERSION (${version})`
    );
  });

function readManagerAndLibs() {
  let combined = readRepoFile("manager.mjs");
  const libDir = path.resolve("lib");
  if (fs.existsSync(libDir)) {
    for (const f of fs.readdirSync(libDir).filter((n) => n.endsWith(".mjs")).sort()) {
      combined += "\n" + fs.readFileSync(path.join(libDir, f), "utf8");
    }
  }
  return combined;
}

  test("Feature sync: every active plugin storage contract in code is reflected in the Copy Prompt", () => {
    const appJs = readRepoFile("page", "app.js");
    const { version, promptText } = extractCopyPrompt(appJs);
    const code = {
      manager: readManagerAndLibs(),
      adapters: readRepoFile("adapters.mjs"),
      middleware: readRepoFile("smart-tools.middleware.js"),
    };

    const missing = [];
    for (const contract of FEATURE_CONTRACTS) {
      if (!contract.detectInCode(code)) continue;
      for (const token of contract.requiredInPrompt) {
        if (!promptText.includes(token)) {
          missing.push(`${contract.name}: missing "${token}"`);
        }
      }
    }

    assert.deepEqual(
      missing,
      [],
      `Copy Prompt (${version}) is out of sync with current plugin features and needs updating:\n- ${missing.join("\n- ")}`
    );
  });

  test("Compactness budget: Copy Prompt stays concise without sacrificing features", () => {
    const appJs = readRepoFile("page", "app.js");
    const { version, promptText } = extractCopyPrompt(appJs);
    const charCount = promptText.length;
    const lineCount = promptText.split(/\r?\n/).length;

    assert.ok(
      charCount <= MAX_PROMPT_CHARS,
      `Copy Prompt (${version}) is too large (${charCount} chars > ${MAX_PROMPT_CHARS} budget); condense prose without dropping features`
    );
    assert.ok(
      lineCount <= MAX_PROMPT_LINES,
      `Copy Prompt (${version}) has too many lines (${lineCount} lines > ${MAX_PROMPT_LINES} budget); keep it compact`
    );
  });

  test("Persistent rule parity: .agents/rules/components-storage-upstream-rule.md matches safety & storage contracts", () => {
    const rule = readRepoFile(".agents", "rules", "components-storage-upstream-rule.md");
    assert.ok(rule.startsWith("---\n") || rule.startsWith("---\r\n"), "Must start with YAML frontmatter at byte 0");
    assert.ok(rule.includes("trigger: always_on"), "Must declare trigger: always_on");
    assert.ok(rule.includes("No Auto-Bridge or Auto-Enable Without Permission"), "Must prohibit auto-bridging/auto-enabling");
    assert.ok(rule.includes("_linked_components"), "Must document shared/_linked_components/ preservation & cleanup");
    assert.ok(rule.includes("middleware-intents.json"), "Must document shared/middleware-intents.json");
    assert.ok(rule.includes("every 2 days") && rule.includes("every 3 days") && rule.includes("1 day per week"), "Must define one-time frequency options");
    assert.ok(rule.includes("automation task") && rule.includes("manual"), "Must specify cross-agent native automation task with manual trigger");
    assert.ok(rule.includes("first-time setup only") && rule.includes("skip asking"), "Must only ask once on first-time automation setup");
    assert.ok(rule.includes("proceed") && rule.includes("user-modified"), "Must enforce plan-before-amend and user-modified tagging");
    assert.ok(rule.includes("Health Check") && rule.includes("leftovers"), "Must document Health Check leftover cleanup");
    assert.ok(rule.includes("standalone skills") && rule.includes("skills/<skill-name>/SKILL.md"), "Must document Smart Middleware intents for standalone skills");
  });
});
