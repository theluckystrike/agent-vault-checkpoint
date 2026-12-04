// Pro facade through GitHub Sponsors + /pro/go attribution links.
// product.yaml holds the matching configuration values.
import type { SponsorsConfig, SponsorsManager } from './license/index';
import { proValueCardUrl, showProNoticeWithWhatPro } from './license/github-obsidian';
import type { Notice } from 'obsidian';

export const PLUGIN_ID = 'agent-vault-checkpoint';
export const PRO_LABEL = 'Pro';
export const UPGRADE_COMMAND_ID = 'upgrade-to-pro';
export const UPGRADE_COMMAND_NAME = `Upgrade to ${PRO_LABEL}`;

export const SPONSORS: SponsorsConfig = {
	clientId: 'Ov23lic5UPGPZqhBlBGg',
	sponsorLogin: 'theluckystrike',
	minMonthlyUsd: 9,
	oneTimeUsd: 29,
	oneTimeMonths: 0,
	scope: 'read:user',
};

export const PRO_UI = {
	proSummary:
		'Pro adds selective per-file rollback, protected-folder guardrails for locked notes, unlimited checkpoint retention beyond 5 snapshots, and full unified Markdown diff audit report exports.',
	priceText: 'Sponsor $9 a month, or $29 once ($29 locks lifetime access before Dec 31, then $29).',
};

export const SELECTIVE_ROLLBACK_PRO_LEAD = `Selective per-file rollback requires ${PRO_LABEL}.`;
export const PROTECTED_GUARD_PRO_LEAD = `Protected-folder guardrails require ${PRO_LABEL}.`;
export const RETENTION_PRO_LEAD = `Keeping more than 5 checkpoints requires ${PRO_LABEL}.`;
export const AUDIT_EXPORT_PRO_LEAD = `Exporting unified Markdown diff audit reports requires ${PRO_LABEL}.`;

type ProListener = () => void;

let manager: SponsorsManager | null = null;
let unbindManager: (() => void) | null = null;
let whatPro: (() => void) | null = null;
const listeners = new Set<ProListener>();

/** True when Pro features are active. Reads cached state and never sends a network request. */
export function isPro(): boolean {
	return manager?.isPro() ?? false;
}

/** Subscribes to Pro state changes and returns a cleanup callback. */
export function onProChange(cb: ProListener): () => void {
	listeners.add(cb);
	return () => {
		listeners.delete(cb);
	};
}

/** Connects the facade to the plugin's GitHub Sponsors manager. */
export function bindPro(pro: SponsorsManager): void {
	unbindManager?.();
	manager = pro;
	unbindManager = pro.onChange(() => {
		for (const cb of [...listeners]) cb();
	});
}

/** Connects the callback that opens the What Pro adds modal from Pro notices. */
export function bindWhatPro(open: (() => void) | null): void {
	whatPro = open;
}

/** Disconnects the manager and listeners on plugin unload. */
export function resetPro(): void {
	unbindManager?.();
	unbindManager = null;
	manager = null;
	whatPro = null;
	listeners.clear();
}

/** Shows the shared Pro notice with the Sponsor button and the What Pro adds link. */
export function proNotice(lead: string): Notice | null {
	return showProNoticeWithWhatPro(manager, lead, () => whatPro?.());
}

/** Builds a clean /pro/go?p=agent-vault-checkpoint&s=<surface> URL. */
export function proGoUrl(surface: string): string {
	return proValueCardUrl(PLUGIN_ID, surface);
}

/** Opens the attributed /pro/go upgrade page in the system browser. */
export function openUpgradePage(surface = 'command'): string {
	const url = proGoUrl(surface);
	window.open(url);
	return url;
}
