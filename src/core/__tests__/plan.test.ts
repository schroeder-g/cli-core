import { describe, expect, test } from 'bun:test';

import { shellLine, shellWord } from '../plan.ts';

describe('shellWord', () => {
	test.each([
		['task-engine', 'task-engine'],
		['--config=x.toml', '--config=x.toml'],
		['a@b%c+d=e:f,g./h_i', 'a@b%c+d=e:f,g./h_i'],
		['a b', "'a b'"],
		["it's", "'it'\\''s'"],
		['', "''"],
		['*', "'*'"],
		['~/x', "'~/x'"],
		['ok \u2764\ufe0f', "'ok \u2764\ufe0f'"],
	])('quotes %p as a shell takes it back', (word, quoted) => {
		expect(shellWord(word)).toBe(quoted);
	});

	test('quotes a word that starts with =, which zsh expands', () => {
		expect(shellWord('=word')).toBe("'=word'");
		expect(shellWord('=')).toBe("'='");
	});

	test.each([
		['a C0 control', 'a\u0007b', "$'a\\x07b'"],
		['an escape sequence', '\u001b[31m', "$'\\e[31m'"],
		['a newline, a tab and a return', 'a\nb\tc\r', "$'a\\nb\\tc\\r'"],
		['a C1 control', 'a\u009bb', "$'a\\xc2\\x9bb'"],
		['a bidi override', 'gnp\u202e.exe', "$'gnp\\xe2\\x80\\xae.exe'"],
		['a zero-width space', 'a\u200bb', "$'a\\xe2\\x80\\x8bb'"],
		['a tag', 'a\u{e0041}', "$'a\\xf3\\xa0\\x81\\x81'"],
		[
			'a quote and a backslash',
			"it's\\\u200b",
			"$'it\\'s\\\\\\xe2\\x80\\x8b'",
		],
	])(
		"writes %s in $'…' as the bytes of its UTF-8",
		(_, word, quoted) => {
			expect(shellWord(word)).toBe(quoted);
		},
	);

	test('keeps an emoji whole and writes a joiner after it that joins nothing', () => {
		expect(shellWord('\u26a0\ufe0f\u200dx')).toBe(
			"$'\u26a0\ufe0f\\xe2\\x80\\x8dx'",
		);
	});
});

describe('shellLine', () => {
	test('quotes each word as it needs', () => {
		expect(shellLine(['zsh', '-c', '=ls', 'a\u202eb'])).toBe(
			"zsh -c '=ls' $'a\\xe2\\x80\\xaeb'",
		);
	});
});
