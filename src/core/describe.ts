import { describe } from '../builder/fields.ts';
import type { AnyParser, Field } from '../builder/fields.ts';
import { operandsAsked } from '../builder/operands.ts';
import { commandAt, NOT_BUILT_MARK } from './builders.ts';
import type { CommandParser, Context } from './command.ts';
import type { VariableDescription } from './config.ts';
import { effectsOf } from './effects.ts';
import type { Effects } from './effects.ts';
import type { ExitMeaning } from './exit.ts';
import { leavesOf, spelled } from './leaves.ts';
import type { Leaf } from './leaves.ts';
import type { DefinedProgram } from './program.ts';
import { SECRET_NAME } from './spelling.ts';

interface FieldFacts {
	readonly description?: string;
	readonly choices?: readonly string[];
	/** The text help prints on this machine; never given for a secret. */
	readonly default?: string;
	/** Of this field alone: one of several alternatives is not required. */
	readonly required: boolean;
	readonly repeats?: true;
	/** Its default and its choices are withheld. */
	readonly secret?: true;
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
				readonly kind: 'operand' | 'argument';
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
	readonly fields: readonly FieldDescription[];
	readonly effects?: EffectsDescription;
}

/** A program's tree as `help --json` prints it. */
export interface ProgramDescription {
	/** Moves when a key is removed, renamed or changes its meaning. */
	readonly version: number;
	readonly name: string;
	readonly exits: readonly ExitMeaning[];
	readonly variables: readonly VariableDescription[];
	readonly globals: readonly FieldDescription[];
	readonly leaves: readonly LeafDescription[];
}

export interface Whole {
	readonly name: string;
	readonly exits: readonly ExitMeaning[];
	readonly variables: readonly VariableDescription[];
	readonly program: AnyParser;
	readonly commands: readonly CommandParser<never>[];
}

const DESCRIPTION_VERSION = 1;

/** A word that names a credential wherever it stands alone in a name. */
const CREDENTIAL_WORDS: ReadonlySet<string> = new Set([
	'pass',
	'key',
	'auth',
	'apikey',
]);

const CREDENTIAL_NAME = /credential/i;

const WORD_BREAK = /[^a-z0-9]+/;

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

/**
 * Whether a field so named holds a secret: by the builder's rule, or by
 * a credential's word. Neither help nor a description shows its
 * default.
 */
export const namesSecret = (
	names: readonly string[],
	metavar = '',
): boolean =>
	[...names, metavar].some(
		name =>
			SECRET_NAME.test(name)
			|| CREDENTIAL_NAME.test(name)
			|| name
				.toLowerCase()
				.split(WORD_BREAK)
				.some(word => CREDENTIAL_WORDS.has(word)),
	);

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
	return {
		kind: field.kind === 'operand' ? 'operand' : 'argument',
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
		required,
		...(field.kind === 'multi' ? { repeats: true } : {}),
		...(secret ? { secret: true } : {}),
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

const keyOf = ({ names, metavar }: Field): string =>
	names.length === 0 ? (metavar ?? '') : names.join(' ');

/**
 * `whole` described over `leaves`: all of its tree's, or some. A leaf
 * its tree does not hold is a `TypeError`.
 */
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
		exits: exits.map(({ code, means }) => ({ code, means })),
		variables: variables.map(({ name: variable, description }) => ({
			name: variable,
			...(description === undefined ? {} : { description }),
		})),
		globals: globals.map(fieldOf),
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
					field => !global.has(keyOf(field)),
				);
				return {
					path: [...leaf.path],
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
		`${(spellings[at] ?? '').padEnd(width)}  ${description}${built ? '' : NOT_BUILT_MARK}`.trimEnd(),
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
