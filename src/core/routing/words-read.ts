import { landing } from '../tree/landing.ts';
import type { CommandParser, Context } from '../command.ts';
import { groupNameAt, landedAt, wordAt } from '../landed.ts';
import type { WordsRead } from '../resolve.ts';

/**
 * How a run over `commands` reads its words: whether a `--` ends the
 * options, quoting no operand, and where the leaf's own words start
 * and each operand on its path stands or goes.
 */
export function wordsRead<C extends Context>(
	commands: readonly CommandParser<C>[],
	valued: ReadonlySet<string>,
): WordsRead {
	const landedIn = (argv: readonly string[]) => {
		const at = landedAt(argv, valued);
		const words = at.map(index => argv[index] ?? '');
		return { at, words, landed: landing(commands, words) };
	};

	return {
		ended: argv => {
			const { words, landed } = landedIn(argv);
			const quotes = landed.operands.filter(({ quoted }) => quoted);
			return words.filter(word => word === '--').length > quotes.length;
		},
		placed: argv => {
			const { at, landed } = landedIn(argv);
			// Each landed index mapped into the argv: a typed word past its
			// quoting `--`, one left out after its group's name.
			const operands = landed.operands.map(
				({ group, word, ...site }) => ({
					group,
					word,
					at:
						word === undefined
							? (at[groupNameAt(site)] ?? -1) + 1
							: (at[wordAt(site)] ?? argv.length),
				}),
			);
			// Words ending on a typed operand, a group's screen say, reached
			// no leaf: the last name read is that operand's group's.
			const last = landed.operands.at(-1);
			const named =
				last?.word !== undefined && wordAt(last) === landed.read - 1
					? groupNameAt(last)
					: landed.read - 1;
			const name = at[named];
			return {
				leafAt: name === undefined ? argv.length : name + 1,
				operands,
			};
		},
	};
}
