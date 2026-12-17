import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

import { Refusal } from '../core/errors.ts';
import { readJson } from '../core/files.ts';
import { capture } from '../process/spawn.ts';
import { findRoot } from './root.ts';

const PACKAGE_FILE = 'package.json';

const DEPENDENCIES = 'node_modules';

const NEGATION = '!';

const GIT_TIMEOUT_MS = 5000;

const BUILD = '+';

const DIRTY = 'dirty';

// What a hook's git exports to its children: with any of these set, git
// in `root` answers for another repository.
const GIT_LOCATION = [
	'GIT_DIR',
	'GIT_WORK_TREE',
	'GIT_INDEX_FILE',
	'GIT_OBJECT_DIRECTORY',
	'GIT_ALTERNATE_OBJECT_DIRECTORIES',
	'GIT_COMMON_DIR',
	'GIT_NAMESPACE',
	'GIT_PREFIX',
];

const manifest = z.object({ name: z.string(), version: z.string() });

const host = z.object({
	workspaces: z
		.union([
			z.array(z.string()),
			z.object({ packages: z.array(z.string()).optional() }),
		])
		.optional(),
});

/**
 * What runs: a package's name and its source version, `1.4.0` alone or,
 * from the package's own checkout, `1.4.0+abc1234` and
 * `1.4.0+abc1234.dirty`. A type literal, not an interface: only a type
 * literal has the implicit index signature a `VersionReport` asks for.
 *
 * @public
 */
export type SourceVersion = {
	readonly name: string;
	readonly version: string;
};

const enclosing = (dir: string): string | undefined => {
	try {
		return findRoot(dir);
	} catch {
		return undefined;
	}
};

/** git's answer in `root` for that checkout alone, or none if it fails. */
async function gitIn(
	root: string,
	args: readonly string[],
): Promise<string | undefined> {
	try {
		const { code, stdout, timedOut } = await capture(['git', ...args], {
			cwd: root,
			unset: GIT_LOCATION,
			// Without it `git status` rewrites the checkout's index.
			env: { GIT_OPTIONAL_LOCKS: '0' },
			timeoutMs: GIT_TIMEOUT_MS,
		});
		return code === 0 && timedOut !== true ? stdout.trim() : undefined;
	} catch {
		return undefined;
	}
}

function packageAt(file: string): SourceVersion {
	const loaded = readJson(file);
	const parsed = loaded.ok
		? manifest.safeParse(loaded.value)
		: undefined;
	if (parsed?.success === true)
		return { name: parsed.data.name, version: parsed.data.version };
	throw new Refusal(`${file} holds no package name and version`, {
		detail: loaded.ok ? [] : [loaded.reason],
	});
}

/**
 * The workspace patterns the manifest at `file` declares, npm's list or
 * yarn's `packages`; none where it declares none or cannot be read.
 */
function workspacesAt(file: string): readonly string[] {
	const loaded = readJson(file);
	const parsed = loaded.ok ? host.safeParse(loaded.value) : undefined;
	const declared =
		parsed?.success === true ? parsed.data.workspaces : undefined;
	return Array.isArray(declared)
		? declared
		: (declared?.packages ?? []);
}

/** Whether `patterns` name `path`: one does, and no negated one does. */
function isNamed(patterns: readonly string[], path: string): boolean {
	const matches = (pattern: string): boolean =>
		new Bun.Glob(
			pattern.replace(/^\.\//, '').replace(/\/+$/, ''),
		).match(path);

	const [denied, named] = [true, false].map(negated =>
		patterns
			.filter(pattern => pattern.startsWith(NEGATION) === negated)
			.map(pattern =>
				negated ? pattern.slice(NEGATION.length) : pattern,
			)
			.some(matches),
	);
	return named === true && denied !== true;
}

/**
 * Whether the checkout at `root` holds the package at `home` below it
 * as a workspace of its own: its manifest declares the package's
 * directory among its `workspaces`, it tracks the package's
 * `package.json`, and no `node_modules` lies between them. A package
 * copied in and committed is declared by none, so it is a host's.
 */
async function isMemberOf(
	root: string,
	home: string,
): Promise<boolean> {
	const below = relative(root, home).split(sep);
	return (
		!below.includes(DEPENDENCIES)
		&& isNamed(workspacesAt(join(root, PACKAGE_FILE)), below.join('/'))
		&& (await gitIn(root, [
			// The path as written: `[x]` is a directory, not a pattern.
			'--literal-pathspecs',
			'ls-files',
			'--error-unmatch',
			'--',
			join(...below, PACKAGE_FILE),
		])) !== undefined
	);
}

/**
 * The `SourceVersion` of the module at `url`, an `import.meta.url` or a
 * path, read from the nearest `package.json` up from it. Where a git
 * checkout's root holds that file, or holds the package below it as a
 * workspace its own manifest declares, the version takes the
 * checkout's short HEAD commit as build metadata, then `.dirty` when
 * its tree has uncommitted changes; a version that carries build
 * metadata takes them after a `.`. A `Refusal` when no `package.json`
 * encloses the module or it holds no name and version.
 *
 * @public
 */
export async function sourceVersion(
	url: string | URL,
): Promise<SourceVersion> {
	const module =
		typeof url === 'string' && !url.startsWith('file:')
			? url
			: fileURLToPath(url);
	const home = findRoot(module, { marker: PACKAGE_FILE, owned: false });
	const { name, version } = packageAt(join(home, PACKAGE_FILE));

	// An entry named `.git` may be none that git takes for this root, and
	// a checkout above a package it declares no workspace of is a host's.
	const root = enclosing(home);
	if (
		root === undefined
		|| (await gitIn(root, ['rev-parse', '--show-toplevel'])) !== root
		|| (root !== home && !(await isMemberOf(root, home)))
	)
		return { name, version };
	const [commit, status] = await Promise.all([
		gitIn(root, [
			'rev-parse',
			'--verify',
			'--quiet',
			'--short',
			'HEAD',
		]),
		gitIn(root, ['status', '--porcelain']),
	]);
	if (commit === undefined) return { name, version };
	const build =
		status === undefined || status === ''
			? commit
			: `${commit}.${DIRTY}`;
	return {
		name,
		version: `${version}${version.includes(BUILD) ? '.' : BUILD}${build}`,
	};
}
