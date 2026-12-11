import { describe, expect, test } from 'bun:test';
import { stripVTControlCharacters } from 'node:util';

import { Box, renderToString, Text } from 'ink';

import { widthOf } from '../../core/text.ts';
import { Status } from '../atoms/Status.tsx';
import { Columns } from '../molecules/Columns.tsx';
import { Row, rowWidth } from '../molecules/Row.tsx';

const MARK = '|';

const NAMES = ['日本語', 'ab', 'cd'];

const linesOf = (text: string): string[] =>
	stripVTControlCharacters(text).split('\n');

describe('wide text', () => {
	test('a row of a wide name ends where rowWidth says', () => {
		const nameWidth = widthOf(NAMES, name => name);
		const drawn = linesOf(
			renderToString(
				<Box flexDirection='column'>
					{NAMES.map(name => (
						<Box key={name}>
							<Row
								on={false}
								name={name}
								nameWidth={nameWidth}
								kind='k'
								kindWidth={1}
							/>
							<Text>{MARK}</Text>
						</Box>
					))}
				</Box>,
			),
		);
		expect(
			drawn.map(line =>
				Bun.stringWidth(line.slice(0, line.indexOf(MARK))),
			),
		).toEqual(NAMES.map(() => rowWidth({ nameWidth, kindWidth: 1 })));
	});

	test('columns line up under a wide name', () => {
		expect(
			linesOf(
				renderToString(
					<Columns
						names={[...NAMES, 'ef']}
						width={16}
					/>,
				),
			),
		).toEqual(['日本語  ab', 'cd      ef']);
	});

	test('states line up after a wide label', () => {
		const labels = ['完了', 'ready'];
		const width = widthOf(labels, label => label);
		const drawn = linesOf(
			renderToString(
				<Box flexDirection='column'>
					{labels.map(label => (
						<Box key={label}>
							<Status
								tone='done'
								label={label}
								width={width}
							/>
							<Text>{MARK}</Text>
						</Box>
					))}
				</Box>,
			),
		);
		expect(
			drawn.map(line =>
				Bun.stringWidth(line.slice(0, line.indexOf(MARK))),
			),
		).toEqual([2 + width, 2 + width]);
	});
});
