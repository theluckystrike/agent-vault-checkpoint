# Agent Vault Checkpoint

Agent Vault Checkpoint creates instant local vault snapshots, inspects line-level Markdown diffs, and gives you a one-click rollback guard before and after Claude Code, Cursor, or Codex edit your notes. Everything runs locally on your device with zero cloud sync, zero external servers, and zero telemetry.

<img src="https://raw.githubusercontent.com/theluckystrike/agent-vault-checkpoint/HEAD/docs/agent-vault-checkpoint.gif" alt="Agent Vault Checkpoint showing local snapshots, line-level diff inspector, and selective rollback" width="720">

## Features

### Instant local snapshots tagged by AI agent

<img src="https://raw.githubusercontent.com/theluckystrike/agent-vault-checkpoint/HEAD/docs/checkpoint-snapshots.png" alt="Local vault checkpoints tagged by Claude Code, Cursor, Codex, and manual runs" width="720">

AI coding agents can rewrite dozens of Markdown notes in seconds. Standard editor undo only tracks one open file and won't recover deleted notes or cross-folder edits. Agent Vault Checkpoint hashes every Markdown note in your vault with deterministic FNV-1a 64-bit hashing and saves an immutable snapshot locally inside plugin storage.

Tag each snapshot with Claude Code, Cursor, Codex, or manual runs so your history stays readable. Taking a checkpoint takes milliseconds on a typical vault and requires no Git setup, no terminal commands, and no cloud account.

### Line-level diff inspector and risk scoring

<img src="https://raw.githubusercontent.com/theluckystrike/agent-vault-checkpoint/HEAD/docs/diff-inspector.png" alt="Line-level diff inspector flagging modified notes, risk level, and protected folder alerts" width="720">

After an agent finishes editing your vault, open the diff inspector to see every added, modified, and deleted note against any saved checkpoint. The engine runs a fast longest-common-subsequence line diff and calculates exact added and removed line counts per file.

Each diff report receives a live risk badge (`low`, `medium`, or `high`) based on deletions, total lines removed, and protected folder alerts. The Free MIT core includes up to 5 recent checkpoints, full diff summaries, and one-click full vault rollback that restores modified or deleted notes and moves newly created agent clutter to trash.

### Selective rollback, protected folders, and audit exports in Pro

<img src="https://raw.githubusercontent.com/theluckystrike/agent-vault-checkpoint/HEAD/docs/selective-rollback.png" alt="Selective per-file rollback and exported unified Markdown diff audit report" width="720">

Agent sessions often mix great edits with one unwanted rewrite. Pro unlocks selective per-file rollback so you can check only the notes you want to revert while keeping every good edit from the session.

Pro also adds protected-folder guardrails for sensitive directories such as `Finance`, `Legal`, or `Templates`. Whenever an agent touches a note inside a protected folder, the inspector flags a `PROTECTED` warning and escalates risk to `high`. Unlimited retention expands checkpoint history up to 100 labeled snapshots, and one-click audit export writes a full unified Markdown diff log into your vault.

## Install

Install directly from Obsidian Community Plugins once listed. For early access, install through BRAT using `theluckystrike/agent-vault-checkpoint`. You can also download `main.js`, `manifest.json`, and `styles.css` from the latest GitHub release and copy them into `.obsidian/plugins/agent-vault-checkpoint/`, then enable Agent Vault Checkpoint in Settings under Community Plugins.

## Usage

Run "Create vault checkpoint" from the command palette right before starting Claude Code, Cursor, or Codex in your vault folder. Let the agent complete its work. Next, click the shield icon in the left ribbon or run "Open checkpoint diff inspector and rollback guard".

Review the risk badge, changed file list, and unified line diff preview. Select "Rollback entire vault" to restore every file to the chosen checkpoint atomically. Pro users can check individual files and click "Rollback selected files (Pro)", or click "Export diff audit report (Pro)" to archive the complete `+` and `-` diff log.

Four primary commands appear in the command palette.

- Create vault checkpoint
- Open checkpoint diff inspector and rollback guard
- Rollback vault to latest checkpoint
- Export agent diff audit report

## Settings

Open Settings and select Agent Vault Checkpoint to configure your default AI agent tag (`claude-code`, `cursor`, `codex`, `manual`, or `other`), checkpoint retention limit (5 on Free, up to 100 on Pro), comma-separated protected folders for Pro guardrails, and the vault folder used for exported Markdown diff audit reports. The settings tab also includes the optional Pro upgrade card and GitHub Sponsors sign-in controls.

## FAQ

### Does rollback permanently delete files created by an AI agent?

No. When rolling back newly added files, the plugin uses Obsidian's `fileManager.trashFile` API so removed drafts go to your configured trash folder rather than disappearing permanently.

### Do I need Git installed to use checkpoints?

No. Snapshots, FNV-1a hashing, line-level diffs, and rollbacks run in pure TypeScript inside Obsidian with zero Git or command-line dependencies.

### Does it work on mobile?

Yes. All snapshot and diff logic uses zero Node.js built-ins and runs on both desktop and mobile Obsidian (`isDesktopOnly: false`).

## Support

Report bugs, request guardrails, or read full documentation at https://notemods.com/docs/agent-vault-checkpoint/ or open an issue on GitHub at https://github.com/theluckystrike/agent-vault-checkpoint/issues.

## Payment, account and network

The core features are free. Pro features need a GitHub Sponsors sponsorship of theluckystrike: $5 a month or more, or $15 once. A total payment of $15 meets the payment requirement for Pro without further payment. Sign-in and the checks below still apply. Your notes stay readable and editable with or without Pro.

[One payment turns on Pro in every NoteMods plugin](https://notemods.com/pro/).

GitHub handles the payment. Sponsor at https://notemods.com/pro/go?p=agent-vault-checkpoint&s=readme. You need no account for the free features. Pro needs the GitHub account that sponsors.

Until you select "Sign in with GitHub" in the settings, Agent Vault Checkpoint makes no network requests. Sign in uses the GitHub device flow. Agent Vault Checkpoint sends its public client ID and the scope `read:user` to `https://github.com/login/device/code` and shows you a code. While you enter the code at https://github.com/login/device, it asks `https://github.com/login/oauth/access_token` every few seconds to check the sign-in status. The scope permits profile reads only. GitHub needs this access to show the sponsorship tier. It grants no repository scope and no write access.

After sign in, Agent Vault Checkpoint sends one query to `https://api.github.com/graphql`. It checks if the signed-in account sponsors theluckystrike. It asks for the tier and the total payment to theluckystrike. The plugin reuses a successful check for 7 days. Failed checks can retry after 6 hours. Select Refresh to request an earlier check. It sends no note content, file names or other vault data, and it has no telemetry.

After a successful check, Pro can work offline for up to 14 days. Sign out or a negative sponsorship answer turns Pro off. The plugin stores the GitHub token through the secret storage API of Obsidian. It does not put the token in its saved settings or its local sponsorship data. The local storage of this device keeps your GitHub login, the tier and the time of the last check. Sign out clears the token. You can also revoke the access in your GitHub settings, under Applications.
