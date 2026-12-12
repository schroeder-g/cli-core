import { describe, expect, test } from 'bun:test';

import { config } from '../../core/__tests__/fixture.ts';
import { commands } from '../../core/program.ts';
import { hermetic, runCaptured } from '../../testing/index.ts';
import { message, object, resolvedArgument, string } from '../index.ts';

const { leaf, program } = commands(config).over();

const opts = { load: hermetic(config) };

const nt = program({
	name: 'nt',
	commands: [
		leaf({
			name: 'show',
			description: 'Show a note.',
			args: object({
				name: resolvedArgument(string(), {
					metavar: 'NAME',
					description: message`The note.`,
					resolver: async () => ({ word: 'a', completes: false }),
				}),
			}),
			plan: () => ({ steps: [] }),
		}),
	],
	session: () => ({ context: base => base }),
});

describe('a resolved argument', () => {
	test('shows in help as optional, saying how it is found when left out', async () => {
		const { code, stdout } = await runCaptured(
			nt.run,
			['show', '--help'],
			opts,
		);
		expect(code).toBe(0);
		expect(stdout).toStartWith('Usage: nt show ');
		expect(stdout.split('\n')[0]).toEndWith(' [NAME]');
		expect(stdout).toMatch(
			/\n {2}NAME +The note\. \[resolved when left out\]\n/,
		);
	});
});
