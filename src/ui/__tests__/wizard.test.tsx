import { describe, expect, test } from 'bun:test';
import { stripVTControlCharacters } from 'node:util';

import { Box, renderToString, Text } from 'ink';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { again, drive, open, shown } from '../../testing/index.ts';
import type { Step } from '../../testing/index.ts';
import { Hints } from '../atoms/Hints.tsx';
import { useHelp } from '../hooks/useHelp.ts';
import {
	useWizard,
	wizardKeys,
	wizardOf,
	wizardStep,
} from '../hooks/useWizard.ts';
import type {
	WizardKeys,
	WizardState,
	WizardStep,
} from '../hooks/useWizard.ts';
import {
	dispatchKeys,
	helpOf,
	hintsOf,
	hintsWithin,
	STOP,
} from '../keys.ts';
import type { KeyPress, KeyTable } from '../keys.ts';
import { presentView } from '../screen.ts';
import type { Exit } from '../screen.ts';
import { useTheme } from '../theme.tsx';
import { Wizard } from '../Wizard.tsx';

interface Answers {
	readonly name: string;
	readonly port: number;
	readonly mode: string;
}

/** What a wizard's end reports: its answers, or that it was left. */
type Ended = Answers | 'cancelled';

/** Widths from under the step count's own to past a long title's. */
const WIDTHS = [4, 9, 12, 30, 80];

const LONG =
	'Which environment should this service be deployed to first?';

const ENTER: KeyPress = { key: 'enter' };

const ESC: KeyPress = { key: 'esc' };

const step = wizardStep<Answers>();

const typed = (text: string): KeyPress[] =>
	Array.from(text, each => ({ text: each }));

/**
 * A step's keys over the text typed so far: enter answers it, leaving
 * the rest of the burst unread where `stops`, and esc clears the text,
 * listed only while there is some.
 */
const typing =
	(next: (text: string) => void, stops = false): KeyTable<string> =>
	draft => [
		{
			keys: ['typed'],
			does: 'types',
			act: (now, press) => ('text' in press ? now + press.text : now),
		},
		{
			keys: ['enter'],
			does: 'answers',
			act: now => {
				next(now);
				return stops ? STOP : now;
			},
		},
		...(draft === ''
			? []
			: [{ keys: ['esc'], does: 'clears', act: () => '' }]),
	];

const drawing = (was: string, now: string): ReactNode => (
	<Text wrap='truncate-end'>{`was ${was} · now [${now}]`}</Text>
);

const NAME = step({
	id: 'name',
	title: 'Name',
	open: () => '',
	keys: ({ next }) => typing(next),
	render: ({ answer, part }) => drawing(answer ?? 'unset', part),
});

const PORT = step({
	id: 'port',
	title: 'Port',
	open: () => '',
	keys: ({ next }) => typing(text => next(Number(text))),
	render: ({ answer, answers, part }) =>
		drawing(`${answer ?? 'unset'} for ${answers.name}`, part),
});

const MODE = step({
	id: 'mode',
	title: 'Mode',
	open: ({ answer }) => answer ?? '',
	keys: ({ next }) => typing(next, true),
	render: ({ answer, part }) => drawing(answer ?? 'unset', part),
});

const STEPS = [NAME, PORT, MODE];

/** The steps, the first under a title longer than most screens. */
const LONG_STEPS = [{ ...NAME, title: LONG }, PORT, MODE];

interface Ends {
	readonly keys: WizardKeys<Answers>;
	readonly done: Answers[];
	readonly cancelled: () => number;
}

function ends(): Ends {
	const done: Answers[] = [];
	let cancelled = 0;
	return {
		keys: {
			onDone: answers => done.push(answers),
			onCancel: () => {
				cancelled += 1;
			},
		},
		done,
		cancelled: () => cancelled,
	};
}

const linesOf = (
	state: WizardState<Answers>,
	columns = 40,
	steps: readonly WizardStep<Answers>[] = STEPS,
): string[] =>
	stripVTControlCharacters(
		renderToString(
			<Wizard
				steps={steps}
				state={state}
			/>,
			{ columns },
		),
	).split('\n');

interface AskingProps {
	readonly onEnd: (how: Ended) => void;
	readonly steps?: readonly WizardStep<Answers>[];
	readonly answers?: Partial<Answers>;
}

/** The wizard alone on a screen, its hint line or its ? list under it. */
function Asking({
	onEnd,
	steps = STEPS,
	answers,
}: AskingProps): ReactNode {
	const help = useHelp();
	const { state, bindings } = useWizard(
		steps,
		{ onDone: onEnd, onCancel: () => onEnd('cancelled') },
		{ answers, help },
	);
	return (
		<Box flexDirection='column'>
			<Wizard
				steps={steps}
				state={state}
			/>
			{help.open ? (
				<Text>{`keys open: ${helpOf(bindings).join(' | ')}`}</Text>
			) : (
				<Hints hints={hintsOf(bindings)} />
			)}
		</Box>
	);
}

const ask = (
	steps: readonly Step[],
	given: Omit<AskingProps, 'onEnd'> = {},
) =>
	drive(
		open((stdin, stdout) =>
			presentView({
				io: { stdin, stdout, stderr: stdout },
				refusal: 'needs a terminal',
				view: () => Promise.resolve(Asking),
				props: (exit: Exit<Ended>) => ({
					...given,
					onEnd: how => exit.done(how),
				}),
			}),
		),
		steps,
	);

describe('a wizard keeps answers going back', () => {
	test('hands a step its earlier answer, keeps the others, and answers every step by id once', () => {
		const { keys, done, cancelled } = ends();
		const table = wizardKeys(STEPS, keys);

		const press = (
			state: WizardState<Answers>,
			...presses: readonly (KeyPress | readonly KeyPress[])[]
		) => dispatchKeys(table, state, presses.flat()).state;

		const third = press(
			wizardOf(STEPS),
			typed('ada'),
			ENTER,
			typed('80'),
			ENTER,
		);
		expect(linesOf(third)).toEqual([
			'Mode (3 of 3)',
			'was unset · now []',
		]);

		const second = press(third, ESC);
		expect(linesOf(second)).toEqual([
			'Port (2 of 3)',
			'was 80 for ada · now []',
		]);

		const first = press(second, ESC);
		expect(linesOf(first)).toEqual([
			'Name (1 of 3)',
			'was ada · now []',
		]);

		const again = press(first, typed('bo'), ENTER);
		expect(linesOf(again)).toEqual([
			'Port (2 of 3)',
			'was 80 for bo · now []',
		]);
		expect(done).toEqual([]);

		const over = press(again, typed('81'), ENTER, typed('fast'), ENTER);
		expect(done).toEqual([{ name: 'bo', port: 81, mode: 'fast' }]);
		expect(table(over)).toEqual([]);
		expect(press(over, ENTER, ESC)).toBe(over);
		expect(done).toHaveLength(1);
		expect(cancelled()).toBe(0);
	});

	test('still draws its last step once it is over, with the state that step answered from', () => {
		const over = dispatchKeys(
			wizardKeys(STEPS, ends().keys),
			wizardOf(STEPS, { name: 'ada', port: 80 }),
			[ENTER, ENTER, ...typed('fast'), ENTER],
		).state;
		expect(over.over).toBe(true);
		expect(over.part).toBe('fast');
		expect(linesOf(over)).toEqual([
			'Mode (3 of 3)',
			'was fast · now [fast]',
		]);
	});

	test('cancels on esc at the first step and goes back on esc at a later one, saying which in the hint', () => {
		const { keys, done, cancelled } = ends();
		const table = wizardKeys(STEPS, keys);
		const first = wizardOf(STEPS);
		const second = dispatchKeys(table, first, [
			...typed('ada'),
			ENTER,
		]).state;

		expect(hintsOf(table(first))).toContainEqual(['esc', 'cancels']);
		expect(hintsOf(table(second))).toContainEqual(['esc', 'back']);
		expect(helpOf(table(second))).toContainEqual([
			'esc',
			'goes back a step, keeping every answer but not what this step holds unanswered',
		]);
		expect(hintsWithin(table(second), 10)).toContainEqual([
			'esc',
			'back',
		]);

		const back = dispatchKeys(table, second, [ESC]).state;
		expect(back.at).toBe('name');
		expect(cancelled()).toBe(0);

		const left = dispatchKeys(table, back, [ESC, ESC, ENTER]).state;
		expect(cancelled()).toBe(1);
		expect(table(left)).toEqual([]);
		expect(done).toEqual([]);
	});

	test('leaves esc to a step that lists it, and names only the step’s', () => {
		const { keys, cancelled } = ends();
		const table = wizardKeys(STEPS, keys);
		const drafted = dispatchKeys(table, wizardOf(STEPS), typed('ad'));

		expect(hintsOf(table(drafted.state))).toEqual([
			['type', 'types'],
			['enter', 'answers'],
			['esc', 'clears'],
		]);
		const cleared = dispatchKeys(table, drafted.state, [ESC]).state;
		expect(cleared.part).toBe('');
		expect(cleared.at).toBe('name');
		expect(cancelled()).toBe(0);
	});

	test('hands a step a way back for a component that takes esc in every state, as a select does', () => {
		let cancelled = 0;

		/** A pick that answers once: enter picks, esc cancels, then no key. */
		const picking =
			(pick: () => void, cancel: () => void): KeyTable<boolean> =>
			answered =>
				answered
					? []
					: [
							{
								keys: ['enter'],
								does: 'picks',
								act: () => {
									pick();
									return true;
								},
							},
							{
								keys: ['esc'],
								does: 'cancels',
								act: () => {
									cancel();
									return true;
								},
							},
						];

		const picked = (id: 'name' | 'mode') =>
			step({
				id,
				title: id,
				open: () => false,
				keys: ({ next, back }) => picking(() => next(id), back),
				render: () => null,
			});

		const steps = [picked('name'), picked('mode')];
		const table = wizardKeys(steps, {
			onDone: () => {},
			onCancel: () => {
				cancelled += 1;
			},
		});
		const second = dispatchKeys(table, wizardOf(steps), [ENTER]).state;
		expect(second.at).toBe('mode');

		const first = dispatchKeys(table, second, [ESC]).state;
		expect(first).toMatchObject({
			at: 'name',
			part: false,
			over: false,
		});
		expect(cancelled).toBe(0);

		expect(dispatchKeys(table, first, [ESC]).state.over).toBe(true);
		expect(cancelled).toBe(1);
	});

	test('moves only on the answer of the act that gave it, however often one table acts', () => {
		const { keys, done } = ends();
		const state = wizardOf(STEPS);
		const [types, answers] = wizardKeys(STEPS, keys)(state);

		expect(answers?.act(state, ENTER)).toMatchObject({ at: 'port' });
		expect(types?.act(state, { text: 'a' })).toMatchObject({
			at: 'name',
			part: 'a',
		});
		expect(done).toEqual([]);
	});

	test('answers the steps listed alone, and goes to a step a changed list left unanswered', () => {
		const done: Pick<Answers, 'name' | 'mode'>[] = [];
		const two = [NAME, MODE];

		const onCancel = (): void => {};

		// @ts-expect-error a list without the port step answers no port
		wizardKeys(two, ends().keys);

		const table = wizardKeys(two, {
			onDone: answers => done.push(answers),
			onCancel,
		});
		const last = dispatchKeys(table, wizardOf(two), [
			...typed('ada'),
			ENTER,
		]).state;
		expect(last.at).toBe('mode');

		const grown = dispatchKeys(
			wizardKeys([PORT, MODE], { onDone: () => {}, onCancel }),
			last,
			[...typed('fast'), ENTER],
		).state;
		expect(grown).toMatchObject({ at: 'port', over: false });

		dispatchKeys(table, last, [...typed('fast'), ENTER]);
		expect(done).toEqual([{ name: 'ada', mode: 'fast' }]);
	});

	test('reads an answer as its own member, not one every object has', () => {
		interface Named {
			readonly constructor: string;
		}

		const seen: unknown[] = [];
		const steps = [
			wizardStep<Named>()({
				id: 'constructor',
				title: 'Constructor',
				open: ({ answer }) => seen.push(answer),
				keys: () => () => [],
				render: () => null,
			}),
		];
		wizardOf(steps);
		expect(seen).toEqual([undefined]);
	});

	test('opens on the first step, with the answers it is started from', () => {
		const started = wizardOf(STEPS, { mode: 'slow' });
		expect(started.at).toBe('name');
		const third = dispatchKeys(
			wizardKeys(STEPS, ends().keys),
			started,
			[...typed('ada'), ENTER, ...typed('80'), ENTER],
		).state;
		expect(linesOf(third)).toEqual([
			'Mode (3 of 3)',
			'was slow · now [slow]',
		]);
	});

	test('over no steps is on none, lists no key and draws nothing', () => {
		const none = wizardOf<Answers>([]);
		expect(none).toEqual({
			at: undefined,
			answers: {},
			part: undefined,
			over: false,
		});
		expect(wizardKeys<Answers>([], ends().keys)(none)).toEqual([]);
		expect(linesOf(none, 40, [])).toEqual(['']);
	});

	test('cuts its title and keeps the step’s number, no row wider than the screen', () => {
		expect(linesOf(wizardOf(STEPS), 12)).toEqual([
			'Na… (1 of 3)',
			'was unset ·…',
		]);

		const long = wizardOf(LONG_STEPS);
		expect(linesOf(long, 30, LONG_STEPS)[0]).toBe(
			'Which environment sh… (1 of 3)',
		);
		expect(linesOf(long, 80, LONG_STEPS)[0]).toBe(`${LONG} (1 of 3)`);
	});

	test.each(WIDTHS)('draws no row wider than %d columns', columns => {
		for (const line of linesOf(
			wizardOf(LONG_STEPS),
			columns,
			LONG_STEPS,
		))
			expect(Bun.stringWidth(line)).toBeLessThanOrEqual(columns);
	});
});

describe('a wizard keeps answers going back, alone on a screen', () => {
	test('answers through its hook, a burst typed ahead reaching each step in turn', async () => {
		const { result, screen } = await ask([
			shown('Name (1 of 3)', 'ada\r80\rfast\rq'),
		]);
		expect(result).toEqual({ name: 'ada', port: 80, mode: 'fast' });
		expect(screen).toContain('esc cancels');
	});

	test('starts from the answers its hook is given, and its ? list names the way back', async () => {
		const { result, screen } = await ask(
			[
				shown('Name (1 of 3)', 'ada\r'),
				shown('Port (2 of 3)', '?'),
				shown('keys open', '\u001b'),
				again('esc back', '80\r\r'),
			],
			{ answers: { mode: 'slow' } },
		);
		expect(result).toEqual({ name: 'ada', port: 80, mode: 'slow' });
		expect(screen).toContain('not what this step holds unanswered');
	});

	test('opens its first step once, and mounts each step’s drawing anew, hooks and all', async () => {
		let opened = 0;

		const steps = [
			step({
				id: 'name',
				title: 'Name',
				open: () => {
					opened += 1;
					return '';
				},
				keys: ({ next }) => typing(next),
				render: ({ part }) => {
					const [mounted] = useState('name');
					return <Text>{`mounted ${mounted} [${part}]`}</Text>;
				},
			}),
			step({
				id: 'mode',
				title: 'Mode',
				open: () => '',
				keys: ({ next }) => typing(next),
				render: () => {
					const { separator } = useTheme();
					const [mounted] = useState('mode');
					return <Text>{`mounted ${mounted}${separator}`}</Text>;
				},
			}),
		];

		const { result, screen } = await ask(
			[
				shown('mounted name []', 'a'),
				shown('mounted name [a]', 'd'),
				shown('mounted name [ad]', '\r'),
				shown('mounted mode', 'x\r'),
			],
			{ steps },
		);
		expect(result).toMatchObject({ name: 'ad', mode: 'x' });
		expect(screen).not.toContain('mounted name ·');
		expect(opened).toBe(1);
	});
});
