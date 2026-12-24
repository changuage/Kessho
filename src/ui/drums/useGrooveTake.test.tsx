import assert from 'node:assert/strict';
import test from 'node:test';
import { act, Children, isValidElement, useState, type ReactNode } from 'react';
import { DEFAULT_GROOVE } from '../../audio/groove';
import { WebProductEngine } from '../../audio/product/WebProductEngine';
import { mountProbe } from '../sequencer/mountSequencerProbe';
import { EMPTY_KIT, type DrumKits } from './drumKits';
import { GrooveTakeSession, type GrooveTakeController } from './useGrooveTake';

function button(node: ReactNode, label: string): (() => void) | undefined {
  for (const child of Children.toArray(node)) {
    if (!isValidElement<{ children?: ReactNode; onClick?: () => void }>(child)) continue;
    if (child.type === 'button' && child.props.children === label) return child.props.onClick;
    const nested = button(child.props.children, label);
    if (nested) return nested;
  }
}

function containsText(node: ReactNode, text: string): boolean {
  return Children.toArray(node).some(child => typeof child === 'string'
    ? child.includes(text) : isValidElement<{ children?: ReactNode }>(child) && containsText(child.props.children, text));
}

test('Groove ignores a failed command after changing preset or arming again', async (context) => {
  const waiters: Array<(reason: Error) => void> = [];
  context.mock.method(WebProductEngine.prototype, 'enqueueRealtimeEvent', () =>
    new Promise<void>((_, reject) => waiters.push(reject)));
  const kits: DrumKits = [{ ...EMPTY_KIT, mode: 'groove', groove: DEFAULT_GROOVE }];
  let current: GrooveTakeController | undefined;
  let changePreset: ((value: number) => void) | undefined;
  const app = () => { assert.ok(current); return current; };
  function Probe() {
    const [version, setVersion] = useState(0);
    changePreset = setVersion;
    return <GrooveTakeSession kits={kits} presetVersion={version} onChange={() => {}}>
      {controller => { current = controller; return null; }}
    </GrooveTakeSession>;
  }
  const cleanup = await mountProbe(Probe);
  Object.assign(window, { setInterval: () => 1, clearInterval: () => {} });
  async function press(stage: 'print' | 'notice', label: string) {
    const tree = stage === 'notice' ? app().notice(0) : app().controls(0, true).print;
    const run = button(tree, label);
    assert.ok(run, label);
    await act(async () => run());
  }
  const fail = async (command: number) => { await act(async () => waiters[command]?.(new Error('fixture rejection'))); };

  try {
    await press('print', 'Capture');
    assert.equal(waiters.length, 1);
    await act(async () => changePreset?.(1));
    await press('print', 'Capture');
    assert.equal(waiters.length, 2);
    await fail(0);
    assert.equal(app().busy, true, 'old preset failure cannot clear the new capture');
    assert.equal(containsText(app().notice(0), 'could not start'), false);

    await press('notice', 'Cancel');
    await press('print', 'Capture');
    assert.equal(waiters.length, 4);
    await fail(1);
    await fail(2);
    assert.equal(app().busy, true, 'late start/cancel errors cannot clear the re-armed capture');
    assert.equal(containsText(app().notice(0), 'cancelled locally'), false);
    await fail(3);
    assert.equal(app().busy, false, 'the current error must still clear its own capture');
    assert.equal(containsText(app().notice(0), 'could not start'), true);
  } finally { await cleanup(); }
});
