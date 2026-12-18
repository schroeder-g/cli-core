import { builders } from '../../core/tree/builders.ts';
import type {
	Action,
	Awaitable,
	Context,
	Operand,
} from '../../core/command.ts';

export interface KitContext extends Context {
	readonly spec?: Operand<string>;
	readonly task?: Operand<string>;
}

/** Each loader the fixture's routes called, by its command's words. */
export const LOADED: string[] = [];

export const { leaf, group, operandGroup } = builders<KitContext>();

/** An action that prints `line` and what the operands read. */
export const saying = (line: string): Action<KitContext> => ({
	readOnly: true,
	run: ctx => {
		const operands = [ctx.spec?.word, ctx.task?.word].filter(
			word => word !== undefined,
		);
		ctx.out([line, ...operands].join(' '));
		return 0;
	},
});

/** `load`, recorded under `words` as it is called. */
export const recording =
	<T>(words: string, load: () => Awaitable<T>) =>
	async (): Promise<T> => {
		LOADED.push(words);
		return load();
	};
