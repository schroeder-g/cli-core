export const OPTIONS_END = '--';

/** An operand as `landing` places it among the landed words. */
interface LandedAt {
	/** Where its word stands, or would: after its group's name. */
	readonly at: number;
	readonly quoted: boolean;
}

export const wordAt = ({ at, quoted }: LandedAt): number =>
	quoted ? at + 1 : at;

export const groupNameAt = ({ at }: Pick<LandedAt, 'at'>): number =>
	at - 1;

/**
 * The index in `argv` of each word an argv reader's `landed` keeps:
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
