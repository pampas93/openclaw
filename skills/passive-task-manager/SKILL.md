---
name: passive-task-manager
description: Manage passive tasks accumulated from WhatsApp notes until the user explicitly runs or schedules them.
---

# Passive Task Manager

Passive tasks are accumulated until explicitly run or scheduled.

Use this skill when the user is collecting notes for a topic, asks to show passive
tasks, asks to run a saved passive task, or asks to schedule a saved passive task.

## Rules

- Do not browse unless running a report.
- Use OpenClaw built-in browser, `web_search`, and `web_fetch` first for research.
- Do not use `browser-use` yet.
- Do not perform sensitive irreversible actions.
- For tax, banking, insurance, immigration, medical, payments, purchases, forms,
  or logged-in websites, prepare instructions only and require explicit approval
  before external actions.

## MVP Behavior

- `Add this to <task title>: <note>` appends a local passive-task note.
- `Show my passive tasks` lists locally stored passive tasks.
- `Run <task title> now` creates a local Markdown report from accumulated notes.
- `Schedule <task title> for <time>` and `Schedule it for <time>` store the
  requested execution time.
