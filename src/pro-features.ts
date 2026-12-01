import type { WhatProFeature } from './license/github-obsidian';

export const PRO_FEATURES: WhatProFeature[] = [
	{
		id: 'selective-rollback',
		line: 'Selective per-file rollback lets you restore individual notes or deletions without reverting good AI agent edits.',
		gate: { file: 'src/modal.ts', text: 'if (!isPro()) { proNotice(SELECTIVE_ROLLBACK_PRO_LEAD); return; }' },
	},
	{
		id: 'protected-folder-guard',
		line: 'Protected-folder guardrails flag any AI agent edit or deletion inside locked folders such as Finance, Legal, or Templates.',
		gate: { file: 'src/settings.ts', text: 'if (folders.length > 0 && !isPro()) { proNotice(PROTECTED_GUARD_PRO_LEAD); }' },
	},
	{
		id: 'unlimited-retention',
		line: 'Unlimited checkpoint history beyond the 5-snapshot Free cap with agent tagging for Claude Code, Cursor, and Codex.',
		gate: { file: 'src/settings.ts', text: 'if (parsed > FREE_MAX_CHECKPOINTS && !isPro()) { proNotice(RETENTION_PRO_LEAD); }' },
	},
	{
		id: 'diff-audit-export',
		line: 'Export full unified Markdown diff audit reports with line-by-line hunks for agent review and compliance.',
		gate: { file: 'src/main.ts', text: 'if (!isPro()) { proNotice(AUDIT_EXPORT_PRO_LEAD); return; }' },
	},
];
