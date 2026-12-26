import { mapValues } from 'es-toolkit/object';
import { renderToString } from 'ink';
import type { ReactNode } from 'react';

/** The columns every scene is drawn at. */
const COLUMNS = 80;

/** Things to draw, by a group's name and then a scene's. */
export type Scenes = Readonly<
	Record<string, Readonly<Record<string, () => ReactNode>>>
>;

/** What each scene drew, under the names its `Scenes` gave. */
export type Drawn = Readonly<
	Record<string, Readonly<Record<string, string>>>
>;

/**
 * The scenes the module at `path` exports as `SCENES`, each as a
 * terminal with colours shows it at 80 columns, control characters
 * kept. Ink writes no colour off a terminal and fixes that when it
 * loads, so they are drawn in a process told to colour. A test that
 * asserts a colour keeps a scenes module of its own beside it and
 * passes that module's `import.meta.path`.
 */
export function inColor(path: string): Drawn {
	const { stdout, stderr, exitCode } = Bun.spawnSync(
		['bun', import.meta.path, path],
		{ env: { PATH: process.env.PATH, FORCE_COLOR: '3' } },
	);
	if (exitCode !== 0) throw new Error(stderr.toString());
	return JSON.parse(stdout.toString()) as Drawn;
}

if (import.meta.main) {
	const [, , path = ''] = process.argv;
	const { SCENES } = (await import(path)) as {
		readonly SCENES: Scenes;
	};
	const drawn: Drawn = mapValues(SCENES, group =>
		mapValues(group, scene =>
			renderToString(scene(), { columns: COLUMNS }),
		),
	);
	console.log(JSON.stringify(drawn));
}
