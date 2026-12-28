import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import type { SliderState } from '../state';
import studio from '../../../prototypes/drum-flux/index.html?raw';

interface Props {
  value: string;
  onStateChange: Dispatch<SetStateAction<SliderState>>;
  onClose: () => void;
}

// Keep the test renderer separate from the product audio graph. The private
// channel carries only the drum program, never credentials or the full preset.
export default function FluxStudio({ value, onStateChange, onClose }: Props) {
  const channel = useRef<MessagePort | null>(null);
  const last = useRef('');
  const current = useRef({ value, onStateChange });
  current.current = { value, onStateChange };
  useEffect(() => () => channel.current?.close(), []);
  useEffect(() => {
    if (channel.current && last.current !== value) {
      last.current = value;
      channel.current.postMessage(value);
    }
  }, [value]);
  return (
    <section style={{ width: '100%' }}>
      <button type="button" className="drum-enable-btn" onClick={onClose}>
        ‹ Drums
      </button>
      <iframe
        title="Steps and Flux"
        sandbox="allow-scripts allow-downloads"
        srcDoc={studio}
        style={{ width: '100%', height: 'calc(100dvh - 120px)', border: 0, display: 'block' }}
        onLoad={(event) => {
          channel.current?.close();
          const { port1, port2 } = new MessageChannel();
          channel.current = port1;
          port1.onmessage = ({ data }) => {
            if (typeof data !== 'string' || data === last.current) return;
            last.current = data;
            current.current.onStateChange((prev) => ({ ...prev, drumFlux: data }));
          };
          last.current = current.current.value;
          event.currentTarget.contentWindow?.postMessage({ type: 'flux:init', value: last.current }, '*', [
            port2,
          ]);
        }}
      />
    </section>
  );
}
