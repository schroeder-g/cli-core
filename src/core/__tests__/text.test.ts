import { describe, expect, test } from 'bun:test';

import {
	escapeHidden,
	padColumns,
	sizeRows,
	visibleText,
	widthOf,
} from '../text.ts';

const HIDDEN = [
	0x80, 0x9b, 0x9f, 0xad, 0x34f, 0x61c, 0x115f, 0x180e, 0x200b, 0x200e,
	0x200f, 0x2028, 0x2029, 0x202a, 0x202e, 0x2060, 0x2066, 0x2069,
	0x3164, 0xfe00, 0xfeff, 0xfff9, 0x1d173, 0xe0001, 0xe0041, 0xe01ef,
];

const SHOWN = [0x20, 0x7e, 0xa0, 0xe9, 0x905, 0x2030, 0x20e3, 0x1f600];

const named = (codes: readonly number[]): [string, number][] =>
	codes.map(code => [code.toString(16).padStart(4, '0'), code]);

describe('visibleText', () => {
	test('writes a C0 control character and DEL as \\xNN', () => {
		expect(visibleText('a\u001b[31mb\u0007c\u007f')).toBe(
			'a\\x1b[31mb\\x07c\\x7f',
		);
	});

	test.each(named(HIDDEN))(
		'writes U+%s, which a terminal acts on or does not show, as \\u{…}',
		(hex, code) => {
			expect(visibleText(`a${String.fromCodePoint(code)}b`)).toBe(
				`a\\u{${hex}}b`,
			);
		},
	);

	test.each(named(SHOWN))('shows U+%s as it is', (_, code) => {
		const text = `a${String.fromCodePoint(code)}b`;
		expect(visibleText(text)).toBe(text);
	});

	test('writes a lone surrogate as \\u{…}, a pair kept as one character', () => {
		expect(visibleText('a\ud800b\u{1f600}\udc00')).toBe(
			'a\\u{d800}b\u{1f600}\\u{dc00}',
		);
	});

	test.each([
		['a warning sign', '\u26a0\ufe0f'],
		['a red heart after a word', 'ok \u2764\ufe0f'],
		['the rainbow flag', '\u{1f3f3}\ufe0f\u200d\u{1f308}'],
		[
			'a technologist with a skin tone',
			'\u{1f469}\u{1f3fd}\u200d\u{1f4bb}',
		],
		['a keycap', '1\ufe0f\u20e3'],
		['a family', '\u{1f468}\u200d\u{1f469}\u200d\u{1f467}'],
		[
			"England's flag",
			'\u{1f3f4}\u{e0067}\u{e0062}\u{e0065}\u{e006e}\u{e0067}\u{e007f}',
		],
		['a heart drawn as text', 'ok \u2764\ufe0e'],
	])('shows %s as it is', (_, text) => {
		expect(visibleText(text)).toBe(text);
	});

	test.each([
		['a selector after a letter', 'a\ufe0f', 'a\\u{fe0f}'],
		['a joiner between letters', 'a\u200db', 'a\\u{200d}b'],
		[
			'a joiner after an emoji',
			'\u26a0\ufe0f\u200d',
			'\u26a0\ufe0f\\u{200d}',
		],
		['a text selector after a digit', '1\ufe0e', '1\\u{fe0e}'],
		[
			'tags after a black flag that make no flag',
			'\u{1f3f4}\u{e0041}\u{e007f}',
			'\u{1f3f4}\\u{e0041}\\u{e007f}',
		],
	])('escapes %s, outside any emoji', (_, text, shown) => {
		expect(visibleText(text)).toBe(shown);
	});

	test('keeps the characters of `keep` as they are', () => {
		expect(
			visibleText('a\tb\nc\u2028d\u202ee', ['\t', '\n', '\u2028']),
		).toBe('a\tb\nc\u2028d\\u{202e}e');
	});
});

describe('escapeHidden', () => {
	test('writes each hidden character by the escape it is given, those of `keep` and an emoji kept', () => {
		expect(
			escapeHidden(
				'a\u009b\tb\u26a0\ufe0f\u200b',
				char => `<${char.codePointAt(0)}>`,
				['\t'],
			),
		).toBe('a<155>\tb\u26a0\ufe0f<8203>');
	});
});

describe('widthOf', () => {
	test.each([
		['ASCII', 'abc', 3],
		['CJK, two columns a character', '日本語', 6],
		[
			'an emoji sequence, two columns',
			'\u{1f469}\u{1f3fd}\u{200d}\u{1f4bb}',
			2,
		],
		['a combining mark, no column', 'e\u{301}', 1],
	])('counts %s in terminal columns', (_, text, width) => {
		expect(widthOf([text, ''], each => each)).toBe(width);
	});
});

describe('padColumns', () => {
	test('pads to a width in terminal columns, a wider text as it is', () => {
		expect(padColumns('日本', 6)).toBe('日本  ');
		expect(padColumns('e\u{301}', 3)).toBe('e\u{301}  ');
		expect(padColumns('日本語', 4)).toBe('日本語');
	});
});

describe('sizeRows', () => {
	test('lines the sizes up in one column under wide names', () => {
		const rows = sizeRows([
			{ name: '日本', bytes: 10, rest: 'a' },
			{ name: 'abcde', bytes: 2048, rest: 'b' },
		]);
		expect(rows).toEqual([
			'日本        10 B  a',
			'abcde     2.0 kB  b',
		]);
		expect(rows.map(row => Bun.stringWidth(row))).toEqual([19, 19]);
	});
});
