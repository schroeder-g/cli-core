import { expect, test } from 'bun:test';
import { join } from 'node:path';

interface Loaded {
	/** The file the entry resolved to. */
	readonly entry: string;
	readonly modules: readonly string[];
}

/** What an import of `entry` loads, as a fresh process sees it. */
const loadedBy = (entry: string): Loaded => {
	const loaded = Bun.spawnSync(
		[
			'bun',
			'-e',
			`await import('${entry}'); console.log(JSON.stringify({ entry: Bun.resolveSync('${entry}', process.cwd()), modules: Object.keys(require.cache) }));`,
		],
		{
			cwd: join(import.meta.dir, '..', '..'),
			env: { PATH: process.env.PATH },
		},
	);
	return JSON.parse(loaded.stdout.toString());
};

// Installed, the package is its dist; in the repository, its src.
test.each([
	['@four7/cli-core', '/dist/index.js', '/src/index.ts'],
	['@four7/cli-core/screen', '/dist/ui/screen.js', '/src/ui/screen.ts'],
])(
	'%s loads no Ink, React or view until a view opens',
	(entry, packed, inPlace) => {
		const loaded = loadedBy(entry);
		expect(loaded.entry).toEndWith(
			loaded.entry.includes('/node_modules/') ? packed : inPlace,
		);
		expect(loaded.modules).toContain(loaded.entry);
		expect(
			loaded.modules.filter(
				path =>
					/node_modules\/(\.pnpm\/)?(ink|react)[@/]/.test(path)
					|| /\/(dist|src)\/ui\/(index|ChecklistView|LogViewer|ScreenFrame)\.(js|tsx?)$/.test(
						path,
					),
			),
		).toEqual([]);
	},
);
