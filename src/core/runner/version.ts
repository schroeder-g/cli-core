import { asksJson, flagsVersion } from '../routing/json.ts';
import type { Running } from './running.ts';
import { attempted } from './start.ts';
import { globalsOf } from '../tree/globals.ts';
import { valuedOptions } from '../argv.ts';
import { namesOf } from '../tree/landing.ts';
import type { Context } from '../command.ts';
import { Failure, Refusal } from '../errors.ts';
import { landedAt } from '../landed.ts';
import { visibleText } from '../text.ts';

const VERSION_COMMAND = 'version';

/**
 * What `--version` answers where `argv` holds it as a root option,
 * before any command word and any `--`: none for another argv. It reads
 * `--json` and the log level from those root options alone.
 */
export async function versioned<C extends Context, T, S>(
	{
		spec,
		commands,
		run,
	}: Pick<Running<C, T, S>, 'spec' | 'commands' | 'run'>,
	argv: readonly string[],
): Promise<number | undefined> {
	const valued = valuedOptions(globalsOf(spec.globals).usage);
	const [word = argv.length] = landedAt(argv, valued);
	const root = argv.slice(0, word);
	if (!flagsVersion(root, valued)) return undefined;
	const json = asksJson(spec, root, { valued });
	const { code } = await attempted(
		{ spec, run },
		root,
		json,
		async write => {
			if (spec.version === undefined)
				throw new Refusal(`${spec.name} declares no version`, {
					try: commands.some(command =>
						namesOf(command).includes(VERSION_COMMAND),
					)
						? [`${spec.name} ${VERSION_COMMAND}`]
						: [],
				});
			const {
				version,
				...further
			}: Record<string, string | boolean | undefined> =
				await spec.version();
			if (typeof version !== 'string')
				throw new Failure(`${spec.name}'s version answered no version`);
			if (json) write.out(JSON.stringify({ version, ...further }));
			else
				for (const [fact, value] of [
					['version', version],
					...Object.entries(further),
				])
					if (value !== undefined)
						write.out(visibleText(`${fact}: ${value}`));
			return { code: 0 };
		},
	);
	return code;
}
