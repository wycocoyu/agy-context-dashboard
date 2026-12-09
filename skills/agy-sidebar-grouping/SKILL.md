---
name: agy-sidebar-grouping
description: >-
  Read the full Antigravity sidebar inbox and organize, aggregate, or ungroup
  conversations into explicit sidebar topics using Antigravity Dashboard Sidecar
  requirementOverrides. Use whenever the user asks to read/review their inbox,
  group/bundle sessions into a topic, attach a session to a topic, or
  ungroup/dissolve a topic.
---

# AGY Sidebar Inbox & Explicit Topic Grouping

Read all current Antigravity Inbox conversations and explicitly aggregate or
ungroup related sessions into sidebar **Topics** via Sidecar
`requirementOverrides` (`preferences.json`) without mutating conversation
titles, SQLite DB, `.pbtxt` files, or `last_modified_time`.

## Explicit Opt-In Boundary (Default Standalone)

- **Default standalone**: Every new conversation stays a flat standalone session in the Inbox view (`explicitTopicsOnly: true`). Never auto-create or silently merge topics unless the user explicitly asks to organize, aggregate, or clean up sessions.
- **Zero title / DB mutation**: Write only to Sidecar `requirementOverrides` via `preview-grouping.mjs` (or `/api/requirement-overrides`). Never edit AGY SQLite, `.pbtxt` files, or `last_modified_time`.
- **Cross-project topics by default**: Prefer `--topic "<话题名>"` (writes `TOPIC:<name>`), which spans workspaces cleanly without splitting across projects.

## Workflow

Script path: `~/.gemini/config/plugins/antigravity-pulse/skills/agy-sidebar-grouping/scripts/preview-grouping.mjs`

1. **Read the entire Inbox (and current topics)**:
   ```bash
   node ~/.gemini/config/plugins/antigravity-pulse/skills/agy-sidebar-grouping/scripts/preview-grouping.mjs inbox
   ```
   Pass `--include-idle --limit 30` to also include recent `Idle` sessions, or `--json` for structured data. To list only existing topics:
   ```bash
   node ~/.gemini/config/plugins/antigravity-pulse/skills/agy-sidebar-grouping/scripts/preview-grouping.mjs topics
   ```

2. **Search historical sessions by keyword (when aggregating older threads)**:
   ```bash
   node ~/.gemini/config/plugins/antigravity-pulse/skills/agy-sidebar-grouping/scripts/preview-grouping.mjs search "<keyword>"
   ```

3. **Aggregate sessions into a topic (dry-run then apply)**:
   ```bash
   node ~/.gemini/config/plugins/antigravity-pulse/skills/agy-sidebar-grouping/scripts/preview-grouping.mjs apply \
     --topic "AGY侧边栏重构" \
     <id1> <id2>
   ```
   (Use `check` instead of `apply` if you want a dry-run preview first. Issue keys like `--key "COC-4" --label "..."` remain supported.)

4. **Ungroup specific sessions OR dissolve an entire topic**:
   - Restore selected sessions back to standalone:
     ```bash
     node ~/.gemini/config/plugins/antigravity-pulse/skills/agy-sidebar-grouping/scripts/preview-grouping.mjs clear <id1> <id2>
     ```
   - Dissolve an entire topic back to standalone sessions:
     ```bash
     node ~/.gemini/config/plugins/antigravity-pulse/skills/agy-sidebar-grouping/scripts/preview-grouping.mjs dissolve "AGY侧边栏重构"
     ```
