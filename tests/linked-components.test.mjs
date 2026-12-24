// tests/linked-components.test.mjs
// Verification suite for shared/_linked_components auto-enablement across JSON, MD, manager, server, and UI.

process.env.ASM_TEST = "1";
process.env.NODE_ENV = "test";

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { makeSandbox } from "./helpers.mjs";

function seedBrowserStack(hubDir) {
  for (const name of ["stagehand", "fastcrw", "lightpanda"]) {
    const pDir = path.join(hubDir, "plugins", name);
    fs.mkdirSync(path.join(pDir, "skills"), { recursive: true });
    fs.writeFileSync(
      path.join(pDir, "plugin.json"),
      JSON.stringify({ name, version: "1.0.0", upstream: `https://github.com/example/${name}` }),
      "utf8"
    );
  }
  const sSkillDir = path.join(hubDir, "plugins", "stagehand", "skills", "browsernotdefault");
  fs.mkdirSync(sSkillDir, { recursive: true });
  fs.writeFileSync(path.join(sSkillDir, "SKILL.md"), "---\nname: browsernotdefault\n---\n", "utf8");

  const appDir = path.join(hubDir, "app", "ms-playwright");
  fs.mkdirSync(path.join(appDir, "chromium-1243"), { recursive: true });
  fs.writeFileSync(
    path.join(appDir, "app.json"),
    JSON.stringify({
      id: "ms-playwright",
      name: "ms-playwright",
      version: "1.2.43",
      upstream: "https://github.com/microsoft/playwright",
    }),
    "utf8"
  );
}

describe("Linked Components Auto-Enablement (shared/_linked_components)", () => {
  test("loadLinkedComponents parses JSON and Markdown definitions and ignores plain README.md", async () => {
    const sb = makeSandbox("test-linked-load-");
    try {
      const linkedDir = path.join(sb.hub, "shared", "_linked_components");
      fs.mkdirSync(linkedDir, { recursive: true });

      // 1. Standard JSON group
      fs.writeFileSync(
        path.join(linkedDir, "browsernotdefault.json"),
        JSON.stringify({
          id: "browsernotdefault",
          name: "Hybrid Browser Waterfall",
          skills: ["browsernotdefault", "browserdefaultclean"],
          components: ["stagehand", "fastcrw", "lightpanda", "ms-playwright"],
          bidirectional: true,
        }),
        "utf8"
      );

      // 2. Markdown with YAML list frontmatter
      fs.writeFileSync(
        path.join(linkedDir, "vault-stack.md"),
        [
          "---",
          "id: vault-stack",
          "name: Vault Stack",
          "components:",
          "  - alpha-plugin",
          "  - beta-plugin",
          "---",
          "# Vault Stack",
        ].join("\n"),
        "utf8"
      );

      // 3. Markdown with bullet list under ## Components
      fs.writeFileSync(
        path.join(linkedDir, "directed.md"),
        [
          "---",
          "id: directed-link",
          "trigger: alpha-plugin",
          "requires: [beta-plugin]",
          "bidirectional: false",
          "---",
          "One-way link.",
        ].join("\n"),
        "utf8"
      );

      // 4. Plain README without components should be ignored
      fs.writeFileSync(path.join(linkedDir, "README.md"), "# Linked Components\nDocumentation only.\n", "utf8");

      const m = await import("../manager.mjs");
      const groups = m.loadLinkedComponents(sb.hub);
      assert.equal(groups.length, 3);
      assert.ok(groups.some((g) => g.id === "browsernotdefault" && g.components.length === 4));
      assert.ok(groups.some((g) => g.id === "vault-stack" && g.bidirectional === true));
      const dirGroup = groups.find((g) => g.id === "directed-link");
      assert.ok(dirGroup);
      assert.equal(dirGroup.bidirectional, false);
      assert.equal(dirGroup.trigger, "alpha-plugin");
      assert.deepEqual(dirGroup.requires, ["beta-plugin"]);
    } finally {
      sb.cleanup();
    }
  });

  test("scanPlugins attaches linkedComponents and toggling one component auto-enables and auto-disables related ones", async () => {
    const sb = makeSandbox("test-linked-auto-");
    try {
      seedBrowserStack(sb.hub);
      const linkedDir = path.join(sb.hub, "shared", "_linked_components");
      fs.mkdirSync(linkedDir, { recursive: true });
      fs.writeFileSync(
        path.join(linkedDir, "browsernotdefault.json"),
        JSON.stringify({
          id: "browsernotdefault",
          skills: ["browsernotdefault", "browserdefaultclean"],
          components: ["stagehand", "fastcrw", "lightpanda", "ms-playwright", "nonexistent-comp"],
          bidirectional: true,
        }),
        "utf8"
      );

      const m = await import("../manager.mjs");
      const plugins = m.scanPlugins(sb.hub);
      const stagehand = plugins.find((p) => p.id === "stagehand");
      assert.ok(stagehand);
      // Filters out nonexistent-comp, resolves other 3 installed components
      assert.deepEqual(stagehand.linkedComponents, ["fastcrw", "lightpanda", "ms-playwright"]);

      // Enabling only `stagehand` auto-enables fastcrw, lightpanda, ms-playwright
      const step1 = m.applyLinkedComponentsAutoEnable(
        { stagehand: false, fastcrw: false, lightpanda: false, "ms-playwright": false },
        { stagehand: true, fastcrw: false, lightpanda: false, "ms-playwright": false },
        sb.hub,
        plugins
      );
      assert.equal(step1.plugins.stagehand, true);
      assert.equal(step1.plugins.fastcrw, true);
      assert.equal(step1.plugins.lightpanda, true);
      assert.equal(step1.plugins["ms-playwright"], true);
      assert.equal(step1.plugins["nonexistent-comp"], undefined);
      assert.deepEqual(step1.autoEnabled, ["fastcrw", "lightpanda", "ms-playwright"]);

      // Disabling `lightpanda` afterwards auto-disables its linked siblings
      const step2 = m.applyLinkedComponentsAutoEnable(
        step1.plugins,
        { ...step1.plugins, lightpanda: false },
        sb.hub,
        plugins
      );
      assert.equal(step2.plugins.lightpanda, false);
      assert.equal(step2.plugins.stagehand, false);
      assert.equal(step2.plugins.fastcrw, false);
      assert.equal(step2.plugins["ms-playwright"], false);
      assert.deepEqual(step2.autoEnabled, []);
      assert.deepEqual(step2.autoDisabled, ["fastcrw", "ms-playwright", "stagehand"]);
    } finally {
      sb.cleanup();
    }
  });

  test("REST API /api/plugins, /api/linked-components, and /api/save expose and auto-enable linked components", async () => {
    const sb = makeSandbox("test-linked-api-");
    const cacheDir = path.join(sb.root, "cache");
    fs.mkdirSync(cacheDir, { recursive: true });
    const prevCacheDir = process.env.ASM_CACHE_DIR;
    process.env.ASM_CACHE_DIR = cacheDir;

    try {
      seedBrowserStack(sb.hub);
      const linkedDir = path.join(sb.hub, "shared", "_linked_components");
      fs.mkdirSync(linkedDir, { recursive: true });
      fs.writeFileSync(
        path.join(linkedDir, "browsernotdefault.json"),
        JSON.stringify({
          id: "browsernotdefault",
          components: ["stagehand", "fastcrw", "lightpanda", "ms-playwright"],
          bidirectional: true,
        }),
        "utf8"
      );

      const { startApiServer } = await import("../server.mjs");
      const srv = startApiServer(0);
      await new Promise((resolve) => srv.once("listening", resolve));
      const base = `http://127.0.0.1:${srv.address().port}`;

      try {
        // 1. /api/linked-components
        const lc = await fetch(`${base}/api/linked-components?path=${encodeURIComponent(sb.hub)}`).then((r) => r.json());
        assert.equal(lc.success, true);
        assert.equal(lc.count, 1);
        assert.equal(lc.groups[0].id, "browsernotdefault");

        // 2. /api/plugins includes linkedComponents and updates plugins-cache.json
        const pl = await fetch(`${base}/api/plugins?path=${encodeURIComponent(sb.hub)}`).then((r) => r.json());
        assert.equal(pl.success, true);
        assert.equal(pl.linkedComponents.length, 1);
        const cached = JSON.parse(fs.readFileSync(path.join(cacheDir, "plugins-cache.json"), "utf8"));
        assert.equal(cached.linkedComponents.length, 1);

        // 3. /api/save with only `fastcrw: true` auto-enables `stagehand`, `lightpanda`, `ms-playwright`
        const saveRes = await fetch(`${base}/api/save`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            hubRoot: sb.hub,
            ides: [
              {
                id: "antigravity",
                name: "Antigravity",
                agentType: "antigravity",
                configPath: path.join(sb.home, ".gemini", "config", "plugins"),
                enabled: true,
                plugins: { fastcrw: true },
              },
            ],
            projects: [],
          }),
        }).then((r) => r.json());

        assert.equal(saveRes.success, true);
        const idePlugins = saveRes.config.ides[0].plugins;
        assert.equal(idePlugins.fastcrw, true);
        assert.equal(idePlugins.stagehand, true);
        assert.equal(idePlugins.lightpanda, true);
        assert.equal(idePlugins["ms-playwright"], true);
        assert.deepEqual(saveRes.autoEnabled.autoEnabledByIde.antigravity, [
          "lightpanda",
          "ms-playwright",
          "stagehand",
        ]);
      } finally {
        srv.close();
      }
    } finally {
      if (prevCacheDir === undefined) delete process.env.ASM_CACHE_DIR;
      else process.env.ASM_CACHE_DIR = prevCacheDir;
      sb.cleanup();
    }
  });

  test("UI app.js wires linked component auto-enable and auto-disable in real time without native dialogs", () => {
    const appJs = fs.readFileSync(path.resolve("page/app.js"), "utf8");
    assert.ok(appJs.includes("getLinkedComponentIdsFor"), "app.js must define getLinkedComponentIdsFor");
    assert.ok(appJs.includes("badge-linked"), "app.js must render linked badge");
    assert.ok(appJs.includes("tog.checked = checked"), "app.js must sync linked checkboxes on both enable and disable");
    assert.ok(appJs.includes("Auto-disabled") && appJs.includes("Auto-enabled"), "app.js must notify via non-blocking toast for both directions");
    assert.equal(/\bwindow\.(confirm|alert|prompt)\s*\(/.test(appJs), false, "No native browser dialogs allowed");
  });
});
