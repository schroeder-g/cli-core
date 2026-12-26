import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import ts from 'typescript';

const ROOT = join(import.meta.dir, '..', '..', '..');

/**
 * Every name the terminal components add to `/ui`, values and types, by
 * the module that declares it. The entry and the README are both held
 * to it.
 */
const COMPONENTS: Readonly<Record<string, readonly string[]>> = {
	'theme.tsx': [
		'Theme',
		'PartialTheme',
		'DEFAULT_THEME',
		'themeOf',
		'themeAtom',
		'ThemeScope',
		'useTheme',
	],
	'atoms/StatusIcon.tsx': ['StatusIcon'],
	'atoms/Divider.tsx': ['Divider'],
	'atoms/ProgressBar.tsx': ['ProgressBar'],
	'atoms/Byline.tsx': ['Byline'],
	'atoms/ListItem.tsx': ['ListItem'],
	'atoms/Spinner.tsx': ['Spinner'],
	'molecules/LoadingState.tsx': ['LoadingState'],
	'molecules/OrderedList.tsx': ['OrderedList', 'OrderedItem'],
	'keys.ts': ['keysOver'],
	'hooks/useScroll.ts': [
		'Scroll',
		'ScrollWindow',
		'scrollKeys',
		'scrolledTo',
		'windowOf',
		'useScroll',
	],
	'molecules/ScrollBox.tsx': ['ScrollBox'],
	'text-edit.ts': [
		'TextEdit',
		'TextSlice',
		'textEditOf',
		'typed',
		'erased',
		'movedBy',
		'movedTo',
		'masked',
		'sliceWithin',
	],
	'hooks/useTextInput.ts': [
		'TextInputHandlers',
		'TextInputOptions',
		'textInputKeys',
		'useTextInput',
	],
	'molecules/TextInput.tsx': ['TextInput'],
	'molecules/Dialog.tsx': ['Dialog', 'dialogKeys'],
	'hooks/useTabs.ts': ['tabsKeys', 'tabAt'],
	'molecules/Tabs.tsx': ['Tabs', 'Tab'],
	'hooks/useSelect.ts': [
		'SelectOption',
		'Selecting',
		'MultiSelecting',
		'SelectKeys',
		'MultiSelectKeys',
		'selecting',
		'multiSelecting',
		'pointedOf',
		'selectKeys',
		'multiSelectKeys',
	],
	'Select.tsx': ['Select'],
	'MultiSelect.tsx': ['MultiSelect'],
	'fuzzy.ts': ['FuzzyMatch', 'fuzzyMatch', 'fuzzyKept'],
	'FuzzyPicker.tsx': ['FuzzyPicker'],
	'tree.ts': [
		'TreeNode',
		'TreeRow',
		'TreeState',
		'TreeKeys',
		'isBranch',
		'rowsOf',
		'treeStateOf',
		'pointedNode',
		'treeScroll',
		'toggled',
		'treeKeys',
	],
	'TreeSelect.tsx': ['TreeSelect'],
	'hooks/useWizard.ts': [
		'WizardGiven',
		'WizardStepSpec',
		'WizardStep',
		'WizardState',
		'WizardKeys',
		'WizardOptions',
		'Wizarding',
		'wizardStep',
		'wizardOf',
		'wizardKeys',
		'useWizard',
	],
	'Wizard.tsx': ['Wizard'],
};

const NAMES = Object.values(COMPONENTS).flat();

/**
 * The runtime dependencies of the package at `4c709af`, before the
 * components.
 */
const DEPENDENCIES_BEFORE = [
	'@inkjs/ui',
	'@logtape/logtape',
	'@optique/config',
	'@optique/core',
	'@optique/logtape',
	'@optique/run',
	'es-toolkit',
	'zod',
];

/** Its peers then, which the components leave as they were. */
const PEERS = ['ink', 'react'];

/** The one dependency the components add, by the decision "AC3.4 added". */
const ADDED = 'jotai';

const UI_ROW = /^\| `\/ui` \|.*$/m;

/**
 * Every name a module exports, its types among them, declared in
 * `module` or re-exported.
 */
function exportsOf(module: string): Map<string, string> {
	const program = ts.createProgram([module], {
		noEmit: true,
		skipLibCheck: true,
		allowImportingTsExtensions: true,
		jsx: ts.JsxEmit.ReactJSX,
		module: ts.ModuleKind.Preserve,
		moduleResolution: ts.ModuleResolutionKind.Bundler,
		target: ts.ScriptTarget.ESNext,
		types: [],
	});
	const checker = program.getTypeChecker();
	const source = program.getSourceFile(module);
	const symbol = source && checker.getSymbolAtLocation(source);
	if (symbol === undefined)
		throw new Error(`${module} is not a module`);
	return new Map(
		checker.getExportsOfModule(symbol).map(exported => {
			const target =
				exported.flags & ts.SymbolFlags.Alias
					? checker.getAliasedSymbol(exported)
					: exported;
			return [
				exported.name,
				target.declarations?.[0]?.getSourceFile().fileName ?? '',
			];
		}),
	);
}

test('the ui entry exports every component', () => {
	const exported = exportsOf(join(ROOT, 'src', 'ui', 'index.ts'));
	const missing = Object.entries(COMPONENTS).flatMap(([file, names]) =>
		names
			.filter(
				name => exported.get(name) !== join(ROOT, 'src', 'ui', file),
			)
			.map(name => `${name} from ${file}`),
	);
	expect(missing).toEqual([]);
});

test('the ui entry exports nothing of a component the list leaves out', () => {
	const listed = new Set(NAMES);
	const files = new Set(
		Object.keys(COMPONENTS)
			.filter(file => file !== 'keys.ts')
			.map(file => join(ROOT, 'src', 'ui', file)),
	);
	const unlisted = [
		...exportsOf(join(ROOT, 'src', 'ui', 'index.ts')),
	].flatMap(([name, file]) =>
		files.has(file) && !listed.has(name) ? [name] : [],
	);
	expect(unlisted).toEqual([]);
});

test('the ui entry adds no dependency', () => {
	const manifest: {
		readonly dependencies: Record<string, string>;
		readonly peerDependencies: Record<string, string>;
	} = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
	expect(Object.keys(manifest.dependencies).toSorted()).toEqual(
		[...DEPENDENCIES_BEFORE, ADDED].toSorted(),
	);
	expect(Object.keys(manifest.peerDependencies).toSorted()).toEqual(
		PEERS,
	);
});

test('the README names every ui component', () => {
	const row =
		UI_ROW.exec(readFileSync(join(ROOT, 'README.md'), 'utf8'))?.[0]
		?? '';
	expect(NAMES.filter(name => !row.includes(`\`${name}\``))).toEqual(
		[],
	);
});
