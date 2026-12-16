import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

import { Refusal } from '../core/errors.ts';
import { readJson } from '../core/files.ts';
import { capture } from '../process/spawn.ts';
import { findRoot } from './root.ts';

const PACKAGE_FILE = 'package.json';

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
 * The `SourceVersion` of the module at `url`, an `import.meta.url` or a
 * path, read from the nearest `package.json` up from it. Where a git
 * checkout's root holds that file, the version takes the short HEAD
 * commit as build metadata, then `.dirty` when the tree has uncommitted
 * changes; a version that carries build metadata takes them after a
 * `.`. A `Refusal` when no `package.json` encloses the module or it
 * holds no name and version.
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

	// A checkout above the package is a host's, as under `node_modules`,
	// and an entry named `.git` may be none that git takes for this root.
	if (
		enclosing(home) !== home
		|| (await gitIn(home, ['rev-parse', '--show-toplevel'])) !== home
	)
		return { name, version };
	const [commit, status] = await Promise.all([
		gitIn(home, [
			'rev-parse',
			'--verify',
			'--quiet',
			'--short',
			'HEAD',
		]),
		gitIn(home, ['status', '--porcelain']),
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
