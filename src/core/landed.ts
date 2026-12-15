/** The word that ends a run's options: each token after it is a word. */
export const OPTIONS_END = '--';

/**
 * Where in `argv` each word an argv reader's `landed` keeps stands:
 * every word but an option and the value of one of `valued`, each `--`
 * kept with the token after it.
 */
export function landedAt(
	argv: readonly string[],
	valued: ReadonlySet<string>,
): number[] {
	const found: number[] = [];
	for (let at = 0; at < argv.length; at++) {
		const token = argv[at] ?? '';
		if (token === OPTIONS_END) {
			found.push(...[at, at + 1].filter(index => index < argv.length));
			at++;
		} else if (valued.has(token)) at++;
		else if (!token.startsWith('-')) found.push(at);
	}
	return found;
}
