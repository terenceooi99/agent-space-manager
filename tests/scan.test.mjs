// tests/scan.test.mjs
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { makeSandbox } from "./helpers.mjs";

describe("Feature 1: Hub Component Discovery & Categories Registry", () => {
  test("scanPlugins discovers valid plugins, broken manifest fallback, and root skills while ignoring empty folders", async () => {
    const sb = makeSandbox();
    try {
      const m = await import("../manager.mjs");
      const plugins = m.scanPlugins(sb.hub);
      const ids = plugins.map((p) => p.id).sort();
      assert.deepEqual(ids, ["alpha-plugin", "beta-plugin", "broken-plugin", "workspace-skills"]);

      const alpha = plugins.find((p) => p.id === "alpha-plugin");
      assert.equal(alpha.name, "Alpha Suite");
      assert.equal(alpha.version, "1.2.0");
      assert.equal(alpha.hasMcp, true);
      assert.equal(alpha.hasHooks, true);
      assert.deepEqual(alpha.mcps.sort(), ["alpha-http", "alpha-mcp"]);
      assert.deepEqual(alpha.skills.sort(), ["code-review", "security-audit"]);
      assert.deepEqual(alpha.rules, ["alpha-style.md"]);
      assert.deepEqual(alpha.agents, ["reviewer.md"]);

      const broken = plugins.find((p) => p.id === "broken-plugin");
      assert.equal(broken.description, "Invalid plugin.json");
      assert.deepEqual(broken.skills, ["fallback-skill"]);
    } finally {
      sb.cleanup();
    }
  });

  test("scanPlugins returns [] for non-existent, misspelled, or empty paths without fallback", async () => {
    const sb = makeSandbox();
    try {
      const m = await import("../manager.mjs");
      assert.deepEqual(m.scanPlugins(path.join(sb.root, "does-not-exist")), []);
      assert.deepEqual(m.scanPlugins("D:\\Software\\AI Agnt Space_NonExistent_12345"), []);
      assert.deepEqual(m.scanPlugins(""), []);
      assert.deepEqual(m.scanPlugins(null), []);
    } finally {
      sb.cleanup();
    }
  });

  test("scanPlugins supports direct root-level plugin folders when plugins/ subfolder is absent", async () => {
    const sb = makeSandbox();
    try {
      const directHub = path.join(sb.root, "direct-hub");
      fs.mkdirSync(path.join(directHub, "solo-plugin", "skills", "s1"), { recursive: true });
      fs.writeFileSync(path.join(directHub, "solo-plugin", "plugin.json"), JSON.stringify({ name: "Solo" }), "utf8");
      const m = await import("../manager.mjs");
      const plugins = m.scanPlugins(directHub);
      assert.equal(plugins.length, 1);
      assert.equal(plugins[0].id, "solo-plugin");
    } finally {
      sb.cleanup();
    }
  });

  test("scanPlugins universally resolves quoted paths, single plugin dirs, and direct skills folders", async () => {
    const sb = makeSandbox();
    try {
      const m = await import("../manager.mjs");
      // 1. Quoted path input
      const quotedHub = `"${sb.hub}"`;
      const pluginsQuoted = m.scanPlugins(quotedHub);
      assert.equal(pluginsQuoted.length >= 3, true);

      // 2. Single plugin directory path
      const alphaPath = path.join(sb.hub, "plugins", "alpha-plugin");
      const alphaScan = m.scanPlugins(alphaPath);
      assert.equal(alphaScan.length, 1);
      assert.equal(alphaScan[0].id, "alpha-plugin");
      assert.equal(alphaScan[0].name, "Alpha Suite");

      // 3. Direct skills directory path
      const skillsPath = path.join(sb.hub, "skills");
      const skillsScan = m.scanPlugins(skillsPath);
      assert.equal(skillsScan.length, 1);
      assert.equal(skillsScan[0].id, "workspace-skills");
      assert.equal(skillsScan[0].skills.includes("standalone-skill"), true);
    } finally {
      sb.cleanup();
    }
  });

  test("buildCategoriesRegistry aggregates plugins, mcps, hooks, skills, agents, and rules including standalone root items", async () => {
    const sb = makeSandbox();
    try {
      const m = await import("../manager.mjs");
      const plugins = m.scanPlugins(sb.hub);
      const cats = m.buildCategoriesRegistry(plugins, sb.hub);
      assert.equal(cats.plugins.length, 4);
      assert.equal(cats.mcps.length, 3); // alpha-mcp, alpha-http, beta-db
      assert.equal(cats.hooks.length, 1);
      assert.equal(cats.skills.length, 5); // code-review, security-audit, deploy-helper, fallback-skill, standalone-skill
      assert.equal(cats.agents.length, 2); // reviewer.md + root-agent.md
      assert.equal(cats.rules.length, 3); // alpha-style.md, beta-ops.md + root-rule.md
    } finally {
      sb.cleanup();
    }
  });

  test("scanPlugins, buildCategoriesRegistry, and detectDuplicateStandalones catch duplicate standalone skills and rules", async () => {
    const sb = makeSandbox();
    try {
      // 1. Add a plugin with prefixed rule & skill + upstream URL
      const trailDir = path.join(sb.hub, "plugins", "trail-code");
      fs.mkdirSync(path.join(trailDir, "skills", "trailhq-trail-code"), { recursive: true });
      fs.mkdirSync(path.join(trailDir, "rules"), { recursive: true });
      fs.writeFileSync(
        path.join(trailDir, "plugin.json"),
        JSON.stringify({ name: "trail-code", upstream: "https://github.com/trailhq/Trail-Code" }),
        "utf8"
      );
      fs.writeFileSync(
        path.join(trailDir, "skills", "trailhq-trail-code", "SKILL.md"),
        "---\nname: trailhq-trail-code\nupstream: https://github.com/trailhq/Trail-Code\n---\n",
        "utf8"
      );
      fs.writeFileSync(
        path.join(trailDir, "rules", "trailhq-trail-code-auto.md"),
        "---\ntrigger: always_on\nupstream: https://github.com/trailhq/Trail-Code\n---\n# Trail\n",
        "utf8"
      );

      // 2. Add a differently-named standalone skill in hub/skills with the same upstream
      fs.mkdirSync(path.join(sb.hub, "skills", "trail-code-legacy"), { recursive: true });
      fs.writeFileSync(
        path.join(sb.hub, "skills", "trail-code-legacy", "SKILL.md"),
        "---\nname: trail-code-legacy\nupstream: https://github.com/trailhq/Trail-Code\n---\n",
        "utf8"
      );

      // 3. Add an unprefixed standalone rule in hub/rules
      fs.writeFileSync(
        path.join(sb.hub, "rules", "trail-code-auto.md"),
        "---\ntrigger: always_on\n---\n# Duplicate\n",
        "utf8"
      );

      const m = await import("../manager.mjs");
      const plugins = m.scanPlugins(sb.hub);
      const ws = plugins.find((p) => p.id === "workspace-skills");
      assert.equal(ws.skills.includes("trail-code-legacy"), false, "Hub root skill with matching upstream must be excluded");

      const cats = m.buildCategoriesRegistry(plugins, sb.hub);
      assert.equal(cats.rules.some((r) => r.name === "trail-code-auto.md" && r.pluginId === "root"), false, "Root rule duplicating plugin rule must be excluded");

      // 4. Simulate pre-existing unowned rule in IDE config dir
      const ideRulesDir = path.join(sb.root, "ide-config", "rules");
      fs.mkdirSync(ideRulesDir, { recursive: true });
      fs.writeFileSync(
        path.join(ideRulesDir, "trail-code-auto.md"),
        "---\ntrigger: always_on\n---\n# Pre-existing\n",
        "utf8"
      );

      const dupes = m.detectDuplicateStandalones(
        plugins,
        { "trail-code": true },
        { rulesDir: ideRulesDir },
        [],
        []
      );
      assert.equal(dupes.length, 1);
      assert.equal(dupes[0].type, "duplicate-standalone");
      assert.equal(dupes[0].category, "rule");
      assert.equal(dupes[0].pluginId, "trail-code");
    } finally {
      sb.cleanup();
    }
  });

  test("scanPlugins discovers nested subfolder standalone skills, disambiguates collisions, and bridges them flat to agents", async () => {
    const sb = makeSandbox();
    try {
      // Nested category folder with a unique skill + internal scripts/ folder (must not be treated as a separate skill)
      const nestedSkillDir = path.join(sb.hub, "skills", "frontend", "react-perf");
      fs.mkdirSync(path.join(nestedSkillDir, "scripts"), { recursive: true });
      fs.writeFileSync(path.join(nestedSkillDir, "SKILL.md"), "---\nname: react-perf\n---\n# React Perf\n", "utf8");
      fs.writeFileSync(path.join(nestedSkillDir, "scripts", "check.mjs"), "console.log('ok');\n", "utf8");

      // Two different category folders with the same skill folder name -> auto-prefixed
      const colA = path.join(sb.hub, "skills", "team-a", "deploy-check");
      const colB = path.join(sb.hub, "skills", "team-b", "deploy-check");
      fs.mkdirSync(colA, { recursive: true });
      fs.mkdirSync(colB, { recursive: true });
      fs.writeFileSync(path.join(colA, "SKILL.md"), "---\nname: deploy-check\n---\n# Team A\n", "utf8");
      fs.writeFileSync(path.join(colB, "SKILL.md"), "---\nname: deploy-check\n---\n# Team B\n", "utf8");

      const m = await import("../manager.mjs");
      const adapters = await import("../adapters.mjs");

      const plugins = m.scanPlugins(sb.hub);
      const ws = plugins.find((p) => p.id === "workspace-skills");
      assert.ok(ws, "workspace-skills must be discovered");
      assert.equal(ws.skills.includes("react-perf"), true);
      assert.equal(ws.skills.includes("frontend"), false, "category folder must not be listed as a skill");
      assert.equal(ws.skills.includes("scripts"), false, "internal skill subfolder must not be listed as a skill");
      assert.equal(ws.skills.includes("team-a-deploy-check"), true);
      assert.equal(ws.skills.includes("team-b-deploy-check"), true);
      assert.equal(ws.skillPaths["react-perf"], "frontend/react-perf");
      assert.equal(ws.skillPaths["team-a-deploy-check"], "team-a/deploy-check");
      assert.equal(ws.skillPaths["team-b-deploy-check"], "team-b/deploy-check");

      // Direct skills/ hub path also discovers nested skills
      const directScan = m.scanPlugins(path.join(sb.hub, "skills"));
      assert.equal(directScan[0].skills.includes("react-perf"), true);
      assert.equal(directScan[0].skillPaths["react-perf"], "frontend/react-perf");

      // buildCategoriesRegistry resolves nested sourcePath accurately
      const cats = m.buildCategoriesRegistry(plugins, sb.hub);
      const reactCat = cats.skills.find((s) => s.name === "react-perf");
      assert.equal(path.resolve(reactCat.sourcePath), path.resolve(nestedSkillDir));

      // collectEnabledComponents & flat bridging into an agent's skills/ dir
      const enabled = adapters.collectEnabledComponents(plugins, { "workspace-skills": true });
      const reactComp = enabled.skills.find((s) => s.name === "react-perf");
      assert.ok(reactComp);
      assert.equal(path.resolve(reactComp.sourceDir), path.resolve(nestedSkillDir));

      const agentSkillsDir = path.join(sb.root, "agent-skills");
      adapters.syncFlattenedSkills(enabled.skills, agentSkillsDir, [], null, null, plugins, "test-agent");
      assert.equal(fs.existsSync(path.join(agentSkillsDir, "react-perf", "SKILL.md")), true);
      assert.equal(fs.existsSync(path.join(agentSkillsDir, "team-a-deploy-check", "SKILL.md")), true);
      assert.equal(fs.existsSync(path.join(agentSkillsDir, "team-b-deploy-check", "SKILL.md")), true);
    } finally {
      sb.cleanup();
    }
  });
});
