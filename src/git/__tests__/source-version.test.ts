import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { Refusal } from '../../core/errors.ts';
import type { VersionReport } from '../../core/program.ts';
import {
	gitSync,
	initRepo,
	isolateGit,
	scratchDirs,
} from '../../testing/index.ts';
import { sourceVersion } from '../source-version.ts';

const PACKAGE = { name: '@scratch/tool', version: '1.2.3' };

const scratch = scratchDirs();

let dir = '';

let restore = () => {};

/** A package in `dir` whose module sits two directories down. */
const packageIn = (root: string): URL => {
	mkdirSync(join(root, 'src', 'cli'), { recursive: true });
	writeFileSync(join(root, 'package.json'), JSON.stringify(PACKAGE));
	writeFileSync(join(root, 'src', 'cli', 'main.ts'), '');
	return pathToFileURL(join(root, 'src', 'cli', 'main.ts'));
};

beforeEach(() => {
	restore = isolateGit();
	dir = realpathSync(scratch.make());
});

afterEach(() => {
	restore();
	scratch.clean();
});

test('source provenance of a checkout: the package, the root, HEAD and whether the tree is dirty', async () => {
	const url = packageIn(dir);
	const commit = initRepo(dir);
	// Typed as a program declares it: `version: () => sourceVersion(url)`.
	const report: VersionReport = await sourceVersion(url);
	expect(report).toEqual({
		...PACKAGE,
		root: dir,
		commit,
		dirty: false,
	});
	writeFileSync(join(dir, 'src', 'cli', 'main.ts'), 'edited\n');
	expect(await sourceVersion(url.href)).toEqual({
		...PACKAGE,
		root: dir,
		commit,
		dirty: true,
	});
});

test('source provenance of the nearest package, where a checkout holds several', async () => {
	const inner = join(dir, 'packages', 'tool');
	writeFileSync(
		join(dir, 'package.json'),
		JSON.stringify({ name: 'workspace', version: '0.0.0' }),
	);
	const url = packageIn(inner);
	const commit = initRepo(dir);
	expect(await sourceVersion(url)).toEqual({
		...PACKAGE,
		root: dir,
		commit,
		dirty: false,
	});
});

test('source provenance outside a checkout: the package alone', async () => {
	expect(await sourceVersion(packageIn(dir))).toEqual(PACKAGE);
});

test('source provenance of a checkout with no commit: the root and its tree, no commit', async () => {
	const url = packageIn(dir);
	gitSync(dir, 'init', '-q');
	expect(await sourceVersion(url)).toEqual({
		...PACKAGE,
		root: dir,
		dirty: true,
	});
});

test('source provenance is refused where no package.json encloses the module, or it names no version', async () => {
	const lone = pathToFileURL(join(dir, 'main.ts'));
	await expect(sourceVersion(lone)).rejects.toThrow(Refusal);
	writeFileSync(join(dir, 'package.json'), '{"name":"lone"}');
	await expect(sourceVersion(lone)).rejects.toThrow(
		`${join(dir, 'package.json')} holds no version`,
	);
});
