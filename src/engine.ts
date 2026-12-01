export type AgentSource = 'claude-code' | 'cursor' | 'codex' | 'manual' | 'other';

export type FileChangeStatus = 'added' | 'modified' | 'deleted' | 'unchanged';

export type RiskLevel = 'low' | 'medium' | 'high';

export interface VaultFileInput {
	path: string;
	content: string;
	mtime?: number;
}

export interface VaultFileSnapshot {
	path: string;
	content: string;
	hash: string;
	sizeBytes: number;
	mtime: number;
}

export interface CheckpointRecord {
	id: string;
	label: string;
	agent: AgentSource;
	createdAt: number;
	files: Record<string, VaultFileSnapshot>;
	totalFiles: number;
	totalBytes: number;
	protectedFolders: string[];
}

export interface DiffHunkLine {
	type: 'context' | 'add' | 'remove';
	oldLine: number | null;
	newLine: number | null;
	text: string;
}

export interface FileDiffSummary {
	path: string;
	status: FileChangeStatus;
	linesAdded: number;
	linesRemoved: number;
	oldBytes: number;
	newBytes: number;
	protectedViolation: boolean;
	hunks: DiffHunkLine[];
}

export interface CheckpointDiffReport {
	checkpointId: string;
	checkpointLabel: string;
	agent: AgentSource;
	files: FileDiffSummary[];
	addedCount: number;
	modifiedCount: number;
	deletedCount: number;
	unchangedCount: number;
	totalLinesAdded: number;
	totalLinesRemoved: number;
	protectedViolations: string[];
	riskLevel: RiskLevel;
	isProApplied: boolean;
}

export interface RollbackPlan {
	checkpointId: string;
	restoreFiles: Array<{ path: string; content: string }>;
	deleteFiles: string[];
	skippedPaths: string[];
	totalOperations: number;
}

export interface DiffVaultInput {
	checkpoint: CheckpointRecord;
	currentFiles: readonly VaultFileInput[];
	protectedFolders?: readonly string[];
	isPro?: boolean;
	includeHunks?: boolean;
}

export const FREE_MAX_CHECKPOINTS = 5;
export const PRO_MAX_CHECKPOINTS = 100;

function utf8ByteLength(text: string): number {
	let bytes = 0;
	for (let i = 0; i < text.length; i++) {
		const code = text.charCodeAt(i);
		if (code < 0x80) bytes += 1;
		else if (code < 0x800) bytes += 2;
		else if (code >= 0xd800 && code <= 0xdbff) {
			bytes += 4;
			i++;
		} else bytes += 3;
	}
	return bytes;
}

/** Deterministic FNV-1a 64-bit hex hash (zero Node crypto dependency, works on mobile). */
export function computeContentHash(content: string): string {
	let h1 = 0x811c9dc5;
	let h2 = 0x9e3779b9;
	for (let i = 0; i < content.length; i++) {
		const c = content.charCodeAt(i);
		h1 ^= c;
		h1 = Math.imul(h1, 0x01000193) >>> 0;
		h2 ^= (c + i) & 0xffff;
		h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
	}
	return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

function normalizePathPrefix(p: string): string {
	return p.trim().replace(/^\/+|\/+$/g, '').toLowerCase();
}

/** Returns true when a file path sits inside any configured protected folder prefix. */
export function matchesFolderPattern(filePath: string, patterns: readonly string[]): boolean {
	const normPath = normalizePathPrefix(filePath);
	for (const pat of patterns) {
		const normPat = normalizePathPrefix(pat);
		if (!normPat) continue;
		if (normPath === normPat || normPath.startsWith(`${normPat}/`)) {
			return true;
		}
	}
	return false;
}

/** Creates an immutable local vault checkpoint with content hashes and byte totals. */
export function createCheckpoint(input: {
	id: string;
	label: string;
	agent: AgentSource;
	createdAt: number;
	files: readonly VaultFileInput[];
	protectedFolders?: readonly string[];
}): CheckpointRecord {
	const files: Record<string, VaultFileSnapshot> = {};
	let totalBytes = 0;
	const sorted = [...input.files].sort((a, b) => a.path.localeCompare(b.path));
	for (const f of sorted) {
		const sizeBytes = utf8ByteLength(f.content);
		totalBytes += sizeBytes;
		files[f.path] = {
			path: f.path,
			content: f.content,
			hash: computeContentHash(f.content),
			sizeBytes,
			mtime: f.mtime ?? input.createdAt,
		};
	}
	const protectedFolders = (input.protectedFolders ?? [])
		.map((s) => s.trim())
		.filter(Boolean);
	return {
		id: input.id,
		label: input.label.trim() || `Checkpoint ${input.id}`,
		agent: input.agent,
		createdAt: input.createdAt,
		files,
		totalFiles: sorted.length,
		totalBytes,
		protectedFolders,
	};
}

/** Computes a line-level diff between oldText and newText with bounded LCS fallback. */
export function computeLineDiff(
	oldText: string,
	newText: string,
	contextLines = 2,
): { hunks: DiffHunkLine[]; linesAdded: number; linesRemoved: number } {
	if (oldText === newText) {
		return { hunks: [], linesAdded: 0, linesRemoved: 0 };
	}
	const oldLines = oldText === '' ? [] : oldText.split(/\r?\n/);
	const newLines = newText === '' ? [] : newText.split(/\r?\n/);

	// Trim shared prefix and suffix for speed
	let start = 0;
	while (start < oldLines.length && start < newLines.length && oldLines[start] === newLines[start]) {
		start++;
	}
	let oldEnd = oldLines.length;
	let newEnd = newLines.length;
	while (oldEnd > start && newEnd > start && oldLines[oldEnd - 1] === newLines[newEnd - 1]) {
		oldEnd--;
		newEnd--;
	}

	const oldMid = oldLines.slice(start, oldEnd);
	const newMid = newLines.slice(start, newEnd);

	const rawOps: DiffHunkLine[] = [];

	// Context before
	const ctxStart = Math.max(0, start - contextLines);
	for (let i = ctxStart; i < start; i++) {
		rawOps.push({
			type: 'context',
			oldLine: i + 1,
			newLine: i + 1,
			text: oldLines[i] ?? '',
		});
	}

	let linesAdded = 0;
	let linesRemoved = 0;

	if (oldMid.length * newMid.length <= 250000) {
		// Exact LCS dynamic programming
		const m = oldMid.length;
		const n = newMid.length;
		const dp: Uint32Array[] = [];
		for (let i = 0; i <= m; i++) {
			dp.push(new Uint32Array(n + 1));
		}
		for (let i = m - 1; i >= 0; i--) {
			const row = dp[i]!;
			const nextRow = dp[i + 1]!;
			for (let j = n - 1; j >= 0; j--) {
				if (oldMid[i] === newMid[j]) {
					row[j] = (nextRow[j + 1] ?? 0) + 1;
				} else {
					const down = nextRow[j] ?? 0;
					const right = row[j + 1] ?? 0;
					row[j] = down >= right ? down : right;
				}
			}
		}
		let i = 0;
		let j = 0;
		while (i < m && j < n) {
			if (oldMid[i] === newMid[j]) {
				rawOps.push({
					type: 'context',
					oldLine: start + i + 1,
					newLine: start + j + 1,
					text: oldMid[i] ?? '',
				});
				i++;
				j++;
			} else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
				rawOps.push({
					type: 'remove',
					oldLine: start + i + 1,
					newLine: null,
					text: oldMid[i] ?? '',
				});
				linesRemoved++;
				i++;
			} else {
				rawOps.push({
					type: 'add',
					oldLine: null,
					newLine: start + j + 1,
					text: newMid[j] ?? '',
				});
				linesAdded++;
				j++;
			}
		}
		while (i < m) {
			rawOps.push({
				type: 'remove',
				oldLine: start + i + 1,
				newLine: null,
				text: oldMid[i] ?? '',
			});
			linesRemoved++;
			i++;
		}
		while (j < n) {
			rawOps.push({
				type: 'add',
				oldLine: null,
				newLine: start + j + 1,
				text: newMid[j] ?? '',
			});
			linesAdded++;
			j++;
		}
	} else {
		// Bounded linear fallback for very large files
		for (let i = 0; i < oldMid.length; i++) {
			rawOps.push({
				type: 'remove',
				oldLine: start + i + 1,
				newLine: null,
				text: oldMid[i] ?? '',
			});
			linesRemoved++;
		}
		for (let j = 0; j < newMid.length; j++) {
			rawOps.push({
				type: 'add',
				oldLine: null,
				newLine: start + j + 1,
				text: newMid[j] ?? '',
			});
			linesAdded++;
		}
	}

	// Context after
	const ctxAfterCount = Math.min(contextLines, oldLines.length - oldEnd);
	for (let k = 0; k < ctxAfterCount; k++) {
		rawOps.push({
			type: 'context',
			oldLine: oldEnd + k + 1,
			newLine: newEnd + k + 1,
			text: oldLines[oldEnd + k] ?? '',
		});
	}

	return { hunks: rawOps, linesAdded, linesRemoved };
}

/** Compares current vault files against a checkpoint and computes diffs, guardrails, and risk. */
export function diffVaultAgainstCheckpoint(input: DiffVaultInput): CheckpointDiffReport {
	const isProApplied = Boolean(input.isPro);
	const includeHunks = input.includeHunks !== false;
	const protectedFolders = isProApplied
		? [...(input.protectedFolders ?? input.checkpoint.protectedFolders)]
		: [];

	const currentMap = new Map<string, VaultFileInput>();
	for (const f of input.currentFiles) {
		currentMap.set(f.path, f);
	}

	const allPaths = new Set<string>([
		...Object.keys(input.checkpoint.files),
		...currentMap.keys(),
	]);
	const sortedPaths = [...allPaths].sort((a, b) => a.localeCompare(b));

	const files: FileDiffSummary[] = [];
	const protectedViolations: string[] = [];
	let addedCount = 0;
	let modifiedCount = 0;
	let deletedCount = 0;
	let unchangedCount = 0;
	let totalLinesAdded = 0;
	let totalLinesRemoved = 0;

	for (const path of sortedPaths) {
		const prev = input.checkpoint.files[path];
		const curr = currentMap.get(path);

		if (!prev && curr) {
			const diff = computeLineDiff('', curr.content);
			const violation = matchesFolderPattern(path, protectedFolders);
			if (violation) protectedViolations.push(path);
			addedCount++;
			totalLinesAdded += diff.linesAdded;
			files.push({
				path,
				status: 'added',
				linesAdded: diff.linesAdded,
				linesRemoved: 0,
				oldBytes: 0,
				newBytes: utf8ByteLength(curr.content),
				protectedViolation: violation,
				hunks: includeHunks ? diff.hunks : [],
			});
		} else if (prev && !curr) {
			const diff = computeLineDiff(prev.content, '');
			const violation = matchesFolderPattern(path, protectedFolders);
			if (violation) protectedViolations.push(path);
			deletedCount++;
			totalLinesRemoved += diff.linesRemoved;
			files.push({
				path,
				status: 'deleted',
				linesAdded: 0,
				linesRemoved: diff.linesRemoved,
				oldBytes: prev.sizeBytes,
				newBytes: 0,
				protectedViolation: violation,
				hunks: includeHunks ? diff.hunks : [],
			});
		} else if (prev && curr) {
			const currHash = computeContentHash(curr.content);
			if (currHash === prev.hash && curr.content === prev.content) {
				unchangedCount++;
				continue;
			}
			const diff = computeLineDiff(prev.content, curr.content);
			const violation = matchesFolderPattern(path, protectedFolders);
			if (violation) protectedViolations.push(path);
			modifiedCount++;
			totalLinesAdded += diff.linesAdded;
			totalLinesRemoved += diff.linesRemoved;
			files.push({
				path,
				status: 'modified',
				linesAdded: diff.linesAdded,
				linesRemoved: diff.linesRemoved,
				oldBytes: prev.sizeBytes,
				newBytes: utf8ByteLength(curr.content),
				protectedViolation: violation,
				hunks: includeHunks ? diff.hunks : [],
			});
		}
	}

	let riskLevel: RiskLevel = 'low';
	if (protectedViolations.length > 0 || deletedCount >= 3 || totalLinesRemoved > 200) {
		riskLevel = 'high';
	} else if (deletedCount >= 1 || modifiedCount >= 5) {
		riskLevel = 'medium';
	}

	return {
		checkpointId: input.checkpoint.id,
		checkpointLabel: input.checkpoint.label,
		agent: input.checkpoint.agent,
		files,
		addedCount,
		modifiedCount,
		deletedCount,
		unchangedCount,
		totalLinesAdded,
		totalLinesRemoved,
		protectedViolations,
		riskLevel,
		isProApplied,
	};
}

/** Builds an atomic full rollback plan (Free) or selective per-file rollback plan (Pro). */
export function buildRollbackPlan(
	checkpoint: CheckpointRecord,
	diff: CheckpointDiffReport,
	selectedPaths?: readonly string[],
	isPro = false,
): RollbackPlan {
	const selective = isPro && Array.isArray(selectedPaths) && selectedPaths.length > 0;
	const allowed = selective ? new Set(selectedPaths) : null;

	const restoreFiles: Array<{ path: string; content: string }> = [];
	const deleteFiles: string[] = [];
	const skippedPaths: string[] = [];

	for (const f of diff.files) {
		if (allowed && !allowed.has(f.path)) {
			skippedPaths.push(f.path);
			continue;
		}
		if (f.status === 'added') {
			deleteFiles.push(f.path);
		} else if (f.status === 'modified' || f.status === 'deleted') {
			const snap = checkpoint.files[f.path];
			if (snap) {
				restoreFiles.push({ path: f.path, content: snap.content });
			}
		}
	}

	return {
		checkpointId: checkpoint.id,
		restoreFiles,
		deleteFiles,
		skippedPaths,
		totalOperations: restoreFiles.length + deleteFiles.length,
	};
}

/** Enforces Free (5) or Pro retention limits, keeping the newest checkpoints first. */
export function applyRetentionPolicy(
	checkpoints: readonly CheckpointRecord[],
	maxCheckpoints: number,
	isPro = false,
): CheckpointRecord[] {
	const cap = isPro
		? Math.max(1, Math.min(PRO_MAX_CHECKPOINTS, Math.floor(maxCheckpoints || PRO_MAX_CHECKPOINTS)))
		: FREE_MAX_CHECKPOINTS;
	return [...checkpoints]
		.sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id))
		.slice(0, cap);
}

/** Formats a unified Markdown diff audit report for an agent run. */
export function formatUnifiedDiffReport(report: CheckpointDiffReport): string {
	const lines: string[] = [
		`# Agent Checkpoint Diff Audit`,
		``,
		`- Checkpoint: ${report.checkpointLabel} (${report.checkpointId})`,
		`- Agent: ${report.agent}`,
		`- Risk level: ${report.riskLevel}`,
		`- Summary: +${report.addedCount} added, ~${report.modifiedCount} modified, -${report.deletedCount} deleted (${report.unchangedCount} unchanged)`,
		`- Lines: +${report.totalLinesAdded} / -${report.totalLinesRemoved}`,
	];
	if (report.protectedViolations.length > 0) {
		lines.push(`- Protected violations: ${report.protectedViolations.join(', ')}`);
	}
	for (const f of report.files) {
		lines.push(``);
		lines.push(`## ${f.path} (${f.status})`);
		if (f.hunks.length > 0) {
			lines.push('```diff');
			for (const h of f.hunks) {
				const prefix = h.type === 'add' ? '+' : h.type === 'remove' ? '-' : ' ';
				lines.push(`${prefix}${h.text}`);
			}
			lines.push('```');
		}
	}
	return lines.join('\n');
}
