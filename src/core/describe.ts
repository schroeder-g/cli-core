import { describe } from '../builder/fields.ts';
import type { AnyParser, Field } from '../builder/fields.ts';
import { operandsAsked } from '../builder/operands.ts';
import { HELP_FLAGS, VERSION_OPTION } from './argv.ts';
import {
	commandAt,
	declaredDescription,
	listedAs,
	membersOf,
	namesOf,
	screenAt,
} from './builders.ts';
import type { CommandParser, Context } from './command.ts';
import type { VariableDescription } from './config.ts';
import { effectsOf } from './effects.ts';
import type { Effects } from './effects.ts';
import type { ExitMeaning } from './exit.ts';
import { leavesOf, spelled } from './leaves.ts';
import type { Leaf } from './leaves.ts';
import type { DefinedProgram } from './program.ts';
import { namesSecret } from './spelling.ts';

interface FieldFacts {
	readonly description?: string;
	readonly choices?: readonly string[];
	/**
	 * The text help prints for a literal default; never given for a
	 * secret or for a computed one.
	 */
	readonly default?: string;
	/** Its default is computed by each run: no value of it is given. */
	readonly computed?: true;
	/** Of this field alone: one of several alternatives is not required. */
	readonly required: boolean;
	readonly repeats?: true;
	/** Its default and its choices are withheld. */
	readonly secret?: true;
	/**
	 * The fields no run takes beside it, each by its first name or
	 * metavar.
	 */
	readonly excludes?: readonly string[];
	/** Exactly one of it and the fields it excludes is required. */
	readonly oneRequired?: true;
}

/** One operand, argument or flag; a key with nothing to say is left out. */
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
				readonly group: readonly string[];
				/** A value that is one of these needs a `--` before it. */
				readonly verbs: readonly string[];
		  }
		| {
				readonly kind: 'argument';
				readonly metavar: string;
		  }
		| { readonly kind: 'passthrough' }
	);

export interface WriteDescription {
	readonly record: string;
	readonly mode?: 'replaces' | 'appends' | 'removes';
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
	readonly aliases?: readonly string[];
	/** cli-core added it to the program, which did not build it. */
	readonly core?: true;
	readonly fields: readonly FieldDescription[];
	readonly effects?: EffectsDescription;
}

export interface GroupDescription {
	readonly path: readonly string[];
	readonly description: string;
	readonly aliases?: readonly string[];
	/** Whether its name alone opens a screen on a terminal. */
	readonly screen: boolean;
}

/** A program's tree as `help --json` prints it. */
export interface ProgramDescription {
	/** Moves when a key is removed, renamed or changes its meaning. */
	readonly version: number;
	readonly name: string;
	readonly brief?: string;
	readonly description?: string;
	readonly exits: readonly ExitMeaning[];
	readonly variables: readonly VariableDescription[];
	readonly globals: readonly FieldDescription[];
	/** Every group above a leaf described, in the tree's order. */
	readonly groups: readonly GroupDescription[];
	readonly leaves: readonly LeafDescription[];
}

export interface Whole {
	readonly name: string;
	readonly brief?: string;
	readonly description?: string;
	/** The names of the leaves cli-core added to the program's own. */
	readonly core: readonly string[];
	readonly exits: readonly ExitMeaning[];
	readonly variables: readonly VariableDescription[];
	readonly program: AnyParser;
	readonly commands: readonly CommandParser<never>[];
	/** Whether the program declares a version, which `--version` prints. */
	readonly versioned?: boolean;
}

const DESCRIPTION_VERSION = 1;

/** `-h/--help` as every page and the globals list it. */
const HELP_FLAG = {
	kind: 'flag',
	names: [...HELP_FLAGS],
	description: 'Show help information.',
	required: false,
} as const satisfies FieldDescription;

/** `--version` as the root's page and the globals list it. */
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
	if (field.operand !== undefined)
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
	const secret =
		field.secret || namesSecret(field.names, field.metavar);
	const { required, ...named } = namedOf(field);
	return {
		...named,
		...(description === '' ? {} : { description }),
		...(choices === undefined || secret
			? {}
			: { choices: [...choices] }),
		...(staticDefault === undefined || secret
			? {}
			: { default: staticDefault }),
		...(field.computedDefault === true ? { computed: true } : {}),
		required,
		...(field.kind === 'multi' ? { repeats: true } : {}),
		...(secret ? { secret: true } : {}),
		...(field.excludes === undefined
			? {}
			: { excludes: [...field.excludes] }),
		...(field.oneRequired === true ? { oneRequired: true } : {}),
	};
};

const effectsDescribed = ({
	reads,
	writes,
}: Effects): EffectsDescription => ({
	...(reads === undefined ? {} : { reads: [...reads] }),
	...(writes === undefined
		? {}
		: {
				writes: writes.map(write =>
					typeof write === 'string'
						? { record: write }
						: { record: write.record, mode: write.mode },
				),
			}),
});

/** A field's name: its flag names joined by `between`, else its metavar. */
export const fieldName = (
	{
		names,
		metavar,
	}: { readonly names: readonly string[]; readonly metavar?: string },
	between = ' ',
): string =>
	names.length === 0 ? (metavar ?? '') : names.join(between);

const isAbove = (group: readonly string[], { path }: Leaf): boolean =>
	group.length < path.length
	&& group.every((word, at) => path[at] === word);

const groupsUnder = (
	commands: Whole['commands'],
	members: Whole['commands'],
	above: readonly string[],
): GroupDescription[] =>
	members.flatMap(parser => {
		const inside = membersOf(parser);
		if (inside === undefined) return [];
		const [name = '', ...aliases] = namesOf(parser);
		const path = [...above, name];
		return [
			{
				path,
				description: declaredDescription(parser) ?? '',
				...(aliases.length === 0 ? {} : { aliases }),
				screen: screenAt(commands, path) !== undefined,
			},
			...groupsUnder(commands, inside, path),
		];
	});

/**
 * `whole` described over `leaves`: all of its tree's, or some. A leaf
 * its tree does not hold is a `TypeError`.
 */
export async function described(
	whole: Whole,
	leaves: readonly Leaf[],
): Promise<ProgramDescription> {
	const { name, brief, description, program, commands } = whole;
	const { exits, variables, versioned, core } = whole;
	const every = leavesOf(commands);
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
	const global = new Set(globals.map(field => fieldName(field)));

	// The builder says which operands a leaf takes; each one's own
	// group's page says the rest, and no leaf's page lists it.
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
		variables: variables.map(variable => ({ ...variable })),
		globals: [
			...globals.map(fieldOf),
			HELP_FLAG,
			...(versioned === true ? [VERSION_FLAG] : []),
		],
		// A group none of whose leaves is asked about is left out.
		groups: groupsUnder(commands, commands, []).filter(
			({ path }) =>
				leaves.some(leaf => isAbove(path, leaf))
				|| !every.some(leaf => isAbove(path, leaf)),
		),
		leaves: await Promise.all(
			leaves.map(async (leaf): Promise<LeafDescription> => {
				const found = commandAt(commands, leaf.path);
				if (found === undefined)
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
					...(effects === undefined
						? {}
						: { effects: effectsDescribed(effects) }),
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
	const { reads = [], writes = [] } =
		(found === undefined ? undefined : effectsOf(found)) ?? {};
	return [
		...reads,
		...writes.map(write =>
			typeof write === 'string' ? write : write.record,
		),
	];
};

/** Every record the leaves of `commands` declare, once each, in order. */
export const declaredRecords = (
	commands: Whole['commands'],
): string[] => [
	...new Set(
		leavesOf(commands).flatMap(({ path }) => recordsAt(commands, path)),
	),
];

/**
 * The leaves of `commands` whose spelling, description or records hold
 * every word, case aside. It reads no field, so it runs no default.
 */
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
