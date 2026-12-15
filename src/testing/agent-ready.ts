import { isCoreLeaf } from '../core/builders.ts';
import type { Context } from '../core/command.ts';
import { describeProgram, fieldName } from '../core/describe.ts';
import type {
	FieldDescription,
	LeafDescription,
} from '../core/describe.ts';
import type { DefinedProgram } from '../core/program.ts';

const nameOf = (field: FieldDescription): string =>
	field.kind === 'passthrough'
		? 'what it passes through'
		: fieldName(
				field.kind === 'flag' ? field : { ...field, names: [] },
				'/',
			);

const lacking = (
	{ description, fields, effects }: LeafDescription,
	effectsAsked: boolean,
): string[] => [
	...(description.trim() === '' ? ['has no description'] : []),
	...fields
		.filter(field => (field.description ?? '').trim() === '')
		.map(field => `${nameOf(field)} has no description`),
	...(effectsAsked && effects === undefined
		? ['declares no effects: `effects: {}` declares that it has none']
		: []),
];

/**
 * Throws unless every leaf of `program` is described for an agent, in
 * one error naming each leaf with what it lacks.
 */
export async function assertAgentReady<C extends Context, T>(
	program: DefinedProgram<C, T>,
): Promise<void> {
	const { name, leaves } = await describeProgram(program);
	// cli-core's leaves always declare effects: counted, they would ask
	// them of a program that declares none.
	const effectsAsked = leaves.some(
		({ path, effects }) =>
			effects !== undefined && !isCoreLeaf(program, path),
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
