import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

import { Refusal } from '../core/errors.ts';
import { readJson } from '../core/files.ts';
import { capture } from '../process/spawn.ts';
import { findRoot } from './root.ts';

const PACKAGE_FILE = 'package.json';

const GIT_TIMEOUT_MS = 5000;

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
 * What runs: a package's name and version and, where a git checkout
 * holds the package, the checkout's root, its HEAD and whether its tree
 * is dirty. A type literal, not an interface: only a type literal has
 * the implicit index signature a `VersionReport` asks for.
 *
 * @public
 */
export type SourceVersion = {
	readonly name: string;
	readonly version: string;
	readonly root?: string;
	readonly commit?: string;
	readonly dirty?: boolean;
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

function packageAt(
	file: string,
): Pick<SourceVersion, 'name' | 'version'> {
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
 * path: the nearest `package.json` up from it, and the checkout that
 * holds that package. A fact git cannot answer is left out; a `Refusal`
 * when no `package.json` encloses the module or it holds no name and
 * version.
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
	const named = packageAt(join(home, PACKAGE_FILE));

	const root = enclosing(home);
	// An entry named `.git` that git does not take for this checkout's.
	if (
		root === undefined
		|| (await gitIn(root, ['rev-parse', '--show-toplevel'])) !== root
	)
		return named;
	const [commit, status] = await Promise.all([
		gitIn(root, ['rev-parse', '--verify', '--quiet', 'HEAD']),
		gitIn(root, ['status', '--porcelain']),
	]);
	return {
		...named,
		root,
		...(commit === undefined ? {} : { commit }),
		...(status === undefined ? {} : { dirty: status !== '' }),
	};
}
