import { describe, expect, test } from 'bun:test';

import { parse } from '@optique/core/parser';
import { option } from '@optique/core/primitives';
import { string } from '@optique/core/valueparser';

import { copyOf, overriding } from '../index.ts';

const name = () => option('--name', string({ metavar: 'NAME' }));

describe('copyOf', () => {
	test("keeps every key of a parser, Optique's non-enumerable ones among them", () => {
		const parser = name();
		const copy = copyOf(parser);
		expect(Reflect.ownKeys(copy)).toEqual(Reflect.ownKeys(parser));
		expect(Reflect.ownKeys({ ...parser })).not.toEqual(
			Reflect.ownKeys(parser),
		);
	});

	test('answers a parser that still parses, and still takes modifiers', () => {
		const copy = copyOf(name());
		expect(parse(copy, ['--name', 'a'])).toEqual({
			success: true,
			value: 'a',
		});
		expect(parse(copy.optional(), [])).toEqual({
			success: true,
			value: undefined,
		});
	});
});

describe('overriding', () => {
	test('lays its own members over a copy, leaving the parser as it was', () => {
		const parser = name();
		const own = { priority: parser.priority + 1 };
		const overridden = overriding(parser, own);
		expect(overridden.priority).toBe(parser.priority + 1);
		expect(Reflect.ownKeys(overridden)).toEqual(
			Reflect.ownKeys(parser),
		);
		expect(parse(overridden, ['--name', 'b'])).toEqual({
			success: true,
			value: 'b',
		});
		expect(parser.priority).toBe(own.priority - 1);
	});

	test('answers a copy whose modifiers wrap the copy, its own members included, not the parser it was copied from', () => {
		const renamed = overriding(name(), {
			usage: [{ type: 'option', names: ['--alias'] }],
		});
		expect(renamed.optional().usage).toEqual([
			{ type: 'optional', terms: renamed.usage },
		]);
		expect(renamed.map(String).usage).toEqual(renamed.usage);
	});
});
