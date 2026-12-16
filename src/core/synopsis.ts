import { group } from '@optique/core/constructs';
import type { Mode, Parser } from '@optique/core/parser';
import type { Usage, UsageTerm } from '@optique/core/usage';

/** The section the commands of a program or a group are listed under. */
export const COMMANDS_SECTION = 'Commands';
/** The section the flags beside those commands are listed under. */
export const FLAGS_SECTION = 'Flags';
/** The section an operand group's operand is listed under, on its page. */
export const OPERAND_SECTION = 'Operand';
/**
 * The section a program's config variables are listed under, on its
 * root page.
 */
export const VARIABLES_SECTION = 'Variables';

// Optique's group() leaves this marker off the parser it wraps, so a
// config-bound option under one never sees the loaded config.
const INHERITS_ANNOTATIONS = Symbol.for(
	'@optique/core/inheritParentAnnotations',
);

const COMMAND_SLOT = {
	type: 'sequence',
	terms: [
		{ type: 'argument', metavar: 'COMMAND' },
		{
			type: 'optional',
			terms: [
				{
					type: 'multiple',
					terms: [{ type: 'argument', metavar: 'ARG' }],
					min: 1,
				},
			],
		},
	],
} as const satisfies UsageTerm;

/** `parser`, its entries listed under `label` in help. */
export function section<M extends Mode, T, S>(
	label: string,
	parser: Parser<M, T, S>,
): Parser<M, T, S> {
	const titled = group(label, parser);
	if (INHERITS_ANNOTATIONS in parser)
		Object.defineProperty(titled, INHERITS_ANNOTATIONS, {
			value: true,
			configurable: true,
			enumerable: false,
		});
	return titled;
}

/** `[flags] COMMAND [ARG...]`: the synopsis of a program over `flags`. */
export const synopsisOver = (flags: Usage): Usage => [
	...flags,
	COMMAND_SLOT,
];

const isCommands = (term: UsageTerm): boolean =>
	term.type === 'exclusive'
	&& term.terms.every(
		alternative => alternative[0]?.type === 'command',
	);

const holdsCommands = (term: UsageTerm): boolean =>
	term.type === 'sequence' && term.terms.some(isCommands);

/**
 * A group's usage with its commands folded into `COMMAND [ARG...]`
 * after the flags, an operand sequenced before them kept before it; a
 * usage naming no commands is returned as it is.
 */
export function synopsis(usage: Usage): Usage {
	const flags = usage.filter(
		term => !isCommands(term) && !holdsCommands(term),
	);
	if (flags.length === usage.length) return usage;
	const operands = usage.flatMap(term =>
		holdsCommands(term) && term.type === 'sequence'
			? term.terms.filter(inner => !isCommands(inner))
			: [],
	);
	// One sequence, since help sorts a lone positional after the rest.
	return [
		...flags,
		{ type: 'sequence', terms: [...operands, ...COMMAND_SLOT.terms] },
	];
}
