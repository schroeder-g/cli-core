import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';

const SRC = join(import.meta.dir, '..', '..');

/** Every module a fresh Bun has loaded once it imports `entry`. */
function loadedBy(entry: string): string[] {
	const loaded = Bun.spawnSync(
		[
			'bun',
			'-e',
			`await import(${JSON.stringify(join(SRC, entry))});
			console.log(JSON.stringify(Object.keys(require.cache)));`,
		],
		{ env: { PATH: process.env.PATH } },
	);
	return JSON.parse(loaded.stdout.toString());
}

describe('the entries a program without screens imports', () => {
	test.each(['index.ts', 'args/index.ts', 'core/config.ts'])(
		'%s loads no Ink, React or view',
		entry => {
			const modules = loadedBy(entry);
			expect(modules).not.toBeEmpty();
			expect(
				modules.filter(path =>
					/node_modules\/(ink|react)\//.test(path),
				),
			).toEqual([]);
			expect(modules.filter(path => path.endsWith('.tsx'))).toEqual([]);
		},
	);

	test('args/index.ts loads the picker its picked arguments open, its view left for a pick to load', () => {
		const modules = loadedBy('args/index.ts');
		for (const module of ['args/picked.ts', 'ui/screen.ts'])
			expect(modules).toContain(join(SRC, module));
		expect(modules).not.toContain(join(SRC, 'ui/PickView.tsx'));
	});
});

test('a run loads no /routes, nor /routes Ink or React', () => {
	expect(
		loadedBy('index.ts').filter(path => path.includes('/src/routes/')),
	).toEqual([]);
	expect(
		loadedBy('routes/index.ts').filter(
			path =>
				/node_modules\/(ink|react)\//.test(path)
				|| path.endsWith('.tsx'),
		),
	).toEqual([]);
});
