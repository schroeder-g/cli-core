import { afterEach, describe, expect, test } from 'bun:test';
import { join } from 'node:path';

import { writeRoutes } from '../../routes/index.ts';
import {
	COMMANDS_ENTRY,
	TINY,
	treeIn,
} from '../../routes/__tests__/trees.ts';
import { assertRoutes, scratchDirs, writeUnder } from '../index.ts';

const scratch = scratchDirs();

const tree = treeIn(scratch);

afterEach(() => {
	scratch.clean();
});

describe('assertRoutes', () => {
	test('passes on a fresh routes.gen.ts', async () => {
		await assertRoutes(COMMANDS_ENTRY);
	});

	test('fails on a stale one, naming its first line that differs', async () => {
		const root = tree(TINY);
		const entry = join(root, 'index.ts');
		const { routes } = await writeRoutes({ entry });
		writeUnder(
			root,
			'routes.gen.ts',
			routes.text.replace('The doctor.', 'A doctor.'),
		);
		await expect(assertRoutes(entry)).rejects.toThrow(
			[
				`${routes.file} is stale at line 6: run cli-core routes ${entry}`,
				'- \t\tdescription: "A doctor.",',
				'+ \t\tdescription: "The doctor.",',
			].join('\n'),
		);
	});

	test('reads the commands from the export named', async () => {
		const root = tree({
			'index.ts': `import { doctor } from './doctor.ts';\nexport const TOP = [doctor];`,
			'doctor.ts': TINY['doctor.ts'],
		});
		const entry = join(root, 'index.ts');
		await writeRoutes({ entry, export: 'TOP' });
		await assertRoutes(entry, { export: 'TOP' });
	});
});
