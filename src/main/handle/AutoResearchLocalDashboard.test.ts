import { buildLocalDashboard } from './AutoResearchLocalDashboard';

jest.mock('electron', () => ({}));
jest.mock('better-sqlite3', () => jest.fn());

test('keeps recommended lenders in the local index without extending rental parents', () => {
  const summaries = [
    { viewer_id: 101, support_card_id: 30001, friend_state: 1, name: '关注' },
    { viewer_id: 202, support_card_id: 30001, friend_state: 0, name: '推荐' },
  ];
  const dashboard = buildLocalDashboard({
    data: {
      friend_support_card_data: {
        summary_user_info_array: summaries,
        support_card_data_array: [
          { viewer_id: 202, support_card_id: 30001, limit_break_count: 2, exp: 260 },
          { viewer_id: 101, support_card_id: 30001, limit_break_count: 1, exp: 500 },
        ],
      },
      succession_trained_chara_data: {
        summary_user_info_array: summaries,
        succession_trained_chara_array: [
          { viewer_id: 101, trained_chara_id: 1, card_id: 100101 },
          { viewer_id: 202, trained_chara_id: 2, card_id: 100201 },
        ],
      },
    },
  }, { masterDatabasePath: 'missing-fixture.mdb' });
  expect(dashboard.friends).toMatchObject([
    { viewer_id: 101, friend_state: 1, limit_break_count: 1, exp: 500 },
    { viewer_id: 202, friend_state: 0, limit_break_count: 2, exp: 260 },
  ]);
  expect(dashboard.friend_exclude_ids).toEqual([101]);
  expect(dashboard.parents.map((parent) => parent.viewer_id)).toEqual([101]);
});
