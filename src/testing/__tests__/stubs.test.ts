import { describe, expect, test } from 'bun:test';
import { dirname, join } from 'node:path';

import { findTool } from '../../process/tools.ts';
import { stubTools } from '../index.ts';

const stubs = stubTools({
	git: 'if [ "$1" = push ]; then exit 0; fi\nreal "$@"',
	tool: 'echo stubbed',
});

const ran = (...argv: string[]) => {
	const run = Bun.spawnSync(argv, { env: { ...process.env } });
	return { code: run.exitCode, stdout: run.stdout.toString() };
};

describe('stubTools', () => {
	test('keeps the machine tools only names, after the stubs alone', () => {
		stubs.only(['git', 'env']);
		expect(findTool('tool')).toBe(join(stubs.dir, 'tool'));
		expect(findTool('git')).toBe(join(stubs.dir, 'git'));
		expect(findTool('env')).toBeDefined();
		expect(dirname(findTool('env') ?? '')).not.toBe(stubs.dir);
		expect(findTool('sh')).toBeUndefined();
	});

	test('takes a stub away for the test, which a tool out of reach makes missing', () => {
		stubs.only();
		stubs.unstub('tool');
		expect(findTool('tool')).toBeUndefined();
	});

	test('puts back a stub a test took away', () => {
		stubs.only();
		expect(findTool('tool')).toBe(join(stubs.dir, 'tool'));
	});

	test("passes a call through to the machine's tool, logged as every call is", () => {
		expect(ran('git', '--version').stdout).toStartWith('git version');
		expect(ran('git', 'push')).toEqual({ code: 0, stdout: '' });
		expect(stubs.calls('git')).toEqual(['--version', 'push']);
	});

	test('passes a call through under only, the tool kept or not', () => {
		stubs.only();
		expect(ran('git', '--version').stdout).toStartWith('git version');
	});
});
