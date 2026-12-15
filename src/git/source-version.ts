import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Refusal } from '../core/errors.ts';
import { cleanTree, headSha } from './queries.ts';
import { findRoot } from './root.ts';

const PACKAGE_FILE = 'package.json';

/**
 * What runs: a package's name and version and, where it runs from a git
 * checkout, the checkout's root, its HEAD and whether its tree is
 * dirty. A type literal, not an interface, so it is assignable to a
 * `VersionReport`, which admits only an implicit index signature.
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

const unlessFailed = <T>(asked: Promise<T>): Promise<T | undefined> =>
	asked.catch(() => undefined);

/**
 * The `SourceVersion` of the module at `url`, an `import.meta.url`: the
 * nearest `package.json` up from it, and the checkout enclosing it. A
 * fact git cannot answer is left out; a `Refusal` when no
 * `package.json` encloses the module or it lacks a name or a version.
 *
 * @public
 */
export async function sourceVersion(
	url: string | URL,
): Promise<SourceVersion> {
	const dir = dirname(fileURLToPath(url));
	const file = join(
		findRoot(dir, { marker: PACKAGE_FILE, owned: false }),
		PACKAGE_FILE,
	);
	const fields = JSON.parse(await readFile(file, 'utf8')) as Record<
		string,
		unknown
	>;

	const held = (field: string): string => {
		const value = fields[field];
		if (typeof value !== 'string')
			throw new Refusal(`${file} holds no ${field}`);
		return value;
	};

	const named = { name: held('name'), version: held('version') };

	const root = enclosing(dir);
	if (root === undefined) return named;
	const [commit, clean] = await Promise.all([
		unlessFailed(headSha(root)),
		unlessFailed(cleanTree(root)),
	]);
	return {
		...named,
		root,
		...(commit === undefined ? {} : { commit }),
		...(clean === undefined ? {} : { dirty: !clean }),
	};
}
