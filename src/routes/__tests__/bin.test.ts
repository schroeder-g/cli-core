import { afterEach, describe, expect, test } from 'bun:test';
import { join } from 'node:path';

import {
	runSpawned,
	scratchDirs,
	writeUnder,
} from '../../testing/index.ts';
import { writeRoutes } from '../index.ts';
import { COMMANDS_ENTRY, TINY, treeIn } from './trees.ts';

const BIN = join(import.meta.dir, '..', 'bin.ts');

const scratch = scratchDirs();

const tree = treeIn(scratch);

afterEach(() => {
	scratch.clean();
});

/** `cli-core routes` with `args`, run as its own process. */
const routes = (args: readonly string[], cwd?: string) =>
	runSpawned([process.execPath, BIN, 'routes', ...args], { cwd });

describe('cli-core routes', () => {
	test('checks a fresh file silently', async () => {
		expect(await routes(['--check', COMMANDS_ENTRY])).toMatchObject({
			code: 0,
			stdout: '',
			stderr: '',
		});
	});

	test('writes, then reports the file unchanged', async () => {
		const root = tree(TINY);
		expect(await routes(['index.ts'], root)).toMatchObject({
			code: 0,
			stdout: 'routes.gen.ts: written (1 command, 0 groups)\n',
			stderr: '',
		});
		expect((await routes(['index.ts'], root)).stdout).toBe(
			'routes.gen.ts: unchanged (1 command, 0 groups)\n',
		);
	});

	test('notes each command that loads with its group as it writes', async () => {
		const root = tree({
			'index.ts': `import { infra } from './infra.ts';\nexport const COMMANDS = [infra];`,
			'infra.ts': `export const infra = group({ name: 'infra', description: 'Infra.', commands: [leaf({ name: 'up', description: 'Up.', plan: () => ({ describe: () => [], run: () => 0 }) })] });`,
		});
		expect(await routes(['index.ts'], root)).toMatchObject({
			code: 0,
			stdout: 'routes.gen.ts: written (1 command, 1 group)\n',
			stderr: 'infra up loads with its group\n',
		});
	});

	test('fails a check on a stale file, showing its first line that differs', async () => {
		const root = tree(TINY);
		const written = await writeRoutes({
			entry: join(root, 'index.ts'),
		});
		writeUnder(
			root,
			'routes.gen.ts',
			written.routes.text.replace('The doctor.', 'A doctor.'),
		);
		expect(await routes(['--check', 'index.ts'], root)).toMatchObject({
			code: 1,
			stdout: '',
			stderr: [
				'routes.gen.ts is stale at line 6: run cli-core routes index.ts',
				'- \t\tdescription: "A doctor.",',
				'+ \t\tdescription: "The doctor.",',
				'',
			].join('\n'),
		});
	});

	test('refuses what the generator refuses', async () => {
		const root = tree(TINY);
		expect(
			await routes(['--export', 'NOPE', 'index.ts'], root),
		).toMatchObject({
			code: 2,
			stdout: '',
			stderr: 'error: index.ts exports no NOPE\n',
		});
	});

	test('refuses a usage without an entry', async () => {
		const run = await routes([]);
		expect(run.code).toBe(2);
		expect(run.stderr).toContain(
			'cli-core routes [--check] [--export NAME] ENTRY',
		);
	});
});
