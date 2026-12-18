import { afterEach, describe, expect, test } from 'bun:test';
import { message } from '@optique/core/message';
import { runAsync } from '@optique/run';
import type { RunOptions } from '@optique/run';

import { HELP_FLAGS } from '../argv.ts';
import { landing } from '../tree/landing.ts';
import { Exit } from '../exit.ts';
import { pageAcross } from '../help/operand-help.ts';
import { COMMANDS_SECTION, FLAGS_SECTION } from '../tree/synopsis.ts';
import { operandProgram } from './operands.ts';

const fx = operandProgram();

const program = fx.build();

const columns = process.env.COLUMNS;

afterEach(() => {
	if (columns === undefined) delete process.env.COLUMNS;
	else process.env.COLUMNS = columns;
});

const optionsOf = (colors: boolean | undefined): RunOptions => ({
	programName: 'fx',
	colors,
	showDefault: true,
	footer: message`Closing words.`,
	help: {
		command: { group: COMMANDS_SECTION },
		option: { names: HELP_FLAGS, group: FLAGS_SECTION },
	},
});

/** The page Optique prints for `path`'s help under `options`. */
async function optiquePage(
	options: RunOptions,
	path: readonly string[],
) {
	let page = '';
	try {
		await runAsync(program, {
			...options,
			args: [...path, '--help'],
			stdout: text => {
				page += text;
			},
			onExit: code => {
				throw new Exit(code);
			},
		});
	} catch (error) {
		if (!(error instanceof Exit)) throw error;
	}
	return page;
}

describe('a help page cli-core renders', () => {
	test.each([
		[['dev']],
		[['dev', 'start']],
		[['dev', 'stop']],
		[['doctor']],
		[['spec']],
	])(
		'is the page Optique prints at %p, past no ancestor operand, in any colour and width',
		async path => {
			for (const width of [undefined, '44'])
				for (const colors of [undefined, false, true]) {
					if (width === undefined) delete process.env.COLUMNS;
					else process.env.COLUMNS = width;
					const options = optionsOf(colors);
					const page = await optiquePage(options, path);
					expect(page).toContain('Usage:');
					if (width !== undefined)
						expect(page.split('\n')[1]).toMatch(/^ {7}/);
					if (colors === true) expect(page).toContain('\u001b[');
					expect({ width, colors, page }).toEqual({
						width,
						colors,
						page: await pageAcross(
							options,
							program,
							landing(fx.commands, path),
						),
					});
				}
		},
	);
});
