import { describe, expect, test } from 'bun:test';

import { drawings } from './theme-scenes.tsx';

/**
 * What each scene drew before the theme, at 80 columns on a terminal
 * with colours, captured from the code as it stood.
 */
const BEFORE: Readonly<Record<string, string>> = {
	'Checkbox checked': '[x]',
	'Checkbox unchecked': '[ ]',
	Hints: '\u001b[2m↑↓ j k move · enter runs · q quits\u001b[22m',
	Link: '\u001b]8;;https://example.com/docs\u0007\u001b[1m\u001b[36mdocs\u001b[39m\u001b[22m\u001b]8;;\u0007',
	'Notice warning': '\u001b[33mthe server did not answer\u001b[39m',
	'Notice info': '\u001b[36mcopied\u001b[39m',
	OneLine: 'alpha beta',
	Pane: '\u001b[2m╭──────────────────────────────────────────────────────────────────────────────╮\u001b[22m\n\u001b[2m│\u001b[22m inside                                                                       \u001b[2m│\u001b[22m\n\u001b[2m╰──────────────────────────────────────────────────────────────────────────────╯\u001b[22m',
	'Status busy': '\u001b[33m… busy    \u001b[39m',
	'Status ready': '\u001b[32m● ready   \u001b[39m',
	'Status failed': '\u001b[31m✗ failed  \u001b[39m',
	'Status idle': '○ idle',
	'Status ended': '◌ ended',
	'Status done': '\u001b[32m✓ done    \u001b[39m',
	'Status skipped': '– skipped',
	Title: '\u001b[1mnt up\u001b[22m\u001b[2m  every service\u001b[22m',
	Columns: 'aa    bbbb\nc     dd\neee',
	KeyHelp:
		'\u001b[2m╭──────────────────────────────────────────────────────────────────────────────╮\u001b[22m\n\u001b[2m│\u001b[22m \u001b[2mkeys · ? or q closes\u001b[22m                                                         \u001b[2m│\u001b[22m\n\u001b[2m│\u001b[22m \u001b[1m↑↓ j k\u001b[22m  move                                                                 \u001b[2m│\u001b[22m\n\u001b[2m│\u001b[22m \u001b[1menter\u001b[22m   runs                                                                 \u001b[2m│\u001b[22m\n\u001b[2m│\u001b[22m \u001b[1mq\u001b[22m       quits                                                                \u001b[2m│\u001b[22m\n\u001b[2m╰──────────────────────────────────────────────────────────────────────────────╯\u001b[22m',
	Labeled: '\u001b[2mport\u001b[22m  8080',
	Painted:
		'\u001b[35mGET \u001b[39m/health \u001b[1m\u001b[32m200\u001b[39m\u001b[22m',
	'PointedWindow counted':
		'\u001b[2m  name\u001b[22m\n  line 0\n  line 1\n\u001b[1m\u001b[36m▸ line 2\u001b[39m\u001b[22m\n  line 3\n\u001b[2m  1 to 4 of 10\u001b[22m',
	'PointedWindow unpointed': '  line 0\n  line 1\n  line 2',
	'PointedWindow empty': '\u001b[2m  nothing\u001b[22m',
	QueryLine: '\u001b[2mquery \u001b[22mab\u001b[7m \u001b[27m',
	'Row on':
		'\u001b[1m\u001b[36m▸ [x] api    worker    \u001b[39m\u001b[22mafter',
	'Row off': '  api  \u001b[2m  worker  \u001b[22m',
	'StatusRow on':
		'\u001b[1m\u001b[36m▸ api    worker    \u001b[22m\u001b[31m✗ down  \u001b[39m  exited 1',
	'StatusRow off':
		'  web  \u001b[2m  site    \u001b[22m  \u001b[32m● up    \u001b[39m  \u001b[2mport 8080\u001b[22m',
	'Frame with a bar':
		'\u001b[1mnt notes\u001b[22m\u001b[2m  which note\u001b[22m\n\n\u001b[2mquery \u001b[22mal\u001b[7m \u001b[27m\n\n16 rows\n\n\u001b[33mthe query keeps no row\u001b[39m\n\u001b[2m↑↓ j k move · enter runs · q quits\u001b[22m\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n',
	'Frame with its help open':
		'\u001b[1mnt notes\u001b[22m\n\n\u001b[2m╭──────────────────────────────────────────────────────────────────────────────╮\u001b[22m\n\u001b[2m│\u001b[22m \u001b[2mkeys · ? or q closes\u001b[22m                                                         \u001b[2m│\u001b[22m\n\u001b[2m│\u001b[22m \u001b[1m↑↓ j k\u001b[22m  move                                                                 \u001b[2m│\u001b[22m\n\u001b[2m│\u001b[22m \u001b[1menter\u001b[22m   runs                                                                 \u001b[2m│\u001b[22m\n\u001b[2m│\u001b[22m \u001b[1mq\u001b[22m       quits                                                                \u001b[2m│\u001b[22m\n\u001b[2m╰──────────────────────────────────────────────────────────────────────────────╯\u001b[22m\n\n\n\u001b[2m↑↓ j k move · enter runs · q quits\u001b[22m\n\n\n\n\n\n\n\n\n\n\n\n',
	ChecklistView:
		'\u001b[1mdeps\u001b[22m\u001b[2m  what to start\u001b[22m\n\n\u001b[1m\u001b[36m▸ [ ] store  data     \u001b[39m\u001b[22mpointed\n  [x] api  \u001b[2m  service\u001b[22m  api\n\n\u001b[2m↑↓ j k move · space toggles · a all · enter confirms · q quits\u001b[22m',
	'ChecklistView empty':
		'\u001b[1mdeps\u001b[22m\n\n\u001b[2mnothing to start\u001b[22m\n\n\u001b[2m↑↓ j k move · space toggles · a all · enter confirms · q quits\u001b[22m',
	PickView:
		'\u001b[1mnt notes show\u001b[22m\u001b[2m  which note\u001b[22m\n\n\u001b[2mquery \u001b[22m\u001b[7m \u001b[27m\n\n\u001b[2m  note   what\u001b[22m\n\u001b[1m\u001b[36m▸ alpha  the first\u001b[39m\u001b[22m\n  beta   the second\n\n\n\u001b[2mtype filters · ↑↓ move · enter picks · esc cancels\u001b[22m\n\n\n\n\n\n\n\n\n\n\n\n\n',
	LogViewer:
		'\u001b[1mnt logs\u001b[22m\u001b[2m  every run\u001b[22m\n\n\u001b[36m1 api\u001b[39m\u001b[2m · \u001b[22m\u001b[32m2 web\u001b[39m\u001b[2m · \u001b[22m\u001b[35m3 db\u001b[39m\u001b[2m · \u001b[22m\u001b[33m4 cache\u001b[39m\u001b[2m · \u001b[22m\u001b[34m5 queue\u001b[39m\u001b[2m · \u001b[22m\u001b[31m6 mail\u001b[39m\u001b[2m · \u001b[22m\u001b[36m7 cron\u001b[39m\u001b[2m · / no pattern\u001b[22m\n\n\u001b[36mapi\u001b[39m    \u001b[2m12:00:01\u001b[22m \u001b[36minfo\u001b[39m \u001b[35mGET\u001b[39m /api \u001b[32m200\u001b[39m\n\u001b[36mapi\u001b[39m    \u001b[2m12:00:02\u001b[22m \u001b[1m\u001b[31merror\u001b[39m\u001b[22m api failed\n\u001b[32mweb\u001b[39m    \u001b[2m12:00:01\u001b[22m \u001b[36minfo\u001b[39m \u001b[35mGET\u001b[39m /web \u001b[32m200\u001b[39m\n\u001b[32mweb\u001b[39m    \u001b[2m12:00:02\u001b[22m \u001b[1m\u001b[31merror\u001b[39m\u001b[22m web failed\n\u001b[35mdb\u001b[39m     \u001b[2m12:00:01\u001b[22m \u001b[36minfo\u001b[39m \u001b[35mGET\u001b[39m /db \u001b[32m200\u001b[39m\n\u001b[35mdb\u001b[39m     \u001b[2m12:00:02\u001b[22m \u001b[1m\u001b[31merror\u001b[39m\u001b[22m db failed\n\u001b[33mcache\u001b[39m  \u001b[2m12:00:01\u001b[22m \u001b[36minfo\u001b[39m \u001b[35mGET\u001b[39m /cache \u001b[32m200\u001b[39m\n\u001b[33mcache\u001b[39m  \u001b[2m12:00:02\u001b[22m \u001b[1m\u001b[31merror\u001b[39m\u001b[22m cache failed\n\u001b[34mqueue\u001b[39m  \u001b[2m12:00:01\u001b[22m \u001b[36minfo\u001b[39m \u001b[35mGET\u001b[39m /queue \u001b[32m200\u001b[39m\n\u001b[34mqueue\u001b[39m  \u001b[2m12:00:02\u001b[22m \u001b[1m\u001b[31merror\u001b[39m\u001b[22m queue failed\n\u001b[31mmail\u001b[39m   \u001b[2m12:00:01\u001b[22m \u001b[36minfo\u001b[39m \u001b[35mGET\u001b[39m /mail \u001b[32m200\u001b[39m\n\u001b[31mmail\u001b[39m   \u001b[2m12:00:02\u001b[22m \u001b[1m\u001b[31merror\u001b[39m\u001b[22m mail failed\n\u001b[36mcron\u001b[39m   \u001b[2m12:00:01\u001b[22m \u001b[36minfo\u001b[39m \u001b[35mGET\u001b[39m /cron \u001b[32m200\u001b[39m\n\u001b[36mcron\u001b[39m   \u001b[2m12:00:02\u001b[22m \u001b[1m\u001b[31merror\u001b[39m\u001b[22m cron failed\n\n\n\n\n\u001b[2mshowing 1-14 of 14 · following\u001b[22m\n\u001b[2m↑↓ j k scroll · 1-9 toggles that log · / pattern · ? all keys · q quits\u001b[22m',
	'LogViewer with a source gone':
		'\u001b[1mnt logs\u001b[22m\u001b[2m  every run\u001b[22m\n\n\u001b[36m1 api\u001b[39m\u001b[2m · \u001b[22m\u001b[32m2 db\u001b[39m\u001b[2m · \u001b[22m\u001b[35m3 cache\u001b[39m\u001b[2m · \u001b[22m\u001b[33m4 queue\u001b[39m\u001b[2m · \u001b[22m\u001b[34m5 mail\u001b[39m\u001b[2m · \u001b[22m\u001b[31m6 cron\u001b[39m\u001b[2m · / no pattern\u001b[22m\n\n\u001b[36mapi\u001b[39m    \u001b[2m12:00:01\u001b[22m \u001b[36minfo\u001b[39m \u001b[35mGET\u001b[39m /api \u001b[32m200\u001b[39m\n\u001b[36mapi\u001b[39m    \u001b[2m12:00:02\u001b[22m \u001b[1m\u001b[31merror\u001b[39m\u001b[22m api failed\n\u001b[37mweb\u001b[39m    \u001b[2m12:00:01\u001b[22m \u001b[36minfo\u001b[39m \u001b[35mGET\u001b[39m /web \u001b[32m200\u001b[39m\n\u001b[37mweb\u001b[39m    \u001b[2m12:00:02\u001b[22m \u001b[1m\u001b[31merror\u001b[39m\u001b[22m web failed\n\u001b[32mdb\u001b[39m     \u001b[2m12:00:01\u001b[22m \u001b[36minfo\u001b[39m \u001b[35mGET\u001b[39m /db \u001b[32m200\u001b[39m\n\u001b[32mdb\u001b[39m     \u001b[2m12:00:02\u001b[22m \u001b[1m\u001b[31merror\u001b[39m\u001b[22m db failed\n\u001b[35mcache\u001b[39m  \u001b[2m12:00:01\u001b[22m \u001b[36minfo\u001b[39m \u001b[35mGET\u001b[39m /cache \u001b[32m200\u001b[39m\n\u001b[35mcache\u001b[39m  \u001b[2m12:00:02\u001b[22m \u001b[1m\u001b[31merror\u001b[39m\u001b[22m cache failed\n\u001b[33mqueue\u001b[39m  \u001b[2m12:00:01\u001b[22m \u001b[36minfo\u001b[39m \u001b[35mGET\u001b[39m /queue \u001b[32m200\u001b[39m\n\u001b[33mqueue\u001b[39m  \u001b[2m12:00:02\u001b[22m \u001b[1m\u001b[31merror\u001b[39m\u001b[22m queue failed\n\u001b[34mmail\u001b[39m   \u001b[2m12:00:01\u001b[22m \u001b[36minfo\u001b[39m \u001b[35mGET\u001b[39m /mail \u001b[32m200\u001b[39m\n\u001b[34mmail\u001b[39m   \u001b[2m12:00:02\u001b[22m \u001b[1m\u001b[31merror\u001b[39m\u001b[22m mail failed\n\u001b[31mcron\u001b[39m   \u001b[2m12:00:01\u001b[22m \u001b[36minfo\u001b[39m \u001b[35mGET\u001b[39m /cron \u001b[32m200\u001b[39m\n\u001b[31mcron\u001b[39m   \u001b[2m12:00:02\u001b[22m \u001b[1m\u001b[31merror\u001b[39m\u001b[22m cron failed\n\n\n\n\n\u001b[2mshowing 1-14 of 14 · following\u001b[22m\n\u001b[2m↑↓ j k scroll · 1-9 toggles that log · / pattern · ? all keys · q quits\u001b[22m',
	'LogViewer filtered':
		'\u001b[1mnt logs\u001b[22m\u001b[2m  every run\u001b[22m\n\n\u001b[36m1 api\u001b[39m\u001b[2m · \u001b[9m2 web\u001b[29m · \u001b[22m\u001b[35m3 db\u001b[39m\u001b[2m · \u001b[22m\u001b[33m4 cache\u001b[39m\u001b[2m · \u001b[22m\u001b[34m5 queue\u001b[39m\u001b[2m · \u001b[22m\u001b[31m6 mail\u001b[39m\u001b[2m · \u001b[22m\u001b[36m7 cron\u001b[39m\u001b[2m · / \u001b[22m\u001b[33mfailed\u001b[39m\n\n\u001b[36mapi\u001b[39m    \u001b[2m12:00:02\u001b[22m \u001b[1m\u001b[31merror\u001b[39m\u001b[22m api \u001b[7mfailed\u001b[27m\n\u001b[35mdb\u001b[39m     \u001b[2m12:00:02\u001b[22m \u001b[1m\u001b[31merror\u001b[39m\u001b[22m db \u001b[7mfailed\u001b[27m\n\u001b[33mcache\u001b[39m  \u001b[2m12:00:02\u001b[22m \u001b[1m\u001b[31merror\u001b[39m\u001b[22m cache \u001b[7mfailed\u001b[27m\n\u001b[34mqueue\u001b[39m  \u001b[2m12:00:02\u001b[22m \u001b[1m\u001b[31merror\u001b[39m\u001b[22m queue \u001b[7mfailed\u001b[27m\n\u001b[31mmail\u001b[39m   \u001b[2m12:00:02\u001b[22m \u001b[1m\u001b[31merror\u001b[39m\u001b[22m mail \u001b[7mfailed\u001b[27m\n\u001b[36mcron\u001b[39m   \u001b[2m12:00:02\u001b[22m \u001b[1m\u001b[31merror\u001b[39m\u001b[22m cron \u001b[7mfailed\u001b[27m\n\n\n\n\n\n\n\n\n\n\n\n\n\u001b[2mshowing 1-6 of 6 · following · 8 filtered out\u001b[22m\n\u001b[2m↑↓ j k scroll · 1-9 toggles that log · / pattern · ? all keys · q quits\u001b[22m',
};

describe('the theme', () => {
	test('the default theme draws as before', () => {
		expect(drawings().before).toEqual(BEFORE);
	});
});
