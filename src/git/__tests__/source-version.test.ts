import { afterEach, beforeEach, expect, test } from 'bun:test';
import {
	mkdirSync,
	realpathSync,
	statSync,
	utimesSync,
	writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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

/** A package in `root` whose module sits two directories down. */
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

test('source provenance is refused where no package.json encloses the module, or it holds no name and version', async () => {
	const lone = pathToFileURL(join(dir, 'main.ts'));
	await expect(sourceVersion(lone)).rejects.toThrow(
		new Refusal(
			`no directory up from ${join(dir, 'main.ts')} holds package.json`,
		),
	);
	const file = join(dir, 'package.json');
	const refusal = new Refusal(
		`${file} holds no package name and version`,
	);
	for (const text of [
		'{"name":"lone"}',
		'{"version":"1.0.0"}',
		'{"name":1,"version":"1.0.0"}',
		'null',
		'{',
	]) {
		writeFileSync(file, text);
		await expect(sourceVersion(lone)).rejects.toThrow(refusal);
	}
});

test('source provenance of a path, a file or a directory, is that of its URL', async () => {
	const url = packageIn(dir);
	expect(await sourceVersion(fileURLToPath(url))).toEqual(PACKAGE);
	expect(await sourceVersion(dir)).toEqual(PACKAGE);
});

test("source provenance is the checkout's own under a git environment that names another repository", async () => {
	const url = packageIn(dir);
	const commit = initRepo(dir);
	const other = realpathSync(scratch.make());
	writeFileSync(join(other, 'README'), 'other\n');
	initRepo(other);
	writeFileSync(join(other, 'README'), 'edited\n');
	process.env.GIT_DIR = join(other, '.git');
	process.env.GIT_WORK_TREE = other;
	try {
		expect(await sourceVersion(url)).toEqual({
			...PACKAGE,
			root: dir,
			commit,
			dirty: false,
		});
	} finally {
		delete process.env.GIT_DIR;
		delete process.env.GIT_WORK_TREE;
	}
});

test('source provenance holds no git fact where git takes the .git above the package for no checkout of its own', async () => {
	const inner = join(dir, 'inner');
	const url = packageIn(inner);
	initRepo(dir);
	mkdirSync(join(inner, '.git'));
	expect(await sourceVersion(url)).toEqual(PACKAGE);
});

test('source provenance holds no git fact of a checkout below the package, which does not hold it', async () => {
	const below = join(dir, 'src');
	const url = packageIn(dir);
	initRepo(below);
	expect(await sourceVersion(url)).toEqual(PACKAGE);
});

test('source provenance leaves the index of the checkout as it was', async () => {
	const url = packageIn(dir);
	initRepo(dir);
	const index = join(dir, '.git', 'index');
	const past = new Date(Date.now() - 60_000);
	utimesSync(join(dir, 'package.json'), past, past);
	utimesSync(index, past, past);
	expect((await sourceVersion(url)).dirty).toBe(false);
	expect(statSync(index).mtimeMs).toBe(past.getTime());
});

test('source provenance leaves out the tree state git cannot answer, the commit kept', async () => {
	const url = packageIn(dir);
	const commit = initRepo(dir);
	writeFileSync(join(dir, '.git', 'index'), 'not an index');
	expect(await sourceVersion(url)).toEqual({
		...PACKAGE,
		root: dir,
		commit,
	});
});

test('source provenance reads the package of a directory another user owns, and no checkout of theirs', async () => {
	const url = packageIn(dir);
	initRepo(dir);
	const { getuid } = process;
	process.getuid = () => (getuid?.() ?? 0) + 1;
	try {
		expect(await sourceVersion(url)).toEqual(PACKAGE);
	} finally {
		process.getuid = getuid;
	}
});
