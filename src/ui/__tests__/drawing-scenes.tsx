import { Byline } from '../atoms/Byline.tsx';
import { ListItem } from '../atoms/ListItem.tsx';
import type { Scenes } from './in-color.tsx';

/** What the drawing atoms draw in a colour or dim. */
export const SCENES = {
	drawing: {
		byline: () => <Byline parts={['one', 'two']} />,
		'item pointed': () => (
			<ListItem
				label='api'
				pointed
			/>
		),
		'item selected': () => (
			<ListItem
				label='api'
				selected
			/>
		),
		'item disabled': () => (
			<ListItem
				label='api'
				disabled
			/>
		),
		'item described': () => (
			<ListItem
				label='api'
				description='the server'
			/>
		),
		'item pointed and selected': () => (
			<ListItem
				label='api'
				pointed
				selected
			/>
		),
	},
} satisfies Scenes;
