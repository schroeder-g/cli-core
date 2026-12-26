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
	'paint.ts': ['segmentsOf', 'Span'],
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
	'FuzzyPicker.tsx': ['FuzzyPicker', 'FuzzyPickerProps'],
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

/**
 * What `/ui` exported before the components and the README's row names,
 * the older components among them.
 */
const OLDER_NAMED: readonly string[] = [
	'back',
	'Binding',
	'Checkbox',
	'ChecklistView',
	'Columns',
	'dispatchKeys',
	'Frame',
	'helpOf',
	'hintLine',
	'Hints',
	'hintsOf',
	'hintsWithin',
	'hintWidth',
	'Kept',
	'KEY_NAMES',
	'KeyHelp',
	'KeyPress',
	'keyPressesOf',
	'KeyTable',
	'Labeled',
	'Link',
	'listsKeys',
	'LOG_RULES',
	'logRules',
	'LogViewer',
	'moved',
	'Notice',
	'OneLine',
	'Painted',
	'Pane',
	'PickRow',
	'PickView',
	'PickViewProps',
	'pointedIn',
	'PointedWindow',
	'Pointer',
	'pressesOf',
	'QueryLine',
	'Row',
	'ScreenFrame',
	'Status',
	'StatusRow',
	'STOP',
	'Title',
	'useHelp',
	'useKeyed',
	'useScreen',
	'WAIT',
];

/**
 * What `/ui` exported before the components and the README's row leaves
 * out: helpers, constants and types, no component. A name that joins
 * the entry joins a list here, or `COMPONENTS`, or the test fails.
 */
const OLDER_UNNAMED: readonly string[] = [
	'CHECKLIST',
	'Checklist',
	'ChecklistItem',
	'ChecklistRules',
	'ChecklistScreen',
	'ChecklistScreenKeys',
	'ChecklistViewProps',
	'Dispatched',
	'FrameProps',
	'HandOver',
	'Help',
	'highlight',
	'Hint',
	'hintsFitting',
	'hyperlink',
	'isInterrupt',
	'isLeftPress',
	'KeyedOptions',
	'KeyName',
	'LogViewerProps',
	'Look',
	'LOOKS',
	'MOUSE_OFF',
	'MOUSE_ON',
	'MouseHandlers',
	'MouseReport',
	'mouseReports',
	'MOVE',
	'paint',
	'PANE_FRAME',
	'PointedWindowProps',
	'POINTER',
	'Press',
	'QUIT',
	'rowWidth',
	'Rule',
	'Screen',
	'ScreenKeys',
	'Segment',
	'SEPARATOR',
	'splitReports',
	'Tone',
	'useChecklist',
	'useChecklistScreen',
	'useLeave',
	'useMouse',
	'useStore',
	'wheelOf',
];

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
 * Every name a module exports, its types among them, with the file that
 * declares it. `tools/api/snapshot.ts` walks exports the same way and
 * stays apart: it is a script that runs on import, exports nothing, and
 * reads the built `.d.ts` files, where this reads the sources.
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
	const misplaced = Object.entries(COMPONENTS).flatMap(
		([file, names]) =>
			names
				.filter(
					name => exported.get(name) !== join(ROOT, 'src', 'ui', file),
				)
				.map(name => `${name} from ${file}`),
	);
	expect(misplaced).toEqual([]);
	// Every export is one the lists know, so a new module's cannot ship
	// unlisted, nor a new name of an older module.
	expect([...exported.keys()].toSorted()).toEqual(
		[...NAMES, ...OLDER_NAMED, ...OLDER_UNNAMED].toSorted(),
	);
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
	expect(
		[...NAMES, ...OLDER_NAMED].filter(
			name => !row.includes(`\`${name}\``),
		),
	).toEqual([]);
});
