import { describe } from '../builder/fields.ts';
import type { AnyParser, Field } from '../builder/fields.ts';
import { commandAt, NOT_BUILT_MARK } from './builders.ts';
import type { CommandParser, Context } from './command.ts';
import type { VariableDescription } from './config.ts';
import { effectsOf } from './effects.ts';
import type { Effects, Write } from './effects.ts';
import type { ExitMeaning } from './exit.ts';
import { leavesOf, spelled } from './leaves.ts';
import type { Leaf } from './leaves.ts';
import type { DefinedProgram } from './program.ts';

/** One operand, argument or flag; a key with nothing to say is left out. */
export interface FieldDescription {
	readonly kind: 'operand' | 'argument' | 'flag' | 'passthrough';
	readonly names?: readonly string[];
	readonly metavar?: string;
	readonly description?: string;
	readonly choices?: readonly string[];
	/** As help prints it, so always text; never given for a secret. */
	readonly default?: string;
	readonly required: boolean;
	readonly repeats?: true;
	readonly secret?: true;
}

export interface WriteDescription {
	readonly record: string;
	readonly mode?: Write['mode'];
}

export interface EffectsDescription {
	readonly reads?: readonly string[];
	readonly writes?: readonly WriteDescription[];
}

export interface LeafDescription {
	readonly path: readonly string[];
	/** Its commands and operands alone: its own fields are left out. */
	readonly spelling: string;
	readonly description: string;
	readonly built: boolean;
	readonly fields: readonly FieldDescription[];
	readonly effects?: EffectsDescription;
}

/** A program's tree as `help --json` prints it. */
export interface ProgramDescription {
	readonly name: string;
	readonly exits: readonly ExitMeaning[];
	readonly variables: readonly VariableDescription[];
	readonly globals: readonly FieldDescription[];
	readonly leaves: readonly LeafDescription[];
}

/** A program loaded for a description. */
export interface Whole {
	readonly name: string;
	readonly exits: readonly ExitMeaning[];
	readonly variables: readonly VariableDescription[];
	readonly program: AnyParser;
	readonly commands: readonly CommandParser<never>[];
}

const WHOLE = new WeakMap<object, () => Promise<Whole>>();

export const declareWhole = (
	program: object,
	whole: () => Promise<Whole>,
): void => {
	WHOLE.set(program, whole);
};

const kindOf = ({ kind, names }: Field): FieldDescription['kind'] => {
	if (kind === 'operand' || kind === 'passthrough') return kind;
	return names.length === 0 ? 'argument' : 'flag';
};

const fieldOf = (field: Field): FieldDescription => {
	const { names, metavar, description, choices, staticDefault } = field;
	return {
		kind: kindOf(field),
		...(names.length === 0 ? {} : { names }),
		...(metavar === undefined ? {} : { metavar }),
		...(description === '' ? {} : { description }),
		...(choices === undefined ? {} : { choices }),
		...(staticDefault === undefined || field.secret
			? {}
			: { default: staticDefault }),
		required: field.required,
		...(field.kind === 'multi' ? { repeats: true } : {}),
		...(field.secret ? { secret: true } : {}),
	};
};

const effectsDescribed = ({
	reads,
	writes,
}: Effects): EffectsDescription => ({
	...(reads === undefined ? {} : { reads }),
	...(writes === undefined
		? {}
		: {
				writes: writes.map(write =>
					typeof write === 'string' ? { record: write } : write,
				),
			}),
});

const keyOf = ({ names, metavar }: Field): string =>
	names.length === 0 ? (metavar ?? '') : names.join(' ');

/** `whole` described over `leaves`: all of its tree's, or some. */
export async function described(
	{ name, exits, variables, program, commands }: Whole,
	leaves: readonly Leaf[],
): Promise<ProgramDescription> {
	const pages = new Map<string, Promise<Field[]>>();

	const fieldsAt = (path: readonly string[]): Promise<Field[]> => {
		const key = path.join(' ');
		const read =
			pages.get(key)
			?? describe(program, path).then(({ fields }) => fields);
		pages.set(key, read);
		return read;
	};

	const globals = await fieldsAt([]);
	const global = new Set(globals.map(keyOf));

	// An operand is listed on its own group's page, and on no leaf's.
	const operandAt = async ({
		group,
		metavar,
	}: Leaf['operands'][number]): Promise<Field> => {
		const listed = (await fieldsAt(group)).find(
			field => field.names.length === 0 && field.metavar === metavar,
		);
		return {
			names: [],
			metavar,
			description: '',
			required: false,
			secret: false,
			...listed,
			kind: 'operand',
		};
	};

	return {
		name,
		exits,
		variables,
		globals: globals.map(fieldOf),
		leaves: await Promise.all(
			leaves.map(async (leaf): Promise<LeafDescription> => {
				const found = commandAt(commands, leaf.path);
				const effects =
					found === undefined ? undefined : effectsOf(found);
				const operands = await Promise.all(
					leaf.operands.map(operandAt),
				);
				const own = (await fieldsAt(leaf.path)).filter(
					field => !global.has(keyOf(field)),
				);
				return {
					path: leaf.path,
					spelling: spelled(name, leaf),
					description: leaf.description,
					built: leaf.built,
					fields: [...operands, ...own].map(fieldOf),
					...(effects === undefined
						? {}
						: { effects: effectsDescribed(effects) }),
				};
			}),
		),
	};
}

const recordsOf = ({ effects = {} }: LeafDescription): string[] => [
	...(effects.reads ?? []),
	...(effects.writes ?? []).map(({ record }) => record),
];

/** Every record `leaves` declare, once each, in the tree's order. */
export const declaredRecords = (
	leaves: readonly LeafDescription[],
): string[] => [...new Set(leaves.flatMap(recordsOf))];

/**
 * The leaves of `description` whose spelling past the program's name,
 * description or records hold every word, case aside.
 */
export function matching(
	{ name, leaves }: ProgramDescription,
	words: readonly string[],
): LeafDescription[] {
	const sought = words.map(word => word.toLowerCase());
	return leaves.filter(leaf => {
		const held = [
			leaf.spelling.slice(name.length + 1),
			leaf.description,
			...recordsOf(leaf),
		].map(text => text.toLowerCase());
		return sought.every(word => held.some(text => text.includes(word)));
	});
}

/** One line a leaf: its spelling, then its description as help lists it. */
export function leafLines(
	leaves: readonly LeafDescription[],
): string[] {
	const width = Math.max(
		0,
		...leaves.map(leaf => leaf.spelling.length),
	);
	return leaves.map(({ spelling, description, built }) =>
		`${spelling.padEnd(width)}  ${description}${built ? '' : NOT_BUILT_MARK}`.trimEnd(),
	);
}

/** `program`'s whole tree; a copy or a wrapper of one is a `TypeError`. */
export async function describeProgram<C extends Context, T>(
	program: DefinedProgram<C, T>,
): Promise<ProgramDescription> {
	const load = WHOLE.get(program);
	if (load === undefined)
		throw new TypeError(
			'describeProgram: not the object program() answered. A copy or a wrapper of a program cannot be described; pass the program itself.',
		);
	const whole = await load();
	return described(whole, leavesOf(whole.commands));
}
