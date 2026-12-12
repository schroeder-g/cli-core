import { writeRoutes } from '../routes/index.ts';
import type { RoutesOptions } from '../routes/index.ts';

/**
 * Throws unless `routes.gen.ts` beside `entry` holds the routes of its
 * commands, naming the first line that differs.
 */
export async function assertRoutes(
	entry: string,
	{ export: exported }: Pick<RoutesOptions, 'export'> = {},
): Promise<void> {
	const { routes, difference } = await writeRoutes({
		entry,
		export: exported,
		check: true,
	});
	if (difference !== undefined)
		throw new Error(
			[
				`${routes.file} is stale at line ${difference.line}: run cli-core routes ${entry}`,
				`- ${difference.old}`,
				`+ ${difference.new}`,
			].join('\n'),
		);
}
