import { PluginSettingTab, Setting, type App, type SettingDefinitionItem } from 'obsidian';
import {
	proNoticeKind,
	renderProValueCard,
	sponsorsSettingItemsWithWhatPro,
} from './license/github-obsidian';
import { helloSettingItems } from './hello/settings';
import {
	FREE_MAX_CHECKPOINTS,
	PRO_MAX_CHECKPOINTS,
	type AgentSource,
	type CheckpointRecord,
} from './engine';
import type AgentVaultCheckpointPlugin from './main';
import {
	PLUGIN_ID,
	PROTECTED_GUARD_PRO_LEAD,
	PRO_UI,
	RETENTION_PRO_LEAD,
	isPro,
	proNotice,
} from './pro';

export interface AgentCheckpointSettings {
	defaultAgent: AgentSource;
	maxCheckpoints: number;
	protectedFolders: string[];
	auditExportFolder: string;
	checkpoints: CheckpointRecord[];
}

export const DEFAULT_SETTINGS: AgentCheckpointSettings = {
	defaultAgent: 'claude-code',
	maxCheckpoints: FREE_MAX_CHECKPOINTS,
	protectedFolders: [],
	auditExportFolder: 'Agent Audits',
	checkpoints: [],
};

const VALID_AGENTS: readonly AgentSource[] = ['claude-code', 'cursor', 'codex', 'manual', 'other'];

function isAgentSource(v: unknown): v is AgentSource {
	return typeof v === 'string' && (VALID_AGENTS as readonly string[]).includes(v);
}

export function parseProtectedFolders(raw: string): string[] {
	return raw
		.split(/[,\n]/)
		.map((s) => s.trim().replace(/^\/+|\/+$/g, ''))
		.filter(Boolean);
}

export function normalizeSettings(
	raw: Partial<AgentCheckpointSettings> | null | undefined,
): AgentCheckpointSettings {
	if (!raw || typeof raw !== 'object') {
		return { ...DEFAULT_SETTINGS, protectedFolders: [], checkpoints: [] };
	}
	const defaultAgent: AgentSource = isAgentSource(raw.defaultAgent)
		? raw.defaultAgent
		: DEFAULT_SETTINGS.defaultAgent;
	const maxCheckpoints =
		typeof raw.maxCheckpoints === 'number' && Number.isFinite(raw.maxCheckpoints)
			? Math.max(1, Math.min(PRO_MAX_CHECKPOINTS, Math.floor(raw.maxCheckpoints)))
			: DEFAULT_SETTINGS.maxCheckpoints;
	const protectedFolders = Array.isArray(raw.protectedFolders)
		? raw.protectedFolders
				.filter((s): s is string => typeof s === 'string')
				.map((s) => s.trim())
				.filter(Boolean)
		: [];
	const checkpoints = Array.isArray(raw.checkpoints)
		? raw.checkpoints.filter(
				(c): c is CheckpointRecord =>
					Boolean(c) &&
					typeof c === 'object' &&
					typeof c.id === 'string' &&
					typeof c.files === 'object',
			)
		: [];
	return {
		defaultAgent,
		maxCheckpoints,
		protectedFolders,
		auditExportFolder:
			typeof raw.auditExportFolder === 'string' && raw.auditExportFolder.trim()
				? raw.auditExportFolder.trim()
				: DEFAULT_SETTINGS.auditExportFolder,
		checkpoints,
	};
}

export class AgentCheckpointSettingTab extends PluginSettingTab {
	constructor(app: App, private readonly plugin: AgentVaultCheckpointPlugin) {
		super(app, plugin);
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		return [
			...(this.plugin.hello ? helloSettingItems(this.plugin.hello) : []),
			{
				type: 'group',
				heading: 'Checkpoint and rollback defaults',
				items: [
					{
						name: 'Default AI agent tag',
						desc: 'Tag attached to new vault checkpoints when created from the ribbon or command palette.',
						control: {
							type: 'dropdown',
							key: 'defaultAgent',
							options: {
								'claude-code': 'Claude Code',
								cursor: 'Cursor',
								codex: 'Codex',
								manual: 'Manual',
								other: 'Other',
							},
						},
					},
					{
						name: 'Checkpoint retention limit',
						desc: 'Free keeps up to 5 recent checkpoints; Pro supports up to 100.',
						control: {
							type: 'text',
							key: 'maxCheckpointsText',
							placeholder: '5',
						},
					},
					{
						name: 'Protected folders (Pro)',
						desc: 'Comma-separated folders (for example Finance, Legal, Templates) flagged if an agent edits or deletes notes inside them.',
						control: {
							type: 'text',
							key: 'protectedFoldersText',
							placeholder: 'Finance, Templates',
						},
					},
					{
						name: 'Audit report export folder',
						desc: 'Vault folder where exported Markdown diff audit logs are written.',
						control: {
							type: 'text',
							key: 'auditExportFolder',
							placeholder: 'Agent Audits',
						},
					},
				],
			},
			{
				name: 'Pro catalog value',
				visible: () => !this.plugin.pro || proNoticeKind(this.plugin.pro) === 'pitch',
				render: (setting: Setting) => {
					setting.settingEl.empty();
					renderProValueCard(setting.settingEl, {
						pluginId: PLUGIN_ID,
						surface: 'settings',
						detail: PRO_UI.proSummary,
					});
				},
			},
			...(this.plugin.pro
				? sponsorsSettingItemsWithWhatPro(this.plugin.pro, PRO_UI, () => this.plugin.openWhatPro())
				: []),
		];
	}

	getControlValue(key: string): unknown {
		if (key === 'maxCheckpointsText') return String(this.plugin.settings.maxCheckpoints);
		if (key === 'protectedFoldersText') return this.plugin.settings.protectedFolders.join(', ');
		return (this.plugin.settings as unknown as Record<string, unknown>)[key];
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		if (key === 'defaultAgent' && isAgentSource(value)) {
			this.plugin.settings.defaultAgent = value;
		} else if (key === 'maxCheckpointsText' && typeof value === 'string') {
			const parsed = Math.max(
				1,
				Math.min(PRO_MAX_CHECKPOINTS, Number.parseInt(value, 10) || FREE_MAX_CHECKPOINTS),
			);
			if (parsed > FREE_MAX_CHECKPOINTS && !isPro()) { proNotice(RETENTION_PRO_LEAD); }
			this.plugin.settings.maxCheckpoints = isPro()
				? parsed
				: Math.min(parsed, FREE_MAX_CHECKPOINTS);
		} else if (key === 'protectedFoldersText' && typeof value === 'string') {
			const folders = parseProtectedFolders(value);
			if (folders.length > 0 && !isPro()) { proNotice(PROTECTED_GUARD_PRO_LEAD); }
			this.plugin.settings.protectedFolders = folders;
		} else if (key === 'auditExportFolder' && typeof value === 'string') {
			this.plugin.settings.auditExportFolder = value.trim() || 'Agent Audits';
		}
		this.plugin.settings = normalizeSettings(this.plugin.settings);
		await this.plugin.saveSettings();
	}
}
