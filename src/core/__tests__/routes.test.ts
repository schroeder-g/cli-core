import { describe, expect, test } from 'bun:test';
import { tmpdir } from 'node:os';

import { COMMANDS } from '../../routes/__tests__/commands/index.ts';
import { ROUTES } from '../../routes/__tests__/commands/routes.gen.ts';
import {
	group,
	leaf,
	LOADED,
	recording,
	saying,
} from '../../routes/__tests__/kit.ts';
import type { KitContext } from '../../routes/__tests__/kit.ts';
import { hermetic, runCaptured } from '../../testing/index.ts';
import {
	declaredDescription,
	declaredOf,
	scopeOf,
} from '../builders.ts';
import { nameOf } from '../command.ts';
import type { CommandParser, Context, Route } from '../command.ts';
import { commands } from '../program.ts';
import { manifestAt } from '../routes.ts';
import { config } from './fixture.ts';
import { operandProgram, runOf as runOperands } from './operands.ts';

const { program } = commands(config).over<KitContext>();

/** `routes`, each loader recording its command's words as it is called. */
const recorded = (
	routes: readonly Route<KitContext>[],
	above: readonly string[] = [],
): Route<KitContext>[] =>
	routes.map(route => {
		const path = [...above, route.name];
		const words = path.join(' ');
		return {
			...route,
			...(route.load === undefined
				? {}
				: { load: recording(words, route.load) }),
			...(route.group === undefined
				? {}
				: {
						group: {
							...route.group,
							whole: recording(words, route.group.whole),
							...(route.group.scope === undefined
								? {}
								: {
										scope: recording(
											`${words} scope`,
											route.group.scope,
										),
									}),
							members: recorded(route.group.members, path),
						},
					}),
		};
	});

const session = () => ({
	context: (base: KitContext) => ({ ...base, root: tmpdir() }),
});

const routed = program({
	name: 'ft',
	commands: recorded(ROUTES),
	session,
});

const eager = program({ name: 'ft', commands: COMMANDS, session });

/** One run of `defined`, and what it loaded. */
const runOf =
	(defined: typeof routed) =>
	async (argv: readonly string[], tty = false) => {
		LOADED.length = 0;
		const ran = await runCaptured(
			defined.run,
			argv,
			{ load: hermetic(config) },
			{ tty },
		);
		return { ...ran, loaded: [...LOADED] };
	};

const run = runOf(routed);

/** What the eager program, every command built, prints for `argv`. */
const eagerly = async (argv: readonly string[], tty = false) => {
	const { code, stdout, stderr } = await runOf(eager)(argv, tty);
	return { code, stdout, stderr };
};

/**
 * Fails unless `argv` loads `loaded` alone and prints as the eager
 * tree.
 */
const asEager = async (
	argv: readonly string[],
	loaded: readonly string[],
	tty = false,
) => {
	const ran = await run(argv, tty);
	expect({ argv, loaded: ran.loaded }).toEqual({
		argv,
		loaded: [...loaded],
	});
	const { code, stdout, stderr } = ran;
	expect({ code, stdout, stderr }).toEqual(await eagerly(argv, tty));
	return ran;
};

describe('a program over routes', () => {
	test('completes a group from its manifest, loading nothing (R1)', async () => {
		const { stdout } = await asEager(
			['completion', 'zsh', 'deploy', ''],
			[],
		);
		expect(stdout).toContain(
			'apply\0Apply a release to an environment.\0',
		);
		expect(stdout).toContain(
			'promote\0Promote staging to production.\0',
		);
	});

	test('runs a leaf loading it alone (R2, R7)', async () => {
		const { stdout } = await asEager(
			['--dry-run', 'deploy', 'apply', '-e', 'staging'],
			['deploy apply'],
		);
		expect(stdout).toBe('apply staging\n');
		await asEager(['db', 'list'], ['db list']);
		await asEager(
			['--dry-run', 'deploy', 'promote'],
			['deploy promote'],
		);
		await asEager(['doctor'], ['doctor']);
		await asEager(
			['--dry-run', '--', 'deploy', 'promote'],
			['deploy promote'],
		);
	});

	test('loads the whole group for a run that stops at it (R3, R4)', async () => {
		const { code, stdout, stderr } = await asEager(
			['deploy'],
			['deploy'],
		);
		expect({ code, stdout }).toEqual({ code: 2, stdout: '' });
		expect(stderr).toStartWith('Usage: ft deploy');
		expect(stderr).toContain('Run one at a time.');
		const screen = await asEager(['dev'], ['dev'], true);
		expect(screen.stdout).toBe('the dev screen\n');
	});

	test('prints a leaf’s help loading it alone, and a group’s loading nothing (R5)', async () => {
		for (const argv of [
			['help', 'deploy', 'apply'],
			['deploy', 'apply', '--help'],
		]) {
			const { code, stdout } = await asEager(argv, ['deploy apply']);
			expect(code).toBe(0);
			expect(stdout).toContain('Apply never promotes.');
		}
		for (const argv of [
			['--help'],
			['help', 'deploy'],
			['deploy', '-h'],
			['help', 'db', 'snapshot'],
			['help', 'spec'],
			['help', 'spec', 'alpha', 'task'],
		])
			expect((await asEager(argv, [])).code).toBe(0);
	});

	test('prints the same page for help on a leaf past operand groups as for its help flag, each operand after its group', async () => {
		const pages = new Map<string, string>();
		const claim =
			'Usage: ft spec [SPEC] task [TASK] claim [--owner OWNER] ';
		for (const [path, usage, loaded] of [
			[['spec', 'show'], 'Usage: ft spec [SPEC] show ', 'spec show'],
			[
				['spec', 'alpha', 'show'],
				'Usage: ft spec [SPEC] show ',
				'spec show',
			],
			[['spec', 'task', 'claim'], claim, 'spec task claim'],
			[
				['spec', 'alpha', 'task', 'T02', 'claim'],
				claim,
				'spec task claim',
			],
		] as const) {
			const asked = await asEager(['help', ...path], [loaded]);
			const flagged = await asEager([...path, '--help'], [loaded]);
			expect({ path, help: asked.stdout }).toEqual({
				path,
				help: flagged.stdout,
			});
			expect(asked.stdout).toStartWith(usage);
			pages.set(path.join(' '), asked.stdout);
		}
		const fx = runOperands(operandProgram());
		for (const path of [
			['spec', 'status'],
			['spec', 'beta', 'status'],
			['spec', 'task', 'claim'],
			['spec', 'alpha', 'task', 'alpha-T01', 'claim'],
			['spec', '--', 'alpha', 'task', '--', 'alpha-T01', 'claim'],
		]) {
			const asked = await fx(['help', ...path]);
			const flagged = await fx([...path, '--help']);
			expect({ path, help: asked.stdout }).toEqual({
				path,
				help: flagged.stdout,
			});
			expect(asked.stdout).toMatch(/^Usage: fx spec \[SPEC\] /);
		}
		expect(pages.get('spec task claim')).toBe(
			pages.get('spec alpha task T02 claim'),
		);
	});

	test('loads every command under the group the builder opens at (R6)', async () => {
		LOADED.length = 0;
		await routed.tree(['i', 'deploy']);
		expect(LOADED).toEqual(['deploy']);
		LOADED.length = 0;
		const all = await routed.tree(['i']);
		expect(LOADED.toSorted()).toEqual(
			[
				'db',
				'deploy',
				'dev',
				'doctor',
				'spec',
				'spec show',
				'spec status',
				'spec task',
			].toSorted(),
		);
		expect(JSON.stringify(all.usage)).toBe(
			JSON.stringify((await eager.tree(['i'])).usage),
		);
	});

	test('refuses a word naming nothing under a group, loading nothing (R8)', async () => {
		const { code, stderr } = await asEager(['deploy', 'nope'], []);
		expect(code).toBe(2);
		expect(stderr).toStartWith('Usage: ft deploy');
		expect(stderr).toContain('nope');
		await asEager(['deploy', 'apply'], ['deploy apply']);
	});

	test('routes a group’s alias as its name', async () => {
		const { stdout } = await asEager(
			['ship', 'apply', '-e', 'x'],
			['deploy apply'],
		);
		expect(stdout).toBe('apply x\n');
	});

	test('completes a nested group from its manifest, loading nothing', async () => {
		const { stdout } = await asEager(
			['completion', 'zsh', 'db', 'snapshot', ''],
			[],
		);
		expect(stdout).toContain('take\0Take a snapshot.\0');
	});

	test('loads the scope of each operand group past its operand, never its whole, and the verb alone (R9)', async () => {
		const loaded = ['spec scope', 'spec task scope', 'spec task claim'];
		const { stdout } = await asEager(
			['spec', 'alpha', 'task', 'T02', 'claim', '--owner', 'al'],
			loaded,
		);
		expect(stdout).toBe('claim al alpha T02\n');
		const offered = await asEager(
			[
				'completion',
				'zsh',
				'spec',
				'alpha',
				'task',
				'T02',
				'claim',
				'--owner',
				'',
			],
			loaded,
		);
		expect(offered.stdout).toContain('bo\0');
		const operands = await asEager(
			['completion', 'zsh', 'spec', ''],
			['spec scope'],
		);
		expect(operands.stdout).toContain('alpha\0');
		const verbs = await asEager(
			['completion', 'zsh', 'spec', 'alpha', 'task', 'T02', ''],
			['spec scope', 'spec task scope'],
		);
		expect(verbs.stdout).toContain('claim\0');
		await asEager(
			['spec', '--', 'beta', 'show'],
			['spec scope', 'spec show'],
		);
		const refused = await asEager(
			['spec', 'gamma', 'show'],
			['spec scope', 'spec show'],
		);
		expect(refused.code).toBe(2);
	});

	test('loads an operand group whole for a run that stops past its operand, and for a group no scope reads', async () => {
		await asEager(['spec', 'alpha'], ['spec']);
		const unscoped = program({
			name: 'ft',
			commands: recorded(
				ROUTES.map(route =>
					route.name === 'spec'
						? {
								...route,
								group: { ...route.group, scope: undefined },
							}
						: route,
				),
			),
			session,
		});
		LOADED.length = 0;
		const { stdout } = await runCaptured(
			unscoped.run,
			['spec', 'alpha', 'show'],
			{ load: hermetic(config) },
		);
		expect({ stdout, loaded: LOADED }).toEqual({
			stdout: 'show alpha\n',
			loaded: ['spec', 'spec show'],
		});
	});

	test('refuses a route that has nothing to load, as the program is built', () => {
		expect(() =>
			program({
				name: 'bad',
				commands: [{ name: 'lost', description: 'Lost.' }],
				session,
			}),
		).toThrow('lost has nothing to load');
		expect(() =>
			group({
				name: 'bad',
				description: 'Bad.',
				commands: [
					leaf({
						name: 'ok',
						description: 'Ok.',
						plan: () => saying('ok'),
					}),
					{ name: 'lost', description: 'Lost.' },
				],
			}),
		).toThrow('bad lost has nothing to load');
	});
});

/**
 * The route of `parser`, each loader recording its words: a leaf by
 * itself, a group by its whole and, reading an operand, by its scope.
 */
function routeOf(
	parser: CommandParser<Context>,
	above: readonly string[] = [],
): Route<Context> {
	const name = nameOf(parser);
	const words = [...above, name].join(' ');
	const base = { name, description: declaredDescription(parser) ?? '' };
	const declared = declaredOf(parser);
	if (declared === undefined)
		return { ...base, load: recording(words, () => parser) };
	const spec = scopeOf(parser)?.spec;
	return {
		...base,
		group: {
			...(declared.operand === undefined
				? {}
				: { operand: declared.operand }),
			...(spec === undefined
				? {}
				: { scope: recording(`${words} scope`, () => spec) }),
			whole: recording(words, () => parser),
			members: (declared.members as CommandParser<Context>[]).map(
				member => routeOf(member, [...above, name]),
			),
		},
	};
}

test('an operand group past its operand reads it by its scope, a nested operand deriving from it, as the eager tree does', async () => {
	const fx = operandProgram();
	const routed = commands(config)
		.over()
		.program({
			name: 'fx',
			commands: fx.commands.map(member => routeOf(member)),
			session: () => ({
				context: base => ({ ...base, root: process.cwd() }),
			}),
		});
	for (const [argv, loaded] of [
		[
			['completion', 'zsh', 'spec', 'beta', 'task', ''],
			['spec scope', 'spec task scope'],
		],
		[
			['spec', 'alpha', 'task', 'alpha-T01', 'claim', '--owner', 'x'],
			['spec scope', 'spec task scope', 'spec task claim'],
		],
		[
			['spec', 'beta', 'task', 'log'],
			['spec scope', 'spec task scope', 'spec task log'],
		],
	] as const) {
		LOADED.length = 0;
		const { code, stdout, stderr } = await runCaptured(
			routed.run,
			argv,
			{ load: hermetic(config) },
		);
		const eager = await runOperands(fx)(argv);
		expect({ argv, code, stdout, stderr, loaded: LOADED }).toEqual({
			argv,
			code: eager.code,
			stdout: eager.stdout,
			stderr: eager.stderr,
			loaded: [...loaded],
		});
	}
});

describe('the running program over routes', () => {
	test('judges whether a group is built by every route under it, loaded', async () => {
		const {
			leaf: own,
			group: held,
			notBuilt,
		} = commands(config).over<KitContext>();
		const seen: boolean[] = [];
		const later = program({
			name: 'lt',
			commands: [
				held({
					name: 'later',
					description: 'Later.',
					commands: [
						{
							name: 'soon',
							description: 'Soon.',
							load: () =>
								own({
									name: 'soon',
									description: 'Soon.',
									plan: notBuilt,
								}),
						},
					],
				}),
				own({ name: 'now', description: 'Now.', plan: notBuilt }),
			],
			screen: async (_ctx, running) => {
				for (const path of [['later'], ['later', 'soon'], ['now']])
					seen.push(await running.builds(path));
				return 0;
			},
			session,
		});
		const { code } = await runCaptured(
			later.run,
			[],
			{ load: hermetic(config) },
			{ tty: true },
		);
		expect(code).toBe(0);
		expect(seen).toEqual([false, false, false]);
	});
});

describe('manifestAt', () => {
	const leafRoute = (name: string, unbuilt?: true): Route<never> => ({
		name,
		description: `Does ${name}.`,
		...(unbuilt === undefined ? {} : { unbuilt }),
		load: () => {
			throw new Error('never loaded');
		},
	});

	const whole = () => {
		throw new Error('never loaded');
	};

	const MARKED: Route<never>[] = [
		{
			name: 'ship',
			description: 'Ship it.',
			group: {
				whole,
				members: [
					leafRoute('now'),
					leafRoute('later', true),
					{
						name: 'plan',
						description: 'Plan it.',
						group: { whole, members: [leafRoute('draft', true)] },
					},
				],
			},
		},
	];

	test('closes with the mark the description of an unbuilt leaf, and of a group holding no built one, and answers built beside each, one of the further keys', () => {
		const manifest = manifestAt(MARKED, ['ship']);
		expect(manifest?.description).toBe('Ship it.');
		expect(manifest?.leaves).toEqual({
			now: 'Does now.',
			later: 'Does later. (not built)',
			plan: 'Plan it. (not built)',
		});
		expect(manifest?.groups?.plan?.description).toBe(
			'Plan it. (not built)',
		);
		expect(manifest?.built).toBe(true);
		expect(manifest?.leavesBuilt).toEqual({
			now: true,
			later: false,
			plan: false,
		});
		expect(manifest?.groups?.plan).toMatchObject({
			built: false,
			leavesBuilt: { draft: false },
		});
	});

	test('is the manifest of the group a path names, its nested groups and operands included', () => {
		expect(manifestAt(ROUTES, ['spec'])).toEqual({
			name: 'spec',
			description: 'Read and write one spec.',
			built: true,
			leaves: {
				show: 'Show a spec.',
				status: "Show a spec's state.",
				task: "Move a spec's tasks.",
			},
			leavesBuilt: { show: true, status: true, task: true },
			operand: {
				metavar: 'SPEC',
				description: 'The spec, by its name.',
			},
			groups: {
				task: {
					name: 'task',
					description: "Move a spec's tasks.",
					built: true,
					leaves: {
						claim: 'Claim a task.',
						log: "Write to a task's log.",
					},
					leavesBuilt: { claim: true, log: true },
					operand: {
						metavar: 'TASK',
						description: 'The task, by its id.',
					},
				},
			},
		});
		expect(manifestAt(ROUTES, ['ship'])).toEqual({
			name: 'deploy',
			description: 'Ship a release.',
			aliases: ['ship'],
			built: true,
			leaves: {
				apply: 'Apply a release to an environment.',
				promote: 'Promote staging to production.',
			},
			leavesBuilt: { apply: true, promote: true },
		});
		expect(manifestAt(ROUTES, ['spec', 'task'])?.name).toBe('task');
	});

	test('is none for no path, a leaf or a word that names nothing', () => {
		for (const path of [[], ['doctor'], ['nope'], ['deploy', 'apply']])
			expect(manifestAt(ROUTES, path)).toBeUndefined();
	});
});
