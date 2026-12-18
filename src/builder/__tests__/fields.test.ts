import { describe, expect, test } from 'bun:test';

import { object } from '@optique/core/constructs';
import { message } from '@optique/core/message';
import {
	multiple,
	optional,
	withDefault,
} from '@optique/core/modifiers';
import type { Mode, Parser } from '@optique/core/parser';
import {
	argument,
	flag,
	option,
	passThrough,
} from '@optique/core/primitives';
import { choice, integer, string } from '@optique/core/valueparser';

import { builders } from '../../core/tree/builders.ts';
import { secret } from '../../core/command.ts';
import type { Context } from '../../core/command.ts';
import { fixtureTree } from '../../testing/index.ts';
import {
	commandLine,
	form,
	joinWords,
	levels,
	splitWords,
	toArgv,
} from '../fields.ts';
import type { Field } from '../fields.ts';
import { operandsAsked } from '../operands.ts';

const PORT_DEFAULT = 9000;

const { leaf, operandGroup } = builders<Context>();

interface Shaped {
	readonly kind: Field['kind'];
	readonly names: readonly string[];
	readonly metavar?: string;
	readonly choices?: readonly string[];
	readonly required: boolean;
	readonly secret: boolean;
	readonly staticDefault?: string;
}

const GLOBALS: Shaped[] = [
	{
		kind: 'flag',
		names: ['--dry-run'],
		required: false,
		secret: false,
	},
	{
		kind: 'value',
		names: ['--config'],
		metavar: 'FILE',
		required: false,
		secret: false,
	},
	{
		kind: 'flag',
		names: ['-q', '--quiet'],
		required: false,
		secret: false,
	},
	{
		kind: 'multi',
		names: ['-v', '--verbose'],
		required: false,
		secret: false,
	},
];

const nothing = () => Promise.resolve({ steps: [] });

const fx = <M extends Mode, T, S>(parser: Parser<M, T, S>) =>
	fixtureTree(
		leaf({
			name: 'fx',
			description: 'Fixture.',
			args: parser,
			plan: nothing,
		}),
	);

const program = fx(
	object({
		mode: option(
			'--mode',
			choice(['fast', 'slow'], { metavar: 'MODE' }),
			{
				description: message`How fast.`,
			},
		),
		tag: multiple(option('--tag', string({ metavar: 'TAG' }))),
		clear: multiple(
			option('--clear', choice(['cache', 'logs'], { metavar: 'WHAT' })),
		),
		port: withDefault(
			option('--port', integer({ metavar: 'PORT' })),
			PORT_DEFAULT,
		),
		password: optional(
			option('--password', string({ metavar: 'PASSWORD' })),
		),
		force: optional(flag('--force')),
		name: argument(string({ metavar: 'NAME' })),
		rest: multiple(argument(string({ metavar: 'REST' }))),
	}),
);

const passing = fx(object({ args: passThrough() }));

const positioned = fx(
	object({
		first: argument(choice(['a', 'b'], { metavar: 'FIRST' })),
		second: argument(choice(['x', 'y'], { metavar: 'SECOND' })),
	}),
);

const shape = ({
	kind,
	names,
	metavar,
	choices,
	required,
	secret,
	staticDefault,
}: Field): Shaped => ({
	kind,
	names,
	required,
	secret,
	...(metavar === undefined ? {} : { metavar }),
	...(choices === undefined ? {} : { choices }),
	...(staticDefault === undefined ? {} : { staticDefault }),
});

describe('builder fields match the parser', () => {
	test('a fixture leaf derives one field per documented term', async () => {
		expect(await levels(program, [])).toEqual([
			{ name: 'fx', description: 'Fixture.' },
			{ name: 'other', description: 'Other.' },
		]);
		expect(await levels(program, ['fx'])).toEqual([]);
		const fields = await form(program, ['fx']);
		expect(fields.map(shape)).toEqual([
			{
				kind: 'choice',
				names: ['--mode'],
				metavar: 'MODE',
				choices: ['fast', 'slow'],
				required: true,
				secret: false,
			},
			{
				kind: 'multi',
				names: ['--tag'],
				metavar: 'TAG',
				required: false,
				secret: false,
			},
			{
				kind: 'multi',
				names: ['--clear'],
				metavar: 'WHAT',
				choices: ['cache', 'logs'],
				required: false,
				secret: false,
			},
			{
				kind: 'value',
				names: ['--port'],
				metavar: 'PORT',
				required: false,
				secret: false,
				staticDefault: String(PORT_DEFAULT),
			},
			{
				kind: 'value',
				names: ['--password'],
				metavar: 'PASSWORD',
				required: false,
				secret: true,
			},
			{
				kind: 'flag',
				names: ['--force'],
				required: false,
				secret: false,
			},
			{
				kind: 'positional',
				names: [],
				metavar: 'NAME',
				required: true,
				secret: false,
			},
			{
				kind: 'multi',
				names: [],
				metavar: 'REST',
				required: false,
				secret: false,
			},
			...GLOBALS,
		]);
		expect(fields[0]?.description).toBe('How fast.');
		expect((await form(passing, ['fx'])).map(shape)).toEqual([
			{
				kind: 'passthrough',
				names: [],
				required: false,
				secret: false,
			},
			...GLOBALS,
		]);
	});

	test('a choice argument after another keeps its own list', async () => {
		const fields = await form(positioned, ['fx']);
		expect(fields.slice(0, 2).map(shape)).toEqual([
			{
				kind: 'choice',
				names: [],
				metavar: 'FIRST',
				choices: ['a', 'b'],
				required: true,
				secret: false,
			},
			{
				kind: 'choice',
				names: [],
				metavar: 'SECOND',
				choices: ['x', 'y'],
				required: true,
				secret: false,
			},
		]);
	});
});

describe('a secret field', () => {
	test('is one that takes a free value and is named by a credential word, or one its author marked: never a switch or a choice by its name, and it carries no default and no choices', async () => {
		const fields = await form(
			fx(
				object({
					key: withDefault(
						option('--api-key', string({ metavar: 'K' })),
						'PLACEHOLDER',
					),
					jwt: optional(option('--jwt', string({ metavar: 'J' }))),
					tests: optional(flag('--pass-with-no-tests')),
					open: optional(flag('--no-auth')),
					sort: withDefault(
						option(
							'--sort-key',
							choice(['name', 'date'], { metavar: 'SORT' }),
						),
						'name',
					),
					way: secret(
						withDefault(
							option(
								'--way',
								choice(['w-one', 'w-two'], { metavar: 'WAY' }),
							),
							'w-one',
						),
					),
					hush: secret(optional(flag('--hush'))),
				}),
			),
			['fx'],
		);
		expect(fields.slice(0, 7).map(shape)).toEqual([
			{
				kind: 'value',
				names: ['--api-key'],
				metavar: 'K',
				required: false,
				secret: true,
			},
			{
				kind: 'value',
				names: ['--jwt'],
				metavar: 'J',
				required: false,
				secret: true,
			},
			{
				kind: 'flag',
				names: ['--pass-with-no-tests'],
				required: false,
				secret: false,
			},
			{
				kind: 'flag',
				names: ['--no-auth'],
				required: false,
				secret: false,
			},
			{
				kind: 'choice',
				names: ['--sort-key'],
				metavar: 'SORT',
				choices: ['name', 'date'],
				required: false,
				secret: false,
				staticDefault: 'name',
			},
			{
				kind: 'value',
				names: ['--way'],
				metavar: 'WAY',
				required: false,
				secret: true,
			},
			{
				kind: 'flag',
				names: ['--hush'],
				required: false,
				secret: false,
			},
		]);
	});

	test('is an operand its metavar names, a choice aside', () => {
		const held = (name: string, value: ReturnType<typeof string>) =>
			operandGroup({
				name,
				description: 'Work in one.',
				operand: { metavar: 'API_KEY', value },
				over: ctx => ctx,
				commands: [
					leaf({
						name: 'open',
						description: 'Open it.',
						plan: nothing,
					}),
				],
			});

		const commands = [
			held('vault', string({ metavar: 'API_KEY' })),
			held('ring', choice(['a', 'b'], { metavar: 'API_KEY' })),
		];
		expect(
			[
				['vault', 'open'],
				['ring', 'open'],
			].map(path =>
				operandsAsked(commands, path).map(({ secret: is }) => is),
			),
		).toEqual([[true], [false]]);
	});
});

describe('builds the argv', () => {
	test('in documented order, the words after -- last', async () => {
		const fields = await form(program, ['fx']);

		const by = (name: string) =>
			fields.find(f => f.names.includes(name) || f.metavar === name);

		const argv = toArgv(
			['fx'],
			[
				{ field: by('--mode') as Field, value: 'fast' },
				{ field: by('--tag') as Field, value: 'a b' },
				{
					field: by('--clear') as Field,
					value: joinWords(['cache', 'logs']),
				},
				{ field: by('--port') as Field, value: '' },
				{ field: by('--password') as Field, value: 'hunter2 two' },
				{ field: by('--force') as Field, value: 'yes' },
				{ field: by('NAME') as Field, value: 'two words' },
				{ field: by('REST') as Field, value: '--diff "x y"' },
				{ field: by('--dry-run') as Field, value: 'yes' },
				{ field: by('--config') as Field, value: '' },
				{ field: by('--quiet') as Field, value: '' },
				{ field: by('--verbose') as Field, value: '2' },
			],
		);
		expect(argv).toEqual([
			'fx',
			'--mode',
			'fast',
			'--tag',
			'a',
			'--tag',
			'b',
			'--clear',
			'cache',
			'--clear',
			'logs',
			'--password',
			'hunter2 two',
			'--force',
			'two words',
			'--dry-run',
			'--verbose',
			'--verbose',
			'--',
			'--diff',
			'x y',
		]);
		expect(commandLine('f7', argv)).toBe(
			"f7 fx --mode fast --tag a --tag b --clear cache --clear logs --password 'hunter2 two' --force 'two words' --dry-run --verbose --verbose -- --diff 'x y'",
		);
		expect(
			toArgv(['fx'], [{ field: by('--verbose') as Field, value: 'x' }]),
		).toEqual(['fx']);
	});

	test("puts each operand after its group's name, behind a -- where it starts with - or names a verb there", () => {
		const operand = (
			metavar: string,
			group: readonly string[],
			verbs: readonly string[],
		): Field => ({
			kind: 'operand',
			names: [],
			metavar,
			description: '',
			required: true,
			secret: false,
			operand: { group, verbs },
		});

		const spec = operand('SPEC', ['spec'], ['show', 'task']);
		const task = operand('TASK', ['spec', 'task'], ['claim', 'log']);
		const owner: Field = {
			kind: 'value',
			names: ['--owner'],
			metavar: 'OWNER',
			description: '',
			required: true,
			secret: false,
		};
		const path = ['spec', 'task', 'claim'];
		expect(
			toArgv(path, [
				{ field: spec, value: 'alpha' },
				{ field: task, value: 'T02' },
				{ field: owner, value: 'x' },
			]),
		).toEqual([
			'spec',
			'alpha',
			'task',
			'T02',
			'claim',
			'--owner',
			'x',
		]);
		expect(
			toArgv(path, [
				{ field: task, value: 'claim' },
				{ field: spec, value: '-x' },
			]),
		).toEqual(['spec', '--', '-x', 'task', '--', 'claim', 'claim']);
		expect(toArgv(path, [{ field: spec, value: '' }])).toEqual(path);
	});

	test('an empty form is the path alone', () => {
		expect(toArgv(['doctor'], [])).toEqual(['doctor']);
		expect(commandLine('f7', ['doctor'])).toBe('f7 doctor');
	});

	test('splits words as a shell does', () => {
		expect(
			splitWords(
				`--message='deploy x' --target="a b" c\\ d '' "q\\"r"`,
			),
		).toEqual(['--message=deploy x', '--target=a b', 'c d', '', 'q"r']);
		expect(splitWords("  open 'to the end")).toEqual([
			'open',
			'to the end',
		]);
		expect(splitWords('')).toEqual([]);
		expect(splitWords(joinWords(['a b', "it's", 'plain']))).toEqual([
			'a b',
			"it's",
			'plain',
		]);
	});

	test.each<[string[]]>([
		[['task-engine', '--config=x.toml', 'a@b%c+d=e:f,g./h_i']],
		[['a b', "it's", '', '*', '~/x', 'ok \u{2764}\u{fe0f}']],
		[['=word', '=']],
		[['a\u{7}b', '\u{1b}[31m', 'a\nb\tc\r', 'a\u{7f}b']],
		[['a\u{9b}b', 'gnp\u{202e}.exe', 'a\u{200b}b', 'a\u{e0041}']],
		[["it's\\\u{200b}", '\u{26a0}\u{fe0f}\u{200d}x', '$x', "$'"]],
		[['\u{1f600}\u{200b}', 'x\u{1f600}']],
	])('reads back what joinWords writes: %p', values => {
		expect(splitWords(joinWords(values))).toEqual(values);
	});

	test('shows a control character as the shell would take it', () => {
		expect(commandLine('f7', ['fx', 'ok@b.c\rx'])).toBe(
			"f7 fx $'ok@b.c\\rx'",
		);
		expect(commandLine('f7', ['fx', "it's"])).toBe("f7 fx 'it'\\''s'");
	});
});
