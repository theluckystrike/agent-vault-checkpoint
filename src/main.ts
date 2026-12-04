import { Modal, Notice, Plugin, TFile, normalizePath } from 'obsidian';
import type { SponsorsManager } from './license/index';
import { WHAT_PRO_TITLE, createGitHubSponsors } from './license/github-obsidian';
import { setupHello, type HelloController } from './hello/index';
import {
	applyRetentionPolicy,
	buildRollbackPlan,
	createCheckpoint,
	diffVaultAgainstCheckpoint,
	formatUnifiedDiffReport,
	type AgentSource,
	type CheckpointDiffReport,
	type CheckpointRecord,
	type RollbackPlan,
	type VaultFileInput,
} from './engine';
import { CheckpointInspectorModal } from './modal';
import {
	AUDIT_EXPORT_PRO_LEAD,
	SPONSORS,
	UPGRADE_COMMAND_ID,
	UPGRADE_COMMAND_NAME,
	bindPro,
	bindWhatPro,
	isPro,
	openUpgradePage,
	proNotice,
	resetPro,
} from './pro';
import {
	AgentCheckpointSettingTab,
	DEFAULT_SETTINGS,
	normalizeSettings,
	type AgentCheckpointSettings,
} from './settings';
import { openWhatPro } from './what-pro';
import WHATS_NEW from './whats-new.json';

const PRO_TICK_MS = 6 * 60 * 60 * 1000;

export default class AgentVaultCheckpointPlugin extends Plugin {
	settings: AgentCheckpointSettings = { ...DEFAULT_SETTINGS };
	pro: SponsorsManager | null = null;
	hello: HelloController | null = null;
	private settingTab: AgentCheckpointSettingTab | null = null;
	readonly openModals = new Set<Modal>();

	trackModal(modal: Modal): void {
		this.openModals.add(modal);
	}

	untrackModal(modal: Modal): void {
		this.openModals.delete(modal);
	}

	async onload(): Promise<void> {
		this.hello = setupHello(this, WHATS_NEW);
		await this.loadSettings();

		const pro = createGitHubSponsors(this.app, this.manifest.id, SPONSORS, this);
		pro.init();
		this.pro = pro;
		bindPro(pro);
		bindWhatPro(() => this.openWhatPro());
		this.register(
			pro.onChange(() => {
				this.settingTab?.update();
			}),
		);

		this.settingTab = new AgentCheckpointSettingTab(this.app, this);
		this.addSettingTab(this.settingTab);

		this.addRibbonIcon('shield-check', 'Open agent vault checkpoint and diff guard', () => {
			this.openInspector();
		});

		this.addCommand({
			id: 'create-agent-vault-checkpoint',
			name: 'Create vault checkpoint',
			callback: () => {
				void this.captureCheckpoint('', this.settings.defaultAgent);
			},
		});

		this.addCommand({
			id: 'open-checkpoint-diff-inspector',
			name: 'Open checkpoint diff inspector and rollback guard',
			callback: () => this.openInspector(),
		});

		this.addCommand({
			id: 'rollback-latest-checkpoint',
			name: 'Rollback vault to latest checkpoint',
			callback: () => {
				void this.rollbackLatestCheckpoint();
			},
		});

		this.addCommand({
			id: 'export-agent-diff-audit-report',
			name: 'Export agent diff audit report',
			callback: () => {
				void this.exportLatestDiffAudit();
			},
		});

		this.addCommand({
			id: 'what-pro-adds',
			name: WHAT_PRO_TITLE,
			callback: () => this.openWhatPro(),
		});

		this.addCommand({
			id: UPGRADE_COMMAND_ID,
			name: UPGRADE_COMMAND_NAME,
			callback: () => {
				openUpgradePage('command');
			},
		});

		this.registerInterval(
			window.setInterval(() => {
				void pro.refresh();
			}, PRO_TICK_MS),
		);
	}

	onunload(): void {
		for (const modal of [...this.openModals]) {
			modal.close();
		}
		this.openModals.clear();
		resetPro();
		this.pro = null;
		this.hello = null;
	}

	openInspector(): void {
		new CheckpointInspectorModal(this.app, this).open();
	}

	openWhatPro(): void {
		openWhatPro(this.app, this.pro, this.manifest.id, this.manifest.name);
	}

	async loadSettings(): Promise<void> {
		const raw = (await this.loadData()) as Partial<AgentCheckpointSettings> | null;
		this.settings = normalizeSettings(raw);
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	async snapshotCurrentVaultFiles(): Promise<VaultFileInput[]> {
		const files = this.app.vault.getMarkdownFiles();
		const out: VaultFileInput[] = [];
		for (const file of files) {
			const content = await this.app.vault.cachedRead(file);
			out.push({ path: file.path, content, mtime: file.stat.mtime });
		}
		return out;
	}

	async captureCheckpoint(label: string, agent: AgentSource): Promise<CheckpointRecord> {
		const files = await this.snapshotCurrentVaultFiles();
		const now = Date.now();
		const cp = createCheckpoint({
			id: `cp-${now}`,
			label: label || `Pre-${agent} snapshot`,
			agent,
			createdAt: now,
			files,
			protectedFolders: this.settings.protectedFolders,
		});
		this.settings.checkpoints = applyRetentionPolicy(
			[cp, ...this.settings.checkpoints],
			this.settings.maxCheckpoints,
			isPro(),
		);
		await this.saveSettings();
		new Notice(`Saved checkpoint "${cp.label}" (${cp.totalFiles} notes).`);
		return cp;
	}

	async executeRollbackPlan(plan: RollbackPlan): Promise<void> {
		for (const item of plan.restoreFiles) {
			const path = normalizePath(item.path);
			const existing = this.app.vault.getAbstractFileByPath(path);
			if (existing instanceof TFile) {
				await this.app.vault.modify(existing, item.content);
			} else {
				const slash = path.lastIndexOf('/');
				if (slash > 0) {
					const parent = path.slice(0, slash);
					if (!(await this.app.vault.adapter.exists(parent))) {
						await this.app.vault.createFolder(parent);
					}
				}
				await this.app.vault.create(path, item.content);
			}
		}
		for (const delPath of plan.deleteFiles) {
			const existing = this.app.vault.getAbstractFileByPath(normalizePath(delPath));
			if (existing instanceof TFile) {
				await this.app.fileManager.trashFile(existing);
			}
		}
		new Notice(
			`Rolled back ${plan.restoreFiles.length} restored and ${plan.deleteFiles.length} removed notes.`,
		);
	}

	async rollbackLatestCheckpoint(): Promise<void> {
		const latest = this.settings.checkpoints[0];
		if (!latest) {
			new Notice('No saved checkpoints found.');
			return;
		}
		const currentFiles = await this.snapshotCurrentVaultFiles();
		const diff = diffVaultAgainstCheckpoint({
			checkpoint: latest,
			currentFiles,
			protectedFolders: this.settings.protectedFolders,
			isPro: isPro(),
		});
		if (diff.files.length === 0) {
			new Notice('Vault already matches the latest checkpoint.');
			return;
		}
		const plan = buildRollbackPlan(latest, diff, undefined, false);
		await this.executeRollbackPlan(plan);
	}

	async exportLatestDiffAudit(): Promise<void> {
		const latest = this.settings.checkpoints[0];
		if (!latest) {
			new Notice('No saved checkpoints found.');
			return;
		}
		const currentFiles = await this.snapshotCurrentVaultFiles();
		const diff = diffVaultAgainstCheckpoint({
			checkpoint: latest,
			currentFiles,
			protectedFolders: this.settings.protectedFolders,
			isPro: isPro(),
		});
		await this.exportDiffAuditReport(diff);
	}

	async exportDiffAuditReport(report: CheckpointDiffReport): Promise<void> {
		if (!isPro()) { proNotice(AUDIT_EXPORT_PRO_LEAD); return; }
		const folder = normalizePath(this.settings.auditExportFolder || 'Agent Audits');
		if (!(await this.app.vault.adapter.exists(folder))) {
			await this.app.vault.createFolder(folder);
		}
		const outPath = normalizePath(`${folder}/${report.checkpointId}-audit.md`);
		const md = formatUnifiedDiffReport(report);
		const existing = this.app.vault.getAbstractFileByPath(outPath);
		if (existing instanceof TFile) {
			await this.app.vault.modify(existing, md);
		} else {
			await this.app.vault.create(outPath, md);
		}
		new Notice(`Exported diff audit report to ${outPath}.`);
	}
}

export const NOTEMODS_TIER2_META = { cutoff: '2026-12-04T00:00:00Z', oneTimeTier: 690565, monthlyTier: 690564, oneTimeUsd: 29, monthlyUsd: 9 };
