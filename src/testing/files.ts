import {
	mkdirSync,
	readdirSync,
	readFileSync,
	statSync,
	writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';

import type { Awaitable } from '../core/command.ts';

/** Writes `text` at `path` under `root`, its directories made. */
export function writeUnder(
	root: string,
	path: string,
	text: string,
): void {
	const file = join(root, path);
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, text);
}

const walk = <T>(
	root: string,
	read: (path: string) => T,
): Record<string, T> => {
	const files: Record<string, T> = {};

	const under = (dir: string): void => {
		for (const name of readdirSync(dir).sort()) {
			const path = join(dir, name);
			if (statSync(path).isDirectory()) under(path);
			else files[relative(root, path)] = read(path);
		}
	};

	under(root);
	return files;
};

/** The text of every file under `dir`, by its path there. */
export const snapshot = (dir: string): Record<string, string> =>
	walk(dir, path => readFileSync(path, 'utf8'));

/**
 * What `act` answers, once it left every file under `dir` as it found
 * it, byte for byte; it fails naming each file written, made or
 * removed, as a refusal that wrote nothing never does.
 */
export async function leavesUnchanged<T>(
	dir: string,
	act: () => Awaitable<T>,
): Promise<T> {
	const before = walk(dir, path => readFileSync(path));
	const answer = await act();
	const after = walk(dir, path => readFileSync(path));
	const changed = [
		...new Set([...Object.keys(before), ...Object.keys(after)]),
	].filter(path => {
		const was = before[path];
		const is = after[path];
		return was === undefined || is === undefined || !was.equals(is);
	});
	if (changed.length > 0)
		throw new Error(
			`${changed.sort().join(', ')} changed under ${dir}`,
		);
	return answer;
}
