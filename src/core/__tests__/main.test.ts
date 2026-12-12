import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const MAIN = join(import.meta.dir, '..', 'main.ts');

const SRC = join(import.meta.dir, '..', '..');

/** The budget of the program whose source never answers. */
const HELD_BUDGET = 1500;

const MEGABYTE = 1_048_576;

/** How long an entry gets to end before the test gives up on it. */
const END_MS = 3000;

const dir = mkdtempSync(join(tmpdir(), 'cli-main-'));

let entries = 0;

afterAll(() => {
	rmSync(dir, { recursive: true, force: true });
});

/**
 * A program's entry script, run as its own process with two arguments:
 * `body` is the program it hands runMain.
 */
const entry = (
	body: string,
	args: readonly string[] = ['one', 'two'],
	prelude = '',
) => {
	const script = join(dir, `entry-${entries++}.ts`);
	writeFileSync(
		script,
		`import { runMain } from ${JSON.stringify(MAIN)};\n${prelude}\nawait runMain(${body});\n`,
	);
	return Bun.spawn(['bun', script, ...args], {
		stdin: 'ignore',
		stdout: 'pipe',
		stderr: 'pipe',
	});
};

/**
 * `nt`, whose `pick ID` asks `port` for its ids and ignores the signal
 * that aborts at the deadline.
 */
const asking = (port: number) =>
	`import { commands } from ${JSON.stringify(join(SRC, 'index.ts'))};
import { argument, choiceWord, object } from ${JSON.stringify(join(SRC, 'args', 'index.ts'))};
import { defineConfig, z } from ${JSON.stringify(join(SRC, 'core', 'config.ts'))};
const config = defineConfig({ name: 'nt', envPrefix: 'NT_', schema: z.strictObject({}).prefault({}), variables: {} });
const { leaf, program } = commands(config).over();
const nothing = () => ({ steps: [] });
const ids = async () => [await (await fetch('http://127.0.0.1:${port}/')).text()];
const nt = program({
	name: 'nt',
	completion: { budget: ${HELD_BUDGET} },
	commands: [
		leaf({ name: 'pick', description: 'Pick one.', args: object({ id: argument(choiceWord(ids)) }), plan: nothing }),
		leaf({ name: 'other', description: 'Other.', plan: nothing }),
	],
	session: () => ({ context: base => base }),
});`;

/** The entry's exit code, or undefined once it has run too long. */
const ended = (proc: Bun.Subprocess): Promise<number | undefined> =>
	Promise.race([
		proc.exited,
		Bun.sleep(END_MS).then(() => {
			proc.kill();
			return undefined;
		}),
	]);

describe('runMain', () => {
	test('ends with the code the program answers, its arguments past the script', async () => {
		const proc = entry(
			'async argv => { console.log(JSON.stringify(argv)); return 3; }',
		);
		expect(await proc.exited).toBe(3);
		expect(await new Response(proc.stdout).text()).toBe(
			'["one","two"]\n',
		);
	});

	test('drains what the program wrote before it ends', async () => {
		const proc = entry(
			`async () => { process.stdout.write('x'.repeat(${MEGABYTE})); return 0; }`,
		);
		const [code, out] = await Promise.all([
			proc.exited,
			new Response(proc.stdout).text(),
		]);
		expect(code).toBe(0);
		expect(out.length).toBe(MEGABYTE);
	});

	test("hands the program its process's start", async () => {
		const proc = entry(
			'async (_argv, main) => { console.log(main.startedAt === performance.timeOrigin); return 0; }',
		);
		expect(await proc.exited).toBe(0);
		expect(await new Response(proc.stdout).text()).toBe('true\n');
	});

	test('ends a completion request whose source ignored its signal, once what it wrote has drained', async () => {
		let asked = 0;
		const held = Bun.listen({
			hostname: '127.0.0.1',
			port: 0,
			socket: {
				open: () => {
					asked++;
				},
				data: () => {},
			},
		});
		try {
			const started = Date.now();
			const proc = entry(
				'nt.run',
				['completion', 'zsh', 'pick', ''],
				asking(held.port),
			);
			const [code, out, err] = await Promise.all([
				ended(proc),
				new Response(proc.stdout).text(),
				new Response(proc.stderr).text(),
			]);
			expect(code).toBe(0);
			expect(err).toBe('');
			expect(out).toContain('--help\0');
			expect(asked).toBe(1);
			expect(Date.now() - started).toBeLessThan(HELD_BUDGET + 1000);
		} finally {
			held.stop(true);
		}
	});

	test('ends quietly, with 0, when its reader closes early', async () => {
		const proc = entry(
			`async () => {
				for (;;) {
					if (!process.stdout.write('line\\n'.repeat(1024)))
						await new Promise(resolve => process.stdout.once('drain', resolve));
				}
			}`,
		);
		const reader = proc.stdout.getReader();
		await reader.read();
		await reader.cancel();
		expect(await ended(proc)).toBe(0);
		expect(await new Response(proc.stderr).text()).toBe('');
	});
});
