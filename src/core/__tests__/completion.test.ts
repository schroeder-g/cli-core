import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { object, or } from '@optique/core/constructs';
import { fluent } from '@optique/core/modifiers';
import type { Parser, ParserContext } from '@optique/core/parser';
import { argument } from '@optique/core/primitives';

import { copyOf } from '../../args/copy.ts';
import { choiceWord } from '../../args/offers.ts';
import type { OfferRequest, OfferSource } from '../../args/offers.ts';
import { COMPLETION_BUDGET } from '../../index.ts';
import { candidates } from '../../testing/index.ts';
import { builders } from '../tree/builders.ts';
import type { Context } from '../command.ts';
import { offeringFlags } from '../tree/completion.ts';
import { withGlobals } from '../tree/globals.ts';
import { programs } from './programs.ts';
import { surroundedBy } from '../surroundings.ts';
import type { Surroundings } from '../surroundings.ts';
import { completing, config, pickLeaf, picking } from './picking.ts';

const BUDGET = 100;

/** What a timer firing late on a loaded machine may add to a deadline. */
const LATE_MS = 60;

const SRC = join(import.meta.dir, '..', '..');

const { leaf } = builders<Context>();

const nothing = () => ({ steps: [] });

const never = () => new Promise<never>(() => {});

const dir = mkdtempSync(join(tmpdir(), 'cli-completion-'));

afterAll(() => {
	rmSync(dir, { recursive: true, force: true });
});

const symbolsOf = (value: object): (string | undefined)[] =>
	Object.getOwnPropertySymbols(value).map(symbol => symbol.description);

const names = (stdout: string): string[] =>
	candidates(stdout).map(({ name }) => name);

/** A source that records what it was asked in, then answers `words`. */
const recording = (words: readonly string[] = []) => {
	const asked: OfferRequest[] = [];

	const source: OfferSource = (_, around) => {
		asked.push(around);
		return words;
	};

	return { asked, source };
};

describe('the root completion wraps', () => {
	test("keeps Optique's lanes and dependency metadata, as copyOf keeps them", () => {
		const tree = or(
			leaf({ name: 'one', description: 'One.', plan: nothing }),
			leaf({ name: 'two', description: 'Two.', plan: nothing }),
		);
		const root = withGlobals<Context>(tree);
		expect(symbolsOf(root)).toContain('parseLanes');
		expect(symbolsOf(copyOf(root))).toContain('parseLanes');
		expect(Reflect.ownKeys(copyOf(root))).toEqual(
			Reflect.ownKeys(root),
		);
	});
});

describe('a completion request', () => {
	test('answers by its budget: a source still pending offers nothing, the flags offered as on an empty slot', async () => {
		const spec = { completion: { budget: BUDGET } };
		const empty = await completing(picking(() => [], spec));
		const started = Date.now();
		const late = await completing(picking(never, spec));
		expect(Date.now() - started).toBeLessThan(BUDGET + LATE_MS);
		expect(late).toEqual(empty);
		expect(names(late.stdout)).toContain('--help');
	});

	test('gives every suggester one deadline, its start plus the budget', async () => {
		const { asked, source } = recording();
		const startedAt = Date.now() - 20;
		const { program } = programs(config).over();
		const pair = program({
			name: 'nt',
			completion: { budget: BUDGET },
			commands: [
				leaf({
					name: 'pair',
					description: 'Pair two.',
					args: object({
						first: argument(choiceWord(source)),
						second: argument(choiceWord(source)),
					}),
					plan: nothing,
				}),
				leaf({ name: 'other', description: 'Other.', plan: nothing }),
			],
			session: () => ({ context: base => base }),
		});
		await completing(pair, ['pair', ''], { startedAt });
		expect(asked.length).toBe(2);
		for (const around of asked)
			expect(around.deadline).toBe(startedAt + BUDGET);
		expect(asked[0]?.signal).toBe(asked[1]?.signal);
	});

	test('asks a source once, though its empty slot is then completed with the flags', async () => {
		for (const word of ['', '-']) {
			const { asked, source } = recording();
			const { stdout } = await completing(picking(source), [
				'pick',
				word,
			]);
			expect(asked.map(({ prefix }) => prefix)).toEqual([word]);
			expect(names(stdout)).toContain('--dry-run');
		}
	});

	test('counts its budget from the start it is given, 130 ms by default', async () => {
		const slow = picking(async () => {
			await Bun.sleep(40);
			return ['T05'];
		});
		expect(names((await completing(slow)).stdout)).toContain('T05');
		const late = await completing(slow, ['pick', ''], {
			startedAt: Date.now() - 110,
		});
		expect(names(late.stdout)).not.toContain('T05');
	});

	test('gives a suggester COMPLETION_BUDGET past the start where the program names no budget', async () => {
		const { asked, source } = recording();
		const startedAt = Date.now() - 20;
		await completing(picking(source), ['pick', ''], { startedAt });
		expect(asked.map(({ deadline }) => deadline)).toEqual([
			startedAt + COMPLETION_BUDGET,
		]);
	});

	test('asks nothing once its deadline has passed', async () => {
		const { asked, source } = recording(['T05']);
		const { code, stdout } = await completing(
			picking(source),
			['pick', ''],
			{ startedAt: Date.now() - 1000 },
		);
		expect(code).toBe(0);
		expect(asked).toEqual([]);
		expect(names(stdout)).not.toContain('T05');
	});

	test('starts shared work once however many suggesters ask, its warm work before any lazy group loads', async () => {
		const happened: string[] = [];

		const place = async (around: Surroundings) => {
			happened.push(`place ${around.cwd}`);
			return 'placed';
		};

		const { group, program } = programs(config).over();

		const placing: OfferSource = async (_, around) => [
			await around.shared(place),
		];

		const nt = program({
			name: 'nt',
			completion: { warm: [place] },
			commands: [
				{
					name: 'lazy',
					description: 'Loaded on demand.',
					group: {
						whole: () => {
							happened.push('load');
							return group({
								name: 'lazy',
								description: 'Loaded on demand.',
								commands: [
									pickLeaf(placing),
									leaf({
										name: 'other',
										description: 'Other.',
										plan: nothing,
									}),
								],
							});
						},
						members: [
							{ name: 'pick', description: 'Pick one.' },
							{ name: 'other', description: 'Other.' },
						],
					},
				},
				leaf({ name: 'other', description: 'Other.', plan: nothing }),
			],
			session: () => ({ context: base => base }),
		});
		const { stdout } = await completing(nt, ['lazy', 'pick', ''], {
			cwd: '/w',
		});
		expect(names(stdout)).toContain('placed');
		expect(happened).toEqual(['place /w', 'load']);
	});

	test('keeps what the root offered by its deadline, however long it then hangs', async () => {
		// Optique's constructs gather a subtree's offers before yielding
		// any, so only the root's own come one by one.
		const hanging = {
			mode: 'async',
			async *suggest() {
				yield { kind: 'literal', text: 'early' };
				await never();
			},
		} as unknown as Parser<'async', unknown, unknown>;
		const root = offeringFlags(fluent(hanging));
		const context = {
			buffer: ['pick'],
		} as unknown as ParserContext<unknown>;
		const started = Date.now();
		const offered = await surroundedBy(
			{
				env: {},
				cwd: '/',
				budget: BUDGET,
				request: { startedAt: started },
			},
			() => Array.fromAsync(root.suggest(context, '')),
		);
		expect(Date.now() - started).toBeLessThan(BUDGET + LATE_MS);
		expect(offered).toEqual([{ kind: 'literal', text: 'early' }]);
	});

	test('leaves no timer behind: a quick answer ends its process long before the budget', async () => {
		const script = join(dir, 'quick.ts');
		writeFileSync(
			script,
			`import { cli } from ${JSON.stringify(join(SRC, 'index.ts'))};
import { argument, choiceWord, object } from ${JSON.stringify(join(SRC, 'args', 'index.ts'))};
import { defineConfig, z } from ${JSON.stringify(join(SRC, 'core', 'config.ts'))};
const config = defineConfig({ name: 'nt', envPrefix: 'NT_', schema: z.strictObject({}).prefault({}), variables: {} });
const { leaf, program } = cli({ config, session: () => ({ context: base => base }) });
const nothing = () => ({ steps: [] });
const nt = program({
	name: 'nt',
	completion: { budget: 5000 },
	commands: [
		leaf({ name: 'pick', description: 'Pick one.', args: object({ id: argument(choiceWord(() => ['T05'])) }), plan: nothing }),
		leaf({ name: 'other', description: 'Other.', plan: nothing }),
	],
});
process.exitCode = await nt.run(process.argv.slice(2));
`,
		);
		const started = Date.now();
		const proc = Bun.spawn(
			['bun', script, 'completion', 'zsh', 'pick', ''],
			{
				stdout: 'pipe',
				stderr: 'pipe',
				env: { ...process.env, HOME: dir },
			},
		);
		const [code, stdout] = await Promise.all([
			proc.exited,
			new Response(proc.stdout).text(),
		]);
		expect(code).toBe(0);
		expect(names(stdout)).toContain('T05');
		expect(Date.now() - started).toBeLessThan(2500);
	});
});
