import { buildLocalDashboard } from './AutoResearchLocalDashboard';

jest.mock('electron', () => ({}));
jest.mock('better-sqlite3', () => jest.fn());

test.each([
  [1_800_000_000, 1_800_000_000],
  ['1700000000', 1_700_000_000],
  [0, 0],
  [-1, null],
  [true, null],
  [1_800_000_000_000, null],
  ['invalid', null],
  [undefined, null],
])('reads the current factor pass expiry (%p)', (raw, expected) => {
  const data = {
    factor_order_pass_info:
      raw === undefined ? undefined : { pass_end_time: raw },
    factor_order_pass_purchase_info_array: [{ pass_end_time: 1_900_000_000 }],
  };
  [{ data }, data].forEach((packet) => {
    const dashboard = buildLocalDashboard(packet, {
      masterDatabasePath: 'missing-fixture.mdb',
    });
    expect(dashboard.account.factor_order_pass_end_time).toBe(expected);
  });
});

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
