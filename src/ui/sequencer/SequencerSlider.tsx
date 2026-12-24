import { SliderPrimitive } from '../sliderSystem/SliderPrimitive';

interface SequencerSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  hero?: string;
  disabled?: boolean;
  className?: string;
  title?: string;
  format?: (value: number) => string;
  onChange: (value: number) => void;
}

/** Part-local controls have musical units and no parameter assignment. */
export function SequencerSlider({
  label, min, max, step, value, hero, title, disabled, className,
  format = (next) => next.toFixed(step < 1 ? 2 : 0), onChange,
}: SequencerSliderProps) {
  const scale = 100 / (max - min);
  const fromPercent = (percent: number) => {
    const snapped = min + Math.round(percent / (scale * step)) * step;
    return Number(Math.max(min, Math.min(max, snapped)).toFixed(6));
  };
  return (
    <SliderPrimitive
      className={className}
      label={label}
      title={title}
      mode="single"
      hero={hero}
      disabled={disabled}
      variant="full"
      density="compact"
      updatePolicy="frame"
      value={(value - min) * scale}
      keyboardStep={step * scale}
      dragStep={step * scale}
      formatValue={percent => format(fromPercent(percent))}
      onValueChange={percent => onChange(fromPercent(percent))}
    />
  );
}
