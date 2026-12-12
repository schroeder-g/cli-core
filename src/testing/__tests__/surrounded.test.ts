import { describe, expect, test } from 'bun:test';

import {
	choiceWord,
	object,
	option,
	suggestAsync,
} from '../../args/index.ts';
import type { OfferRequest } from '../../args/index.ts';
import { surrounded } from '../index.ts';

const BUDGET = 100;

/** Two options whose sources record what they were asked in. */
const twoSources = () => {
	const asked: OfferRequest[] = [];
	let places = 0;

	const place = async () => {
		places++;
		return 'placed';
	};

	const word = choiceWord(async (_, around) => {
		asked.push(around);
		return [await around.shared(place)];
	});

	const parser = object({
		a: option('--a', word),
		b: option('--b', word),
	});

	const suggestBoth = async () => {
		await suggestAsync(parser, ['--a', '']);
		await Bun.sleep(5);
		await suggestAsync(parser, ['--b', '']);
	};

	return { asked, places: () => places, suggestBoth };
};

describe('surrounded', () => {
	test('runs suggesters under the variables and directory it is given', async () => {
		const { asked, suggestBoth } = twoSources();
		await surrounded({ env: { X: '1' }, cwd: '/w' }, suggestBoth);
		expect(asked.map(({ env, cwd }) => ({ env, cwd }))).toEqual([
			{ env: { X: '1' }, cwd: '/w' },
			{ env: { X: '1' }, cwd: '/w' },
		]);
	});

	test('with a start, as one completion request: one deadline and shared work started once', async () => {
		const { asked, places, suggestBoth } = twoSources();
		const startedAt = Date.now();
		await surrounded({ budget: BUDGET, startedAt }, suggestBoth);
		expect(asked.map(({ deadline }) => deadline)).toEqual([
			startedAt + BUDGET,
			startedAt + BUDGET,
		]);
		expect(places()).toBe(1);
	});

	test('without one, as any other run: each call its own deadline from the call, and its own shared work', async () => {
		const { asked, places, suggestBoth } = twoSources();
		const called = Date.now();
		await surrounded({ budget: BUDGET }, suggestBoth);
		const [first, second] = asked.map(({ deadline }) => deadline);
		expect(first).toBeGreaterThanOrEqual(called + BUDGET);
		expect(second).toBeGreaterThan(first ?? 0);
		expect(places()).toBe(2);
		expect(asked[0]?.env).toBe(process.env);
		expect(asked[0]?.cwd).toBe(process.cwd());
	});
});
