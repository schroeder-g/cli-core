import { describe, expect, test } from 'bun:test';

import {
	integer,
	object,
	option,
	optional,
	resolvedArgument,
	string,
} from '../../args/index.ts';
import {
	candidates,
	hermetic,
	runCaptured,
	usageError,
} from '../../testing/index.ts';
import type {
	Context,
	Operand,
	Resolution,
	Resolver,
} from '../command.ts';
import { programs } from './programs.ts';
import { config } from './fixture.ts';
import { operandProgram, parsed, runOf } from './operands.ts';

const MODES = ['sync', 'async'] as const;

const FLAGS =
	'[--dry-run] [--config FILE] [(-q/--quiet | [-v/--verbose...])]';

/** What the verb's run saw, as it printed it. */
const seenBy = (stdout: string): unknown => JSON.parse(stdout);

describe.each(MODES)('an operand group over a %s value', mode => {
	const run = runOf(operandProgram(mode));

	const shows = async (argv: readonly string[]) => {
		const { code, stdout, stderr } = await run(argv);
		expect({ argv, code, stderr }).toEqual({
			argv,
			code: 0,
			stderr: '',
		});
		return seenBy(stdout);
	};

	const refuses = async (argv: readonly string[], word: string) => {
		const { code, stdout, stderr } = await run(argv);
		expect({ argv, code, stdout }).toEqual({
			argv,
			code: 2,
			stdout: '',
		});
		expect(stderr).toContain(
			`Error: Unexpected option or argument: "${word}".`,
		);
		return stderr;
	};

	test('reads its operand before a verb, which plans and runs over the context its over gives', async () => {
		expect(await shows(['spec', 'alpha', 'show'])).toEqual({
			spec: { word: 'alpha', value: 'alpha' },
		});
	});

	test('leaves the operand out where a verb comes first: the verb wins over the operand', async () => {
		expect(await shows(['spec', 'show'])).toEqual({ spec: {} });
		expect(await shows(['spec', 'show', 'alpha'])).toEqual({
			spec: {},
			id: 'alpha',
		});
	});

	test('takes no word after its verb, which names the operand left out and where it goes, nor a second operand', async () => {
		const stray = await run(['spec', 'status', 'alpha']);
		expect(stray.code).toBe(2);
		expect(stray.stderr).toContain('SPEC goes before the command.');
		await refuses(['spec', 'alpha', 'beta', 'show'], 'beta');
		const nested = await run(['spec', 'alpha', 'task', 'claim', 'T02']);
		expect(nested.code).toBe(2);
		expect(nested.stderr).toContain('TASK goes before the command.');
		await refuses(
			['spec', 'alpha', 'task', 'T01', 'claim', 'T02'],
			'T02',
		);
	});

	test('quotes the one word after a --, the options after it read as options', async () => {
		expect(await shows(['spec', '--', 'show', 'show'])).toEqual({
			spec: { word: 'show', value: 'show' },
		});
		expect(
			await shows([
				'spec',
				'--',
				'--weird',
				'task',
				'T02',
				'claim',
				'--owner',
				'al',
			]),
		).toEqual({
			spec: { word: '--weird', value: '--weird' },
			task: { word: 'T02', value: '--weird:T02' },
			owner: 'al',
		});
		expect(await shows(['spec', 'alpha', 'show', '--', '--x'])).toEqual(
			{
				spec: { word: 'alpha', value: 'alpha' },
				id: '--x',
			},
		);
	});

	test('takes the globals between its operand and its verb', async () => {
		for (const argv of [
			['spec', '--dry-run', 'alpha', 'show'],
			['spec', 'alpha', '--dry-run', 'show'],
		])
			expect(await shows(argv)).toEqual({
				spec: { word: 'alpha', value: 'alpha' },
			});
	});

	test('nests, the inner operand derived from the outer one, or from its default where none is typed', async () => {
		expect(
			await shows([
				'spec',
				'beta',
				'task',
				'T02',
				'claim',
				'--owner',
				'al',
			]),
		).toEqual({
			spec: { word: 'beta', value: 'beta' },
			task: { word: 'T02', value: 'beta:T02' },
			owner: 'al',
		});
		expect(await shows(['spec', 'task', '2', 'log'])).toEqual({
			spec: {},
			task: { word: '2', value: 'default:2' },
		});
		expect(
			await shows(['spec', 'alpha', 'task', '--', 'claim', 'log']),
		).toEqual({
			spec: { word: 'alpha', value: 'alpha' },
			task: { word: 'claim', value: 'alpha:claim' },
		});
	});

	test('opens its own screen, and that of a group past it, over the context its over gives, the operand typed parsed as a run parses it', async () => {
		const spec = { word: 'beta', value: 'beta' };
		for (const [argv, seen] of [
			[['spec'], { screen: 'spec', spec: {}, at: ['spec'] }],
			[
				['spec', 'beta'],
				{ screen: 'spec', spec, at: ['spec', 'beta'] },
			],
			[
				['spec', 'notes'],
				{ screen: 'notes', spec: {}, at: ['spec', 'notes'] },
			],
			[
				['spec', 'beta', 'notes'],
				{ screen: 'notes', spec, at: ['spec', 'beta', 'notes'] },
			],
			[
				['spec', '--', 'show', 'notes'],
				{
					screen: 'notes',
					spec: { word: 'show', value: 'show' },
					at: ['spec', '--', 'show', 'notes'],
				},
			],
			[
				['spec', 'beta', 'task', 'T02'],
				{
					screen: 'task',
					spec,
					task: { word: 'T02', value: 'beta:T02' },
					at: ['spec', 'beta', 'task', 'T02'],
				},
			],
			[
				['spec', 'task'],
				{ screen: 'task', spec: {}, task: {}, at: ['spec', 'task'] },
			],
		] as const) {
			const { code, stdout, stderr } = await run(
				argv,
				{},
				{ tty: true },
			);
			expect({ argv, code, stderr }).toEqual({
				argv,
				code: 0,
				stderr: '',
			});
			expect(seenBy(stdout)).toEqual({ ...seen, argv: ['x'] });
		}
	});

	test('opens no screen past it under a dry run or off a terminal, which list the group', async () => {
		for (const [argv, tty] of [
			[['--dry-run', 'spec', 'alpha', 'notes'], true],
			[['spec', 'alpha', 'notes'], false],
		] as const) {
			const { code, stdout, stderr } = await run(
				argv,
				{ env: { NO_COLOR: '1' } },
				{ tty },
			);
			expect({ argv, code, stdout }).toEqual({
				argv,
				code: 2,
				stdout: '',
			});
			expect(stderr).toStartWith('Usage: fx spec [SPEC] notes ');
		}
	});

	test("hands the screen a program whose argv carries the run's globals, a quoting -- left out", async () => {
		const ran = await run(
			['-q', 'spec', '--', '-odd', 'notes'],
			{},
			{
				tty: true,
			},
		);
		expect(seenBy(ran.stdout)).toEqual({
			screen: 'notes',
			spec: { word: '-odd', value: '-odd' },
			at: ['spec', '--', '-odd', 'notes'],
			argv: ['-q', 'x'],
		});
	});

	test('runs its alone verb where its operand is all its words hold and no screen opens: off a terminal, or under a dry run', async () => {
		for (const [argv, long, tty] of [
			[['spec', 'alpha'], ['spec', 'alpha', 'show'], false],
			[
				['-q', 'spec', '--', 'show'],
				['spec', '--', 'show', 'show'],
				false,
			],
			[
				['spec', 'alpha', '--dry-run'],
				['spec', 'alpha', '--dry-run', 'show'],
				true,
			],
		] as const) {
			const ran = await run(argv, {}, { tty });
			expect({ argv, ...ran }).toEqual({ argv, ...(await run(long)) });
			expect(ran.code).toBe(0);
		}
	});

	test('lists itself, alone verb or not, where no operand follows its name, and lists a group past it', async () => {
		for (const argv of [['spec'], ['spec', 'beta', 'task', 'T02']]) {
			const { code, stdout } = await run(argv);
			expect({ argv, code, stdout }).toEqual({
				argv,
				code: 2,
				stdout: '',
			});
		}
	});

	/** The lines `page` lists under `heading`, up to the next blank line. */
	const listed = (page: string, heading: string) => {
		const lines = page.split('\n');
		const at = lines.indexOf(`${heading}:`);
		if (at === -1) return [];
		const end = lines.indexOf('', at);
		return lines
			.slice(at + 1, end === -1 ? undefined : end)
			.map(line => line.trim().split(/ {2,}/)[0]);
	};

	/** The page every argv prints, which must be one, opening on `usage`. */
	const pageOf = async (
		argvs: readonly (readonly string[])[],
		usage: string,
	) => {
		const pages = new Set<string>();
		for (const argv of argvs) {
			const { code, stdout, stderr } = await run(argv);
			expect({ argv, code, stderr }).toEqual({
				argv,
				code: 0,
				stderr: '',
			});
			pages.add(stdout);
		}
		expect(pages.size).toBe(1);
		const [page = ''] = pages;
		expect(page.split('\n')[0]).toBe(`Usage: ${usage}`);
		return page;
	};

	test('prints its operand before its verbs, after the flags', async () => {
		const page = await pageOf(
			[
				['spec', '--help'],
				['spec', '-h'],
				['help', 'spec'],
				['spec', 'alpha', '-h'],
				['help', 'spec', 'alpha'],
			],
			`fx spec ${FLAGS} [SPEC] COMMAND [ARG...]`,
		);
		expect(page).toMatch(/^Operand:\n {2}SPEC {2,}The spec\.$/m);
		expect(listed(page, 'Commands')).toEqual([
			'show',
			'status',
			'task',
			'notes',
		]);
	});

	test("keeps each operand an ancestor reads after the ancestor's name, on a help page and above a usage error, and lists it on the ancestor's page alone", async () => {
		const task = await pageOf(
			[
				['spec', 'task', '--help'],
				['spec', 'alpha', 'task', '-h'],
				['spec', '--', 'show', 'task', '-h'],
				['help', 'spec', 'alpha', 'task'],
				['help', 'spec', 'task'],
			],
			`fx spec [SPEC] task ${FLAGS} [TASK] COMMAND [ARG...]`,
		);
		expect(listed(task, 'Operand')).toEqual(['TASK']);
		expect(task).not.toMatch(/^ {2}SPEC /m);
		const claim = await pageOf(
			[
				['spec', 'alpha', 'task', 'T02', 'claim', '-h'],
				['help', 'spec', 'task', 'claim'],
			],
			`fx spec [SPEC] task [TASK] claim --owner OWNER ${FLAGS}`,
		);
		expect(claim).not.toMatch(/^ {2}(SPEC|TASK) /m);
		expect(claim).not.toContain('Operand:');
		const { code, stderr } = await run([
			'spec',
			'alpha',
			'task',
			'T02',
			'claim',
		]);
		expect({ code, stderr }).toEqual({
			code: 2,
			stderr: `Usage: fx spec [SPEC] task [TASK] claim --owner OWNER ${FLAGS}\nError: Missing option \`--owner\`.\n`,
		});
	});

	test('lists a group past it, and its usage, on stderr when named alone', async () => {
		const { code, stdout, stderr } = await run([
			'spec',
			'alpha',
			'notes',
		]);
		expect({ code, stdout }).toEqual({ code: 2, stdout: '' });
		expect(stderr.split('\n')[0]).toBe(
			`Usage: fx spec [SPEC] notes ${FLAGS} COMMAND [ARG...]`,
		);
		expect(stderr).toContain('  add ');
		expect(stderr).not.toContain('Operand:');
		expect(stderr).not.toMatch(/^ {2}SPEC /m);
	});

	test('refuses help at a word past it that names nothing, under its usage', async () => {
		for (const argv of [
			['help', 'spec', 'alpha', 'frob'],
			['spec', 'alpha', 'frob', '-h'],
		])
			expect({ argv, ...(await run(argv)) }).toEqual({
				argv,
				code: 2,
				stdout: '',
				stderr: `Usage: fx spec ${FLAGS} [SPEC] COMMAND [ARG...]\nError: Unexpected option or subcommand: \`frob\`.\n`,
			});
	});

	test('reads no operand under help', async () => {
		parsed.length = 0;
		for (const argv of [
			['spec', 'alpha', '-h'],
			['help', 'spec', 'beta', 'task', 'T02', 'claim'],
			['spec', '--', 'gamma', 'task', 'T09', '--help'],
			['help', 'spec', 'alpha', 'frob'],
		])
			await run(argv);
		expect(parsed).toEqual([]);
		await run(['spec', 'alpha', 'show']);
		expect(parsed).toContain('alpha');
	});

	/** What a TAB after `words` offers, the meta flags left out. */
	const offers = async (...words: readonly string[]) => {
		const { code, stdout } = await run(['completion', 'zsh', ...words]);
		expect(code).toBe(0);
		return candidates(stdout)
			.map(({ name }) => name)
			.filter(name => name !== '-h' && name !== '--help');
	};

	test('completes its verbs and its operands at it, its verbs past an operand, and its operands alone past a --', async () => {
		const verbs = ['show', 'status', 'task', 'notes'];
		expect(await offers('spec', '')).toEqual([
			...verbs,
			'alpha',
			'beta',
		]);
		expect(await offers('spec', '--dry-run', '')).toEqual([
			...verbs,
			'alpha',
			'beta',
		]);
		expect(await offers('spec', '--', '')).toEqual(['alpha', 'beta']);
		expect(await offers('spec', 'alpha', '')).toEqual(verbs);
		expect(await offers('spec', 'alpha', '--dry-run', '')).toEqual(
			verbs,
		);
		expect(await offers('spec', 'status', '')).toEqual([
			'--dry-run',
			'--config',
			'--quiet',
			'--verbose',
		]);
	});

	test("completes a nested group's operands from the operand typed before it", async () => {
		expect(await offers('spec', 'alpha', 'task', '')).toEqual([
			'claim',
			'log',
			'alpha-T01',
		]);
		expect(await offers('spec', '--', 'beta', 'task', '')).toEqual([
			'claim',
			'log',
			'beta-T01',
		]);
		expect(await offers('spec', 'alpha', 'task', '--', '')).toEqual([
			'alpha-T01',
		]);
		expect(await offers('spec', 'alpha', 'task', 'T02', '')).toEqual([
			'claim',
			'log',
		]);
	});
});

describe('an operand group over an async source', () => {
	const run = runOf(operandProgram('async'));

	test("completes its operands in the request's surroundings, the run's variables among them", async () => {
		const env = { FX_SPEC: 'gamma' };
		for (const [words, offered] of [
			[['spec', ''], 'gamma'],
			[['spec', 'gamma', 'task', ''], 'gamma-T01'],
		] as const) {
			const { stdout } = await run(['completion', 'zsh', ...words], {
				env,
			});
			expect(candidates(stdout).map(({ name }) => name)).toContain(
				offered,
			);
		}
	});
});

interface NoteContext extends Context {
	readonly note: Operand<number>;
}

/**
 * `nt note [NOTE] show [NAME] [--loud]`, the note resolved by
 * `resolve` and the name by `name`, `show` writing what it got, and
 * `list` and `drafts`, a group with a screen, spared the note; `note`
 * a route when `routed`, its `over` handing what it gets to `heard`.
 */
function noteProgram(
	resolve: Resolver,
	name: Resolver = resolve,
	routed = false,
	heard: (ctx: Context, note: Operand<number>) => void = () => {},
) {
	const root = programs(config).over();
	const notes = programs(config).over<NoteContext>();
	const note = root.operandGroup({
		name: 'note',
		description: 'Read one note.',
		operand: {
			metavar: 'NOTE',
			value: integer({ metavar: 'NOTE' }),
			resolve,
			spareFor: ['list', 'drafts'],
		},
		commands: [
			notes.leaf({
				name: 'list',
				description: 'List them.',
				plan: () => ({
					readOnly: true,
					run: ctx => {
						ctx.out(`${JSON.stringify(ctx.note)} listed`);
						return 0;
					},
				}),
			}),
			notes.group({
				name: 'drafts',
				description: 'Its drafts.',
				commands: [
					notes.leaf({
						name: 'add',
						description: 'Add one.',
						plan: () => ({ steps: [] }),
					}),
				],
				screen: ctx => {
					ctx.out(`${JSON.stringify(ctx.note)} drafts`);
					return 0;
				},
			}),
			notes.leaf({
				name: 'show',
				description: 'Show it.',
				args: object({
					name: resolvedArgument(string({ metavar: 'NAME' }), {
						metavar: 'NAME',
						description: [],
						resolver: name,
					}),
					loud: optional(option('--loud')),
				}),
				plan: args => ({
					readOnly: true,
					run: ctx => {
						ctx.out(
							`${JSON.stringify(ctx.note)} ${args.name} after ${ctx.invocation.words.join(' ')}`,
						);
						return 0;
					},
				}),
			}),
		],
		over: (ctx, note) => {
			heard(ctx, note);
			return { ...ctx, note };
		},
		alone: 'show',
		screen: ctx => {
			ctx.out(JSON.stringify(ctx.note));
			return 0;
		},
	});
	return root.program({
		name: 'nt',
		commands: [
			routed
				? {
						name: 'note',
						description: 'Read one note.',
						group: {
							operand: { metavar: 'NOTE' },
							whole: () => note,
							members: [
								{ name: 'list', description: 'List them.' },
								{ name: 'drafts', description: 'Its drafts.' },
								{ name: 'show', description: 'Show it.' },
							],
						},
					}
				: note,
		],
		session: () => ({ context: base => base }),
	});
}

/** A resolver answering `answers` in turn, the wants it was asked kept. */
const answering = (...answers: (Resolution | undefined)[]) => {
	const asked: unknown[] = [];

	const resolver: Resolver = async (_, wanted) => {
		asked.push({ ...wanted, words: [...wanted.words] });
		return answers.shift();
	};

	return { asked, resolver };
};

const picked = (word: string): Resolution => ({
	word,
	completes: true,
});

const runNotes = (nt: ReturnType<typeof noteProgram>, argv: string[]) =>
	runCaptured(nt.run, argv, { load: hermetic(config) });

describe('an operand left out, with a resolver', () => {
	test("is resolved before its verb plans, parsed by the operand's value and spliced after its group's name", async () => {
		const { asked, resolver } = answering(picked('1'), picked('a'));
		expect(
			await runNotes(noteProgram(resolver), ['note', 'show']),
		).toEqual({
			code: 0,
			stdout: '{"word":"1","value":1} a after note 1 show a\n',
			stderr: '→ nt note 1 show a\n',
		});
		expect(asked).toEqual([
			{ metavar: 'NOTE', words: ['note', 'show'] },
			{ metavar: 'NAME', words: ['note', '1', 'show'] },
		]);
	});

	test('is resolved the same through a route', async () => {
		const { asked, resolver } = answering(picked('1'), picked('a'));
		expect(
			await runNotes(noteProgram(resolver, resolver, true), [
				'note',
				'show',
			]),
		).toEqual({
			code: 0,
			stdout: '{"word":"1","value":1} a after note 1 show a\n',
			stderr: '→ nt note 1 show a\n',
		});
		expect(asked).toEqual([
			{ metavar: 'NOTE', words: ['note', 'show'] },
			{ metavar: 'NAME', words: ['note', '1', 'show'] },
		]);
	});

	test.each([false, true])(
		'runs its alone verb past a typed operand, its group routed: %p',
		async routed => {
			const { resolver } = answering(picked('a'));
			expect(
				await runNotes(noteProgram(resolver, resolver, routed), [
					'note',
					'2',
				]),
			).toEqual({
				code: 0,
				stdout: '{"word":"2","value":2} a after note 2 show a\n',
				stderr: '→ nt note 2 show a\n',
			});
		},
	);

	test.each([false, true])(
		'is not resolved for a verb it spares, its group routed: %p',
		async routed => {
			const { asked, resolver } = answering();
			const nt = noteProgram(resolver, resolver, routed);
			expect(await runNotes(nt, ['note', 'list'])).toEqual({
				code: 0,
				stdout: '{} listed\n',
				stderr: '',
			});
			expect(await runNotes(nt, ['note', '2', 'list'])).toEqual({
				code: 0,
				stdout: '{"word":"2","value":2} listed\n',
				stderr: '',
			});
			expect(asked).toEqual([]);
		},
	);

	test('typed asks no resolver', async () => {
		const { asked, resolver } = answering(picked('a'));
		const ran = await runNotes(noteProgram(resolver), [
			'note',
			'2',
			'show',
		]);
		expect(ran.stdout).toBe(
			'{"word":"2","value":2} a after note 2 show a\n',
		);
		expect(asked).toEqual([
			{ metavar: 'NAME', words: ['note', '2', 'show'] },
		]);
	});

	test("is spliced at its group's name wherever options stand around it, after a -- where it starts with -", async () => {
		for (const [argv, words] of [
			[['-q', 'note', 'show'], '-q note 1 show a'],
			[['note', '-q', 'show', '--loud'], 'note 1 -q show --loud a'],
			[['note', 'show', 'b'], 'note 1 show b'],
		] as const) {
			const { resolver } = answering(picked('1'), picked('a'));
			const ran = await runNotes(noteProgram(resolver), [...argv]);
			expect(ran.stdout).toEndWith(` after ${words}\n`);
		}
		const { resolver } = answering(picked('-1'), picked('a'));
		const ran = await runNotes(noteProgram(resolver), ['note', 'show']);
		expect(ran.stdout).toBe(
			'{"word":"-1","value":-1} a after note -- -1 show a\n',
		);
	});

	test("past a leading --, is spliced bare after its group's name, the completed line running the same again", async () => {
		for (const word of ['1', '-1']) {
			const { resolver } = answering(picked(word), picked('a'));
			const ran = await runNotes(noteProgram(resolver), [
				'--',
				'note',
				'show',
			]);
			const line = `-- note ${word} show a`;
			expect(ran).toEqual({
				code: 0,
				stdout: `{"word":"${word}","value":${word}} a after ${line}\n`,
				stderr: `→ nt ${line}\n`,
			});
			const announced = ran.stderr.slice('→ nt '.length, -1).split(' ');
			const again = answering();
			expect(
				await runNotes(noteProgram(again.resolver), announced),
			).toEqual({ ...ran, stderr: '' });
			expect(again.asked).toEqual([]);
		}
	});

	test('a cancel ends the run, exit 0, with nothing printed', async () => {
		const { resolver } = answering(undefined);
		expect(
			await runNotes(noteProgram(resolver), ['note', 'show']),
		).toEqual({ code: 0, stdout: '', stderr: '' });
	});

	test("a word the operand's value refuses is a usage error", async () => {
		const { resolver } = answering(picked('x'));
		const nt = noteProgram(resolver);
		expect(await runNotes(nt, ['note', 'show', 'a'])).toEqual(
			await usageError(
				nt.run,
				['note', 'show', 'a'],
				'Expected a valid integer, but got "x".',
				{ load: hermetic(config) },
			),
		);
	});

	test('nested, each is resolved in turn and spliced after its own group, the run writing one completed line', async () => {
		const root = programs(config).over();
		const inner = programs(config).over();
		const { resolver } = answering(picked('a'), picked('b'));
		const nt = root.program({
			name: 'nt',
			commands: [
				root.operandGroup({
					name: 'spec',
					description: 'Read one spec.',
					operand: {
						metavar: 'SPEC',
						value: string(),
						resolve: resolver,
					},
					commands: [
						inner.operandGroup({
							name: 'task',
							description: 'Work on one task.',
							operand: {
								metavar: 'TASK',
								value: string(),
								resolve: resolver,
							},
							commands: [
								inner.leaf({
									name: 'claim',
									description: 'Claim it.',
									plan: () => ({
										readOnly: true,
										run: ctx => {
											ctx.out(ctx.invocation.words.join(' '));
											return 0;
										},
									}),
								}),
							],
							over: ctx => ctx,
						}),
					],
					over: ctx => ctx,
				}),
			],
			session: () => ({ context: base => base }),
		});
		expect(await runNotes(nt, ['spec', 'task', '-q', 'claim'])).toEqual(
			{
				code: 0,
				stdout: 'spec a task b -q claim\n',
				stderr: '→ nt spec a task b -q claim\n',
			},
		);
	});
});

describe('a screen past an operand', () => {
	const onTerminal = (
		nt: ReturnType<typeof noteProgram>,
		argv: readonly string[],
	) =>
		runCaptured(
			nt.run,
			argv,
			{ load: hermetic(config), env: { NO_COLOR: '1' } },
			{ tty: true },
		);

	test('opens once its operand left out is resolved, the run writing its completed line', async () => {
		const { asked, resolver } = answering(picked('3'));
		expect(await onTerminal(noteProgram(resolver), ['note'])).toEqual({
			code: 0,
			stdout: '{"word":"3","value":3}\n',
			stderr: '→ nt note 3\n',
		});
		expect(asked).toEqual([{ metavar: 'NOTE', words: ['note'] }]);
	});

	test.each([false, true])(
		'opens with its operand left out, unresolved, at a group it spares, its group routed: %p',
		async routed => {
			const { asked, resolver } = answering();
			expect(
				await onTerminal(noteProgram(resolver, resolver, routed), [
					'note',
					'drafts',
				]),
			).toEqual({ code: 0, stdout: '{} drafts\n', stderr: '' });
			expect(asked).toEqual([]);
		},
	);

	test("refuses a typed operand its value refuses, as a verb's run does, under its group's usage", async () => {
		const nt = noteProgram(answering().resolver);
		expect(await onTerminal(nt, ['note', 'x'])).toEqual(
			await usageError(
				nt.run,
				['note', 'x'],
				'`NOTE`: Expected a valid integer, but got "x".',
				{ load: hermetic(config) },
			),
		);
	});
});

describe('over and the invocation name one operand', () => {
	test.each([
		['typed', ['note', '2', 'show', 'x'], undefined],
		['picked by its resolver', ['note', 'show', 'x'], picked('2')],
	] as const)('%s', async (_, argv, answer) => {
		const seen: unknown[] = [];
		const { resolver } = answering(answer);
		const nt = noteProgram(resolver, resolver, false, (ctx, operand) =>
			seen.push({ operand, entry: ctx.invocation.operands[0] }),
		);
		expect((await runNotes(nt, [...argv])).code).toBe(0);
		expect(seen).toEqual([
			{
				operand: { word: '2', value: 2 },
				entry: { group: ['note'], word: '2', at: 1 },
			},
		]);
	});
});

test('an operand group throws as it is built when a verb it spares is none of its commands', () => {
	const { leaf, operandGroup } = programs(config).over();
	expect(() =>
		operandGroup({
			name: 'note',
			description: 'Read one note.',
			operand: {
				metavar: 'NOTE',
				value: string(),
				spareFor: ['show', 'list'],
			},
			commands: [
				leaf({
					name: 'show',
					description: 'Show it.',
					plan: () => ({ steps: [] }),
				}),
			],
			over: ctx => ctx,
		}),
	).toThrow("note's spareFor, list, names none of its commands");
});

test('an operand group throws as it is built when its alone verb names none of its commands', () => {
	const { leaf, operandGroup } = programs(config).over();
	expect(() =>
		operandGroup({
			name: 'note',
			description: 'Read one note.',
			operand: { metavar: 'NOTE', value: string() },
			commands: [
				leaf({
					name: 'show',
					description: 'Show it.',
					plan: () => ({ steps: [] }),
				}),
			],
			over: ctx => ctx,
			alone: 'list',
		}),
	).toThrow("note's alone, list, names none of its commands");
});
