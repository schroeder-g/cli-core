import { ownLeavesOf } from '../core/builders.ts';
import type { Context } from '../core/command.ts';
import { describeProgram } from '../core/describe.ts';
import type {
	FieldDescription,
	LeafDescription,
} from '../core/describe.ts';
import type { DefinedProgram } from '../core/program.ts';

/** What a `Reads:` or `Writes:` line would split a record's name at. */
const BREAKS_A_LINE = /[,()\s]/;

const nameOf = (field: FieldDescription): string => {
	if (field.kind === 'passthrough') return 'what it passes through';
	if (field.kind === 'flag') return (field.names ?? []).join('/');
	return field.metavar ?? field.kind;
};

const misnamed = (
	verb: 'reads' | 'writes',
	records: readonly string[] = [],
): string[] => [
	...records
		.filter(record => record === '' || BREAKS_A_LINE.test(record))
		.map(record =>
			record === ''
				? `${verb} a record with no name`
				: `${verb} ${JSON.stringify(record)}, a name a comma, a parenthesis or a space breaks`,
		),
	...[
		...new Set(
			records.filter((record, at) => records.indexOf(record) < at),
		),
	].map(record => `${verb} ${JSON.stringify(record)} twice`),
];

const lacking = (
	{ description, fields, effects }: LeafDescription,
	effectsAsked: boolean,
): string[] => [
	...(description.trim() === '' ? ['has no description'] : []),
	...fields
		.filter(field => (field.description ?? '').trim() === '')
		.map(field => `${nameOf(field)} has no description`),
	...(effectsAsked && effects === undefined
		? ['declares no effects']
		: []),
	...misnamed('reads', effects?.reads),
	...misnamed(
		'writes',
		effects?.writes?.map(({ record }) => record),
	),
];

/**
 * Throws unless every leaf of `program` is described for an agent, in
 * one error naming each leaf with what it lacks.
 */
export async function assertAgentReady<C extends Context, T>(
	program: DefinedProgram<C, T>,
): Promise<void> {
	const { name, leaves } = await describeProgram(program);
	// cli-core's own leaves always declare effects: counted, they would
	// ask them of a program that declares none.
	const own = new Set(ownLeavesOf(program));
	const effectsAsked = leaves.some(
		({ path, effects }) =>
			effects !== undefined
			&& !(path.length === 1 && own.has(path[0] ?? '')),
	);
	const failures = leaves.flatMap(leaf =>
		lacking(leaf, effectsAsked).map(
			lack => `  ${leaf.spelling}: ${lack}`,
		),
	);
	if (failures.length > 0)
		throw new Error(
			[`${name} is not described for an agent:`, ...failures].join(
				'\n',
			),
		);
}
