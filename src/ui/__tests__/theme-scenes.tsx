import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { renderToString, Text } from 'ink';
import type { ReactNode } from 'react';

import { LogFollower } from '../../process/follower.ts';
import { Checkbox } from '../atoms/Checkbox.tsx';
import { Hints } from '../atoms/Hints.tsx';
import { Link } from '../atoms/Link.tsx';
import { Notice } from '../atoms/Notice.tsx';
import { OneLine } from '../atoms/OneLine.tsx';
import { Pane } from '../atoms/Pane.tsx';
import { Status } from '../atoms/Status.tsx';
import { Title } from '../atoms/Title.tsx';
import { ChecklistView } from '../ChecklistView.tsx';
import { Frame } from '../Frame.tsx';
import type { Tone } from '../glyphs.ts';
import type { Hint } from '../hints.ts';
import { LogViewer } from '../LogViewer.tsx';
import { Columns } from '../molecules/Columns.tsx';
import { KeyHelp } from '../molecules/KeyHelp.tsx';
import { Labeled } from '../molecules/Labeled.tsx';
import { Painted } from '../molecules/Painted.tsx';
import { PointedWindow } from '../molecules/PointedWindow.tsx';
import { QueryLine } from '../molecules/QueryLine.tsx';
import { Row } from '../molecules/Row.tsx';
import { StatusRow } from '../molecules/StatusRow.tsx';
import { PickView } from '../PickView.tsx';

/** The columns every scene is drawn at. */
const COLUMNS = 80;

export const TONES: readonly Tone[] = [
	'busy',
	'ready',
	'failed',
	'idle',
	'ended',
	'done',
	'skipped',
];

const HINTS: readonly Hint[] = [
	['↑↓ j k', 'move'],
	['enter', 'runs'],
	['q', 'quits'],
];

const TEN = Array.from({ length: 10 }, (_, at) => `line ${at}`);

/** Seven sources, so the seventh takes the first one's colour again. */
const SOURCES = ['api', 'web', 'db', 'cache', 'queue', 'mail', 'cron'];

const nothing = (): undefined => undefined;

/**
 * A follower over a log per source, read once, in a directory of its
 * own.
 */
function followed<T>(draw: (logs: LogFollower) => T): T {
	const dir = mkdtempSync(join(tmpdir(), 'cli-core-theme-scenes-'));
	try {
		const sources = SOURCES.map(name => ({
			name,
			file: join(dir, `${name}.log`),
		}));
		for (const { name, file } of sources)
			writeFileSync(
				file,
				`12:00:01 info GET /${name} 200\n12:00:02 error ${name} failed\n`,
			);
		const logs = new LogFollower(() => sources);
		logs.read();
		return draw(logs);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

const logViewer = (logs: LogFollower): ReactNode => (
	<LogViewer
		logs={logs}
		title='nt logs'
		sub='every run'
		onBack={nothing}
	/>
);

/** What existed before the theme, each drawn as a program draws it. */
const BEFORE: Readonly<Record<string, () => ReactNode>> = {
	'Checkbox checked': () => <Checkbox checked />,
	'Checkbox unchecked': () => <Checkbox checked={false} />,
	Hints: () => <Hints hints={HINTS} />,
	Link: () => (
		<Link
			label='docs'
			url='https://example.com/docs'
		/>
	),
	'Notice warning': () => <Notice text='the server did not answer' />,
	'Notice info': () => (
		<Notice
			text='copied'
			tone='info'
		/>
	),
	OneLine: () => (
		<OneLine>
			<Text>alpha beta</Text>
		</OneLine>
	),
	Pane: () => (
		<Pane>
			<Text>inside</Text>
		</Pane>
	),
	...Object.fromEntries(
		TONES.map(tone => [
			`Status ${tone}`,
			() => (
				<Status
					tone={tone}
					label={tone}
					width={8}
				/>
			),
		]),
	),
	Title: () => (
		<Title
			name='nt up'
			sub='every service'
		/>
	),
	Columns: () => (
		<Columns
			names={['aa', 'bbbb', 'c', 'dd', 'eee']}
			width={10}
		/>
	),
	KeyHelp: () => <KeyHelp keys={HINTS} />,
	Labeled: () => (
		<Labeled
			dim
			label='port'
			width={6}
		>
			<Text>8080</Text>
		</Labeled>
	),
	Painted: () => (
		<Painted
			segments={[
				{ text: 'GET ', style: { color: 'magenta' } },
				{ text: '/health ', style: {} },
				{ text: '200', style: { color: 'green', bold: true } },
			]}
		/>
	),
	'PointedWindow counted': () => (
		<PointedWindow
			head={['name']}
			lines={TEN}
			at={2}
			height={6}
			empty='nothing'
		/>
	),
	'PointedWindow unpointed': () => (
		<PointedWindow
			lines={TEN.slice(0, 3)}
			at={-1}
			height={6}
			empty='nothing'
		/>
	),
	'PointedWindow empty': () => (
		<PointedWindow
			lines={[]}
			at={-1}
			height={6}
			empty='nothing'
		/>
	),
	QueryLine: () => <QueryLine query='ab' />,
	'Row on': () => (
		<Row
			on
			prefix={<Checkbox checked />}
			name='api'
			nameWidth={5}
			kind='worker'
			kindWidth={8}
		>
			<Text>after</Text>
		</Row>
	),
	'Row off': () => (
		<Row
			on={false}
			name='api'
			nameWidth={5}
			kind='worker'
			kindWidth={8}
		/>
	),
	'StatusRow on': () => (
		<StatusRow
			on
			name='api'
			nameWidth={5}
			kind='worker'
			kindWidth={8}
			tone='failed'
			state='down'
			stateWidth={6}
			bright
		>
			exited 1
		</StatusRow>
	),
	'StatusRow off': () => (
		<StatusRow
			on={false}
			name='web'
			nameWidth={5}
			kind='site'
			kindWidth={8}
			tone='ready'
			state='up'
			stateWidth={6}
			bright={false}
		>
			port 8080
		</StatusRow>
	),
	'Frame with a bar': () => (
		<Frame
			title='nt notes'
			sub='which note'
			bar={<QueryLine query='al' />}
			notice='the query keeps no row'
			hints={HINTS}
		>
			{rows => <Text>{`${rows} rows`}</Text>}
		</Frame>
	),
	'Frame with its help open': () => (
		<Frame
			title='nt notes'
			hints={HINTS}
			help={HINTS}
		>
			{() => <Text>hidden</Text>}
		</Frame>
	),
	ChecklistView: () => (
		<ChecklistView
			title='deps'
			sub='what to start'
			items={[
				{ name: 'store', kind: 'data' },
				{ name: 'api', kind: 'service' },
			]}
			initial={() => new Set(['api'])}
			detail={(item, on) => <Text>{on ? 'pointed' : item.name}</Text>}
			onQuit={nothing}
			onConfirm={nothing}
		/>
	),
	'ChecklistView empty': () => (
		<ChecklistView
			title='deps'
			items={[]}
			initial={() => new Set()}
			empty='nothing to start'
			onQuit={nothing}
			onConfirm={nothing}
		/>
	),
	PickView: () => (
		<PickView
			title='nt notes show'
			sub='which note'
			header={['note', 'what']}
			rows={[
				{ word: 'alpha', cells: ['alpha', 'the first'] },
				{ word: 'beta', cells: ['beta', 'the second'] },
			]}
			onPick={nothing}
			onCancel={nothing}
		/>
	),
	LogViewer: () => followed(logViewer),
	'LogViewer filtered': () =>
		followed(logs => {
			logs.toggle('web');
			logs.setPattern('failed');
			return logViewer(logs);
		}),
};

const drawn = (
	scenes: Readonly<Record<string, () => ReactNode>>,
): Record<string, string> =>
	Object.fromEntries(
		Object.entries(scenes).map(([name, scene]) => [
			name,
			renderToString(scene(), { columns: COLUMNS }),
		]),
	);

/** Every scene's drawing, by the scenes' group and then its name. */
export interface Drawings {
	readonly before: Readonly<Record<string, string>>;
}

/**
 * Every scene as a terminal with colours shows it, control characters
 * kept. Ink writes no colour off a terminal and fixes that when it
 * loads, so the scenes are drawn in a process told to colour.
 */
export function drawings(): Drawings {
	const { stdout, stderr, exitCode } = Bun.spawnSync(
		['bun', import.meta.path],
		{ env: { PATH: process.env.PATH, FORCE_COLOR: '3' } },
	);
	if (exitCode !== 0) throw new Error(stderr.toString());
	return JSON.parse(stdout.toString()) as Drawings;
}

if (import.meta.main) {
	const all: Drawings = { before: drawn(BEFORE) };
	console.log(JSON.stringify(all));
}
