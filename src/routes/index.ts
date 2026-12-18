import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, sep } from 'node:path';

import { or } from '@optique/core/constructs';
import { formatMessage } from '@optique/core/message';
import type { Message } from '@optique/core/message';
import { getDocPage } from '@optique/core/parser';

import {
	declaredDescription,
	declaredOf,
	isBuilt,
	isRoute,
	scopeOf,
} from '../core/tree/builders.ts';
import { nameOf } from '../core/command.ts';
import type {
	CommandParser,
	Member,
	OperandManifest,
} from '../core/command.ts';
import { messageOf, Refusal } from '../core/errors.ts';

/** Which commands to write the routes of. */
export interface RoutesOptions {
	/** The module that exports the program's commands. */
	readonly entry: string;
	/** The name it exports them under; `COMMANDS` by default. */
	readonly export?: string;
}

/** The routes of a program's commands, as `routes.gen.ts` holds them. */
export interface Routes {
	/** `routes.gen.ts`, beside the entry. */
	readonly file: string;
	readonly text: string;
	/**
	 * Each command under a group that loads with its group alone, and
	 * each operand group whose operand no module exports apart.
	 */
	readonly notes: readonly string[];
	readonly commands: number;
	readonly groups: number;
}

/** The first line at which a file differs from its routes, from 1. */
export interface RoutesDifference {
	readonly line: number;
	readonly old: string;
	readonly new: string;
}

export interface WriteRoutesOptions extends RoutesOptions {
	/** Compare the file with its routes rather than write it. */
	readonly check?: boolean;
}

export interface RoutesWrite {
	readonly routes: Routes;
	readonly outcome: 'written' | 'unchanged' | 'stale';
	/** Where a stale file first differs. */
	readonly difference?: RoutesDifference;
}

const FILE = 'routes.gen.ts';

const SOURCES = '**/*.{ts,tsx}';

const quoted = (text: string): string => JSON.stringify(text);

/** Where a command is exported: a module, by its path from the entry's. */
interface Export {
	readonly path: string;
	readonly name: string;
}

/** One route as the file writes it. */
interface Node {
	readonly name: string;
	readonly description: string;
	readonly aliases: readonly string[];
	readonly unbuilt?: true;
	readonly load?: Export;
	readonly group?: {
		readonly operand?: OperandManifest;
		readonly footer?: string | readonly string[];
		readonly scope?: Export;
		readonly whole: Export;
		readonly members: readonly Node[];
	};
}

const isSource = (path: string): boolean =>
	!path
		.split(sep)
		.some(part => part === '__tests__' || part === 'node_modules')
	&& !/\.test\.tsx?$/.test(path)
	&& !path.endsWith('.d.ts')
	&& basename(path) !== FILE;

const isCommand = (value: unknown): value is CommandParser<never> =>
	typeof value === 'object'
	&& value !== null
	&& 'parse' in value
	&& 'usage' in value
	&& Array.isArray(value.usage)
	&& (value.usage[0] as { type?: string } | undefined)?.type
		=== 'command';

const textOf = (description: Message): string =>
	description.every(term => term.type === 'text')
		? description.map(term => term.text).join('')
		: formatMessage(description, { colors: false, quotes: false });

/**
 * A command's description as it was declared, which its route's
 * stand-in marks where it is unbuilt; as help lists it for a command
 * the builders did not make.
 */
async function descriptionOf(parser: CommandParser<never>) {
	const declared = declaredDescription(parser);
	if (declared !== undefined) return declared;
	const page = await getDocPage(or(parser), []);
	const entry = page?.sections.flatMap(section => section.entries)[0];
	return entry?.description === undefined
		? ''
		: textOf(entry.description);
}

const aliasesOf = (parser: CommandParser<never>): readonly string[] => {
	const [term] = parser.usage;
	return term?.type === 'command' ? (term.aliases ?? []) : [];
};

/** Whether `value` holds an operand and an `over`, as a scope does. */
const isScope = (
	value: unknown,
): value is { readonly operand: unknown; readonly over: unknown } =>
	typeof value === 'object'
	&& value !== null
	&& 'operand' in value
	&& 'over' in value;

/**
 * Each command and each operand scope the modules under `dir` export,
 * keyed by identity.
 */
async function exportsUnder(dir: string) {
	const paths = [...new Bun.Glob(SOURCES).scanSync({ cwd: dir })]
		.filter(isSource)
		.sort();
	const exported = new Map<object, Export[]>();
	for (const found of paths) {
		const path = found.split(sep).join('/');
		const module = (await import(join(dir, found)).catch(
			(error: unknown) => {
				throw new Refusal(`${path} does not load: ${messageOf(error)}`);
			},
		)) as Record<string, unknown>;
		for (const [name, value] of Object.entries(module)) {
			if (!isCommand(value) && !isScope(value)) continue;
			const at = exported.get(value) ?? [];
			if (!at.some(other => other.path === path))
				at.push({ path, name });
			exported.set(value, at);
		}
	}
	return exported;
}

/** The routes of the commands `entry` exports, read from their tree. */
export async function routesOf({
	entry,
	export: exported = 'COMMANDS',
}: RoutesOptions): Promise<Routes> {
	if (!existsSync(entry)) throw new Refusal(`${entry} does not exist`);
	const dir = dirname(entry);
	const exports = await exportsUnder(dir);
	const entryName = basename(entry);
	const top = ((await import(entry)) as Record<string, unknown>)[
		exported
	];
	if (!Array.isArray(top))
		throw new Refusal(`${entryName} exports no ${exported}`);
	const notes: string[] = [];
	let commands = 0;
	let groups = 0;

	const exportOf = (
		parser: CommandParser<never>,
		words: string,
	): Export | undefined => {
		const at = exports.get(parser) ?? [];
		if (at.length > 1)
			throw new Refusal(
				`${words} is exported by ${at.map(({ path }) => path).join(' and ')}: export it from one`,
			);
		return at[0];
	};

	/** Where the operand group `parser` is scoped apart from its verbs. */
	const scopeExportOf = (
		parser: CommandParser<never>,
		words: string,
	): Export | undefined => {
		const spec = scopeOf(parser)?.spec;
		if (spec === undefined) return undefined;
		const at = [...exports].flatMap(([value, found]) =>
			isScope(value)
			&& value.operand === spec.operand
			&& value.over === spec.over
				? found
				: [],
		);
		if (at.length > 1)
			throw new Refusal(
				`${words}'s operand and over are exported by ${at.map(({ path }) => path).join(' and ')}: export them from one`,
			);
		if (at.length === 0)
			notes.push(
				`${words} loads whole past its operand: no module exports its operand and over apart`,
			);
		return at[0];
	};

	const nodeOf = async (
		member: Member<never>,
		above: readonly string[],
	): Promise<Node> => {
		const route = isRoute(member) ? member : undefined;
		const parser =
			route === undefined
				? (member as CommandParser<never>)
				: await (route.group?.whole ?? route.load)?.();
		const words = [
			...above,
			route?.name ?? nameOf(member as CommandParser<never>),
		].join(' ');
		if (parser === undefined)
			throw new Refusal(`${words} has nothing to load`);
		const description = await descriptionOf(parser);
		if (route !== undefined && route.name !== nameOf(parser))
			throw new Refusal(`${words} loads ${nameOf(parser)}`);
		if (route !== undefined && route.description !== description)
			throw new Refusal(
				`${words} is described by its route as ${quoted(route.description)} but by its command as ${quoted(description)}`,
			);
		const declared = declaredOf(parser);
		const unbuilt = declared === undefined && !isBuilt(parser);
		if (route?.unbuilt === true && declared !== undefined)
			throw new Refusal(
				`${words} is a group, whose route takes no unbuilt: its commands answer`,
			);
		if (route !== undefined && (route.unbuilt === true) !== unbuilt)
			throw new Refusal(
				unbuilt
					? `${words} is built by its route but unbuilt by its command: its route takes unbuilt: true`
					: `${words} is unbuilt by its route but built by its command`,
			);
		const found = exportOf(parser, words);
		const named = {
			name: nameOf(parser),
			description,
			aliases: aliasesOf(parser),
		};
		if (declared === undefined) {
			commands += 1;
			const leaf: Node = unbuilt ? { ...named, unbuilt: true } : named;
			if (found !== undefined) return { ...leaf, load: found };
			if (above.length === 0)
				throw new Refusal(`${words} is a command no module exports`);
			notes.push(`${words} loads with its group`);
			return leaf;
		}
		if (found === undefined)
			throw new Refusal(`${words} is a group no module exports`);
		groups += 1;
		const scope = scopeExportOf(parser, words);
		const path = [...above, named.name];
		const members: Node[] = [];
		for (const inner of declared.members)
			members.push(await nodeOf(inner, path));
		return {
			...named,
			group: {
				operand: declared.operand,
				footer: declared.footer,
				scope,
				whole: found,
				members,
			},
		};
	};

	const nodes: Node[] = [];
	for (const member of top as Member<never>[])
		nodes.push(await nodeOf(member, []));
	return {
		file: join(dir, FILE),
		text: render(nodes, exported, entryName),
		notes,
		commands,
		groups,
	};
}

const loader = ({ path, name }: Export): string =>
	`() => import(${quoted(`./${path}`)}).then(module => module.${name})`;

const indented = (depth: number) => '\t'.repeat(depth);

function nodeLines(node: Node, depth: number): string[] {
	const at = indented(depth + 1);
	const lines = [
		`${indented(depth)}{`,
		`${at}name: ${quoted(node.name)},`,
		`${at}description: ${quoted(node.description)},`,
	];
	if (node.aliases.length > 0)
		lines.push(
			`${at}aliases: [${node.aliases.map(quoted).join(', ')}],`,
		);
	if (node.unbuilt === true) lines.push(`${at}unbuilt: true,`);
	if (node.load !== undefined)
		lines.push(`${at}load: ${loader(node.load)},`);
	const { group } = node;
	if (group !== undefined) {
		const inner = indented(depth + 2);
		lines.push(`${at}group: {`);
		const { operand, footer } = group;
		if (operand !== undefined)
			lines.push(
				`${inner}operand: { metavar: ${quoted(operand.metavar)}${operand.description === undefined ? '' : `, description: ${quoted(operand.description)}`} },`,
			);
		if (footer !== undefined)
			lines.push(
				`${inner}footer: ${typeof footer === 'string' ? quoted(footer) : `[${footer.map(quoted).join(', ')}]`},`,
			);
		if (group.scope !== undefined)
			lines.push(`${inner}scope: ${loader(group.scope)},`);
		lines.push(
			`${inner}whole: ${loader(group.whole)},`,
			`${inner}members: [`,
		);
		for (const member of group.members)
			lines.push(...nodeLines(member, depth + 3));
		lines.push(`${inner}],`, `${at}},`);
	}
	lines.push(`${indented(depth)}},`);
	return lines;
}

function render(
	nodes: readonly Node[],
	exported: string,
	entryName: string,
): string {
	return [
		`// Generated by \`cli-core routes\` from ${exported} in ${entryName}. Do not edit: run it again after a change to the commands; \`--check\` fails while this file is stale.`,
		'',
		'export const ROUTES = [',
		...nodes.flatMap(node => nodeLines(node, 1)),
		'] as const;',
		'',
	].join('\n');
}

const differenceOf = (
	old: string,
	text: string,
): RoutesDifference | undefined => {
	const was = old.split('\n');
	const now = text.split('\n');
	for (let index = 0; index < Math.max(was.length, now.length); index++)
		if (was[index] !== now[index])
			return {
				line: index + 1,
				old: was[index] ?? '',
				new: now[index] ?? '',
			};
	return undefined;
};

/**
 * Writes `routes.gen.ts` beside the entry, unless it holds the routes
 * already; with `check`, compares it alone.
 */
export async function writeRoutes({
	check = false,
	...options
}: WriteRoutesOptions): Promise<RoutesWrite> {
	const routes = await routesOf(options);
	const old = existsSync(routes.file)
		? readFileSync(routes.file, 'utf8')
		: undefined;
	const difference =
		old === undefined
			? { line: 1, old: '', new: routes.text.split('\n')[0] ?? '' }
			: differenceOf(old, routes.text);
	if (difference === undefined) return { routes, outcome: 'unchanged' };
	if (check) return { routes, outcome: 'stale', difference };
	writeFileSync(routes.file, routes.text);
	return { routes, outcome: 'written' };
}
