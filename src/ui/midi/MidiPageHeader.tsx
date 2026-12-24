import { useMidiLearn } from '../midiLearn/useMidiLearn';

export function MidiPageHeader() {
  const { learnState, toggleLearn, activity, inputs, globalButtonVisible, setGlobalButtonVisible } = useMidiLearn();
  const learning = learnState.mode !== 'off' && learnState.mode !== 'error';
  const connected = inputs.filter((input) => input.isConnected);
  return (
    <header className="midi-page-header">
      <div>
        <h2>MIDI</h2>
        <span>{connected[0]?.name ?? 'No input selected'}</span>
      </div>
      <button type="button" className={learning ? 'active' : ''} aria-pressed={learning} onClick={toggleLearn}>
        {learning ? 'Learn On' : 'Learn Off'}
      </button>
      <button type="button" className={globalButtonVisible ? 'active' : ''}
        aria-pressed={globalButtonVisible} onClick={() => setGlobalButtonVisible(!globalButtonVisible)}>
        Floating Learn {globalButtonVisible ? 'On' : 'Off'}
      </button>
      <output>{activity[0]?.label ?? 'No activity'}</output>
    </header>
  );
}
