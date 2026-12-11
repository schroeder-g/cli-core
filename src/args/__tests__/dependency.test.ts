import { describe, expect, test } from 'bun:test';

import {
	choice,
	dependency,
	isDependencySource,
	object,
	option,
	parse,
	string,
	suggest,
} from '../index.ts';

const ZONES: Readonly<Record<string, readonly string[]>> = {
	eu: ['eu-west', 'eu-north'],
	us: ['us-east'],
};

const region = dependency(string({ metavar: 'REGION' }));

const parser = object({
	region: option('--region', region),
	zone: option(
		'--zone',
		region.deriveSync({
			metavar: 'ZONE',
			defaultValue: () => 'eu',
			factory: scope => choice([...(ZONES[scope] ?? [])]),
		}),
	),
});

describe('dependency', () => {
	test('is Optique’s, from /args', () => {
		expect(isDependencySource(region)).toBe(true);
	});

	test('a derived value parses and completes by the value it depends on', async () => {
		const result = await parse(parser, [
			'--region',
			'us',
			'--zone',
			'us-east',
		]);
		expect(result.success && result.value).toEqual({
			region: 'us',
			zone: 'us-east',
		});
		expect(
			(await suggest(parser, ['--region', 'us', '--zone', ''])).map(
				suggestion =>
					suggestion.kind === 'literal' ? suggestion.text : '',
			),
		).toEqual(['us-east']);
	});
});
