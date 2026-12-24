/* eslint-disable no-await-in-loop */
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { app, IpcMain } from 'electron';
import { withAutoResearchLocalGameClient } from 'main/handle/AutoResearchLocalGameClient';
import {
  distanceType,
  raceCourse,
  runEventLegend,
  runRoulette,
  runStories,
  openStoryEvent,
  selectRaceHorse,
} from './AutoResearchEventDailies';
import type { SuccessionGameClient } from './SuccessionGameClient';
import { claimMail, claimMissions, claimPass } from './AutoResearchRewards';
import { readValue, writeValue } from './AutoResearchUiSettings';

type DailyConfig = Record<string, any>;
type TaskResult = Record<string, any>;

const DAILY_RACE_TICKET = 96;
const DAILY_LEGEND_TICKET = 168;
const DAILY_LEGEND_REQUIRED_TEAM_RANK = 2;

function numberValue(value: unknown, fallback = 0) {
  const parsed = Number(value ?? fallback);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : fallback;
}

function masterDatabasePath() {
  const candidates = app.isPackaged
    ? [path.join(process.resourcesPath, 'master.mdb')]
    : [path.join(app.getAppPath(), 'master.mdb'), path.resolve('master.mdb')];
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) throw new Error('UmaShow 本地 master.mdb 不存在');
  return found;
}

function dailyRaceName(groupId: number) {
  if (groupId === 1) return '金币赛事';
  if (groupId === 4) return '协助积分赛事';
  return `日常赛事组 ${groupId}`;
}

function itemMap(data: Record<string, any>) {
  const result = new Map<number, number>();
  const rows = data.user_item || data.user_item_array || data.item_list || [];
  rows.forEach((row: Record<string, any>) => {
    const id = numberValue(row.item_id);
    if (id > 0) result.set(id, numberValue(row.number));
  });
  return result;
}

function updateItems(items: Map<number, number>, rows: unknown) {
  if (!Array.isArray(rows)) return;
  rows.forEach((row) => {
    const id = numberValue(row?.item_id);
    if (id > 0 && row?.number != null) items.set(id, numberValue(row.number));
  });
}

function trainedCharas(data: Record<string, any>, database: Database.Database) {
  const nameQuery = database.prepare(`
    SELECT text.text AS name
    FROM card_data AS card
    LEFT JOIN text_data AS text
      ON text."index" = card.chara_id AND text.category = 6
    WHERE card.id = ?
    LIMIT 1
  `);
  const cardNameCache = new Map<number, string>();
  return (data.trained_chara || [])
    .map((row: Record<string, any>) => {
      const cardId = numberValue(row.card_id);
      let name = cardNameCache.get(cardId);
      if (name === undefined) {
        name =
          (nameQuery.get(cardId) as { name?: string } | undefined)?.name ||
          `未知角色 (${cardId})`;
        cardNameCache.set(cardId, name);
      }
      return {
        trained_chara_id: numberValue(row.trained_chara_id),
        card_id: cardId,
        name,
        rank_score: numberValue(row.rank_score),
        running_style: Math.max(1, numberValue(row.running_style, 1)),
        rarity: numberValue(row.rarity),
        race_cloth_id: numberValue(row.race_cloth_id),
        speed: numberValue(row.speed),
        stamina: numberValue(row.stamina),
        power: numberValue(row.power ?? row.pow),
        guts: numberValue(row.guts),
        wit: numberValue(row.wiz),
        proper_distance_short: numberValue(row.proper_distance_short),
        proper_distance_mile: numberValue(row.proper_distance_mile),
        proper_distance_middle: numberValue(row.proper_distance_middle),
        proper_distance_long: numberValue(row.proper_distance_long),
        proper_running_style_nige: numberValue(row.proper_running_style_nige),
        proper_running_style_senko: numberValue(row.proper_running_style_senko),
        proper_running_style_sashi: numberValue(row.proper_running_style_sashi),
        proper_running_style_oikomi: numberValue(
          row.proper_running_style_oikomi,
        ),
        proper_ground_turf: numberValue(row.proper_ground_turf),
        proper_ground_dirt: numberValue(row.proper_ground_dirt),
      };
    })
    .filter((row: Record<string, any>) => row.trained_chara_id > 0)
    .sort(
      (left: Record<string, any>, right: Record<string, any>) =>
        right.rank_score - left.rank_score,
    );
}

function dailyRaceUnlocks(
  data: Record<string, any>,
  database: Database.Database,
) {
  const bestTeamEvaluationPoint = numberValue(
    data.user_info?.best_team_evaluation_point,
  );
  const teamRankMinimum = database.prepare(`
    SELECT team_min_value
    FROM team_stadium_rank
    WHERE team_rank = ?
    ORDER BY id
    LIMIT 1
  `);
  const hasTeamRank = (requiredRank: number) => {
    if (requiredRank <= 0) return true;
    const row = teamRankMinimum.get(requiredRank) as
      | { team_min_value?: unknown }
      | undefined;
    return (
      row !== undefined &&
      bestTeamEvaluationPoint >= numberValue(row.team_min_value)
    );
  };
  const dailyRaceRequiredRank = numberValue(
    data.common_define?.need_team_rank_play_daily_race,
    DAILY_LEGEND_REQUIRED_TEAM_RANK,
  );
  return {
    dailyRace: hasTeamRank(dailyRaceRequiredRank),
    dailyLegendRace: hasTeamRank(DAILY_LEGEND_REQUIRED_TEAM_RANK),
  };
}

function cleanText(value: unknown) {
  return String(value || '')
    .replace(/\\n|\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function beijingNowString(serverTimeSeconds = 0) {
  const epochMs =
    (serverTimeSeconds > 0 ? serverTimeSeconds * 1000 : Date.now()) +
    8 * 60 * 60 * 1000;
  return new Date(epochMs)
    .toISOString()
    .replace('T', ' ')
    .replace('Z', '')
    .slice(0, 19);
}

function pendingRaceMissions(
  missionData: Record<string, any> | null,
  database: Database.Database,
  nowBeijing: string,
  storyEventId = 0,
) {
  const list = Array.isArray(missionData?.mission_list)
    ? missionData.mission_list
    : [];
  const incomplete = new Map<number, Record<string, any>>();
  list.forEach((row: Record<string, any>) => {
    const id = numberValue(row?.mission_id);
    if (id > 0 && numberValue(row?.mission_status, -1) === 0) {
      incomplete.set(id, row);
    }
  });
  if (!incomplete.size) return [];

  const rows = database
    .prepare(
      `
      WITH missions AS (
        SELECT id, event_id, condition_num, condition_value_1, disp_order, date_check_flg,
               start_date, end_date, mission_type, condition_type
        FROM mission_data WHERE @event = 0
        UNION ALL
        SELECT m.id, m.story_event_id, m.condition_num, m.condition_value_1, m.disp_order, 1,
               max(datetime(e.start_date, 'unixepoch', '+8 hours'),
                   coalesce(datetime(replace(m.start_date, '/', '-')), '')),
               datetime(e.ending_date, 'unixepoch', '+8 hours'), m.mission_type, m.condition_type
        FROM story_event_mission m JOIN story_event_data e USING(story_event_id)
        WHERE m.story_event_id = @event AND @event > 0
      )
      SELECT m.id AS mission_id, m.event_id, m.condition_num,
             m.condition_value_1 AS race_instance_id,
             m.disp_order, m.date_check_flg, m.start_date, m.end_date,
             COALESCE(mt.text, '') AS text,
             COALESCE(et.text, '') AS event_title,
             COALESCE(rt.text, '') AS race_name
      FROM missions AS m
      LEFT JOIN text_data AS mt ON mt.category = CASE WHEN @event > 0 THEN 190 ELSE 67 END AND mt."index" = m.id
      LEFT JOIN text_data AS et ON et.category = CASE WHEN @event > 0 THEN 189 ELSE 187 END AND et."index" = m.event_id
      LEFT JOIN text_data AS rt ON rt.category = 28 AND rt."index" = m.condition_value_1
      WHERE m.mission_type IN (1, 4, 16, 17)
        AND m.condition_type IN (100003, 100025, 100026)
        AND m.condition_value_1 > 0
        AND EXISTS (
          SELECT 1
          FROM single_mode_program AS p
          WHERE p.base_program_id = 0
            AND p.id < 2000
            AND p.race_permission IN (1, 2, 3, 4)
            AND (
              p.race_instance_id = m.condition_value_1
              OR p.race_instance_id IN (
                SELECT eq.equate_id
                FROM mission_race_equate AS eq
                WHERE eq.input_id = m.condition_value_1
              )
            )
        )
    `,
    )
    .all({ event: storyEventId }) as Array<Record<string, any>>;

  return rows
    .filter((row) => {
      const progress = incomplete.get(numberValue(row.mission_id));
      if (!progress) return false;
      const condNum = Math.max(1, numberValue(row.condition_num, 1));
      if (numberValue(progress.exec_count) >= condNum) return false;
      if (numberValue(row.date_check_flg) === 1) {
        const start = String(row.start_date || '');
        const end = String(row.end_date || '');
        if (start && nowBeijing < start) return false;
        if (end && nowBeijing > end) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const endA = String(a.end_date || '9999-12-31 23:59:59');
      const endB = String(b.end_date || '9999-12-31 23:59:59');
      if (endA !== endB) return endA.localeCompare(endB);
      const dispDiff = numberValue(a.disp_order) - numberValue(b.disp_order);
      if (dispDiff !== 0) return dispDiff;
      return numberValue(a.mission_id) - numberValue(b.mission_id);
    })
    .map((row) => ({
      mission_id: numberValue(row.mission_id),
      event_title: cleanText(row.event_title),
      text: cleanText(row.text) || `赛事任务 ${numberValue(row.mission_id)}`,
      race_name:
        cleanText(row.race_name) || `赛事 ${numberValue(row.race_instance_id)}`,
      end_date: String(row.end_date || ''),
    }));
}

function buildOptions(
  data: Record<string, any>,
  missionPacket?: Record<string, any> | null,
  bonusMissions: ReturnType<typeof pendingRaceMissions> = [],
  trophyCheckTime?: number,
) {
  const database = new Database(masterDatabasePath(), {
    readonly: true,
    fileMustExist: true,
  });
  try {
    const pieces = new Map<number, number>(
      (data.piece_list || []).map((row: Record<string, any>) => [
        numberValue(row.piece_id),
        numberValue(row.piece_num ?? row.number),
      ]),
    );
    const dailyRaces = database
      .prepare(
        `
        SELECT daily.id, daily.group_id, daily.difficulty,
               course.distance, course.ground, course.race_track_id
        FROM daily_race AS daily
        JOIN race_instance AS instance ON instance.id = daily.race_instance_id
        JOIN race AS race_master ON race_master.id = instance.race_id
        JOIN race_course_set AS course ON course.id = race_master.course_set
        ORDER BY daily.group_id, daily.difficulty
      `,
      )
      .all()
      .map((row: any) => ({
        ...row,
        distance_type: distanceType(numberValue(row.distance)),
        ground_name: numberValue(row.ground) === 1 ? '草地' : '泥地',
        name: dailyRaceName(numberValue(row.group_id)),
      }));
    const legendRaces = database
      .prepare(
        `
        SELECT daily.id, daily.image_id AS card_id,
               daily.pick_up_item_id_1 AS piece_id, daily.difficulty,
               course.distance, course.ground, course.race_track_id,
               text.text AS name
        FROM daily_legend_race AS daily
        JOIN race_instance AS instance ON instance.id = daily.race_instance_id
        JOIN race AS race_master ON race_master.id = instance.race_id
        JOIN race_course_set AS course ON course.id = race_master.course_set
        LEFT JOIN card_data AS card ON card.id = daily.image_id
        LEFT JOIN text_data AS text
          ON text."index" = card.chara_id AND text.category = 6
        ORDER BY daily.id
      `,
      )
      .all()
      .map((row: any) => ({
        ...row,
        name: row.name || `传奇赛事 ${row.id}`,
        owned_piece_count: pieces.get(numberValue(row.piece_id)) || 0,
        distance_type: distanceType(numberValue(row.distance)),
        ground_name: numberValue(row.ground) === 1 ? '草地' : '泥地',
      }));
    const items = itemMap(data);
    const unlocks = dailyRaceUnlocks(data, database);
    const rp = numberValue(
      data.user_info?.current_rp ?? data.rp_info?.current_rp,
    );
    const stadiumAvailable = Boolean(
      data.team_stadium_user && (data.team_data_array || []).length,
    );
    let raceMissions: ReturnType<typeof pendingRaceMissions> | undefined;
    if (missionPacket) {
      const now = beijingNowString(serverEpoch(missionPacket));
      raceMissions = pendingRaceMissions(missionPacket.data || null, database, now);
      if (numberValue(data.story_event_id) > 0) {
        raceMissions.push(...pendingRaceMissions(
          { mission_list: data.story_event_mission_list },
          database,
          now,
          numberValue(data.story_event_id),
        ));
      }
    }
    let missingTrophies: number | undefined;
    if (
      trophyCheckTime !== undefined &&
      Array.isArray(data.login_trophy_info_array)
    ) {
      const held = new Set(
        data.login_trophy_info_array.map(
          (row: { trophy_id: number }) => row.trophy_id,
        ),
      );
      const trophies = database
        .prepare(
          `
        SELECT DISTINCT t.trophy_id FROM race_trophy t
        JOIN single_mode_program p ON p.race_instance_id = t.race_instance_id
        JOIN race_instance i ON i.id = t.race_instance_id
        JOIN race r ON r.id = i.race_id
        WHERE t.event_type = 0 AND r.grade IN (100, 200, 300)
          AND datetime(?) BETWEEN datetime(replace(t.start_date, '/', '-'))
                              AND datetime(replace(t.display_end_date, '/', '-'))
      `,
        )
        .all(beijingNowString(trophyCheckTime)) as { trophy_id: number }[];
      missingTrophies = trophies.filter(
        (row) => !held.has(row.trophy_id),
      ).length;
    }
    return {
      missing_trophies: missingTrophies,
      daily_races: dailyRaces,
      daily_legend_races: legendRaces,
      trained_charas: trainedCharas(data, database),
      ...(raceMissions || bonusMissions.length
        ? { race_missions: [...(raceMissions || []), ...bonusMissions] }
        : {}),
      availability: {
        daily_race: {
          available: unlocks.dailyRace,
          can_run_now:
            unlocks.dailyRace && (items.get(DAILY_RACE_TICKET) || 0) > 0,
          ticket_count: items.get(DAILY_RACE_TICKET) || 0,
          reason: unlocks.dailyRace ? '' : '团队等级达到 E 后解锁',
        },
        daily_legend_race: {
          available: unlocks.dailyLegendRace,
          can_run_now:
            unlocks.dailyLegendRace &&
            (items.get(DAILY_LEGEND_TICKET) || 0) > 0,
          ticket_count: items.get(DAILY_LEGEND_TICKET) || 0,
          reason: unlocks.dailyLegendRace ? '' : '团队等级达到 E 后解锁',
        },
        team_stadium: {
          available: stadiumAvailable,
          can_run_now: stadiumAvailable && rp > 0,
          current_rp: rp,
          term_open: stadiumAvailable,
          reason: stadiumAvailable ? '' : '当前账号没有配置竞技场队伍',
        },
        ...(raceMissions || bonusMissions.length
          ? {
              race_mission: {
                available: true,
                can_run_now: Boolean(
                  raceMissions?.length || bonusMissions.length,
                ),
                pending_count:
                  (raceMissions?.length || 0) + bonusMissions.length,
                reason:
                  raceMissions?.length || bonusMissions.length
                    ? ''
                    : '当前无待完成的赛事任务',
              },
            }
          : {}),
      },
    };
  } finally {
    database.close();
  }
}

async function bonusRaceMissions(client: SuccessionGameClient, now: number) {
  const db = new Database(masterDatabasePath(), { readonly: true });
  try {
    const rows = db
      .prepare(
        `SELECT c.campaign_id, c.end_time, a.race_program_id,
      a.reward_limit, t.text AS race_name FROM campaign_data c
      JOIN campaign_single_race_add_data a ON a.race_additional_id = c.effect_value_1
      JOIN single_mode_program p ON p.id = a.race_program_id
      LEFT JOIN text_data t ON t.category = 28 AND t."index" = p.race_instance_id
      WHERE c.target_type = 1 AND c.effect_type_1 = 9 AND ? BETWEEN c.start_time AND c.end_time
      AND EXISTS (SELECT 1 FROM campaign_single_race_add_reward r WHERE
        r.race_additional_reward_id = a.race_additional_reward_id AND r.item_category = 102)
      ORDER BY c.end_time, c.campaign_id`,
      )
      .all(now) as Record<string, any>[];
    if (!rows.length) return [];
    const pre = await client.call('pre_single_mode/index');
    const day = beijingNowString(now - 5 * 3600)
      .slice(0, 10)
      .replace(/-/g, '');
    return rows
      .filter(
        (r) =>
          !(pre.data?.race_add_reward_info || []).some(
            (p: Record<string, any>) =>
              p.campaign_id === r.campaign_id &&
              p.program_id === r.race_program_id &&
              String(p.reward_date) === day &&
              p.reward_count >= r.reward_limit,
          ),
      )
      .map((r) => ({
        mission_id: -r.campaign_id,
        event_title: '指定赛事奖励追加碎片',
        text: '赢得指定赛事领取追加碎片',
        race_name: String(r.race_name || r.race_program_id),
        end_date: beijingNowString(r.end_time),
      }));
  } finally {
    db.close();
  }
}

const serverEpoch = (packet: Record<string, any>) =>
  numberValue(packet.data_headers?.servertime) || Math.floor(Date.now() / 1000);

export async function overview(id: string, config: DailyConfig) {
  return withAutoResearchLocalGameClient(id, async (client) => {
    const loaded = await client.loadIndex();
    const missionPacket = config.race_mission?.enabled
      ? await client.call('mission/index').catch(() => null)
      : null;
    return {
      success: true,
      daily_tasks: { ...config, status: 'paused', task_results: {} },
      options: buildOptions(
        loaded.data || {},
        missionPacket,
        config.race_mission?.enabled
          ? await bonusRaceMissions(client, serverEpoch(loaded))
          : [],
        config.trophy_collection?.enabled ? serverEpoch(loaded) : undefined,
      ),
    };
  });
}

const runningAccounts = new Set<string>();

export async function run(
  id: string,
  config: DailyConfig,
  storage = { readValue, writeValue },
) {
  if (runningAccounts.has(id)) throw new Error('当前账号正在执行日常任务');
  runningAccounts.add(id);
  try {
    return await runTasks(id, config, storage);
  } finally {
    runningAccounts.delete(id);
  }
}

async function runTasks(
  id: string,
  config: DailyConfig,
  storage: { readValue: typeof readValue; writeValue: typeof writeValue },
) {
  return withAutoResearchLocalGameClient(id, async (client) => {
    const results: Record<string, TaskResult> = {};
    const errors: string[] = [];
    const startedAt = new Date().toISOString();
    let loadedData: Record<string, any> = {};
    let items = new Map<number, number>();

    const execute = async (name: string, action: () => Promise<TaskResult>) => {
      try {
        const result = await action();
        results[name] = { ...result, finished_at: new Date().toISOString() };
        return result;
      } catch (error) {
        const detail = (error as Error).message;
        results[name] = {
          status: 'error',
          detail,
          finished_at: new Date().toISOString(),
        };
        errors.push(`${name}: ${detail}`);
        return results[name];
      }
    };

    const loaded = await client.loadIndex();
    loadedData = loaded.data || {};
    const now = serverEpoch(loaded);
    const day = beijingNowString(now - 5 * 3600).slice(0, 10);
    items = itemMap(loadedData);
    const database = new Database(masterDatabasePath(), {
      readonly: true,
      fileMustExist: true,
    });
    let unlocks: ReturnType<typeof dailyRaceUnlocks>;
    try {
      unlocks = dailyRaceUnlocks(loadedData, database);
      for (const task of ['auto_story', 'story_roulette', 'event_legend_race']) {
        if (!config[task]?.enabled) continue;
        const checkKey = `autoResearch.dailyCheck.${id}.${task}`;
        if (storage.readValue(checkKey) === day) {
          results[task] = { status: 'skipped', detail: '今日已检查' };
          continue;
        }
        const result = await execute(task, async () => {
          if (task === 'auto_story')
            return runStories(client, database, loadedData, now);
          if (task === 'event_legend_race')
            return runEventLegend(
              client,
              database,
              loadedData,
              now,
              items.get(97) || 0,
            );
          const row = database
            .prepare(
              `SELECT use_item_num FROM story_event_roulette_bingo
            WHERE story_event_id = ? AND ? BETWEEN start_date AND end_date ORDER BY sheet_num LIMIT 1`,
            )
            .get(numberValue(loadedData.story_event_id), now) as
            | { use_item_num: number }
            | undefined;
          const cost = row?.use_item_num || 0;
          if (cost > 0 && numberValue(loadedData.story_event_first_flag) === 1) {
            if (results.auto_story?.status === 'error')
              throw new Error('本次剧情处理未完成，轮盘德比稍后重试');
            if (results.auto_story?.status === 'completed')
              return runRoulette(client, cost);
            const opening = database.prepare(
              'SELECT id FROM story_event_story_data WHERE story_event_id = ? AND story_condition_type = 1 ORDER BY id LIMIT 1',
            ).get(loadedData.story_event_id) as { id: number } | undefined;
            if (!opening?.id) throw new Error('找不到本期活动的开场剧情');
            await openStoryEvent(client, numberValue(loadedData.story_event_id), opening.id);
            const result = await runRoulette(client, cost);
            return { ...result, detail: `已完成开场剧情，${result.detail}` };
          }
          return runRoulette(client, cost);
        });
        if (result.status !== 'error') storage.writeValue(checkKey, day);
      }
    } finally {
      database.close();
    }

    const runShop = async (source: string) => {
      if (!config.limited_shop?.enabled) return;
      await execute('limited_shop', async () => {
        const refreshed = await client.loadIndex();
        items = itemMap(refreshed.data || {});
        const shown = await client.call('item/show_exchange', {
          is_not_update: false,
        });
        const data = shown.data || {};
        const info = data.limited_shop_info || {};
        const goods = (data.limited_goods_info_array || []).filter(
          (item: Record<string, any>) => numberValue(item.exchange_count) <= 0,
        );
        if (!numberValue(info.open_flag) || !goods.length) {
          return {
            status: 'skipped',
            detail: `${source}后没有可购买的限时商店`,
          };
        }
        const database = new Database(masterDatabasePath(), {
          readonly: true,
          fileMustExist: true,
        });
        try {
          const query = database.prepare(`
            SELECT id AS exchange_id, pay_item_id, pay_item_num
            FROM item_exchange WHERE id = ? AND item_exchange_top_id = 9000
          `);
          const legacy =
            goods.some((good: Record<string, any>) => !numberValue(good.item_exchange_id)) &&
            database.prepare(
              "SELECT 1 FROM sqlite_master WHERE type='table' AND name='limited_exchange_reward'",
            ).get()
              ? database.prepare('SELECT item_exchange_id FROM limited_exchange_reward WHERE id = ?')
              : null;
          const rows = goods.map((good: Record<string, any>) => {
            const exchangeId =
              numberValue(good.item_exchange_id) ||
              numberValue((legacy?.get(numberValue(good.reward_id)) as any)?.item_exchange_id);
            const master = query.get(exchangeId) as any;
            if (numberValue(master?.pay_item_id) <= 0 || numberValue(master?.pay_item_num) <= 0)
              throw new Error('限时商店商品价格读取失败，未购买');
            return { ...master, open_count: numberValue(good.open_count) };
          });
          const required = new Map<number, number>();
          rows.forEach((row: any) =>
            required.set(
              numberValue(row.pay_item_id),
              (required.get(numberValue(row.pay_item_id)) || 0) +
                numberValue(row.pay_item_num),
            ),
          );
          if (
            [...required].some(
              ([itemId, count]) => (items.get(itemId) || 0) < count,
            )
          ) {
            return {
              status: 'skipped',
              detail: '货币不足，按全有或全无规则未购买任何商品',
            };
          }
          const serverTime = numberValue(shown.data_headers?.servertime);
          const listTime = new Date(
            (serverTime > 0 ? serverTime * 1000 : Date.now()) +
              8 * 60 * 60 * 1000,
          )
            .toISOString()
            .replace('T', ' ')
            .replace('Z', '')
            .slice(0, 19)
            .replace(/-/g, '/');
          const exchanged = await client.call('item/exchange_multi', {
            exchange_item_info_array: rows.map((row: any) => ({
              exchange_id: numberValue(row.exchange_id),
              count: 1,
              ex_param: { open_count: numberValue(row.open_count) },
            })),
            use_item_info_array: [...required.keys()].map((itemId) => ({
              item_id: itemId,
              number: items.get(itemId) || 0,
            })),
            get_list_time: listTime,
          });
          updateItems(items, exchanged.data?.use_item_info_array);
          return {
            status: 'completed',
            detail: `已一次性购买 ${rows.length} 件限时商店商品`,
            count: rows.length,
          };
        } finally {
          database.close();
        }
      });
    };

    const resolveHorse = (
      table: 'daily_race' | 'daily_legend_race',
      raceId: number,
    ) => {
      const db = new Database(masterDatabasePath(), { readonly: true });
      try {
        return selectRaceHorse(
          loadedData.trained_chara || [],
          raceCourse(db, table, raceId),
        );
      } finally {
        db.close();
      }
    };

    if (config.daily_race?.enabled) {
      const result = await execute('daily_race', async () => {
        if (!unlocks.dailyRace) {
          return {
            status: 'skipped',
            detail: '团队等级达到 E 后解锁每日竞赛',
          };
        }
        const raceId = numberValue(config.daily_race.daily_race_id);
        if (!raceId) throw new Error('请选择每日竞赛');
        const horse = resolveHorse('daily_race', raceId);
        if (!horse)
          return {
            status: 'skipped',
            detail: '没有适应性资料完整的可参赛马娘',
          };
        const index = await client.call('daily_race/index');
        const record = (index.data?.daily_race_record_array || []).find(
          (row: Record<string, any>) =>
            numberValue(row.daily_race_id) === raceId,
        );
        if (!record) throw new Error('所选每日竞赛当前不可用');
        if (!numberValue(record.is_cleared))
          throw new Error('所选每日竞赛尚未通关');
        const count = items.get(DAILY_RACE_TICKET) || 0;
        if (!count) return { status: 'skipped', detail: '每日竞赛入场券为 0' };
        const response = await client.call('daily_race_skip/race_skip', {
          daily_race_id: raceId,
          trained_chara_id: horse.trained_chara_id,
          race_skip_count: count,
          client_own_num: count,
          running_style: Math.max(1, numberValue(horse.running_style, 1)),
        });
        updateItems(items, response.data?.item_info_array);
        return {
          status: 'completed',
          detail: `已使用 ${count} 张入场券`,
          count,
        };
      });
      if (result.status === 'completed') await runShop('每日竞赛');
    }

    if (config.daily_legend_race?.enabled) {
      const result = await execute('daily_legend_race', async () => {
        if (!unlocks.dailyLegendRace) {
          return {
            status: 'skipped',
            detail: '团队等级达到 E 后解锁每日传奇赛事',
          };
        }
        const raceId = numberValue(
          config.daily_legend_race.daily_legend_race_id,
        );
        if (!raceId) throw new Error('请选择每日传奇赛事');
        const horse = resolveHorse('daily_legend_race', raceId);
        if (!horse)
          return {
            status: 'skipped',
            detail: '没有适应性资料完整的可参赛马娘',
          };
        const index = await client.call('daily_legend_race/index');
        updateItems(items, index.data?.update_item_array);
        const available = (
          index.data?.daily_legend_race_record_array || []
        ).some(
          (row: Record<string, any>) =>
            numberValue(row.daily_legend_race_id) === raceId,
        );
        if (!available) throw new Error('所选每日传奇赛事当前不可用');
        if (!(items.get(DAILY_LEGEND_TICKET) || 0)) {
          return { status: 'skipped', detail: '每日传奇赛事入场券为 0' };
        }
        await client.call('daily_legend_race/race_entry', {
          daily_legend_race_id: raceId,
          trained_chara_id: horse.trained_chara_id,
        });
        const reflected = await client.call(
          'daily_legend_race/reflect_item_effect',
          { item_id_array: [] },
        );
        updateItems(items, reflected.data?.item_info_array);
        await client.call('daily_legend_race/race_start', {
          running_style: Math.max(1, numberValue(horse.running_style, 1)),
          is_short: 1,
        });
        const replay = await client.call('daily_legend_race/replay_check');
        return {
          status: 'completed',
          detail: `已完成每日传奇赛事，名次 ${numberValue(replay.data?.rank)}`,
          count: 1,
        };
      });
      if (result.status === 'completed') await runShop('每日传奇赛事');
    }

    if (config.team_stadium?.enabled) {
      await execute('team_stadium', async () => {
        let remaining = numberValue(
          loadedData.user_info?.current_rp ?? loadedData.rp_info?.current_rp,
        );
        let count = 0;
        while (remaining > 0 && count < 5) {
          const index = await client.call('team_stadium/index');
          if (numberValue(index.data?.term_state, 1) !== 1) break;
          const opponents = await client.call('team_stadium/opponent_list');
          if (!(opponents.data?.opponent_info_array || []).length) break;
          await client.call('team_stadium/decide_frame_order', {
            opponent_strength: 3,
          });
          const started = await client.call('team_stadium/start', {
            item_id_array: [],
          });
          await client.call('team_stadium/replay_check', { round: 5 });
          await client.call('team_stadium/all_race_end');
          count += 1;
          remaining =
            started.data?.rp_info?.current_rp == null
              ? remaining - 1
              : Math.max(0, numberValue(started.data.rp_info.current_rp));
        }
        if (count > 0) await runShop('竞技场');
        return {
          status: count ? 'completed' : 'skipped',
          detail: `已参加 ${count} 次竞技场，未使用恢复道具`,
          count,
        };
      });
    }

    const accountMayHaveChanged = Object.values(results).some(
      (result) => result.status !== 'skipped',
    );
    const refreshed = accountMayHaveChanged ? await client.loadIndex() : loaded;
    const badge = refreshed.data?.menu_badge_info || {};
    const notices = refreshed.data_headers?.notifications || {};
    let missionPacket: Awaited<ReturnType<typeof client.call>> | null = null;
    if (config.claim_missions?.enabled) {
      await execute('claim_missions', async () => {
        const notified = notices.mission ?? [];
        const pending = numberValue(badge.mission_num);
        let missions = notified;
        if (
          pending >
          notified.filter((m: Record<string, any>) => m.mission_status === 1)
            .length
        ) {
          missionPacket = await client.call('mission/index');
          missions = missionPacket.data?.mission_list;
          if (!Array.isArray(missions)) throw new Error('任务列表读取失败');
        }
        return claimMissions(
          client, missions,
          refreshed.data?.story_event_id > 0 ? refreshed.data.story_event_mission_list ?? [] : [],
        );
      });
    }
    if (config.claim_pass?.enabled)
      await execute('claim_pass', () =>
        claimPass(
          client,
          numberValue(notices.training_report_receivable_reward_flag) > 0,
        ),
      );
    if (config.claim_mail?.enabled)
      await execute('claim_mail', () =>
        claimMail(client, numberValue(badge.present_num)),
      );
    if (!missionPacket && config.race_mission?.enabled)
      missionPacket = await client.call('mission/index').catch(() => null);
    const nextOptions = buildOptions(
      refreshed.data || {},
      missionPacket,
      config.race_mission?.enabled
        ? await bonusRaceMissions(client, serverEpoch(refreshed))
        : [],
      config.trophy_collection?.enabled ? serverEpoch(refreshed) : undefined,
    );
    if (config.race_mission?.enabled) {
      const pendingCount = nextOptions.race_missions?.length || 0;
      results.race_mission = {
        status: 'skipped',
        detail:
          pendingCount > 0
            ? `自动育成开始时自动执行（待完成 ${pendingCount} 项）`
            : '当前无待完成的限定赛事任务',
        finished_at: new Date().toISOString(),
      };
    }
    if (config.trophy_collection?.enabled) {
      const missing = nextOptions.missing_trophies;
      results.trophy_collection = {
        status: 'skipped',
        detail:
          missing === 0
            ? '分级赛事奖杯已集齐'
            : '挂钻或刷粉丝育成开始时安排缺少的奖杯赛事',
        finished_at: new Date().toISOString(),
      };
    }
    const finishedAt = new Date().toISOString();
    return {
      success: true,
      daily_tasks: {
        ...config,
        status: errors.length ? 'completed_with_errors' : 'completed',
        last_started_at: startedAt,
        last_finished_at: finishedAt,
        last_error: errors.join('；'),
        task_results: results,
      },
      options: nextOptions,
    };
  });
}

export default function handleAutoResearchDailyTasks(ipcMain: IpcMain) {
  ipcMain.handle(
    'autoresearch:daily-tasks-overview',
    (_, id: string, config: DailyConfig) => overview(id, config),
  );
  ipcMain.handle(
    'autoresearch:daily-tasks-run',
    (_, id: string, config: DailyConfig) => run(id, config),
  );
}
