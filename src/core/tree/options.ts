import type { DocEntry } from '@optique/core/doc';
import type { Usage, UsageTerm } from '@optique/core/usage';

import { isMarkedSecret } from '../marks.ts';

const SECRET_SUBSTRING = /password|passphrase|secret|token|credential/i;

/**
 * Secret only as a whole word of a name: `--api-key`, never
 * `--keyboard`.
 */
const SECRET_WORDS: ReadonlySet<string> = new Set([
	'pass',
	'passwd',
	'pwd',
	'key',
	'auth',
	'apikey',
	'jwt',
	'bearer',
	'cookie',
	'dsn',
]);

const WORD_BREAK = /[^a-z0-9]+/;

/**
 * Whether a field so named holds a secret its author left unmarked: the
 * one naming rule help, descriptions, the builder and spelling read.
 */
export const namesSecret = (
	names: readonly string[],
	metavar = '',
): boolean =>
	[...names, metavar].some(
		name =>
			SECRET_SUBSTRING.test(name)
			|| name
				.toLowerCase()
				.split(WORD_BREAK)
				.some(word => SECRET_WORDS.has(word)),
	);

const termNamesSecret = (term: UsageTerm): boolean =>
	(term.type === 'option' && namesSecret(term.names, term.metavar))
	|| (term.type === 'argument' && namesSecret([], term.metavar));

const takesValue = (term: UsageTerm): boolean =>
	term.type === 'argument'
	|| (term.type === 'option' && term.metavar !== undefined);

/**
 * Whether `term` takes a value never shown, by its author's mark or its
 * names. A switch takes no value, so is never secret.
 */
export const isSecretTerm = (term: UsageTerm): boolean =>
	takesValue(term) && (isMarkedSecret(term) || termNamesSecret(term));

/**
 * {@link isSecretTerm} for a listed entry, except that one with choices
 * is secret only when marked, never by its names. A `Try:` line reads
 * the bare term, so it still masks such a choice.
 */
export const isSecretEntry = ({
	term,
	choices,
}: Pick<DocEntry, 'term' | 'choices'>): boolean =>
	takesValue(term)
	&& (isMarkedSecret(term) || (!choices && termNamesSecret(term)));

const termsOf = (usage: Usage): UsageTerm[] =>
	usage.flatMap(term => [
		term,
		...('terms' in term ? termsOf([term.terms].flat(2)) : []),
	]);

export interface Options {
	/** In the order read, aliases included. */
	readonly names: ReadonlySet<string>;
	/** Each value-taking option's name, to its metavar. */
	readonly valued: ReadonlyMap<string, string>;
	/** The names in `valued` whose value is a secret. */
	readonly secrets: ReadonlySet<string>;
	/**
	 * Whether these are all it reads: not so for a group, nor for a
	 * command behind a route the run never loaded.
	 */
	readonly whole: boolean;
}

/**
 * The options of `usage` at any depth, then `also`, which take no
 * value.
 */
export function optionsOf(
	usage: Usage,
	also: readonly string[] = [],
	whole = true,
): Options {
	const names = new Set<string>();
	const valued = new Map<string, string>();
	const secrets = new Set<string>();
	for (const term of termsOf(usage)) {
		if (term.type !== 'option') continue;
		for (const name of term.names) {
			names.add(name);
			if (term.metavar === undefined) continue;
			valued.set(name, term.metavar);
			if (isSecretTerm(term)) secrets.add(name);
		}
	}
	for (const name of also) names.add(name);
	return { names, valued, secrets, whole };
}

/**
 * The most positional words `usage` reads: `Infinity` once a
 * word-taking term repeats or a passthrough appears.
 */
export function wordsTaken(usage: Usage): number {
	let most = 0;
	for (const term of usage)
		switch (term.type) {
			case 'argument':
				most += 1;
				break;
			case 'passthrough':
				return Infinity;
			case 'multiple':
				if (wordsTaken(term.terms) > 0) return Infinity;
				break;
			case 'optional':
			case 'sequence':
				most += wordsTaken(term.terms);
				break;
			case 'exclusive':
				most += Math.max(0, ...term.terms.map(wordsTaken));
				break;
			default:
		}
	return most;
}
