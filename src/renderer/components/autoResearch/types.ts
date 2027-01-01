import { AutoResearchSkill } from './SkillSelector';

export type CapturedCredential = {
  uid: string;
  accessKey: string;
  capturedAt: string;
  source: string;
};

export type RunnerStats = {
  hp?: number;
  max_hp?: number;
  motivation?: number;
  speed?: number;
  stamina?: number;
  power?: number;
  guts?: number;
  wit?: number;
  skill_point?: number;
};

export type ScheduleGoal =
  | 'single'
  | 'continuous'
  | 'count'
  | 'jewel_drops'
  | 'rental_exhausted'
  | 'jewel_full';

export type CareerRunQueueGoal = ScheduleGoal;

export type CareerRunQueueItem = {
  id: string;
  career_setting_id: string;
  goal: CareerRunQueueGoal;
  target: number;
  cadence?: 'once' | 'daily';
  start_time?: string;
  end_time?: string;
};

export type ScheduleItem = {
  id: string;
  career_setting_id: string;
  career_setting_name: string;
  career_mode: 'online' | 'offline';
  goal: ScheduleGoal;
  target: number;
  cadence?: 'once' | 'daily';
  start_time?: string;
  end_time?: string;
  max_steps: number;
  burn_clocks: boolean;
  clock_use_limit?: number;
  request: Record<string, unknown>;
  preset: Record<string, unknown>;
};

export type ScheduleIntent = {
  id?: string;
  revision?: number;
  paused?: boolean;
  cadence: 'once' | 'daily';
  /** HH:mm for daily schedules; an ISO date-time for a delayed one-off run. */
  start_time: string;
  end_time: string;
  submitted_at?: string;
  updated_at?: string;
  daily_tasks?: DailyTasksConfig;
  items: ScheduleItem[];
};

export type ScheduleTiming = 'now' | 'scheduled';

export type Runner = {
  run_id?: string;
  running?: boolean;
  stopping?: boolean;
  started_at?: string;
  ended_at?: string;
  preset?: string;
  scenario_id?: number;
  current_turn?: number;
  turn?: number;
  steps?: number;
  last_action?: string;
  last_error?: string;
  burn_clocks?: boolean;
  finished?: boolean;
  live_activity?: {
    stage: string;
    endpoint: string;
    detail: string;
    delay: number;
    updated_at: number;
  };
  log?: Array<{
    id: number;
    action: string;
    turn: number | string;
    detail: string;
    time: string;
  }>;
  action_history?: Array<{
    turn: number;
    action: string;
    facility: string;
    detail: string;
    stats?: RunnerStats;
  }>;
  card_id?: number;
  current_stats?: RunnerStats;
  jewels_earned?: number;
  jewel_drop_count?: number;
  chara_score?: number;
  clocks_used?: number;
  clock_use_limit?: number;
  large_margin_count?: number;
  large_margin_race_counts?: Record<string, number>;
  g123_race_counts?: Record<string, number>;
  daily_jewel_drop_count?: number;
  daily_jewels_earned?: number;
  daily_jewel_drop_limit?: number;
  daily_jewel_reset_time?: string;
  jewel_history?: Array<{
    turn: number;
    program_id: number;
    race_name: string;
    rank: number;
    amount: number;
    time: string;
  }>;
};

export type AutomationObservation = {
  phase:
    | 'idle'
    | 'paused'
    | 'running'
    | 'daily_tasks'
    | 'waiting'
    | 'recovering'
    | 'blocked'
    | 'completed';
  reason: string;
  last_error: string;
  current_item_id: string;
  current_index: number;
  completed_runs: number;
  jewel_drops: number;
  item_progress: Array<{
    id: string;
    completed_runs: number;
    jewel_drops: number;
    rental_exhausted?: boolean;
    active: boolean;
  }>;
  wake_at: string;
  daily_completed_runs: number;
  daily_jewel_drops: number;
  runner: Runner;
};

export type AccountAutomation = {
  schedule: ScheduleIntent | null;
  observation: AutomationObservation;
  daily_tasks?: ScheduleIntent['daily_tasks'];
};

export type DailyAssetSnapshot = {
  business_day: string;
  captured_at: string;
  jewels: number;
  support_tickets: number;
  character_tickets: number;
  energy_drinks: number;
};

export type SessionAccount = {
  tp: { current: number; max: number };
  carrots: { total: number };
  factor_order_pass_end_time?: number | null;
  gold: number;
  clocks: number;
  energy_drinks: number;
  rental_succession?: {
    known: boolean;
    used: number;
    max: number;
    remaining: number;
  };
  career?: {
    active: boolean;
    card_id?: number | string;
    name: string;
    turn: number;
    scenario_id: number;
    vital: number;
    max_vital: number;
    support_card_ids?: number[];
    friend_viewer_id?: number;
    friend_card_id?: number;
    parent_id_1?: number;
    parent_id_2?: number;
  } | null;
  idle_single_mode?: {
    detected: boolean;
    active: boolean;
    state: 'none' | 'playing' | 'finished' | 'log_checked' | 'unknown';
    state_code: number;
    card_id?: number | string;
    name?: string;
    scenario_id?: number;
    current_turn?: number;
    started_at?: string;
    ends_at?: string;
    source?: string;
    observed_at?: string;
  };
};

export type Account = {
  id: string;
  uid: string;
  viewerId?: string;
  label: string;
  source: string;
  accessKeyPreview: string;
  updatedAt: string;
  runtime: {
    logged_in: boolean;
    session_owner?: 'local' | 'server' | 'none';
    last_error: string;
    last_refreshed_at?: string;
    automation: AccountAutomation;
    account?: SessionAccount | null;
  };
};

export type FactorInfo = {
  id: number;
  name: string;
  stars: number;
  category: string;
  factor_type: number;
  factor_group_id: number;
};

export type FactorSummary = {
  stat: FactorInfo | null;
  distance: FactorInfo | null;
  unique: FactorInfo | null;
  white_count: number;
};

export type SupportInfo = {
  id: number;
  chara_id: number;
  name: string;
  rarity: string;
  type: string;
  max_level: number;
  max_exp: number;
  owned: boolean;
  exp: number;
  limit_break_count: number;
};

export type OfflineSingleModeScenario = {
  id: number;
  name: string;
  sort_id: number;
};

export type Dashboard = {
  account: SessionAccount;
  offline_scenarios: OfflineSingleModeScenario[];
  umas: Array<{
    id: number;
    chara_id: number;
    name: string;
    rarity: number;
    talent_level: number;
    race_cloth_id: number;
  }>;
  supports: SupportInfo[];
  decks: Array<{
    id: number;
    name: string;
    support_card_ids: number[];
    cards: SupportInfo[];
  }>;
  parents: Array<{
    selection_id: string;
    source: 'own' | 'rental';
    friend_state?: number;
    viewer_id: number;
    owner_name: string;
    instance_id: number;
    card_id: number;
    chara_id: number;
    name: string;
    rank: number;
    rank_score: number;
    rarity: number;
    talent_level: number;
    race_cloth_id: number;
    scenario_id: number;
    running_style: number;
    stats: {
      speed: number;
      stamina: number;
      power: number;
      guts: number;
      wiz: number;
    };
    win_saddle_ids?: number[];
    factors: FactorInfo[];
    factor_summary: FactorSummary;
    ancestors: Array<{
      position_id: number;
      instance_id?: number;
      viewer_id?: number;
      card_id: number;
      chara_id: number;
      race_cloth_id: number;
      rarity: number;
      name: string;
      win_saddle_ids?: number[];
      factors: FactorInfo[];
      factor_summary: FactorSummary;
    }>;
  }>;
  friends: Array<{
    viewer_id: number;
    friend_state?: number;
    name: string;
    support_card_id: number;
    support_name: string;
    rarity: string;
    type: string;
    chara_id: number;
    exp: number;
    limit_break_count: number;
  }>;
  friend_exclude_ids: number[];
};

export type AutoResearchTab =
  | 'accounts'
  | 'presets'
  | 'career'
  | 'daily'
  | 'history';

export type DailyTaskResult = {
  status: string;
  detail: string;
  finished_at?: string;
  count?: number;
};

export type DailyTasksConfig = {
  claim_mail?: { enabled: boolean };
  claim_missions?: { enabled: boolean };
  claim_pass?: { enabled: boolean };
  story_roulette?: { enabled: boolean };
  auto_story?: { enabled: boolean };
  event_legend_race?: { enabled: boolean };
  schema_version?: number;
  run_with_career: boolean;
  daily_race: {
    enabled: boolean;
    daily_race_id: number;
    trained_chara_id: number;
    running_style: number;
  };
  daily_legend_race: {
    enabled: boolean;
    daily_legend_race_id: number;
    trained_chara_id: number;
    running_style: number;
  };
  team_stadium: {
    enabled: boolean;
    opponent_strength: number;
  };
  limited_shop: {
    enabled: boolean;
    buy_all: true;
  };
  race_mission?: {
    enabled: boolean;
  };
  trophy_collection?: { enabled: boolean };
  status?: string;
  current_task?: string;
  schedule_day?: string;
  daily_race_done?: boolean;
  daily_legend_race_done?: boolean;
  story_roulette_done?: boolean;
  auto_story_done?: boolean;
  event_legend_race_done?: boolean;
  limited_shop_open_count?: number;
  pending_shop_sources?: string[];
  last_trigger?: string;
  last_run_date?: string;
  last_started_at?: string;
  last_finished_at?: string;
  last_error?: string;
  task_results?: Record<string, DailyTaskResult>;
  updated_at?: string;
};

export type DailyTasksOptions = {
  missing_trophies?: number;
  availability: {
    daily_race: {
      available: boolean;
      can_run_now: boolean;
      ticket_count: number;
      reason: string;
    };
    daily_legend_race: {
      available: boolean;
      can_run_now: boolean;
      ticket_count: number;
      reason: string;
    };
    team_stadium: {
      available: boolean;
      can_run_now: boolean;
      current_rp: number;
      term_open: boolean;
      reason: string;
    };
    race_mission?: {
      available: boolean;
      can_run_now: boolean;
      pending_count: number;
      reason: string;
    };
  };
  race_missions?: Array<{
    mission_id: number;
    event_title: string;
    text: string;
    race_name: string;
    end_date: string;
  }>;
  daily_races: Array<{
    id: number;
    group_id: number;
    difficulty: number;
    name: string;
    distance: number;
    distance_type: 'short' | 'mile' | 'middle' | 'long';
    ground: number;
    ground_name: string;
    race_track_id: number;
  }>;
  daily_legend_races: Array<{
    id: number;
    card_id: number;
    piece_id: number;
    owned_piece_count: number;
    difficulty: number;
    name: string;
    distance: number;
    distance_type: 'short' | 'mile' | 'middle' | 'long';
    ground: number;
    ground_name: string;
    race_track_id: number;
  }>;
  trained_charas: Array<{
    trained_chara_id: number;
    card_id: number;
    name: string;
    rank_score: number;
    running_style: number;
    rarity: number;
    race_cloth_id: number;
    speed: number;
    stamina: number;
    power: number;
    guts: number;
    wit: number;
    proper_distance_short: number;
    proper_distance_mile: number;
    proper_distance_middle: number;
    proper_distance_long: number;
    proper_running_style_nige: number;
    proper_running_style_senko: number;
    proper_running_style_sashi: number;
    proper_running_style_oikomi: number;
    proper_ground_turf: number;
    proper_ground_dirt: number;
  }>;
};

export type DailyTasksResponse = {
  success: boolean;
  daily_tasks: DailyTasksConfig;
  options: Partial<DailyTasksOptions>;
};

export type CareerSessionAttributes = {
  speed: number;
  stamina: number;
  power: number;
  guts: number;
  wit: number;
};

export type RaceTrainingMetadata = {
  schema_version?: number;
  card_id?: number;
  chara_id?: number;
  scenario_id?: number;
  grade?: number;
  ground?: string;
  distance_type?: string;
  ground_aptitude?: number | null;
  distance_aptitude?: number | null;
  aptitude_source?: string;
  consecutive_races_before?: number | null;
  history_complete?: boolean | null;
  is_goal_race?: boolean | null;
  goal_source?: string;
  [key: string]: unknown;
};

export type G123RaceRecord = {
  race_id: number;
  program_id: number;
  turn: number;
  race_name?: string;
  recorded_at: string;
  large_margin: boolean;
  rank?: number;
  margin_lengths?: number | null;
  counted?: boolean;
  source?: string;
  jewel_amount?: number | null;
  metadata?: RaceTrainingMetadata;
};

export type CareerSessionRun = {
  chara_score?: number | null;
  win_count?: number | null;
  race_count?: number | null;
  unattributed_jewels?: number;
  run_id?: string;
  training_history_id?: string;
  status?:
    | 'running'
    | 'paused'
    | 'stopped'
    | 'continuing'
    | 'finished'
    | 'failed'
    | 'discarded';
  timestamps_authoritative?: boolean;
  ended_at_inferred?: boolean;
  in_progress?: boolean;
  started_at?: string;
  ended_at?: string;
  completed: boolean;
  discarded: boolean;
  card_id: number;
  attributes: CareerSessionAttributes;
  large_margin_count: number;
  large_margin_race_counts: Record<string, number>;
  g123_race_counts?: Record<string, number>;
  g123_race_records?: G123RaceRecord[];
  jewel_drop_count: number;
  jewels_earned: number;
  clocks_used?: number;
  last_error: string;
};

export type CareerSessionRecord = {
  metric_totals?: Partial<Record<CareerHistoryMetric, number | null>>;
  metric_samples?: Partial<Record<CareerHistoryMetric, number>>;
  summary_only?: boolean;
  aggregation_type?: 'day' | 'task';
  id: string;
  schema_version: number;
  session_id: string;
  task_id?: string;
  task_count?: number;
  task_revision?: number;
  task_item_id?: string;
  uid: string;
  started_at: string;
  ended_at: string;
  preset_name: string;
  career_setting_id: string;
  career_setting_name: string;
  card_id: number;
  mode: string;
  career_mode?: 'online' | 'offline';
  run_mode?: ScheduleGoal | 'mixed';
  task_type?: ScheduleGoal | 'mixed';
  task_type_label?: string;
  task_name?: string;
  cadence?: 'once' | 'daily';
  task_status?: string;
  progress_value?: number;
  progress_target?: number | null;
  remaining?: number | null;
  target_reached?: boolean;
  attempt_count?: number;
  completed_count?: number;
  failed_attempt_count?: number;
  target: number;
  stop_reason: string;
  error: string;
  count: number;
  attributes_total: CareerSessionAttributes;
  attributes_average: CareerSessionAttributes;
  large_margin_count: number;
  large_margin_race_counts: Record<string, number>;
  g123_race_counts?: Record<string, number>;
  g123_race_records?: G123RaceRecord[];
  jewel_drop_count: number;
  jewels_earned: number;
  clocks_used?: number;
  career_setting_snapshot?: {
    mode?: 'online' | 'offline';
    setting?: Record<string, unknown>;
    request?: Record<string, unknown>;
    preset?: Record<string, unknown>;
  };
  runs: CareerSessionRun[];
  current?: CareerSessionRun | null;
};

export type CareerHistoryMetric =
  | 'chara_score'
  | 'jewel_drop_count'
  | 'win_count'
  | 'race_count'
  | 'jewels_earned';

export type OfflineFactorTarget = {
  factor_group_id: number;
  priority?: number;
  name: string;
  kind: 'aptitude' | 'skill';
  weight: number;
};

export type OfflineSkillSettings = {
  enabled: boolean;
  learn_skill_list: string[][];
  learn_skill_group_labels: string[];
  learn_skill_settings: Record<
    string,
    {
      min_hint_level: number;
      learn_when_affordable: boolean;
      purchase_turns: number[];
    }
  >;
  learn_skill_only_user_provided: boolean;
  skip_double_circle_unless_high_hint: boolean;
  maximize_skill_score_at_end: boolean;
};

export type OfflineFactorSelection = {
  transfer_mode?: 'keep' | 'direct';
  factor_order_group_id?: number;
  enabled: boolean;
  evaluation_mode: 'parent' | 'ancestor';
  use_skill_priority: boolean;
  blue_factor_minimums_version?: 2;
  blue_factor_minimums: {
    speed?: number;
    stamina?: number;
    power?: number;
    guts?: number;
    wit?: number;
  };
  targets: OfflineFactorTarget[];
  priority_group_ids?: number[];
  lineage: {
    mode: 'none' | 'specific' | 'rules';
    selection_id: string;
    tree: {
      parent: {
        chara_id: number;
        red_factor_group_id: number;
        red_factor_stars: number;
        route_id: string;
        min_factor_stars?: number;
      };
      ancestor_1: {
        chara_id: number;
        red_factor_group_id: number;
        red_factor_stars: number;
        route_id: string;
        min_factor_stars?: number;
      };
      ancestor_2: {
        chara_id: number;
        red_factor_group_id: number;
        red_factor_stars: number;
        route_id: string;
        min_factor_stars?: number;
      };
    };
    chara_ids: number[];
    ancestor_chara_ids: number[];
    min_parent_factor_stars: number;
    min_ancestor_factor_stars: number;
  };
};

export type CareerSetting = {
  id: string;
  name: string;
  account_uid: string;
  mode?: 'online' | 'offline';
  preset_name: string;
  card_id: number;
  deck_id: number;
  deck_name?: string;
  support_card_ids: number[];
  friend_card_id: number;
  friend_key?: string;
  friend_support_name?: string;
  parent_id_1: number;
  parent_id_2: number;
  parent_key_1?: string;
  parent_key_2?: string;
  parent_1_snapshot?: {
    card_id: number;
    name: string;
    rarity: number;
    race_cloth_id: number;
  };
  parent_2_snapshot?: {
    card_id: number;
    name: string;
    rarity: number;
    race_cloth_id: number;
  };
  scenario_id?: number;
  offline_scenario_id?: number;
  running_style?: number;
  /** Missing on legacy UAF saves whose schedule and skills live in the preset. */
  uaf_race_ids?: number[];
  uaf_targets?: number[];
  max_steps: number;
  burn_clocks: boolean;
  clock_use_limit?: number;
  recover_tp_with_item: boolean;
  recover_tp_with_jewels: boolean;
  offline_race_deck_num?: number;
  offline_design?: import('renderer/utils/offlineCareerDesign').OfflineDesign;
  offline_priority_skill_ids?: number[];
  offline_skill_settings?: OfflineSkillSettings;
  factor_selection?: OfflineFactorSelection;
  /** Legacy saved field; read for compatibility with existing settings. */
  offline_factor_selection?: OfflineFactorSelection;
  updated_at: string;
};

export type RunMode = ScheduleGoal | 'queue';

export type PendingRun =
  | { type: 'current' }
  | { type: 'saved'; settingId: string }
  | { type: 'append'; settingId: string }
  | { type: 'edit'; itemId?: string };

export type OfflineSingleModeRace = {
  year: number;
  program_id: number;
};

export type OfflineSingleModeRaceDeck = {
  deck_num: number;
  deck_name: string;
  race_array: OfflineSingleModeRace[];
};

export type OfflineSingleModeSetup = {
  scenario_id: number;
  scenario_name: string;
  scenarios: OfflineSingleModeScenario[];
  required_race_array: OfflineSingleModeRace[];
  default_deck_num: number;
  needs_default_confirm: boolean;
  race_decks: OfflineSingleModeRaceDeck[];
};

export type SessionResponse = {
  success: boolean;
  dashboard?: Dashboard;
  runtime?: Partial<Account['runtime']>;
  logged_in?: boolean;
  session_owner?: Account['runtime']['session_owner'];
  last_error?: string;
  last_refreshed_at?: string;
  account?: SessionAccount | null;
  automation?: AccountAutomation;
  daily_tasks?: DailyTasksConfig;
  relogged_in?: boolean;
  offline_setup?: OfflineSingleModeSetup;
};

export type AccountOptionsResponse = {
  success: boolean;
  options: Pick<
    Dashboard,
    | 'umas'
    | 'supports'
    | 'decks'
    | 'parents'
    | 'friends'
    | 'friend_exclude_ids'
    | 'offline_scenarios'
  >;
};

export type HostedControlResponse = SessionResponse & {
  token: string;
  expires_at: number;
};

export type SkillLearningSetting = {
  min_hint_level: number;
  learn_when_affordable: boolean;
  purchase_turns: number[];
};

export type SkillSelectionEntry = {
  id: string;
  label: string;
  skill_names: string[];
};

export type TargetAttributeStage = {
  turn: number;
  target_attributes: number[];
};

export type Preset = {
  name: string;
  scenario_id?: number;
  uaf_targets?: number[];
  running_style?: number;
  recover_tp_with_item?: boolean;
  recover_tp_with_jewels?: boolean;
  learn_skill_list?: string[][];
  learn_skill_group_labels?: string[];
  learn_skill_settings?: Record<string, SkillLearningSetting>;
  learn_skill_blacklist?: string[];
  learn_skill_only_user_provided?: boolean;
  skip_double_circle_unless_high_hint?: boolean;
  maximize_skill_score_at_end?: boolean;
  skill_purchase_turns?: number[];
  fixed_event_choices?: Record<string, number>;
  extra_race_list?: number[];
  expect_attribute?: number[];
  target_attribute_stages?: TargetAttributeStage[];
};

export type CloudCareerConfig = {
  uid: string;
  config_id: string;
  name: string;
  payload: {
    setting?: CareerSetting;
    preset?: Preset;
  };
  version: number;
  updated_at: string;
};

export type CloudDailyConfig = {
  uid: string;
  payload: {
    daily_tasks?: DailyTasksConfig;
  };
  enabled: boolean;
  updated_at: string;
};

export type CloudConfigurationResponse = {
  success: boolean;
  uaf_enabled?: boolean;
  career_configs: CloudCareerConfig[];
  presets?: Preset[];
  daily_config?: CloudDailyConfig | null;
};

export type SkillOption = Partial<Omit<AutoResearchSkill, 'id'>> & {
  name?: string;
};

export type RaceOption = {
  id: number;
  program_id: number;
  turn: number;
  name: string;
  date: string;
  type: string;
  terrain: string;
  distance: string;
  venue: string;
  thumbnail_id: number;
};

export type LoginProgress = {
  accountId: string;
  loginId: string;
  action: 'login' | 'refresh';
  stage: string;
  endpoint: string;
  detail: string;
  delay: number;
  elapsed: number;
  done?: boolean;
  error?: string;
};
