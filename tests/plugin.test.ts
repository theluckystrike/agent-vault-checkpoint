import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PLUGIN_ID, PRO_UI, SPONSORS, isPro, proGoUrl, resetPro } from '../src/pro';
import { PRO_FEATURES } from '../src/pro-features';
import { DEFAULT_SETTINGS, normalizeSettings, parseProtectedFolders } from '../src/settings';

describe('Settings normalization and folder parsing', () => {
	it('returns defaults for null or undefined saved data', () => {
		expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
		expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
	});

	it('clamps invalid retention counts and falls back unknown agent tags', () => {
		const res = normalizeSettings({
			defaultAgent: 'unknown' as never,
			maxCheckpoints: 9999,
		});
		expect(res.defaultAgent).toBe('claude-code');
		expect(res.maxCheckpoints).toBe(100);
	});

	it('parses comma-separated and newline-separated protected folders cleanly', () => {
		expect(parseProtectedFolders('Finance/, /Templates/\nLegal')).toEqual([
			'Finance',
			'Templates',
			'Legal',
		]);
	});
});

describe('Pro facade and /pro/go attribution', () => {
	it('defaults to Free when unbound', () => {
		resetPro();
		expect(isPro()).toBe(false);
	});

	it('builds clean /pro/go attribution URLs', () => {
		expect(proGoUrl('settings')).toBe(`https://notemods.com/pro/go?p=${PLUGIN_ID}&s=settings`);
		expect(proGoUrl('command')).toBe(`https://notemods.com/pro/go?p=${PLUGIN_ID}&s=command`);
	});

	it('declares 4 Pro features matching product.yaml', () => {
		expect(PRO_FEATURES.length).toBe(4);
		expect(SPONSORS.oneTimeUsd).toBe(15);
		expect(PRO_UI.proSummary).toContain('selective per-file rollback');
	});

	it('contains zero hardcoded github.com/sponsors URLs in src/', () => {
		for (const file of ['pro.ts', 'settings.ts', 'modal.ts', 'main.ts', 'what-pro.ts']) {
			const content = readFileSync(join(process.cwd(), 'src', file), 'utf8');
			expect(content).not.toContain('github.com/sponsors');
		}
	});
});
