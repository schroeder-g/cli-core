import { object } from '@optique/core/constructs';
import { argument } from '@optique/core/primitives';
import { z } from 'zod';

import { choiceWord } from '../../args/offers.ts';
import type { OfferSource } from '../../args/offers.ts';
import { hermetic, runCaptured } from '../../testing/index.ts';
import type { Run } from '../../testing/index.ts';
import type { Context } from '../command.ts';
import { defineConfig } from '../config.ts';
import { commands } from '../program.ts';
import type { ProgramSpec, RunProgramOptions } from '../program.ts';

export const config = defineConfig({
	name: 'nt',
	envPrefix: 'NT_',
	schema: z.strictObject({}).prefault({}),
	variables: {},
});

type Config = typeof config.defaults;

const { leaf, program } = commands(config).over();

const nothing = () => ({ steps: [] });

/** A leaf `pick ID`, its `ID` completed by `source`. */
export const pickLeaf = (source: OfferSource) =>
	leaf({
		name: 'pick',
		description: 'Pick one.',
		args: object({
			id: argument(choiceWord(source, { metavar: 'ID' })),
		}),
		plan: nothing,
	});

/** `nt`: `pick ID` over `source`, beside a leaf that takes nothing. */
export const picking = (
	source: OfferSource,
	spec: Partial<ProgramSpec<Context, Config>> = {},
) =>
	program({
		name: 'nt',
		commands: [
			pickLeaf(source),
			leaf({ name: 'other', description: 'Other.', plan: nothing }),
		],
		session: () => ({ context: base => base }),
		...spec,
	});

/** `nt completion zsh <words>`, `pick` and an empty word by default. */
export const completing = (
	nt: ReturnType<typeof picking>,
	words: readonly string[] = ['pick', ''],
	opts: RunProgramOptions<Context, Config> = {},
): Promise<Run> =>
	runCaptured(nt.run, ['completion', 'zsh', ...words], {
		load: hermetic(config),
		...opts,
	});
