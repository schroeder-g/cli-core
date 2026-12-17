const WRITE_MODES = ['replaces', 'appends', 'removes'] as const;

/** What a write does to its record. */
export type WriteMode = (typeof WRITE_MODES)[number];

/** One record a leaf writes, and what the write does to it. */
export interface Write<R extends string = string> {
	readonly record: R;
	readonly mode: WriteMode;
}

/** The records a leaf reads and writes. */
export interface Effects<R extends string = string> {
	readonly reads?: readonly R[];
	readonly writes?: readonly Write<R>[];
}

/** The writes of one mode, one per record named. */
export type Writing<R extends string = string> = (
	...records: R[]
) => Write<R>[];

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
						writes.map(write => Object.freeze({ ...write })),
					),
				}),
	});

export const declareEffects = (
	parser: object,
	effects: Effects,
): void => {
	EFFECTS.set(parser, kept(effects));
};

/** The record each read and write of `effects` names, in order. */
export const recordsOf = ({
	reads = [],
	writes = [],
}: Effects): string[] => [
	...reads,
	...writes.map(({ record }) => record),
];

/** The builder of the writes of `mode`. */
export const writing =
	<R extends string = string>(mode: WriteMode): Writing<R> =>
	(...records) =>
		records.map(record => ({ record, mode }));

/**
 * Throws where a write of `effects` names no mode, as code that is not
 * type-checked may declare one: a record's bare name, or a mode there
 * is none of.
 */
export const assertModes = (
	leaf: string,
	{ writes = [] }: Effects,
): void => {
	for (const write of writes as readonly unknown[]) {
		const { record, mode }: Partial<Write> =
			typeof write === 'object' && write !== null
				? write
				: { record: String(write) };
		if (!(WRITE_MODES as readonly unknown[]).includes(mode))
			throw new Error(
				`${leaf} declares a write of ${record} with no mode: ${WRITE_MODES.slice(0, -1).join(', ')} or ${WRITE_MODES.at(-1)}`,
			);
	}
};

/** Throws where `records` names one record twice. */
export const assertDistinct = (records: readonly string[]): void => {
	const twice = records.find(
		(record, at) => records.indexOf(record) < at,
	);
	if (twice !== undefined)
		throw new Error(`records names ${twice} twice`);
};

/** Throws where `leaf` declares a record that is none of `records`. */
export const assertDeclares = (
	leaf: string,
	effects: Effects,
	records: readonly string[],
): void => {
	const stray = recordsOf(effects).find(
		record => !records.includes(record),
	);
	if (stray !== undefined)
		throw new Error(
			records.length === 0
				? `${leaf} declares the record ${stray}, and the program was given no records`
				: `${leaf} declares the record ${stray}, which is none of the program's: ${records.join(', ')}`,
		);
};

/**
 * The effects the leaf `parser` declared: none where it declared none,
 * and an empty object where it declared that it has none. A route's
 * stand-in not yet loaded answers none too: `describeProgram` loads it.
 */
export const effectsOf = (parser: object): Effects | undefined =>
	EFFECTS.get(parser);

const written = ({ record, mode }: Write): string =>
	`${record} (${mode})`;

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
