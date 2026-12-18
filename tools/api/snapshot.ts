// The public API of a built package: for each `exports` entry's `.d.ts`,
// every export, resolved through re-exports and printed as its declaration.
// The output does not depend on file layout, so a move inside `src` diffs
// clean when the surface is unchanged. `--docs` keeps the TSDoc.
//
// usage: bun tools/api/snapshot.ts [repo] [--docs]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import ts from 'typescript';

interface Entry {
	readonly types: string;
}

const COMPILER_OPTIONS: ts.CompilerOptions = {
	skipLibCheck: true,
	noEmit: true,
	module: ts.ModuleKind.Preserve,
	moduleResolution: ts.ModuleResolutionKind.Bundler,
	target: ts.ScriptTarget.ESNext,
	types: [],
};

const declarationOf = (
	printer: ts.Printer,
	declaration: ts.Declaration,
): string => {
	const node = ts.isVariableDeclaration(declaration)
		? declaration.parent.parent
		: declaration;
	return printer
		.printNode(
			ts.EmitHint.Unspecified,
			node,
			declaration.getSourceFile(),
		)
		.replace(/\s+/g, ' ');
};

const snapshot = (repo: string, docs: boolean): string => {
	const pkg = JSON.parse(
		readFileSync(join(repo, 'package.json'), 'utf8'),
	);
	const entries = Object.entries(
		pkg.exports as Record<string, Entry>,
	).map(([sub, entry]) => [sub, join(repo, entry.types)] as const);
	const program = ts.createProgram(
		entries.map(([, file]) => file),
		COMPILER_OPTIONS,
	);
	const checker = program.getTypeChecker();
	const printer = ts.createPrinter({ removeComments: !docs });
	const out: string[] = [];
	for (const [sub, file] of entries) {
		const source = program.getSourceFile(file);
		const module = source && checker.getSymbolAtLocation(source);
		if (!module) {
			out.push(`${sub}: MISSING ${file}`);
			continue;
		}
		const exported = checker
			.getExportsOfModule(module)
			.sort((a, b) => a.name.localeCompare(b.name));
		for (const symbol of exported) {
			const target =
				symbol.flags & ts.SymbolFlags.Alias
					? checker.getAliasedSymbol(symbol)
					: symbol;
			const named =
				symbol.name === target.name
					? symbol.name
					: `${symbol.name} = ${target.name}`;
			const declarations = (target.declarations ?? []).map(
				declaration => declarationOf(printer, declaration),
			);
			out.push(`${sub} :: ${named}\n  ${declarations.join('\n  ')}`);
		}
	}
	return out.join('\n');
};

const [repo = '.'] = process.argv
	.slice(2)
	.filter(arg => arg !== '--docs');

console.log(snapshot(repo, process.argv.includes('--docs')));
