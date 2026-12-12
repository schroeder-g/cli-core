import { describe, expect, test } from 'bun:test';

import {
	argument,
	command,
	copyOf,
	dependency,
	getDocPage,
	object,
	optional,
	or,
	overriding,
	parse,
	string,
	suggest,
} from '../index.ts';
import type { Mode, Parser, ParserContext, Usage } from '../index.ts';

// What cli-core reads of Optique 1.3.6 beyond its public types. Each
// test fails on the upgrade that moves it, which the operand group
// (src/core/operands.ts) must then follow.

type Exec = {
	readonly exec?: { readonly commandPath?: readonly string[] };
};

const pathOf = (context: ParserContext<unknown>) =>
	(context as Exec).exec?.commandPath;

const word = () => argument(string({ metavar: 'WORD' }));

/** The positionals `usage` names, outside its alternatives. */
const metavars = (usage: Usage = []): string[] =>
	usage.flatMap(term =>
		term.type === 'argument'
			? [term.metavar]
			: 'terms' in term && term.type !== 'exclusive'
				? metavars(term.terms)
				: [],
	);

describe("an exec's command path", () => {
	test("ends in the command's name for a parser under it, in a parse and in a suggest", async () => {
		const seen: (readonly string[] | undefined)[] = [];
		const inner = word();
		const watched = overriding(inner, {
			parse: context => {
				seen.push(pathOf(context));
				return inner.parse(context);
			},
			suggest: (context, prefix) => {
				seen.push(pathOf(context));
				return inner.suggest(context, prefix);
			},
		});
		const parser = command('g', object({ word: watched }));
		expect(parse(parser, ['g', 'x'])).toMatchObject({ success: true });
		await suggest(parser, ['g', '']);
		expect(seen).toEqual([['g'], ['g']]);
	});
});

describe('a help page', () => {
	test('drops the positional sequenced before the commands from the page of a command under them', async () => {
		const verbs = or(
			command('show', object({})),
			command('task', object({})),
		);
		const operand = optional(argument(string({ metavar: 'SPEC' })));
		const fields = object({ operand, verb: verbs });
		const spec = command(
			'spec',
			overriding(fields, {
				usage: [
					{
						type: 'sequence',
						terms: [...operand.usage, ...verbs.usage],
					},
				],
			}) as Parser<Mode, unknown, unknown>,
		);
		expect(metavars((await getDocPage(spec, ['spec']))?.usage)).toEqual(
			['SPEC'],
		);
		expect(
			metavars((await getDocPage(spec, ['spec', 'task']))?.usage),
		).toEqual([]);
	});
});

describe("an or's state", () => {
	test('is an array once a member is read, and none before', () => {
		const verbs = or(
			command('show', object({})),
			command('task', object({})),
		);
		expect(Array.isArray(verbs.initialState)).toBe(false);
		const result = verbs.parse({
			buffer: ['show'],
			state: verbs.initialState,
			optionsTerminated: false,
			usage: verbs.usage,
		});
		expect(result.success && Array.isArray(result.next.state)).toBe(
			true,
		);
	});
});

describe('an argument', () => {
	test('takes the word after a --, and terminates the options as it does', () => {
		const result = word().parse({
			buffer: ['--', '--x', 'more'],
			state: undefined,
			optionsTerminated: false,
			usage: [],
		});
		expect(result).toMatchObject({
			success: true,
			consumed: ['--', '--x'],
			next: { buffer: ['more'], optionsTerminated: true },
		});
	});
});

describe('a descriptor copy', () => {
	test("keeps every key of a dependency's argument, its metadata among them", () => {
		const parser = optional(
			argument(dependency(string({ metavar: 'SPEC' }))),
		);
		const copy = copyOf(parser);
		expect(Reflect.ownKeys(copy)).toEqual(Reflect.ownKeys(parser));
		expect(Reflect.ownKeys(copy)).toContain('dependencyMetadata');
	});
});
