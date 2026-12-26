import { describe, expect, test } from 'bun:test';
import { stripVTControlCharacters } from 'node:util';

import { Box, renderToString, Text } from 'ink';
import type { ReactNode } from 'react';

import { drive, open, shown } from '../../testing/index.ts';
import { Hints } from '../atoms/Hints.tsx';
import {
	useWizard,
	wizardKeys,
	wizardOf,
	wizardStep,
} from '../hooks/useWizard.ts';
import type { WizardKeys, WizardState } from '../hooks/useWizard.ts';
import { dispatchKeys, hintsOf, STOP } from '../keys.ts';
import type { KeyPress, KeyTable } from '../keys.ts';
import { presentView } from '../screen.ts';
import type { Exit } from '../screen.ts';
import { Wizard } from '../Wizard.tsx';

interface Answers {
	readonly name: string;
	readonly port: number;
	readonly mode: string;
}

/** What a wizard's end reports: its answers, or that it was left. */
type Ended = Answers | 'cancelled';

/** Narrower than every title and every step's row. */
const NARROW = 9;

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

const STEPS = [
	step({
		id: 'name',
		title: 'Name',
		open: () => '',
		keys: ({ next }) => typing(next),
		render: ({ answer, part }) => drawing(answer ?? 'unset', part),
	}),
	step({
		id: 'port',
		title: 'Port',
		open: () => '',
		keys: ({ next }) => typing(text => next(Number(text))),
		render: ({ answer, answers, part }) =>
			drawing(`${answer ?? 'unset'} for ${answers.name}`, part),
	}),
	step({
		id: 'mode',
		title: 'Mode',
		open: ({ answer }) => answer ?? '',
		keys: ({ next }) => typing(next, true),
		render: ({ answer, part }) => drawing(answer ?? 'unset', part),
	}),
];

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

const linesOf = (state: WizardState<Answers>, columns = 40): string[] =>
	stripVTControlCharacters(
		renderToString(
			<Wizard
				steps={STEPS}
				state={state}
			/>,
			{ columns },
		),
	).split('\n');

/** The wizard alone on a screen, its hint line under it. */
function Asking({
	onEnd,
}: {
	readonly onEnd: (how: Ended) => void;
}): ReactNode {
	const keys: WizardKeys<Answers> = {
		onDone: onEnd,
		onCancel: () => onEnd('cancelled'),
	};
	const state = useWizard(STEPS, keys);
	return (
		<Box flexDirection='column'>
			<Wizard
				steps={STEPS}
				state={state}
			/>
			<Hints hints={hintsOf(wizardKeys(STEPS, keys)(state))} />
		</Box>
	);
}

const ask = (keys: string) =>
	drive(
		open((stdin, stdout) =>
			presentView({
				io: { stdin, stdout, stderr: stdout },
				refusal: 'needs a terminal',
				view: () => Promise.resolve(Asking),
				props: (exit: Exit<Ended>) => ({
					onEnd: how => exit.done(how),
				}),
			}),
		),
		[shown('Name (1 of 3)', keys)],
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

	test('cuts its title and leaves the step’s row to the step, neither wider than the screen', () => {
		const lines = linesOf(wizardOf(STEPS, { name: 'ada' }), NARROW);
		expect(lines).toEqual(['Name (1 …', 'was ada …']);
		for (const line of lines)
			expect(Bun.stringWidth(line)).toBeLessThanOrEqual(NARROW);
	});

	test('answers through its hook on a screen, a burst typed ahead reaching each step in turn', async () => {
		const { result, screen } = await ask('ada\r80\rfast\rq');
		expect(result).toEqual({ name: 'ada', port: 80, mode: 'fast' });
		expect(screen).toContain('esc cancels');
	});

	test('cancels through its hook on a screen', async () => {
		const { result } = await ask('\u001b');
		expect(result).toBe('cancelled');
	});
});
