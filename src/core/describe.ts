import { describe } from '../builder/fields.ts';
import type { AnyParser, Field } from '../builder/fields.ts';
import { commandAt, scopeOf } from './builders.ts';
import type { CommandParser, Context } from './command.ts';
import type { DeclaredVariable } from './config.ts';
import { effectsOf } from './effects.ts';
import type { Effects } from './effects.ts';
import type { ExitMeaning } from './exit.ts';
import { leavesOf, spelled } from './leaves.ts';
import type { Leaf } from './leaves.ts';
import { spares } from './operands.ts';
import type { DefinedProgram } from './program.ts';

/** One operand, argument or option of a leaf. */
export interface FieldDescription {
	/**
	 * An operand follows its group's name; an argument and what is
	 * passed through follow the leaf's.
	 */
	readonly kind: 'operand' | 'argument' | 'option' | 'passthrough';
	/** An option's names; none for any other kind. */
	readonly names: readonly string[];
	/** The value's placeholder; none for a switch. */
	readonly metavar?: string;
	readonly description: string;
	readonly choices?: readonly string[];
	readonly default?: string;
	readonly required: boolean;
}

/** One leaf of a program's tree. */
export interface LeafDescription {
	/** The names of the commands that lead to it, its own last. */
	readonly path: readonly string[];
	/** The line that runs it, each operand as `<METAVAR>`. */
	readonly spelling: string;
	/** As declared, with no not-built mark: `built` holds the state. */
	readonly description: string;
	readonly built: boolean;
	/** Each operand on its path, then its own fields and the globals. */
	readonly fields: readonly FieldDescription[];
	/** What it declared; absent where it declared none. */
	readonly effects?: Effects;
}

/** A program's whole tree, as `help --json` prints it. */
export interface ProgramDescription {
	readonly name: string;
	readonly exits: readonly ExitMeaning[];
	readonly variables: readonly DeclaredVariable[];
	readonly leaves: readonly LeafDescription[];
}

/** A program with every route loaded, and what its description opens on. */
export interface Whole extends Omit<ProgramDescription, 'leaves'> {
	/** The tree under the globals. */
	readonly program: AnyParser;
	readonly commands: readonly CommandParser<never>[];
}

// How each program loads its whole tree, which a `DefinedProgram` does
// not carry.
const WHOLE = new WeakMap<object, () => Promise<Whole>>();

/** Keeps `whole` as how `program` loads its every route. */
export const declareWhole = (
	program: object,
	whole: () => Promise<Whole>,
): void => {
	WHOLE.set(program, whole);
};

const fieldOf = ({
	kind,
	names,
	metavar,
	description,
	choices,
	staticDefault,
	required,
}: Field): FieldDescription => ({
	kind:
		kind === 'operand' || kind === 'passthrough'
			? kind
			: names.length === 0
				? 'argument'
				: 'option',
	names,
	...(metavar === undefined ? {} : { metavar }),
	description,
	...(choices === undefined ? {} : { choices }),
	...(staticDefault === undefined ? {} : { default: staticDefault }),
	required,
});

/** The operands `leaf`'s path passes, one its own verb spares optional. */
const operandsOf = (
	commands: Whole['commands'],
	{ path, operands }: Leaf,
): FieldDescription[] =>
	operands.map(({ group, metavar }) => {
		const operand = scopeOf(commandAt(commands, group))?.spec.operand;
		return {
			kind: 'operand',
			names: [],
			metavar,
			description: operand?.description ?? '',
			required:
				operand === undefined || !spares(operand, path[group.length]),
		};
	});

/**
 * The description of `whole` over `leaves`, each a leaf of its tree:
 * all of them, or the ones a search kept.
 */
export async function described(
	{ program, commands, ...opening }: Whole,
	leaves: readonly Leaf[],
): Promise<ProgramDescription> {
	return {
		...opening,
		leaves: await Promise.all(
			leaves.map(async (leaf): Promise<LeafDescription> => {
				const found = commandAt(commands, leaf.path);
				const effects =
					found === undefined ? undefined : effectsOf(found);
				const { fields } = await describe(program, leaf.path);
				return {
					path: leaf.path,
					spelling: spelled(opening.name, leaf),
					description: leaf.description,
					built: leaf.built,
					fields: [
						...operandsOf(commands, leaf),
						...fields.map(fieldOf),
					],
					...(effects === undefined ? {} : { effects }),
				};
			}),
		),
	};
}

/**
 * The whole tree of `program` as data: its name, exit table, variables
 * and every leaf, each route loaded once. A route that fails to load
 * rejects, naming the route.
 */
export async function describeProgram<C extends Context, T>(
	program: DefinedProgram<C, T>,
): Promise<ProgramDescription> {
	const load = WHOLE.get(program);
	if (load === undefined)
		throw new Error('describeProgram takes what program() answered');
	const whole = await load();
	return described(whole, leavesOf(whole.commands));
}
