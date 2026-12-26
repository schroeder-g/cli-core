---
'@four7/cli-core': minor
---

`/ui` exports the terminal components, each drawn by stock Ink, coloured by one theme and cut at its width, never wrapped. The interactive ones, all but `FuzzyPicker`, hold no state and read no key: each draws a state its screen holds and is moved by a key table, so its keys reach the screen's hint line and `?` list, and `keysOver` lifts a component's table into its screen's. `FuzzyPicker` is a `PickView`, which holds its query and pointer and reads its own keys. The scroll box, the selects and the tree move on ↑↓, PgUp, PgDn, `g` and `G`, not on `j` and `k`.

- The theme: `Theme`, `PartialTheme`, `DEFAULT_THEME`, `themeOf`, `themeAtom`, `ThemeScope` and `useTheme`. `/screen` takes a `theme` in the options of `presentView`, of a program's `present` and of a `PickerSpec`.
- The drawing atoms: `StatusIcon`, `Divider`, `ProgressBar`, `Byline` and `ListItem`.
- What a wait draws: `Spinner`, `LoadingState`, and `OrderedList` with its `OrderedItem`.
- The scroll box: `ScrollBox`, `Scroll`, `ScrollWindow`, `scrollKeys`, `scrolledTo`, `windowOf` and `useScroll`.
- The text input: `TextInput`, `TextEdit`, `TextSlice`, `textEditOf`, `typed`, `erased`, `movedBy`, `movedTo`, `masked`, `sliceWithin`, `textInputKeys`, `useTextInput`, `TextInputHandlers` and `TextInputOptions`.
- The dialog and the tabs: `Dialog`, `dialogKeys`, `Tabs`, `Tab`, `tabsKeys` and `tabAt`.
- The selects: `Select`, `MultiSelect`, `SelectOption`, `Selecting`, `MultiSelecting`, `selecting`, `multiSelecting`, `selectKeys`, `multiSelectKeys`, `SelectKeys`, `MultiSelectKeys` and `pointedOf`.
- The fuzzy picker: `FuzzyPicker`, `FuzzyPickerProps`, `fuzzyKept`, `fuzzyMatch` and `FuzzyMatch`, with `segmentsOf` and `Span` from `paint.ts`.
- The tree select: `TreeSelect`, `TreeNode`, `TreeRow`, `TreeState`, `TreeKeys`, `treeStateOf`, `treeKeys`, `rowsOf`, `isBranch`, `pointedNode`, `treeScroll` and `toggled`.
- The wizard: `Wizard`, `wizardStep`, `wizardOf`, `wizardKeys`, `useWizard`, `WizardStep`, `WizardStepSpec`, `WizardGiven`, `WizardState`, `WizardKeys`, `WizardOptions` and `Wizarding`.

`/ui` loads Jotai beside Ink and React; `/screen` loads it when a view opens that draws a themed component, as each of cli-core's own views does. `jotai` is the one dependency added, and no renderer, layout engine or reconciler is.
