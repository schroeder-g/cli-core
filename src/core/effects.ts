/** One record a leaf writes, and what the write does to it. */
export interface Write<R extends string = string> {
	readonly record: R;
	readonly mode: 'replaces' | 'appends' | 'removes';
}

/**
 * The records of its program a leaf reads and writes, `R` the names the
 * program gives its records; a write names its record alone, or the
 * record and its mode.
 */
export interface Effects<R extends string = string> {
	readonly reads?: readonly R[];
	readonly writes?: readonly (R | Write<R>)[];
}

const READS_LABEL = 'Reads: ';

const WRITES_LABEL = 'Writes: ';

// The effects each leaf declared, which Optique's parsers do not carry.
const EFFECTS = new WeakMap<object, Effects>();

/** Keeps `effects` as what the leaf `parser` declared. */
export const declareEffects = (
	parser: object,
	effects: Effects,
): void => {
	EFFECTS.set(parser, effects);
};

/**
 * The effects the leaf `parser` declared: none for a leaf that declared
 * none, or a parser no `leaf()` built, and an empty object for a leaf
 * that declared it has none.
 */
export const effectsOf = (parser: object): Effects | undefined =>
	EFFECTS.get(parser);

const written = (write: string | Write): string =>
	typeof write === 'string' ? write : `${write.record} (${write.mode})`;

/**
 * `effects` as a help page prints them: a `Reads:` line, then a
 * `Writes:` line, each left out where it would name no record.
 */
export const effectLines = ({
	reads = [],
	writes = [],
}: Effects): string[] => [
	...(reads.length === 0 ? [] : [`${READS_LABEL}${reads.join(', ')}`]),
	...(writes.length === 0
		? []
		: [`${WRITES_LABEL}${writes.map(written).join(', ')}`]),
];
