import type { SuccessionGameClient } from './SuccessionGameClient';

type Client = Pick<SuccessionGameClient, 'call'>;
type Row = Record<string, any>;

function outcome(count: number, label: string) {
  if (!Number.isSafeInteger(count) || count < 0)
    throw new Error(label + '领取数量无效');
  return {
    status: count ? 'completed' : 'skipped',
    detail: count ? `已领取 ${count} 项${label}` : `当前没有可领取的${label}`,
    count,
  };
}

export async function claimMail(client: Client, pending: number) {
  let remaining = pending;
  let count = 0;
  while (remaining > 0) {
    const { data } = await client.call('present/receive_all', {
      time_filter_type: 0,
      category_filter_type: [0],
      is_asc: true,
      current_rest_present_num: remaining,
    });
    const received = data?.receive_present_num;
    if (!Number.isSafeInteger(received) || received < 0)
      throw new Error('邮箱领取结果无效');
    count += received;
    if (!received || !(data.rest_present_num < remaining)) break;
    remaining = data.rest_present_num;
  }
  return outcome(count, '邮箱奖励');
}

async function receiveMissions(client: Client, endpoint: string, missions: Row[]) {
  const ids = [
    ...new Set(
      missions
        .filter((m) => m.mission_status === 1 && m.mission_id > 0)
        .map((m) => m.mission_id),
    ),
  ];
  if (!ids.length) return 0;
  const { data } = await client.call(endpoint, {
    mission_id_array: ids,
  });
  const updated = data?.updated_mission_array;
  if (!Array.isArray(updated)) throw new Error('任务领取结果缺少任务状态');
  return new Set(updated.filter(
    (m: Row) => ids.includes(m.mission_id) && m.mission_status === 2,
  ).map((m: Row) => m.mission_id)).size;
}

export async function claimMissions(client: Client, missions: Row[], storyMissions: Row[] = []) {
  const ordinary = await receiveMissions(client, 'mission/receive', missions);
  const event = await receiveMissions(client, 'story_event/receive_mission', storyMissions);
  return outcome(ordinary + event, '任务奖励');
}

export async function claimPass(client: Client, available: boolean) {
  if (!available) return outcome(0, '通行证奖励');
  const { data } = await client.call('training_report/index');
  return outcome(data?.reward_info_array?.length ?? 0, '通行证奖励');
}
