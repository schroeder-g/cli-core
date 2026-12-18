import { join } from 'node:path';

import { writeUnder } from '../../testing/index.ts';
import type { ScratchDirs } from '../../testing/index.ts';

export const COMMANDS_ENTRY = join(
	import.meta.dir,
	'commands',
	'index.ts',
);

const BUILDERS = join(
	import.meta.dir,
	'..',
	'..',
	'core',
	'tree',
	'builders.ts',
);

/** A leaf's source, planning nothing. */
export const leafOf = (name: string, description = `The ${name}.`) =>
	`leaf({ name: '${name}', description: '${description}', plan: () => ({ describe: () => [], run: () => 0 }) })`;

/**
 * One leaf, `doctor`, its own module's, the one command `index.ts`
 * exports.
 */
export const TINY = {
	'index.ts': `import { doctor } from './doctor.ts';\nexport const COMMANDS = [doctor];`,
	'doctor.ts': `export const doctor = ${leafOf('doctor')};`,
};

/** A leaf's source, planned by `notBuilt`. */
export const unbuiltLeafOf = (
	name: string,
	description = `The ${name}.`,
) =>
	`leaf({ name: '${name}', description: '${description}', plan: builders().notBuilt })`;

/**
 * A tree of `files` in a scratch directory, each opening on the
 * builders.
 */
export const treeIn =
	(scratch: ScratchDirs) =>
	(files: Record<string, string>): string => {
		const root = scratch.make();
		for (const [path, text] of Object.entries(files))
			writeUnder(
				root,
				path,
				`import { builders } from '${BUILDERS}';\nconst { leaf, group } = builders();\n${text}`,
			);
		return root;
	};
