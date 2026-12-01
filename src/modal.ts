import { App, Modal, Notice } from 'obsidian';
import {
	buildRollbackPlan,
	diffVaultAgainstCheckpoint,
	formatUnifiedDiffReport,
	type AgentSource,
	type CheckpointDiffReport,
	type VaultFileInput,
} from './engine';
import type AgentVaultCheckpointPlugin from './main';
import { SELECTIVE_ROLLBACK_PRO_LEAD, isPro, proNotice } from './pro';

export class CheckpointInspectorModal extends Modal {
	private plugin: AgentVaultCheckpointPlugin;
	private selectedCheckpointId = '';
	private selectedPaths = new Set<string>();
	private currentFiles: VaultFileInput[] = [];
	private lastReport: CheckpointDiffReport | null = null;
	private bodyEl: HTMLElement | null = null;

	constructor(app: App, plugin: AgentVaultCheckpointPlugin) {
		super(app);
		this.plugin = plugin;
		this.selectedCheckpointId = plugin.settings.checkpoints[0]?.id ?? '';
	}

	async onOpen(): Promise<void> {
		this.plugin.trackModal(this);
		const { contentEl } = this;
		contentEl.empty();
		this.modalEl.addClass('avc-modal');

		contentEl.createEl('h2', { text: 'Agent vault checkpoint and diff guard' });
		this.currentFiles = await this.plugin.snapshotCurrentVaultFiles();

		const toolbar = contentEl.createDiv({ cls: 'avc-toolbar' });

		const labelInput = toolbar.createEl('input', {
			type: 'text',
			attr: { placeholder: 'Checkpoint label (optional)' },
		});

		const agentSelect = toolbar.createEl('select');
		for (const [val, text] of [
			['claude-code', 'Claude Code'],
			['cursor', 'Cursor'],
			['codex', 'Codex'],
			['manual', 'Manual'],
		] as const) {
			const opt = agentSelect.createEl('option', { value: val, text });
			if (val === this.plugin.settings.defaultAgent) opt.selected = true;
		}

		const createBtn = toolbar.createEl('button', { text: 'Take checkpoint', cls: 'mod-cta' });
		createBtn.addEventListener('click', () => {
			void (async () => {
				const cp = await this.plugin.captureCheckpoint(
					labelInput.value.trim(),
					agentSelect.value as AgentSource,
				);
				this.selectedCheckpointId = cp.id;
				this.currentFiles = await this.plugin.snapshotCurrentVaultFiles();
				this.selectedPaths.clear();
				this.renderDiff();
			})();
		});

		if (this.plugin.settings.checkpoints.length > 0) {
			const cpSelect = toolbar.createEl('select');
			for (const cp of this.plugin.settings.checkpoints) {
				const opt = cpSelect.createEl('option', {
					value: cp.id,
					text: `${cp.label} (${cp.agent}, ${cp.totalFiles} notes)`,
				});
				if (cp.id === this.selectedCheckpointId) opt.selected = true;
			}
			cpSelect.addEventListener('change', () => {
				this.selectedCheckpointId = cpSelect.value;
				this.selectedPaths.clear();
				this.renderDiff();
			});
		}

		this.bodyEl = contentEl.createDiv();
		this.renderDiff();
	}

	private renderDiff(): void {
		if (!this.bodyEl) return;
		this.bodyEl.empty();

		const cp = this.plugin.settings.checkpoints.find((c) => c.id === this.selectedCheckpointId);
		if (!cp) {
			this.bodyEl.createDiv({
				cls: 'avc-empty',
				text: 'No checkpoints saved yet. Take a checkpoint before running Claude Code, Cursor, or Codex.',
			});
			return;
		}

		const report = diffVaultAgainstCheckpoint({
			checkpoint: cp,
			currentFiles: this.currentFiles,
			protectedFolders: this.plugin.settings.protectedFolders,
			isPro: isPro(),
		});
		this.lastReport = report;

		const summary = this.bodyEl.createDiv({ cls: 'avc-summary' });
		summary.createSpan({
			cls: `avc-risk-${report.riskLevel}`,
			text: `Risk: ${report.riskLevel.toUpperCase()}`,
		});
		summary.createSpan({ text: `+${report.addedCount} added` });
		summary.createSpan({ text: `~${report.modifiedCount} modified` });
		summary.createSpan({ text: `-${report.deletedCount} deleted` });
		summary.createSpan({ text: `Lines +${report.totalLinesAdded} / -${report.totalLinesRemoved}` });
		if (report.protectedViolations.length > 0) {
			summary.createSpan({
				cls: 'avc-badge-guard',
				text: `Protected violations: ${report.protectedViolations.length}`,
			});
		}

		const actions = this.bodyEl.createDiv({ cls: 'avc-toolbar' });

		const rollbackAllBtn = actions.createEl('button', { text: 'Rollback entire vault' });
		rollbackAllBtn.addEventListener('click', () => {
			if (!this.lastReport) return;
			const plan = buildRollbackPlan(cp, this.lastReport, undefined, false);
			void (async () => {
				await this.plugin.executeRollbackPlan(plan);
				this.currentFiles = await this.plugin.snapshotCurrentVaultFiles();
				this.renderDiff();
			})();
		});

		const selectiveBtn = actions.createEl('button', { text: 'Rollback selected files (Pro)' });
		selectiveBtn.addEventListener('click', () => {
			if (!isPro()) { proNotice(SELECTIVE_ROLLBACK_PRO_LEAD); return; }
			if (!this.lastReport || this.selectedPaths.size === 0) {
				new Notice('Select one or more changed files first.');
				return;
			}
			const plan = buildRollbackPlan(cp, this.lastReport, [...this.selectedPaths], true);
			void (async () => {
				await this.plugin.executeRollbackPlan(plan);
				this.currentFiles = await this.plugin.snapshotCurrentVaultFiles();
				this.selectedPaths.clear();
				this.renderDiff();
			})();
		});

		const exportBtn = actions.createEl('button', { text: 'Export diff audit report (Pro)' });
		exportBtn.addEventListener('click', () => {
			if (!this.lastReport) return;
			void this.plugin.exportDiffAuditReport(this.lastReport);
		});

		const listEl = this.bodyEl.createDiv({ cls: 'avc-file-list' });
		if (report.files.length === 0) {
			listEl.createDiv({ cls: 'avc-empty', text: 'Vault matches this checkpoint with zero differences.' });
		} else {
			for (const f of report.files) {
				const row = listEl.createDiv({ cls: 'avc-file-row' });
				const cb = row.createEl('input', { type: 'checkbox' });
				cb.checked = this.selectedPaths.has(f.path);
				cb.addEventListener('change', () => {
					if (cb.checked) this.selectedPaths.add(f.path);
					else this.selectedPaths.delete(f.path);
				});
				row.createSpan({ cls: `avc-badge-${f.status}`, text: f.status.toUpperCase() });
				row.createSpan({ cls: 'avc-file-path', text: f.path });
				row.createSpan({ text: `+${f.linesAdded} / -${f.linesRemoved}` });
				if (f.protectedViolation) {
					row.createSpan({ cls: 'avc-badge-guard', text: 'PROTECTED' });
				}
			}
		}

		const diffBox = this.bodyEl.createEl('pre', { cls: 'avc-diff-box' });
		diffBox.setText(formatUnifiedDiffReport(report));
	}

	onClose(): void {
		this.plugin.untrackModal(this);
		this.contentEl.empty();
	}
}
