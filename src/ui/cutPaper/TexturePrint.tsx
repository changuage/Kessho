import { CutIcon } from '../cutPaper/CutIcon';
import { memo } from 'react';
import type { ToggleableDynamicsModule } from '../dynamics/DynamicsPage';

type Engine = Exclude<ToggleableDynamicsModule, 'dynamicsBusEnabled'>;
export const TexturePrint = memo(function TexturePrint({ engine }: { engine: Engine }) {
  return (
    <span className="cp-print" aria-hidden="true">
      <CutIcon id={engine} size="100%" />
    </span>
  );
});
