import { landing } from '../tree/landing.ts';
import type { CommandParser, Context } from '../command.ts';
import { groupNameAt, landedAt, wordAt } from '../landed.ts';
import type { WordsRead } from '../resolve.ts';

export function wordsRead<C extends Context>(
	commands: readonly CommandParser<C>[],
	valued: ReadonlySet<string>,
): WordsRead {
	// A leading `--` ends the options of the whole line, and the parser
	// routes past it: the walk starts after it.
	function landedIn(argv: readonly string[]) {
		const found = landedAt(argv, valued);
		const lead = argv[found[0] ?? -1] === '--' ? 1 : 0;
		const at = found.slice(lead);
		const words = at.map(index => argv[index] ?? '');
		return { at, words, lead, landed: landing(commands, words) };
	}

	return {
		ended: argv => {
			const { words, lead, landed } = landedIn(argv);
			const quotes = landed.operands.filter(({ quoted }) => quoted);
			return (
				lead > 0
				|| words.filter(word => word === '--').length > quotes.length
			);
		},
		placed: argv => {
			const { at, landed } = landedIn(argv);
			// A typed operand stands past its quoting `--`; one left out goes
			// just after its group's name.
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
			// Words ending on a typed operand, as a group's screen's do, reach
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
