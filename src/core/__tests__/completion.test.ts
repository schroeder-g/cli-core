import { describe, expect, test } from 'bun:test';

import { or } from '@optique/core/constructs';

import { copyOf } from '../../args/copy.ts';
import { builders } from '../builders.ts';
import type { Context } from '../command.ts';
import { withGlobals } from '../program.ts';

const { leaf } = builders<Context>();

const nothing = () => ({ steps: [] });

const symbolsOf = (value: object): (string | undefined)[] =>
	Object.getOwnPropertySymbols(value).map(symbol => symbol.description);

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
