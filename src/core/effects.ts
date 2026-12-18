const WRITE_MODES = ['replaces', 'appends', 'removes'] as const;

/** What a write does to its record. */
export type WriteMode = (typeof WRITE_MODES)[number];

/** One record a leaf writes, and what the write does to it. */
export interface Write<R extends string = string> {
	readonly record: R;
	readonly mode: WriteMode;
}

type Kebab<S extends string> = S extends `${infer Head}${infer Tail}`
	? `${Head extends Lowercase<Head> ? Head : `-${Lowercase<Head>}`}${Kebab<Tail>}`
	: S;

/**
 * The flags of a leaf whose args parse `T`: `--` and the kebab-cased
 * key of each value that is a boolean or may be absent, so giving the
 * flag is what turns it on. `{ dryRun: boolean }` has `--dry-run`.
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
 * The records `R` a leaf reads and writes. `F` is the flags it may key
 * writes by: none by default, its own as `Effects<R, '--fix'>`, or any
 * as `Effects<R, string>`.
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
	 * flag as typed: `{ '--fix': replaces('board') }`. Absent where `F`
	 * is `never`, so effects that key no flag fit any leaf.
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

type Declared = Effects<string, string>;

const EFFECTS = new WeakMap<object, Declared>();

const keptWrites = (writes: readonly Write[]): readonly Write[] =>
	Object.freeze(writes.map(write => Object.freeze({ ...write })));

export const flagWrites = (
	flags: Declared['flags'] = {},
): [string, readonly Write[]][] =>
	Object.entries(flags).flatMap(([flag, writes]) =>
		writes ? [[flag, writes]] : [],
	);

// A frozen copy, so a list changed after the leaf is built cannot
// disagree with the help already drawn from it.
const kept = ({ reads, writes, flags }: Declared): Declared =>
	Object.freeze({
		...(reads ? { reads: Object.freeze([...reads]) } : {}),
		...(writes ? { writes: keptWrites(writes) } : {}),
		...(flags
			? {
					flags: Object.freeze(
						Object.fromEntries(
							flagWrites(flags).map(([flag, under]) => [
								flag,
								keptWrites(under),
							]),
						),
					),
				}
			: {}),
	});

export const declareEffects = (
	parser: object,
	effects: Declared,
): void => {
	EFFECTS.set(parser, kept(effects));
};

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
 * Guards code that is not type-checked, which may declare a write as a
 * record's bare name or with a mode there is none of.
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
 * `own` holds the leaf's option names. Guards code that is not
 * type-checked, which may key writes by another flag.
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

export const assertDistinct = (records: readonly string[]): void => {
	const twice = records.find(
		(record, at) => records.indexOf(record) < at,
	);
	if (twice !== undefined)
		throw new Error(`records names ${twice} twice`);
};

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
 * The effects the leaf `parser` declared: `undefined` where it declared
 * nothing, `{}` where it declared that it has no effects. A route's
 * stand-in not yet loaded answers `undefined`; `describeProgram` loads
 * it.
 */
export const effectsOf = (parser: object): Declared | undefined =>
	EFFECTS.get(parser);

const written = ({ record, mode }: Write): string =>
	`${record} (${mode})`;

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
