---
'@four7/cli-core': minor
---

`/ui` gains a wizard: a flow of steps asked one at a time, which keeps every answer when the user goes back.

A program names what the wizard answers as one type, a member a step, and makes each step with `wizardStep<Answers>()({ id, title, open, keys, render })`. `id` is the member the step answers and the key its answer is kept under. `open` answers the state the step works in, a text being typed or a pointed option, each time the wizard comes to it. `keys` answers the step's own `KeyTable` over that state and is handed `next(value)`, which a binding calls to answer the step. `render` draws the step from that state. All three are handed `answers`, every answer given so far by step id, and `answer`, the one this step gave before. `WizardStepSpec` is the object `wizardStep` takes, `WizardGiven` what a step is handed, and `WizardStep` the step it answers.

`wizardOf(steps, answers?)` answers a `WizardState` on the first step, holding the answers it starts from, and `wizardKeys(steps, { onDone, onCancel })` is the `KeyTable` over it: the step's keys first, then `esc`, which goes back a step, opening it with the answer it gave, and calls `onCancel` on the first step. A step that lists `esc` itself in the state it is in takes it, and the wizard's row is then left off the hint line and the `?` list. Once the last step answers, `onDone` is called once with every step's answer by id. After `onDone` or `onCancel` the state is `over` and the table lists no key. A step's `next` moves the wizard on whatever its binding answers, a `STOP` included, so the keys after it in one write reach the next step. `WizardKeys` is the type of the two callbacks.

`Wizard({ steps, state })` draws `title (2 of 3)` on one line, cut at the edge, over what the step draws. `useWizard(steps, { onDone, onCancel })` answers the state of a wizard alone on a screen; a screen holding more lifts `wizardKeys` with `keysOver`. The steps are one list for the wizard's life: an answer does not change which steps follow.
