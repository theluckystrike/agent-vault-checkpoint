import { describe, expect, it } from 'vitest';
import {
	FREE_MAX_CHECKPOINTS,
	applyRetentionPolicy,
	buildRollbackPlan,
	computeContentHash,
	computeLineDiff,
	createCheckpoint,
	diffVaultAgainstCheckpoint,
	formatUnifiedDiffReport,
	matchesFolderPattern,
	type CheckpointRecord,
	type VaultFileInput,
} from '../src/engine';

const BASE_FILES: VaultFileInput[] = [
	{ path: 'Notes/Roadmap.md', content: '# Roadmap\n- Ship v1.0\n- Write tests', mtime: 100 },
	{ path: 'Notes/Architecture.md', content: '# Architecture\nLocal first.', mtime: 100 },
	{ path: 'Finance/Budget.md', content: '# Budget\nLimit 5000', mtime: 100 },
	{ path: 'Templates/Daily.md', content: '# Daily\n{{date}}', mtime: 100 },
];

describe('Content hashing and protected folder matching', () => {
	it('produces deterministic 16-char hex hashes that change on any edit', () => {
		const h1 = computeContentHash('hello world');
		const h2 = computeContentHash('hello world');
		const h3 = computeContentHash('hello world!');
		expect(h1).toHaveLength(16);
		expect(h1).toBe(h2);
		expect(h1).not.toBe(h3);
	});

	it('matches nested paths against protected folder prefixes case-insensitively', () => {
		expect(matchesFolderPattern('Finance/Q4/Budget.md', ['Finance', 'Templates'])).toBe(true);
		expect(matchesFolderPattern('finance/budget.md', ['Finance/'])).toBe(true);
		expect(matchesFolderPattern('Notes/FinanceNotes.md', ['Finance'])).toBe(false);
	});
});

describe('Checkpoint creation and line-level diffing', () => {
	it('creates an immutable checkpoint with accurate file counts and byte totals', () => {
		const cp = createCheckpoint({
			id: 'cp-1',
			label: 'Before Claude Code',
			agent: 'claude-code',
			createdAt: 1700000000000,
			files: BASE_FILES,
			protectedFolders: ['Finance'],
		});
		expect(cp.totalFiles).toBe(4);
		expect(cp.totalBytes).toBeGreaterThan(0);
		expect(cp.files['Notes/Roadmap.md']?.hash).toHaveLength(16);
		expect(cp.protectedFolders).toEqual(['Finance']);
	});

	it('returns empty hunks for identical text', () => {
		const res = computeLineDiff('a\nb\nc', 'a\nb\nc');
		expect(res).toEqual({ hunks: [], linesAdded: 0, linesRemoved: 0 });
	});

	it('computes exact line additions, removals, and context lines', () => {
		const oldText = 'line 1\nline 2\nline 3\nline 4';
		const newText = 'line 1\nline 2 edited\nline 3\nline 4\nline 5';
		const res = computeLineDiff(oldText, newText, 1);
		expect(res.linesAdded).toBe(2);
		expect(res.linesRemoved).toBe(1);
		expect(res.hunks.some((h) => h.type === 'remove' && h.text === 'line 2')).toBe(true);
		expect(res.hunks.some((h) => h.type === 'add' && h.text === 'line 2 edited')).toBe(true);
		expect(res.hunks.some((h) => h.type === 'add' && h.text === 'line 5')).toBe(true);
	});
});

describe('Vault diffing, risk scoring, and protected-folder guardrails', () => {
	it('detects added, modified, deleted, and unchanged files accurately', () => {
		const cp = createCheckpoint({
			id: 'cp-2',
			label: 'Pre-Cursor run',
			agent: 'cursor',
			createdAt: 1700000000000,
			files: BASE_FILES,
		});
		const after: VaultFileInput[] = [
			{ path: 'Notes/Roadmap.md', content: '# Roadmap\n- Ship v1.0\n- Add diff guard' },
			{ path: 'Notes/Architecture.md', content: '# Architecture\nLocal first.' },
			{ path: 'Templates/Daily.md', content: '# Daily\n{{date}}' },
			{ path: 'Notes/NewAgentNote.md', content: '# New\nDrafted by Cursor' },
		];
		// Finance/Budget.md was deleted
		const diff = diffVaultAgainstCheckpoint({
			checkpoint: cp,
			currentFiles: after,
			protectedFolders: ['Finance'],
			isPro: false,
		});
		expect(diff.addedCount).toBe(1);
		expect(diff.modifiedCount).toBe(1);
		expect(diff.deletedCount).toBe(1);
		expect(diff.unchangedCount).toBe(2);
		expect(diff.riskLevel).toBe('medium');
		expect(diff.protectedViolations).toEqual([]); // Free does not apply Pro guardrails
	});

	it('flags protected folder violations and escalates risk to high on Pro', () => {
		const cp = createCheckpoint({
			id: 'cp-3',
			label: 'Pre-Codex run',
			agent: 'codex',
			createdAt: 1700000000000,
			files: BASE_FILES,
			protectedFolders: ['Finance', 'Templates'],
		});
		const after: VaultFileInput[] = [
			...BASE_FILES.slice(0, 2),
			{ path: 'Finance/Budget.md', content: '# Budget\nLimit 999999' },
			BASE_FILES[3]!,
		];
		const diff = diffVaultAgainstCheckpoint({
			checkpoint: cp,
			currentFiles: after,
			isPro: true,
		});
		expect(diff.protectedViolations).toEqual(['Finance/Budget.md']);
		expect(diff.riskLevel).toBe('high');
		expect(diff.files[0]?.protectedViolation).toBe(true);
	});

	it('escalates risk to high when 3 or more files are deleted', () => {
		const cp = createCheckpoint({
			id: 'cp-4',
			label: 'Bulk delete test',
			agent: 'claude-code',
			createdAt: 1700000000000,
			files: BASE_FILES,
		});
		const diff = diffVaultAgainstCheckpoint({
			checkpoint: cp,
			currentFiles: [BASE_FILES[0]!],
			isPro: false,
		});
		expect(diff.deletedCount).toBe(3);
		expect(diff.riskLevel).toBe('high');
	});
});

describe('Rollback plans, retention policy, and audit report export', () => {
	it('builds atomic full rollback on Free and selective per-file rollback on Pro', () => {
		const cp = createCheckpoint({
			id: 'cp-5',
			label: 'Rollback test',
			agent: 'claude-code',
			createdAt: 1700000000000,
			files: BASE_FILES,
		});
		const after: VaultFileInput[] = [
			{ path: 'Notes/Roadmap.md', content: '# Roadmap\nChanged' },
			{ path: 'Notes/Architecture.md', content: '# Architecture\nLocal first.' },
			{ path: 'Templates/Daily.md', content: '# Daily\n{{date}}' },
			{ path: 'Notes/Extra.md', content: 'Created by agent' },
		];
		const diff = diffVaultAgainstCheckpoint({ checkpoint: cp, currentFiles: after, isPro: true });

		const fullPlan = buildRollbackPlan(cp, diff, ['Notes/Roadmap.md'], false);
		expect(fullPlan.restoreFiles.map((r) => r.path)).toEqual(['Finance/Budget.md', 'Notes/Roadmap.md']);
		expect(fullPlan.deleteFiles).toEqual(['Notes/Extra.md']);
		expect(fullPlan.skippedPaths).toEqual([]);

		const selectivePlan = buildRollbackPlan(cp, diff, ['Finance/Budget.md'], true);
		expect(selectivePlan.restoreFiles.map((r) => r.path)).toEqual(['Finance/Budget.md']);
		expect(selectivePlan.deleteFiles).toEqual([]);
		expect(selectivePlan.skippedPaths).toEqual(['Notes/Extra.md', 'Notes/Roadmap.md']);
	});

	it('caps Free users to 5 checkpoints and allows Pro retention up to maxCheckpoints', () => {
		const list: CheckpointRecord[] = Array.from({ length: 8 }, (_, idx) =>
			createCheckpoint({
				id: `cp-${idx}`,
				label: `CP ${idx}`,
				agent: 'manual',
				createdAt: 1000 + idx,
				files: [],
			}),
		);
		const freeKept = applyRetentionPolicy(list, 50, false);
		expect(freeKept).toHaveLength(FREE_MAX_CHECKPOINTS);
		expect(freeKept[0]?.id).toBe('cp-7');

		const proKept = applyRetentionPolicy(list, 50, true);
		expect(proKept).toHaveLength(8);
	});

	it('formats a structured unified Markdown diff audit report', () => {
		const cp = createCheckpoint({
			id: 'cp-6',
			label: 'Audit run',
			agent: 'claude-code',
			createdAt: 1700000000000,
			files: BASE_FILES,
		});
		const after: VaultFileInput[] = [
			{ path: 'Notes/Roadmap.md', content: '# Roadmap\n- Ship v1.0\n- Audited' },
			...BASE_FILES.slice(1),
		];
		const diff = diffVaultAgainstCheckpoint({ checkpoint: cp, currentFiles: after, isPro: true });
		const report = formatUnifiedDiffReport(diff);
		expect(report).toContain('# Agent Checkpoint Diff Audit');
		expect(report).toContain('## Notes/Roadmap.md (modified)');
		expect(report).toContain('-\- Write tests'.replace('\\', ''));
		expect(report).toContain('+- Audited');
	});
});
