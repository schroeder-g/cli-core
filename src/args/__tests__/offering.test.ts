import { describe, expect, test } from 'bun:test';

import { completing, picking } from '../../core/__tests__/picking.ts';
import { candidates } from '../../testing/index.ts';
import {
	choiceWord,
	object,
	offering,
	option,
	parse,
	suggestAsync,
} from '../index.ts';
import type { OfferRequest, Suggestion } from '../index.ts';

const texts = (suggestions: readonly Suggestion[]): string[] =>
	suggestions.map(suggestion =>
		suggestion.kind === 'literal' ? suggestion.text : '',
	);

// The help flags Optique offers on an empty word are left out.
const offered = async (source: Parameters<typeof offering>[0]) =>
	candidates((await completing(picking(source))).stdout).filter(
		({ name }) => !name.startsWith('-'),
	);

describe('offering', () => {
	test('offers each word with its description, as zsh reads them', async () => {
		const { code, stdout, stderr } = await completing(
			picking(async () => {
				await Bun.sleep(10);
				return [
					{ word: 'T05', description: 'in progress · impl' },
					'T06',
				];
			}),
		);
		expect(code).toBe(0);
		expect(stderr).toBe('');
		expect(stdout).toStartWith('T05\0in progress · impl\0\nT06\0\0\n');
	});

	test('asks the source with the word typed so far', async () => {
		const asked: string[] = [];
		await completing(
			picking((_, { prefix }) => {
				asked.push(prefix);
				return [];
			}),
			['pick', 'T0'],
		);
		expect(asked).toEqual(['T0']);
	});

	test('offers the first 200 of more', async () => {
		const many = Array.from({ length: 300 }, (_, at) => `n${at}`);
		expect((await offered(() => many)).map(({ name }) => name)).toEqual(
			many.slice(0, 200),
		);
	});

	test('drops a word that is not one printable word of at most 200 code points', async () => {
		const wide = '\u{1F600}'.repeat(200);
		expect(
			(
				await offered(() => [
					'a b',
					'tab\there',
					'\u001b[31mred',
					'zero​width',
					'a'.repeat(201),
					wide,
					'café',
				])
			).map(({ name }) => name),
		).toEqual([wide, 'café']);
	});

	test('writes a description on one line, a control character as its escape, cut at 200 code points', async () => {
		const [escaped, long, emoji] = await offered(() => [
			{
				word: 'a',
				description: 'one\ntwo\tthree \u001b]0;title\u0007',
			},
			{ word: 'b', description: 'x'.repeat(250) },
			{
				word: 'c',
				description: `${'x'.repeat(199)}\u{1F468}‍\u{1F469}`,
			},
		]);
		expect(escaped?.description).toBe(
			'one\\x0atwo\\x09three \\x1b]0;title\\x07',
		);
		expect(long?.description).toBe('x'.repeat(200));
		expect(emoji?.description).toBe('x'.repeat(199));
	});

	test('a source that throws offers nothing, and says why at debug', async () => {
		const failing = picking(() => {
			throw new Error('offline');
		});
		const quiet = await completing(failing);
		expect(quiet.code).toBe(0);
		expect(quiet.stderr).toBe('');
		expect(quiet.stdout).not.toContain('offline');
		const verbose = await completing(failing, ['-vv', 'pick', '']);
		expect(verbose.stderr).toContain('suggester failed: offline');
	});

	test('a source in a run sees the run’s variables and directory, never the process’s', async () => {
		const seen: Pick<OfferRequest, 'cwd' | 'env'>[] = [];
		const before = { ...process.env };
		await completing(
			picking((_, { env, cwd }) => {
				seen.push({ env, cwd });
				return [];
			}),
			['pick', ''],
			{ env: { X: '1' }, cwd: '/w' },
		);
		expect(seen.length).toBeGreaterThan(0);
		for (const around of seen)
			expect(around).toEqual({ env: { X: '1' }, cwd: '/w' });
		expect(process.env).toEqual(before);
	});

	test('outside a run, a source sees the process’s, and its deadline counts from its call', async () => {
		let around: OfferRequest | undefined;
		const parser = object({
			id: option(
				'--id',
				choiceWord((_, given) => {
					around = given;
					return ['a'];
				}),
			),
		});
		const called = Date.now();
		expect(texts(await suggestAsync(parser, ['--id', '']))).toEqual([
			'a',
		]);
		expect(around?.cwd).toBe(process.cwd());
		expect(around?.env).toBe(process.env);
		expect(around?.deadline).toBeGreaterThanOrEqual(called + 130);
		expect(around?.deadline).toBeLessThan(called + 230);
		expect(around?.signal.aborted).toBe(true);
	});

	test('outside a completion request, each call shares its own work once, and a late source offers nothing by its deadline', async () => {
		let places = 0;

		const place = async () => {
			places++;
			return 'placed';
		};

		const parser = object({
			a: option(
				'--a',
				choiceWord(async (_, around) => [await around.shared(place)]),
			),
			b: option(
				'--b',
				choiceWord(async (_, around) => [
					`${await around.shared(place)}-b`,
				]),
			),
		});
		expect(texts(await suggestAsync(parser, ['--a', '']))).toEqual([
			'placed',
		]);
		expect(texts(await suggestAsync(parser, ['--b', '']))).toEqual([
			'placed-b',
		]);
		expect(places).toBe(2);
		const late = object({
			a: option(
				'--a',
				choiceWord(() => new Promise<string[]>(() => {})),
			),
		});
		const started = Date.now();
		expect(await suggestAsync(late, ['--a', ''])).toEqual([]);
		expect(Date.now() - started).toBeLessThan(500);
	});
});

describe('choiceWord', () => {
	test('parses any word, and completes what its source offers', async () => {
		const parser = object({
			id: option(
				'--id',
				choiceWord(() => ['one', 'two']),
			),
		});
		const parsed = await parse(parser, ['--id', 'three']);
		expect(parsed.success && parsed.value).toEqual({ id: 'three' });
		expect(texts(await suggestAsync(parser, ['--id', '']))).toEqual([
			'one',
			'two',
		]);
	});

	test('is named WORD unless given a metavar', () => {
		expect(choiceWord(() => []).metavar).toBe('WORD');
		expect(choiceWord(() => [], { metavar: 'ID' }).metavar).toBe('ID');
	});
});
