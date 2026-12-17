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
const packageIn = (root: string, version = PACKAGE.version): URL => {
	mkdirSync(join(root, 'src', 'cli'), { recursive: true });
	writeFileSync(
		join(root, 'package.json'),
		JSON.stringify({ ...PACKAGE, version }),
	);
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

/** The package's version with `build` as its metadata. */
const built = (...build: string[]) => ({
	...PACKAGE,
	version: `${PACKAGE.version}+${build.join('.')}`,
});

const short = (root: string) =>
	gitSync(root, 'rev-parse', '--short', 'HEAD');

test('source provenance of a package from its own checkout: the version, the short HEAD commit as build metadata, and .dirty with uncommitted changes', async () => {
	const url = packageIn(dir);
	initRepo(dir);
	const commit = short(dir);
	expect(commit).toMatch(/^[0-9a-f]{7,}$/);
	// Typed as a program declares it: `version: () => sourceVersion(url)`.
	const report: VersionReport = await sourceVersion(url);
	expect(report).toEqual(built(commit));
	writeFileSync(join(dir, 'src', 'cli', 'main.ts'), 'edited\n');
	expect(await sourceVersion(url.href)).toEqual(built(commit, 'dirty'));
	gitSync(dir, 'checkout', '-q', '--', '.');
	writeFileSync(join(dir, 'untracked'), '');
	expect(await sourceVersion(url)).toEqual(built(commit, 'dirty'));
});

test('source provenance joins a version that carries build metadata with a dot, never a second plus', async () => {
	const url = packageIn(dir, '1.4.0+x');
	initRepo(dir);
	const commit = short(dir);
	expect((await sourceVersion(url)).version).toBe(`1.4.0+x.${commit}`);
	writeFileSync(join(dir, 'untracked'), '');
	expect((await sourceVersion(url)).version).toBe(
		`1.4.0+x.${commit}.dirty`,
	);
});

test('source provenance outside a checkout: the version alone', async () => {
	expect(await sourceVersion(packageIn(dir))).toEqual(PACKAGE);
});

/** The checkout's own manifest at `root`, declaring `workspaces`. */
const hostIn = (root: string, workspaces?: unknown): void =>
	writeFileSync(
		join(root, 'package.json'),
		JSON.stringify({ name: 'host', version: '9.9.9', workspaces }),
	);

test("source provenance of a workspace package below its checkout's root: the checkout's commit, and .dirty with an uncommitted change anywhere in it", async () => {
	hostIn(dir, ['packages/*']);
	const url = packageIn(join(dir, 'packages', 'tool'));
	initRepo(dir);
	const commit = short(dir);
	expect(await sourceVersion(url)).toEqual(built(commit));
	expect(await sourceVersion(join(dir, 'main.ts'))).toEqual({
		name: 'host',
		version: `9.9.9+${commit}`,
	});
	writeFileSync(join(dir, 'untracked'), '');
	expect(await sourceVersion(url)).toEqual(built(commit, 'dirty'));
});

test("source provenance reads the workspaces a checkout's manifest declares as a list or under packages, by path or by pattern, a negated one left out", async () => {
	for (const [workspaces, member] of [
		[['tools/cli'], true],
		[{ packages: ['tools/*'] }, true],
		[['tools/**'], true],
		[['tools/*', '!tools/cli'], false],
		[['packages/*'], false],
		[undefined, false],
		['tools/*', false],
	] as const) {
		const root = realpathSync(scratch.make());
		hostIn(root, workspaces);
		const url = packageIn(join(root, 'tools', 'cli'));
		initRepo(root);
		expect([workspaces, await sourceVersion(url)]).toEqual([
			workspaces,
			member ? built(short(root)) : PACKAGE,
		]);
	}
});

test('source provenance of a package a checkout tracks below its root and declares no workspace of: the version alone, as for one copied in', async () => {
	hostIn(dir, ['packages/*']);
	const url = packageIn(join(dir, 'vendor', 'tool'));
	initRepo(dir);
	expect(await sourceVersion(url)).toEqual(PACKAGE);
});

test('source provenance of a package under node_modules, tracked by the checkout around it or not: the version alone', async () => {
	hostIn(dir, ['**']);
	const installed = join(dir, 'node_modules', '@scratch', 'tool');
	const nested = join(dir, 'packages', 'host', 'node_modules', 'tool');
	const urls = [packageIn(installed), packageIn(nested)];
	initRepo(dir);
	for (const url of urls)
		expect(await sourceVersion(url)).toEqual(PACKAGE);
});

test('source provenance of a workspace package that the checkout does not track: the version alone', async () => {
	hostIn(dir, ['packages/*', 'vendor/*']);
	writeFileSync(join(dir, '.gitignore'), 'vendor/\n');
	const url = packageIn(join(dir, 'vendor', 'tool'));
	initRepo(dir);
	expect(await sourceVersion(url)).toEqual(PACKAGE);
	const late = packageIn(join(dir, 'packages', 'late'));
	expect(await sourceVersion(late)).toEqual(PACKAGE);
});

test('source provenance takes the path of a package as it is written, never as a pattern that another tracked package answers', async () => {
	hostIn(dir, ['packages/*']);
	packageIn(join(dir, 'packages', 'x'));
	initRepo(dir);
	const url = packageIn(join(dir, 'packages', '[x]'));
	expect(await sourceVersion(url)).toEqual(PACKAGE);
});

test('source provenance of a package above a checkout root, which does not hold it: the version alone', async () => {
	const url = packageIn(dir);
	initRepo(join(dir, 'src'));
	expect(await sourceVersion(url)).toEqual(PACKAGE);
});

test('source provenance of a checkout with no commit: the version alone', async () => {
	const url = packageIn(dir);
	gitSync(dir, 'init', '-q');
	expect(await sourceVersion(url)).toEqual(PACKAGE);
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
	initRepo(dir);
	const own = built(short(dir));
	const other = realpathSync(scratch.make());
	writeFileSync(join(other, 'README'), 'other\n');
	initRepo(other);
	writeFileSync(join(other, 'README'), 'edited\n');
	process.env.GIT_DIR = join(other, '.git');
	process.env.GIT_WORK_TREE = other;
	try {
		expect(await sourceVersion(url)).toEqual(own);
	} finally {
		delete process.env.GIT_DIR;
		delete process.env.GIT_WORK_TREE;
	}
});

test('source provenance is the version alone where git takes the .git beside the package for no checkout of its own', async () => {
	const inner = join(dir, 'inner');
	const url = packageIn(inner);
	initRepo(dir);
	mkdirSync(join(inner, '.git'));
	expect(await sourceVersion(url)).toEqual(PACKAGE);
});

test('source provenance leaves the index of the checkout as it was', async () => {
	const url = packageIn(dir);
	initRepo(dir);
	const index = join(dir, '.git', 'index');
	const past = new Date(Date.now() - 60_000);
	utimesSync(join(dir, 'package.json'), past, past);
	utimesSync(index, past, past);
	expect(await sourceVersion(url)).toEqual(built(short(dir)));
	expect(statSync(index).mtimeMs).toBe(past.getTime());
});

test('source provenance keeps the commit and adds no .dirty where git cannot answer the tree state', async () => {
	const url = packageIn(dir);
	initRepo(dir);
	const commit = short(dir);
	writeFileSync(join(dir, '.git', 'index'), 'not an index');
	expect(await sourceVersion(url)).toEqual(built(commit));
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
