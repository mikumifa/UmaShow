import { useState } from 'react';
import type { CharInfo } from 'types/gameTypes';
import { TrainingMonitor } from '../../monitor/SharedSections';
import UafStatus from './UafStatus';

export default function UafPanel({ charInfo }: { charInfo: CharInfo }) {
  const [hovered, setHovered] = useState<number | null>(null);
  return (
    <TrainingMonitor charInfo={charInfo} onTrainingHoverChange={setHovered}>
      <UafStatus info={charInfo} hovered={hovered} />
    </TrainingMonitor>
  );
}
