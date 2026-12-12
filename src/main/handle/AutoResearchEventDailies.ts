/* eslint-disable no-await-in-loop */
import type Database from 'better-sqlite3';
import type { SuccessionGameClient } from './SuccessionGameClient';
import { deserializeFromBase64 } from '../../umdb/RaceDataParser';

type Row = Record<string, any>;
type Client = Pick<SuccessionGameClient, 'call'>;
const EVENT_LEGEND_TICKET = 97;
const skipped = (detail: string) => ({ status: 'skipped', detail });
const completed = (detail: string, count: number) => ({
  status: 'completed',
  detail,
  count,
});

export function raceCourse(
  db: Database.Database,
  table: 'daily_race' | 'daily_legend_race' | 'legend_race',
  id: number,
) {
  const legend = table !== 'daily_race';
  return db
    .prepare(
      `SELECT c.distance, c.ground,
    ${legend ? 'boss.chara_id' : '0'} AS boss_id
    FROM ${table} r JOIN race_instance i ON i.id = r.race_instance_id
    JOIN race m ON m.id = i.race_id JOIN race_course_set c ON c.id = m.course_set
    ${legend ? 'LEFT JOIN legend_race_boss_npc boss ON boss.id = r.legend_race_boss_npc_id' : ''}
    WHERE r.id = ?`,
    )
    .get(id) as Row | undefined;
}

export function distanceType(distance: number) {
  if (distance <= 1400) return 'short';
  if (distance <= 1800) return 'mile';
  if (distance <= 2400) return 'middle';
  return 'long';
}

export function selectRaceHorse(horses: Iterable<Row>, course?: Row) {
  if (!course || ![1, 2].includes(course.ground) || !(course.distance > 0))
    return undefined;
  const distance = distanceType(course.distance);
  const ground = course.ground === 2 ? 'dirt' : 'turf';
  const suitability = (horse: Row) =>
    Math.min(
      7,
      Number(horse[`proper_distance_${distance}`] || 0),
      Number(horse[`proper_ground_${ground}`] || 0),
    );
  return [...horses]
    .filter(
      (horse) =>
        horse.trained_chara_id > 0 &&
        suitability(horse) > 0 &&
        (!course.boss_id ||
          Number(horse.chara_id || Math.floor(horse.card_id / 100)) !==
            course.boss_id),
    )
    .sort(
      (a, b) =>
        suitability(b) - suitability(a) ||
        b.rank_score - a.rank_score ||
        a.trained_chara_id - b.trained_chara_id,
    )[0];
}

async function clearEventEpisode(client: Client, episodeId: number) {
  const clear = await client.call('story_event/story_clear', { episode_id: episodeId });
  const story = clear.data?.story_data;
  if (story?.episode_id !== episodeId || !(story.state > 0))
    throw new Error(`未能确认活动剧情已完成（章节 ${episodeId}）`);
}

export async function openStoryEvent(client: Client, eventId: number, openingId?: number) {
  if (openingId) await clearEventEpisode(client, openingId);
  const { data } = await client.call('story_event/index');
  if (data?.event_id !== eventId) throw new Error('活动已切换，请重新执行日常');
  return data;
}

export async function runStories(client: Client, db: Database.Database, loaded: Row, now: number) {
  const read = new Set((loaded.character_story_data_list ?? [])
    .filter((row: Row) => [1, 3].includes(row.state))
    .map((row: Row) => row.episode_id));
  const characters = db.prepare(`
    SELECT DISTINCT s.id FROM campaign_chara_story_schedule c
    JOIN campaign_data d USING(campaign_id)
    JOIN chara_story_data s ON s.chara_id=c.chara_id AND s.story_id=c.story_id
    WHERE ? BETWEEN d.start_time AND d.end_time
    ORDER BY s.chara_id, s.episode_index
  `).all(now) as Row[];
  let count = 0;
  for (const { id } of characters) {
    if (read.has(id)) continue;
    const clear = await client.call('character_story/first_clear', { episode_id: id });
    const story = clear.data?.character_story_data;
    if (story?.episode_id !== id || ![1, 3].includes(story.state))
      throw new Error(`未能确认角色剧情已完成（章节 ${id}）`);
    count++;
  }
  const eventId = Number(loaded.story_event_id);
  if (eventId > 0) {
    const episodes = db.prepare(`
      SELECT s.id, s.story_condition_type, s.need_point
      FROM story_event_story_data s JOIN story_event_data e USING(story_event_id)
      WHERE s.story_event_id=? AND ? BETWEEN max(s.start_date, e.start_date) AND e.end_date
      ORDER BY s.episode_index_id
    `).all(eventId, now) as Row[];
    const first = Number(loaded.story_event_first_flag) === 1;
    if (first && !episodes.length) throw new Error('找不到本期活动的开场剧情');
    if (episodes.length) {
      const opening = episodes.find((row) => row.story_condition_type === 1);
      if (first && !opening) throw new Error('找不到本期活动的开场剧情');
      const top = await openStoryEvent(client, eventId, first ? opening?.id : undefined);
      if (first) count++;
      const points = top.event_user_info?.event_point;
      if (!Number.isInteger(points)) throw new Error('活动点数读取失败');
      const completedIds = new Set((top.story_data_list ?? [])
        .filter((row: Row) => row.state > 0).map((row: Row) => row.episode_id));
      for (const row of episodes) {
        if (row.story_condition_type === 1 || completedIds.has(row.id)) continue;
        if (row.story_condition_type !== 0 || points < row.need_point) break;
        await clearEventEpisode(client, row.id);
        count++;
      }
    }
  }
  return count ? completed(`已完成 ${count} 章剧情`, count)
    : skipped('当前没有可观看的限时角色或活动剧情');
}

export async function runRoulette(client: Client, cost: number) {
  if (!(cost > 0)) return skipped('当前没有开放的轮盘德比');
  let lastCoins = Infinity;
  let finishedSheet: number | undefined;
  let changeRequestedFor: number | undefined;
  let count = 0;
  for (;;) {
    const { data } = await client.call('story_event/roulette');
    const info = data?.event_user_info;
    const coins = info?.roulette_coin_num;
    if (!Number.isInteger(coins) || coins < 0)
      throw new Error('轮盘币余额读取失败');
    if (coins < cost) {
      const detail = `剩余 ${coins} 枚轮盘币，不足以再抽一次`;
      return lastCoins === Infinity ? skipped(detail) : completed(detail, count);
    }
    if (coins >= lastCoins) throw new Error('轮盘币余额未减少，已停止连续转动');
    const sheet = info.roulette_sheet_num;
    if (!Number.isInteger(sheet)) throw new Error('轮盘奖单读取失败');
    if (
      sheet === finishedSheet ||
      data.bingo_info?.some((row: Row) => row.sheet_num === sheet && row.line_num >= 8)
    ) {
      if (sheet === changeRequestedFor) throw new Error('轮盘奖单未更新');
      await client.call('story_event/roulette_change_sheet');
      changeRequestedFor = sheet;
      finishedSheet = undefined;
      continue;
    }
    changeRequestedFor = undefined;
    lastCoins = coins;
    const spin = (
      await client.call('story_event/roulette_exec', {
        roulette_coin_num: coins,
        continuous_setting: 2,
      })
    ).data;
    count += spin?.order_list?.length || 0;
    finishedSheet = spin?.roulette_stop_type === 6 ? sheet : undefined;
  }
}

export function legendReplayResults(scenario: string, roster: Row[]) {
  const results = deserializeFromBase64(scenario).horseResult;
  const ordered = [...roster].sort((a, b) => a.frame_order - b.frame_order);
  const ranks = new Set(results.map((r) => r.finishOrder));
  if (
    !results.length ||
    results.length !== ordered.length ||
    ranks.size !== results.length
  )
    throw new Error('传奇赛事回放与出赛名单不匹配');
  // The client converts replay floats to integers after single-precision arithmetic.
  const float32 = Math.fround;
  const finishTime = (time: number) =>
    Math.trunc(float32(time / float32(0.0001)));
  return ordered.map((h, i) => {
    const r = results[i];
    const rank = r.finishOrder!;
    if (
      h.frame_order !== i + 1 ||
      !Number.isInteger(rank) ||
      rank < 0 ||
      rank >= results.length ||
      ![r.finishTime, r.finishTimeRaw, r.finishDiffTime].every(Number.isFinite)
    )
      throw new Error('传奇赛事回放缺少有效的完赛数据');
    const gap =
      results.find((other) => other.finishOrder === rank + 1)?.finishDiffTime ??
      0;
    const meters = float32(Math.max(0, gap) * 15);
    const lengths = float32(meters / 2.5);
    return {
      viewer_id: h.viewer_id,
      finish_order: rank + 1,
      finish_time: finishTime(r.finishTime!),
      finish_time_raw: finishTime(r.finishTimeRaw!),
      bashin_diff_from_behind: Math.trunc(float32(lengths * 10000)),
    };
  });
}

export async function runEventLegend(
  client: Client & Pick<SuccessionGameClient, 'loadIndex'>,
  db: Database.Database,
  loaded: Row,
  now: number,
  owned: number,
) {
  const playing = loaded.legend_race_playing_info || {};
  const state = Number(playing.state || 0);
  let count = 0;
  if (state >= 1 && state <= 3) {
    const resume = (await client.call('legend_race/resume')).data;
    const horse = loaded.trained_chara?.find(
      (h: Row) => h.trained_chara_id === playing.trained_chara_id,
    );
    if (!(resume?.state >= 1 && resume.state <= 3))
      throw new Error('无法恢复进行中的活动传奇赛事');
    await finish(resume.state, resume, horse?.running_style || 1);
    count++;
    const refreshed = (await client.loadIndex()).data;
    const inventory =
      refreshed?.user_item ||
      refreshed?.user_item_array ||
      refreshed?.item_list ||
      [];
    owned = Number(
      inventory.find((item: Row) => item.item_id === EVENT_LEGEND_TICKET)
        ?.number || 0,
    );
  }
  const active = db
    .prepare(
      'SELECT id, group_id, cost_num FROM legend_race WHERE ? BETWEEN start_date AND end_date ORDER BY end_date, id',
    )
    .all(now) as Row[];
  if (!active.length)
    return count
      ? completed('已结算进行中的活动传奇赛事', count)
      : skipped('当前没有开放的活动传奇赛事');
  const index = (await client.call('legend_race/index')).data;
  const race = active.find(
    (r) =>
      (playing.group_id > 0 && r.group_id === playing.group_id) ||
      index?.legend_race_record_array?.some(
        (x: Row) => x.legend_race_id === r.id,
      ),
  );
  if (!race)
    return count
      ? completed('已结算进行中的活动传奇赛事', count)
      : skipped('当前没有可参加的活动传奇赛事');
  const ticket = index.update_item_array?.find(
    (x: Row) => x.item_id === EVENT_LEGEND_TICKET,
  );
  const tickets = Number(ticket?.number ?? owned);
  if (!(race.cost_num > 0)) throw new Error('活动入场券消耗配置无效');
  const horse = selectRaceHorse(
    loaded.trained_chara || [],
    raceCourse(db, 'legend_race', race.id),
  );
  if (tickets >= race.cost_num && !horse)
    return count
      ? completed('已结算进行中的赛事，当前没有可自动选择的马娘', count)
      : skipped('没有适应性资料完整的可参赛马娘');
  for (
    let remaining = tickets;
    remaining >= race.cost_num;
    remaining -= race.cost_num
  ) {
    const entry = await client.call('legend_race/race_entry', {
      legend_race_id: race.id,
      trained_chara_id: horse!.trained_chara_id,
    });
    await finish(1, entry.data, horse!.running_style || 1);
    count++;
  }
  return count
    ? completed(`已完成 ${count} 场活动传奇赛事`, count)
    : skipped('活动传奇赛事入场券不足');

  async function finish(stage: number, data: Row, style: number) {
    let roster = data.race_horse_data_array;
    let scenario = data.race_scenario;
    if (stage === 1) {
      const reflected = await client.call('legend_race/reflect_item_effect', {
        item_id_array: [],
      });
      roster = reflected.data?.race_horse_data_array ?? roster;
    }
    if (stage <= 2) {
      const start = await client.call('legend_race/race_start', {
        running_style: style,
        is_short: 0,
      });
      scenario = start.data?.race_scenario;
    }
    const replay = await client.call('legend_race/replay_check', {
      race_result_array: legendReplayResults(scenario, roster),
    });
    if (!(replay.data?.rank > 0)) throw new Error('活动传奇赛事结算缺少名次');
  }
}
