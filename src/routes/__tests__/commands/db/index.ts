import { group } from '../../kit.ts';
import { list, reset } from './local.ts';
import { snapshot } from './snapshot.ts';

export const db = group({
	name: 'db',
	description: 'Manage the databases.',
	commands: [list, reset, snapshot],
});
