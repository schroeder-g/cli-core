/** One record a leaf writes, and what the write does to it. */
export interface Write<R extends string = string> {
	readonly record: R;
	readonly mode: 'replaces' | 'appends' | 'removes';
}

/** The records a leaf reads and writes. */
export interface Effects<R extends string = string> {
	readonly reads?: readonly R[];
	readonly writes?: readonly (R | Write<R>)[];
}

const READS_LABEL = 'Reads: ';

const WRITES_LABEL = 'Writes: ';

const EFFECTS = new WeakMap<object, Effects>();

// A copy, so a list changed after the leaf is built cannot disagree with
// the page already drawn from it. Absent stays absent.
const kept = ({ reads, writes }: Effects): Effects =>
	Object.freeze({
		...(reads === undefined
			? {}
			: { reads: Object.freeze([...reads]) }),
		...(writes === undefined
			? {}
			: {
					writes: Object.freeze(
						writes.map(write =>
							typeof write === 'string'
								? write
								: Object.freeze({ ...write }),
						),
					),
				}),
	});

export const declareEffects = (
	parser: object,
	effects: Effects,
): void => {
	EFFECTS.set(parser, kept(effects));
};

/**
 * The effects the leaf `parser` declared: none where it declared none,
 * and an empty object where it declared that it has none. A route's
 * stand-in not yet loaded answers none too: `describeProgram` loads it.
 */
export const effectsOf = (parser: object): Effects | undefined =>
	EFFECTS.get(parser);

const written = (write: string | Write): string =>
	typeof write === 'string' ? write : `${write.record} (${write.mode})`;

/** A `Reads:` and a `Writes:` line, each only where it names a record. */
export const effectLines = ({
	reads = [],
	writes = [],
}: Effects): string[] => [
	...(reads.length === 0 ? [] : [`${READS_LABEL}${reads.join(', ')}`]),
	...(writes.length === 0
		? []
		: [`${WRITES_LABEL}${writes.map(written).join(', ')}`]),
];
