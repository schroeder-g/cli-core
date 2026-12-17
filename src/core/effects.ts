const WRITE_MODES = ['replaces', 'appends', 'removes'] as const;

/** What a write does to its record. */
export type WriteMode = (typeof WRITE_MODES)[number];

/** One record a leaf writes, and what the write does to it. */
export interface Write<R extends string = string> {
	readonly record: R;
	readonly mode: WriteMode;
}

// `dryRun` as a command line spells it: `dry-run`.
type Kebab<S extends string> = S extends `${infer Head}${infer Tail}`
	? `${Head extends Lowercase<Head> ? Head : `-${Lowercase<Head>}`}${Kebab<Tail>}`
	: S;

/**
 * The flags of a leaf whose args parse `T`: `--` and the key,
 * kebab-cased, of each value that is a boolean or may be absent, so
 * that giving the flag is what turns it on. `{ dryRun: boolean }` has
 * `--dry-run`.
 */
export type FlagOf<T> = T extends readonly unknown[]
	? never
	: T extends object
		? {
				[K in keyof T & string]-?: boolean extends T[K]
					? `--${Kebab<K>}`
					: undefined extends T[K]
						? `--${Kebab<K>}`
						: never;
			}[keyof T & string]
		: never;

/** The writes each flag `F` adds to a leaf's own, keyed by the flag. */
export type FlagWrites<
	R extends string = string,
	F extends string = string,
> = { readonly [K in F]?: readonly Write<R>[] };

/**
 * The records a leaf reads and writes, over the records `R` and the
 * flags `F` it may key writes by: none unless they are named, as a leaf
 * names its own, `Effects<R, '--fix'>`, or any, `Effects<R, string>`.
 */
export interface Effects<
	R extends string = string,
	F extends string = never,
> {
	readonly reads?: readonly R[];
	/** What a run writes whatever flags it is given. */
	readonly writes?: readonly Write<R>[];
	/**
	 * What a run given each flag writes beside `writes`, keyed by the
	 * flag as typed: `{ '--fix': replaces('board') }`. None where `F`
	 * names no flag, so effects that key none pass to any leaf.
	 */
	readonly flags?: [F] extends [never] ? undefined : FlagWrites<R, F>;
}

/** The writes of one mode, one per record named. */
export type Writing<R extends string = string> = (
	...records: R[]
) => Write<R>[];

const READS_LABEL = 'Reads: ';

const WRITES_LABEL = 'Writes: ';

const FLAG_WRITES_LABEL = (flag: string): string =>
	`Writes with ${flag}: `;

// Effects over any record and any flag: as a leaf of any args declares.
type Declared = Effects<string, string>;

const EFFECTS = new WeakMap<object, Declared>();

const keptWrites = (writes: readonly Write[]): readonly Write[] =>
	Object.freeze(writes.map(write => Object.freeze({ ...write })));

/** Each flag of `flags` that declares writes, with them, in order. */
export const flagWrites = (
	flags: Declared['flags'] = {},
): [string, readonly Write[]][] =>
	Object.entries(flags).flatMap(([flag, writes]) =>
		writes === undefined ? [] : [[flag, writes]],
	);

// A copy, so a list changed after the leaf is built cannot disagree with
// the page already drawn from it. Absent stays absent.
const kept = ({ reads, writes, flags }: Declared): Declared =>
	Object.freeze({
		...(reads === undefined
			? {}
			: { reads: Object.freeze([...reads]) }),
		...(writes === undefined ? {} : { writes: keptWrites(writes) }),
		...(flags === undefined
			? {}
			: {
					flags: Object.freeze(
						Object.fromEntries(
							flagWrites(flags).map(([flag, under]) => [
								flag,
								keptWrites(under),
							]),
						),
					),
				}),
	});

export const declareEffects = (
	parser: object,
	effects: Declared,
): void => {
	EFFECTS.set(parser, kept(effects));
};

/**
 * The record each read and write of `effects` names, in order, a flag's
 * writes after the leaf's own.
 */
export const recordsOf = ({
	reads = [],
	writes = [],
	flags,
}: Declared): string[] => [
	...reads,
	...[
		...writes,
		...flagWrites(flags).flatMap(([, under]) => under),
	].map(({ record }) => record),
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
	{ writes = [], flags }: Declared,
): void => {
	const declared: [string, readonly unknown[]][] = [
		['', writes],
		...flagWrites(flags).map(
			([flag, under]): [string, readonly unknown[]] => [
				` under ${flag}`,
				Array.isArray(under) ? under : [under],
			],
		),
	];
	for (const [where, list] of declared)
		for (const write of list) {
			const { record, mode }: Partial<Write> =
				typeof write === 'object' && write !== null
					? write
					: { record: String(write) };
			if (!(WRITE_MODES as readonly unknown[]).includes(mode))
				throw new Error(
					`${leaf} declares a write of ${record}${where} with no mode: ${WRITE_MODES.slice(0, -1).join(', ')} or ${WRITE_MODES.at(-1)}`,
				);
		}
};

/**
 * Throws where `effects` declares writes under a flag that is none of
 * `own`, the leaf's own option names, as code that is not type-checked
 * may.
 */
export const assertFlags = (
	leaf: string,
	{ flags }: Declared,
	own: ReadonlySet<string>,
): void => {
	const stray = Object.keys(flags ?? {}).find(flag => !own.has(flag));
	if (stray !== undefined)
		throw new Error(
			own.size === 0
				? `${leaf} declares writes under ${stray}, and it has no flag`
				: `${leaf} declares writes under ${stray}, which is none of its flags: ${[...own].join(', ')}`,
		);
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
	effects: Declared,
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
export const effectsOf = (parser: object): Declared | undefined =>
	EFFECTS.get(parser);

const written = ({ record, mode }: Write): string =>
	`${record} (${mode})`;

/**
 * A `Reads:` line, a `Writes:` line and a `Writes with <flag>:` line
 * for each flag, each only where it names a record.
 */
export const effectLines = ({
	reads = [],
	writes = [],
	flags,
}: Declared): string[] => [
	...(reads.length === 0 ? [] : [`${READS_LABEL}${reads.join(', ')}`]),
	...[
		[WRITES_LABEL, writes] as const,
		...flagWrites(flags).map(
			([flag, under]) => [FLAG_WRITES_LABEL(flag), under] as const,
		),
	].flatMap(([label, listed]) =>
		listed.length === 0
			? []
			: [`${label}${listed.map(written).join(', ')}`],
	),
];
