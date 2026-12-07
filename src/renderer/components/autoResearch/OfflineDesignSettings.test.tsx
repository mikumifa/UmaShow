import { useState } from 'react';
import { fireEvent, render, waitFor, within } from '@testing-library/react';
import * as designModel from 'renderer/utils/offlineCareerDesign';
import { PLANNER_CATALOG } from 'renderer/utils/racePlannerCatalog';
import OfflineDesignSettings from './OfflineDesignSettings';
import type { Dashboard } from './types';
import * as shared from './shared';

type Parent = Dashboard['parents'][number];
const own1 = { selection_id: 'own:0:1', source: 'own', viewer_id: 0 } as Parent;
const own2 = { selection_id: 'own:0:2', source: 'own', viewer_id: 0 } as Parent;
const rental = {
  selection_id: 'rental:123:3',
  source: 'rental',
  viewer_id: 123,
} as Parent;
const mismatched = {
  selection_id: 'rental:456:4',
  source: 'own',
  viewer_id: 0,
} as Parent;

afterEach(() => jest.restoreAllMocks());

test.each([true, false])(
  'one-click applies only own parents and clears an existing rental when no own pair is found (%s)',
  async (hasPair) => {
    jest
      .spyOn(shared, 'getSharedStorageItem')
      .mockReturnValue('{"version":2,"fanBonus":80}');
    const target = {
      schedule: { raceCount: 1, automaticRaces: [], expectedDrops: 0.10, expectedFans: 200 },
      demands: [{ key: 'mile', label: '英里', stars: 4, base: 5, target: 7 }],
    };
    const runDesign = jest
      .spyOn(designModel, 'designOfflineCareer')
      .mockReturnValue({
        best: hasPair ? { parents: [own1, own2] } : undefined,
        demands: [],
        schedule: hasPair
          ? { ...target.schedule, expectedDrops: 0.05, expectedFans: 100 }
          : target.schedule,
        theoretical: target,
        raceIds: [],
        notes: [],
      } as unknown as ReturnType<typeof designModel.designOfflineCareer>);
    const setParents = jest.fn();
    function Settings() {
      const [design, setDesign] = useState(() => designModel.normalizeOfflineDesign({ goal: 'jewels' }));
      const [pair, setPair] = useState([rental.selection_id, own1.selection_id]);
      return (
        <OfflineDesignSettings
          design={design}
          setDesign={setDesign}
          charaId={PLANNER_CATALOG.characters[0].id}
          changeScenario={jest.fn()}
          parents={[own1, own2, rental, mismatched]}
          selectedParent1={pair[0]}
          selectedParent2={pair[1]}
          setParents={(first, second) => {
            setParents(first, second);
            setPair([first, second]);
          }}
          busy=""
        />
      );
    }
    const { getByRole } = render(<Settings />);
    fireEvent.click(getByRole('button', { name: '一键设计' }));
    await waitFor(() =>
      expect(setParents).toHaveBeenCalledWith(
        hasPair ? own1.selection_id : '',
        hasPair ? own2.selection_id : '',
      ),
    );
    expect(runDesign.mock.calls[0][2]).toEqual([own1, own2]);
    expect(runDesign.mock.calls[0][3]).toBe(80);
    const summary = within(getByRole('status'));
    expect(summary.getByText('200')).toBeTruthy();
    expect(summary.getByText('0.10 次')).toBeTruthy();
    expect(summary.getAllByText('期望掉钻次数').length).toBe(hasPair ? 2 : 1);
    expect(summary.getByText('所需红因子')).toBeTruthy();
    expect(summary.queryByText(/两侧谱系/)).toBeNull();
    expect(summary.getByText('4★')).toBeTruthy();
    expect(Boolean(summary.queryByText('0.05 次'))).toBe(hasPair);
    expect(summary.queryByText(/期望钻石/)).toBeNull();
  },
);
