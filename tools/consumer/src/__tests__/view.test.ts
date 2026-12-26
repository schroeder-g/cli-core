import { expect, test } from 'bun:test';

import { presentView } from '@four7/cli-core/screen';
import type { Exit } from '@four7/cli-core/screen';
import { drive, open, shown } from '@four7/cli-core/testing';

import { View } from '../View.tsx';

const DOWN = '\u001b[B';

const ENTER = '\r';

const ESC = '\u001b';

test('the view draws a select, then a dialog over what it picked', async () => {
	let ended = 0;
	const { screen } = await drive(
		open(
			(stdin, stdout) =>
				presentView({
					io: { stdin, stdout, stderr: stdout },
					refusal: 'the view needs a terminal.',
					view: () => Promise.resolve(View),
					props: (exit: Exit<void>) => ({
						onDone: () => {
							ended += 1;
							exit.done();
						},
					}),
				}),
			{ columns: 60, rows: 24 },
		),
		[
			shown('▸ To do  still open', DOWN),
			shown('▸ Ideas', ENTER),
			shown('Clear Ideas?', ESC),
			shown('enter picks', ENTER),
			shown('enter clears them · esc goes back', ENTER),
		],
	);
	expect(screen).toContain('  Done');
	expect(screen).toContain('↑↓ moves · enter picks · q quits');
	expect(screen).toContain('Every note of that kind goes.');
	expect(ended).toBe(1);
});
