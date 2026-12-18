import { describe } from '../../builder/fields.ts';
import type { Field } from '../../builder/fields.ts';
import { operandsAsked } from '../../builder/operands.ts';
import { HELP_FLAGS, VERSION_OPTION } from '../argv.ts';
import {
	declaredDescription,
	listedAs,
	screenAt,
} from '../tree/builders.ts';
import { commandAt, membersOf, namesOf } from '../tree/landing.ts';
import type { Context } from '../command.ts';
import type { VariableDescription } from '../config.ts';
import {
	assertDeclares,
	effectsOf,
	flagWrites,
	recordsOf,
} from '../effects.ts';
import type { Effects, Write, WriteMode } from '../effects.ts';
import type { ExitMeaning } from '../exit.ts';
import { leavesOf, spelled, isUnder } from '../tree/leaves.ts';
import type { Leaf } from '../tree/leaves.ts';
import type { DefinedProgram } from '../spec.ts';
import type { Whole } from '../tree/whole.ts';

interface FieldFacts {
	readonly description?: string;
	readonly choices?: readonly string[];
	/**
	 * The text help prints for a literal default; never given for a
	 * secret or a computed one.
	 */
	readonly default?: string;
	/** Each run computes its default, so no `default` is given. */
	readonly computed?: true;
	/** Of this field alone: one of several alternatives is not required. */
	readonly required: boolean;
	readonly repeats?: true;
	/** Its default and its choices are withheld. */
	readonly secret?: true;
}

/** A flag, operand, argument or passthrough; unset keys are omitted. */
export type FieldDescription = FieldFacts
	& (
		| {
				readonly kind: 'flag';
				readonly names: readonly string[];
				readonly metavar?: string;
		  }
		| {
				readonly kind: 'operand';
				readonly metavar: string;
				/** The path to the group whose name it follows. */
				readonly group?: readonly string[];
				/** A value that is one of these needs a `--` before it. */
				readonly verbs?: readonly string[];
		  }
		| {
				readonly kind: 'argument';
				readonly metavar: string;
		  }
		| { readonly kind: 'passthrough' }
	);

export interface WriteDescription<R extends string = string> {
	readonly record: R;
	readonly mode: WriteMode;
}

export interface EffectsDescription<R extends string = string> {
	readonly reads?: readonly R[];
	/** What a run writes whatever flags it is given. */
	readonly writes?: readonly WriteDescription<R>[];
	/**
	 * What a run given each flag writes beside `writes`, keyed by the
	 * flag as typed, in the order declared; absent where none was.
	 */
	readonly flags?: Readonly<
		Record<string, readonly WriteDescription<R>[]>
	>;
}

export interface LeafDescription<R extends string = string> {
	readonly path: readonly string[];
	/** Its commands and operands alone: its own fields are left out. */
	readonly spelling: string;
	readonly description: string;
	readonly built: boolean;
	readonly aliases?: readonly string[];
	/** cli-core added it to the program, which did not build it. */
	readonly core?: true;
	readonly fields: readonly FieldDescription[];
	readonly effects?: EffectsDescription<R>;
}

export interface GroupDescription {
	readonly path: readonly string[];
	readonly description: string;
	readonly aliases?: readonly string[];
	/** Whether its name alone opens a screen on a terminal. */
	readonly screen: boolean;
}

/**
 * A program's tree as `help --json` prints it, over `R`, the records
 * its leaves read and write.
 */
export interface ProgramDescription<R extends string = string> {
	/** Moves when a key is removed, renamed or changes its meaning. */
	readonly version: number;
	readonly name: string;
	readonly brief?: string;
	readonly description?: string;
	readonly exits: readonly ExitMeaning[];
	readonly variables: readonly VariableDescription[];
	/**
	 * The records the program was configured with, in the order given;
	 * absent where it was given none.
	 */
	readonly records?: readonly R[];
	readonly globals: readonly FieldDescription[];
	/** Every group above a leaf described, in the tree's order. */
	readonly groups?: readonly GroupDescription[];
	readonly leaves: readonly LeafDescription<R>[];
}

const DESCRIPTION_VERSION = 1;

/** Matches the `-h/--help` line every page prints. */
const HELP_FLAG = {
	kind: 'flag',
	names: [...HELP_FLAGS],
	description: 'Show help information.',
	required: false,
} as const satisfies FieldDescription;

/** The one source of the root page's `--version` line. */
export const VERSION_FLAG = {
	kind: 'flag',
	names: [VERSION_OPTION],
	description: 'Print the version.',
	required: false,
} as const satisfies FieldDescription;

const WHOLE = new WeakMap<
	object,
	(words?: readonly string[]) => Promise<Whole>
>();

export const declareWhole = (
	program: object,
	whole: (words?: readonly string[]) => Promise<Whole>,
): void => {
	WHOLE.set(program, whole);
};

const namedOf = (field: Field): FieldDescription => {
	const { names, metavar } = field;
	if (field.kind === 'passthrough')
		return { kind: 'passthrough', required: field.required };
	if (names.length > 0)
		return {
			kind: 'flag',
			names: [...names],
			...(metavar === undefined ? {} : { metavar }),
			required: field.required,
		};
	if (field.operand)
		return {
			kind: 'operand',
			metavar: metavar ?? '',
			group: [...field.operand.group],
			verbs: [...field.operand.verbs],
			required: field.required,
		};
	return {
		kind: 'argument',
		metavar: metavar ?? '',
		required: field.required,
	};
};

const fieldOf = (field: Field): FieldDescription => {
	const { description, choices, staticDefault } = field;
	const { secret } = field;
	const { required, ...named } = namedOf(field);
	return {
		...named,
		...(description === '' ? {} : { description }),
		...(choices ? { choices: [...choices] } : {}),
		...(staticDefault === undefined ? {} : { default: staticDefault }),
		...(field.computedDefault === true ? { computed: true } : {}),
		required,
		...(field.kind === 'multi' ? { repeats: true } : {}),
		...(secret ? { secret: true } : {}),
	};
};

const writesDescribed = (
	writes: readonly Write[],
): WriteDescription[] =>
	writes.map(({ record, mode }) => ({ record, mode }));

const effectsDescribed = ({
	reads,
	writes,
	flags,
}: Effects<string, string>): EffectsDescription => ({
	...(reads ? { reads: [...reads] } : {}),
	...(writes ? { writes: writesDescribed(writes) } : {}),
	...(flags
		? {
				flags: Object.fromEntries(
					flagWrites(flags).map(([flag, under]) => [
						flag,
						writesDescribed(under),
					]),
				),
			}
		: {}),
});

export const fieldName = (
	{
		names = [],
		metavar,
	}: { readonly names?: readonly string[]; readonly metavar?: string },
	between = ' ',
): string =>
	names.length === 0 ? (metavar ?? '') : names.join(between);

const groupsUnder = (
	commands: Whole['commands'],
	members: Whole['commands'],
	above: readonly string[],
): GroupDescription[] =>
	members.flatMap(parser => {
		const inside = membersOf(parser);
		if (!inside) return [];
		const [name = '', ...aliases] = namesOf(parser);
		const path = [...above, name];
		return [
			{
				path,
				description: declaredDescription(parser) ?? '',
				...(aliases.length === 0 ? {} : { aliases }),
				screen: !!screenAt(commands, path),
			},
			...groupsUnder(commands, inside, path),
		];
	});

/** Rejects with a `TypeError` for a leaf `whole`'s tree does not hold. */
export async function described(
	whole: Whole,
	leaves: readonly Leaf[],
): Promise<ProgramDescription> {
	const { name, brief, description, program, commands } = whole;
	const { exits, variables, versioned, core, records } = whole;
	const pages = new Map<string, Promise<Field[]>>();

	const fieldsAt = (path: readonly string[]): Promise<Field[]> => {
		const key = path.join(' ');
		const page =
			pages.get(key)
			?? describe(program, path).then(({ fields }) => fields);
		pages.set(key, page);
		return page;
	};

	const globals = await fieldsAt([]);
	const global = new Set(globals.map(field => fieldName(field)));

	// The builder says which operands a leaf takes; its group's page
	// says the rest, since no leaf's page lists an operand.
	const operandOf = async (asked: Field): Promise<Field> => {
		const listed = (await fieldsAt(asked.operand?.group ?? [])).find(
			field =>
				field.names.length === 0 && field.metavar === asked.metavar,
		);
		return { ...asked, ...listed, kind: 'operand' };
	};

	return {
		version: DESCRIPTION_VERSION,
		name,
		...(brief === undefined ? {} : { brief }),
		...(description === undefined ? {} : { description }),
		exits: exits.map(({ code, means }) => ({ code, means })),
		variables: variables.map(
			({ name: variable, description, key }) => ({
				name: variable,
				...(description === undefined ? {} : { description }),
				...(key === undefined ? {} : { key }),
			}),
		),
		...(records ? { records: [...records] } : {}),
		// In the order the root's page lists them.
		globals: [
			...globals.map(fieldOf),
			...(versioned === true ? [VERSION_FLAG] : []),
			HELP_FLAG,
		],
		groups: groupsUnder(commands, commands, []).filter(({ path }) =>
			leaves.some(leaf => isUnder(leaf, path)),
		),
		leaves: await Promise.all(
			leaves.map(async (leaf): Promise<LeafDescription> => {
				const found = commandAt(commands, leaf.path);
				if (!found)
					throw new TypeError(
						`described: \`${leaf.path.join(' ')}\` is no leaf of the tree it was given`,
					);
				const effects = effectsOf(found);
				const operands = await Promise.all(
					operandsAsked(commands, leaf.path).map(operandOf),
				);
				const own = (await fieldsAt(leaf.path)).filter(
					field => !global.has(fieldName(field)),
				);
				return {
					path: [...leaf.path],
					spelling: spelled(name, leaf),
					description: leaf.description,
					built: leaf.built,
					...(leaf.names.length > 1
						? { aliases: leaf.names.slice(1) }
						: {}),
					...(leaf.path.length === 1
					&& core.includes(leaf.path[0] ?? '')
						? { core: true }
						: {}),
					fields: [...operands, ...own].map(fieldOf),
					...(effects ? { effects: effectsDescribed(effects) } : {}),
				};
			}),
		),
	};
}

const recordsAt = (
	commands: Whole['commands'],
	path: readonly string[],
): string[] => {
	const found = commandAt(commands, path);
	return recordsOf((found ? effectsOf(found) : undefined) ?? {});
};

/**
 * Throws, naming the leaf by its path, where a leaf of `commands`
 * declares a record outside `records`: a builder checks a leaf as it
 * is built only when it was given the list.
 */
export const assertKept = (
	commands: Whole['commands'],
	records: readonly string[] | undefined,
): void => {
	if (!records) return;
	for (const { path } of leavesOf(commands)) {
		const found = commandAt(commands, path);
		const effects = found ? effectsOf(found) : undefined;
		if (effects) assertDeclares(path.join(' '), effects, records);
	}
};

export const declaredRecords = (
	commands: Whole['commands'],
): string[] => [
	...new Set(
		leavesOf(commands).flatMap(({ path }) => recordsAt(commands, path)),
	),
];

/** It reads no field, so no computed default runs. */
export function matching(
	commands: Whole['commands'],
	words: readonly string[],
): Leaf[] {
	const sought = words.map(word => word.toLowerCase());
	return leavesOf(commands).filter(leaf => {
		const held = [
			spelled('', leaf),
			leaf.description,
			...recordsAt(commands, leaf.path),
		].map(text => text.toLowerCase());
		return sought.every(
			word => word !== '' && held.some(text => text.includes(word)),
		);
	});
}

export function leafLines(
	program: string,
	leaves: readonly Leaf[],
): string[] {
	const spellings = leaves.map(leaf => spelled(program, leaf));
	const width = Math.max(0, ...spellings.map(({ length }) => length));
	return leaves.map(({ description, built }, at) =>
		`${(spellings[at] ?? '').padEnd(width)}  ${listedAs(description, built)}`.trimEnd(),
	);
}

/**
 * `program`'s whole tree. Rejects with a `TypeError` given a copy or a
 * wrapper of the object `program()` answered.
 */
export async function describeProgram<
	C extends Context,
	T,
	R extends string = string,
	S = undefined,
>(program: DefinedProgram<C, T, R, S>): Promise<ProgramDescription<R>> {
	const load = WHOLE.get(program);
	if (!load)
		throw new TypeError(
			'describeProgram: not the object program() answered. A copy or a wrapper of a program cannot be described; pass the program itself.',
		);
	const whole = await load();
	// The cast holds: each leaf was checked against `R` as it was built
	// and again as the program took or loaded it.
	return described(whole, leavesOf(whole.commands)) as Promise<
		ProgramDescription<R>
	>;
}

/**
 * Which writes of a leaf {@link leavesTouching} counts: `always`, those
 * a run makes whatever flags it is given; `flagged`, those a run makes
 * only given a flag, where no `always` write names the record; `any`,
 * either.
 */
export type WriteCondition = 'always' | 'flagged' | 'any';

const writesRecord = (
	writes: readonly WriteDescription[] | undefined,
	record: string,
): boolean => writes?.some(write => write.record === record) === true;

/**
 * The leaves of `description`, in its order, that declare `record`
 * among the records they read.
 */
export function leavesTouching<R extends string>(
	description: ProgramDescription<R>,
	record: NoInfer<R>,
	how: 'reads',
): LeafDescription<R>[];

/**
 * The leaves of `description`, in its order, that declare `record`
 * among the records they write, in any mode. `when` defaults to `any`,
 * counting a write under a flag too.
 */
export function leavesTouching<R extends string>(
	description: ProgramDescription<R>,
	record: NoInfer<R>,
	how: 'writes',
	when?: WriteCondition,
): LeafDescription<R>[];

export function leavesTouching<R extends string>(
	{ leaves }: ProgramDescription<R>,
	record: NoInfer<R>,
	how: 'reads' | 'writes',
	when: WriteCondition = 'any',
): LeafDescription<R>[] {
	return leaves.filter(({ effects }) => {
		if (how === 'reads')
			return effects?.reads?.includes(record) === true;
		const always = writesRecord(effects?.writes, record);
		const flagged = Object.values(effects?.flags ?? {}).some(writes =>
			writesRecord(writes, record),
		);
		switch (when) {
			case 'always':
				return always;
			case 'flagged':
				return flagged && !always;
			default:
				return always || flagged;
		}
	});
}

/**
 * Whether `words` are exactly the path of a leaf of `description` or of
 * a group above one: command names alone, no alias and no operand.
 */
export const isCommandPath = (
	{ leaves, groups = [] }: ProgramDescription,
	words: readonly string[],
): boolean =>
	[...leaves, ...groups].some(
		({ path }) =>
			path.length === words.length
			&& path.every((word, at) => word === words[at]),
	);
