import type { Context } from '../core/command.ts';
import { describeProgram, fieldName } from '../core/help/describe.ts';
import type {
	FieldDescription,
	LeafDescription,
} from '../core/help/describe.ts';
import type { DefinedProgram } from '../core/spec.ts';

const NO_RECORDS =
	'its leaves declare effects and it was given no records: `cli({ config, records })` names them';

const nameOf = (field: FieldDescription): string =>
	field.kind === 'passthrough'
		? 'what it passes through'
		: fieldName(field, '/');

const undescribed = (fields: readonly FieldDescription[]): string[] =>
	fields
		.filter(field => (field.description ?? '').trim() === '')
		.map(field => `${nameOf(field)} has no description`);

const lacking = (
	{ description, fields, effects }: LeafDescription,
	effectsAsked: boolean,
): string[] => [
	...(description.trim() === '' ? ['has no description'] : []),
	...undescribed(fields),
	...(effectsAsked && effects === undefined
		? ['declares no effects: `effects: {}` declares that it has none']
		: []),
];

/**
 * Throws unless every leaf of `program` and every global is described
 * for an agent, in one error naming each with what it lacks.
 */
export async function assertAgentReady<
	C extends Context,
	T,
	R extends string = string,
	S = undefined,
>(program: DefinedProgram<C, T, R, S>): Promise<void> {
	const { name, globals, leaves, records } =
		await describeProgram(program);
	// cli-core's leaves always declare effects: counted, they would ask
	// them of a program that declares none.
	const effectsAsked = leaves.some(
		({ core, effects }) => effects !== undefined && core !== true,
	);
	const failures = [
		...undescribed(globals).map(lack => `  ${name}: ${lack}`),
		...(effectsAsked && records === undefined
			? [`  ${name}: ${NO_RECORDS}`]
			: []),
		...leaves.flatMap(leaf =>
			lacking(leaf, effectsAsked).map(
				lack => `  ${leaf.spelling}: ${lack}`,
			),
		),
	];
	if (failures.length > 0)
		throw new Error(
			[`${name} is not described for an agent:`, ...failures].join(
				'\n',
			),
		);
}
