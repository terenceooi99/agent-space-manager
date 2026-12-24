---
name: testforuniversal
description: >
  Universal & selective verification test suite and release auditor for Agent Space Manager.
  Runs relevant feature-scoped tests during development, audits Copy Prompt feature-sync & compactness
  on every plugin update, and runs full cross-platform checks across Windows, macOS, Linux,
  clean-slate installs, agent adapters, and safety invariants before release.
  Activate when the user types /testforuniversal, "test for universal", "verify universal", or "test universal".
---

# Verification Process & Portability Auditor (`testforuniversal`)

Use this skill to verify **Agent Space Manager** changes fast (selective feature tests during development) and thoroughly (universal + full suite before publishing/updating on GitHub).

---

## 1. Tiered Verification Commands

You do **NOT** need to run every test file one-by-one on every edit. Match the verification tier to your change:

### Tier 1 — Selective Relevant Tests (Default for every feature edit)
Auto-detects modified files from `git status`/`git diff`, runs **only** the related test files, and **always** includes `tests/copy-prompt-sync.test.mjs` whenever core plugin code or storage rules change:
```powershell
rtk npm run test:relevant
```
Target specific feature groups or preview selection:
```powershell
rtk node tests/verify.mjs --list
rtk node tests/verify.mjs --dry-run
rtk node tests/verify.mjs --feature linked,app
rtk node tests/verify.mjs --files manager.mjs page/app.js
```

### Tier 2 — Copy Prompt Sync & Compactness Gate (Fast check on any feature update)
Verifies whether the dashboard **Copy Prompt** needs updating based on active codebase features, while enforcing a strict character/line budget so the prompt stays compact with zero feature loss:
```powershell
rtk npm run test:prompt
```

### Tier 3 — Universal Portability & Release Verification (Before `/publishtokennow` or cross-OS audit)
```powershell
# Universal cross-platform + Copy Prompt sync
$env:ASM_TEST="1"; $env:NODE_ENV="test"; rtk npm run test:universal

# Full multi-suite verification (releases / explicit full audits only)
$env:ASM_TEST="1"; $env:NODE_ENV="test"; rtk npm test
```

---

## 2. Growing Verification Process (On Every Feature Update)

The verification suite is designed to **grow incrementally with the plugin**:

1. **Add / Extend Focused Feature Tests**: When adding a new plugin feature (e.g. `app/`, `shared/_linked_components/`), add or extend its dedicated `tests/<feature>.test.mjs`.
2. **Register in Selective Runner ([`tests/verify.mjs`](../../../tests/verify.mjs))**:
   - Add the new feature key to `FEATURE_SUITES`.
   - Add its changed-symbol pattern to `MANAGER_DIFF_RULES` (or file mapping in `selectTestsForFiles`) so `npm run test:relevant` automatically picks it up on future edits.
3. **Update Copy Prompt Sync Contract ([`tests/copy-prompt-sync.test.mjs`](../../../tests/copy-prompt-sync.test.mjs))**:
   - If the feature adds/changes a Components Storage directory, manifest field, `shared/` artifact, or agent rule, add a detector & required tokens to `FEATURE_CONTRACTS`.
   - Run `rtk npm run test:prompt`: if it fails, update `STORAGE_PROMPT_VERSION` + `promptText` in `page/app.js`, the button label in `page/index.html`, and `.agents/rules/components-storage-upstream-rule.md` while keeping the Copy Prompt compact (`<= 3200` chars, `<= 38` lines) with zero feature loss.

---

## 3. Universal Verification Checklist

When evaluating release readiness, verify all core conditions:

### A. Environment & Filesystem Portability
- **[C1] Clean-Slate First Boot:** Nonexistent `hubRoot` initializes fallback config safely and returns `[]` from `scanPlugins`.
- **[C2–C3] OS AppData Standards:** Linux resolves `~/.config` / `$XDG_CONFIG_HOME`; macOS resolves `~/Library/Application Support`.
- **[C4] Windows NTFS Junctions & Materialization:** Uses `mklink /J` and `cmd.exe /c rmdir` without touching hub sources; materializes real directories for Antigravity Go `os.ReadDir` compatibility.
- **[C7] Path Expansion with Spaces:** Paths with spaces, `~`, `%USERPROFILE%`, and `$HOME` expand deterministically.

### B. Multi-IDE Adapters & Current Component Features
- **[C5–C6] 13 Standard Agent Adapters + Zero Agents:** Normalizes schemas (`servers` for Copilot, OpenCode Effect Schema, Codex TOML, Claude delimited blocks, Antigravity `trigger: always_on`), handling zero installed agents with 0 errors.
- **[C16] Standalone Apps & Linked Components:** Discovers `<hub>/app/<name>/app.json` (`App` component) and `<hub>/shared/_linked_components/*.{json,md}` so enabling one component auto-enables related components without forcing disable on siblings.
- **[C17] Copy Prompt Feature-Sync & Compactness:** `page/app.js` `STORAGE_PROMPT_VERSION` matches `page/index.html`, covers all active storage/component features in code, stays within compactness budget, and aligns with `.agents/rules/components-storage-upstream-rule.md`.

### C. Reliability, Safety Invariants & Release Hygiene
- **[C8–C11] Sanitization, Tool Ceiling & IPC:** Purges 0-byte/`{}` JSON stubs; caps tools via Smart Middleware (`maxTools`); isolates port `41789`; prefers Magpie IPC with REST/cache fallback.
- **[C12–C15] Safety & Hygiene:** Zero `window.confirm`/`alert`/`prompt`; never kills protected GUI editors; atomic `.asm-bak` backups; zero hardcoded author drive paths in `package.json` or `page/plugins-cache.json`.

---

## 4. Failure Triage
1. **Copy Prompt Drift Failure:** A new storage contract was detected in code but missing from `promptText` in `page/app.js` -> update Copy Prompt (bump `STORAGE_PROMPT_VERSION` in `page/app.js` & `page/index.html`) and tighten wording if over budget.
2. **Path Assertion Failures (Windows vs POSIX):** Normalize backslashes or use `path.posix.join`.
3. **Cache Pollution:** Always run tests with `ASM_TEST=1` and `NODE_ENV=test` (handled automatically by `tests/verify.mjs`).
