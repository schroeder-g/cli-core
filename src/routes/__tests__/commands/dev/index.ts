import { group, leaf, saying } from '../../kit.ts';
import { start } from './start.ts';

export const dev = group({
	name: 'dev',
	description: 'Run the stack here.',
	commands: [
		start,
		leaf({
			name: 'stop',
			description: 'Stop the stack.',
			plan: () => saying('stop'),
		}),
	],
	screen: ctx => {
		ctx.out('the dev screen');
		return 0;
	},
});
