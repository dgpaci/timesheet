---
name: ts-app
description: Publish or update the user's own copy of the Timesheet desktop app — the Claude artifact built from this plugin's artifact/index.html, which reads the local time log — and record its link in ~/.claude/timesheet/app.json so /ts app and the pane's 🖥 open it. Use when the user asks to install, set up, publish, update or reinstall the timesheet desktop app, or asks for /ts-app.
---

# Publish the Timesheet desktop app

The desktop app reads `~/.claude/timelog` and `~/.claude/timesheet` from the disk, which needs the
`full-access` permission of the artifact `desktop` capability. That permission is granted only on
an artifact of the user's own organization, so every user publishes **their own copy**: never
point a user at someone else's artifact.

The page is `artifact/index.html` in this plugin's root, two folders above this skill's base
directory. It carries no data: it reads the files on the user's Mac each time it runs.

## Steps

1. Read `~/.claude/timesheet/app.json` (`{ "slug", "url" }`) if it exists.
2. **Update** — with a slug there, call `get_artifact` on it.
   - If it answers, republish with `publish_files`: `slug`, `base_version` from that answer,
     `shared_live` when its read value is `users`, `org` or `public`, and
     `files: [{ "as": "index.html", "path": "<plugin root>/artifact/index.html" }]`. Keep title and
     icon. Then `read_declaration`: if `desktop` is not declared, call `declare_capabilities` with
     `{ "desktop": {} }`.
   - If it is gone, deleted or not the user's, go on as for a new one.
3. **New** — call `publish_files` with no slug, `title: "Timesheet"`, `icon: "clock"` and the same
   file, then `declare_capabilities` on the new slug and version with `{ "desktop": {} }` (publish
   first, then declare).
4. Write `~/.claude/timesheet/app.json` as `{ "slug": "<slug>", "url": "<url>" }`, two-space JSON
   with a final newline. Leave the other files of `~/.claude/timesheet/` alone.
5. Tell the user, in a few lines:
   - the link;
   - first time: open the link in the Claude desktop app, choose **Install as app**, then in the
     app press **Allow reading** (file access and the menu bar item);
   - an update reaches an installed app the next time it opens, and asks for access again once;
   - from then on `/ts app` or 🖥 in the Timesheet pane opens it.

The artifact starts private to the user; do not share it, and never add time log data to the page.
