// Keep the original config.json keys so existing Localify profiles can be imported.
export const defaults = {
  autoFitWindow: true,
  maxFps: -1,
  uiAnimationScale: 1,
  resolution3dScale: 1,
  graphicsQuality: -1,
  antiAliasing: -1,
  cySpringUpdateMode: -1,
  uiUseSystemResolution: false,
  forceLandscape: false,
  forceLandscapeUiScale: 1,
  uiLoadingShowOrientationGuide: true,
  hideNowLoading: false,
  characterSystemTextCaption: false,
  blockGacha: false,
  replaceToBuiltinFont: false,
  replaceToCustomFont: false,
  fontAssetBundlePath: '',
  fontAssetName: '',
  tmproFontAssetName: '',
  replaceAssetsPath: '',
  replaceAssetBundleFilePath: '',
  staticEntriesUseHash: false,
  staticEntriesUseTextIdName: false,
  textIdDict: '',
  dicts: [] as string[],
  enableLogger: false,
  dumpStaticEntries: false,
  dumpDbEntries: false,
  dumpMsgPack: false,
};
export type Profile = typeof defaults;
export type ProfileStatus = {
  profile: Profile;
  loaded: boolean;
  report: string;
  history: { name: string; size: number }[];
};

export const fields = {
  maxFps: [30, 144],
  uiAnimationScale: [0.1, 10],
  resolution3dScale: [0.1, 3],
  forceLandscapeUiScale: [0.1, 2],
} as const;
export const choices = {
  graphicsQuality: [
    [-1, '跟随游戏'],
    [0, 'Toon1280'],
    [1, 'Toon1280×2'],
    [2, 'Toon1280×4'],
    [3, 'ToonFull'],
  ],
  antiAliasing: [
    [-1, '跟随画质'],
    [0, '关闭'],
    [2, '2×'],
    [4, '4×'],
    [8, '8×'],
  ],
  cySpringUpdateMode: [
    [-1, '自动'],
    [0, '常规'],
    [1, '60 FPS'],
    [2, '跳帧'],
    [3, '跳帧并后处理'],
  ],
} as const;

function path(value: unknown) {
  if (
    typeof value !== 'string' ||
    value.length > 512 ||
    /[\x00-\x1f]/.test(value) ||
    value.split(/[\\/]/).includes('..')
  )
    throw Error('资源路径无效');
  return value.trim();
}

export function readProfile(raw: unknown): Profile {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw Error('请选择 Localify 的 config.json');
  const input = raw as Record<string, unknown>;
  const result = { ...defaults };
  let known = 0;
  for (const key of Object.keys(defaults) as (keyof Profile)[]) {
    const v =
      key === 'replaceToBuiltinFont'
        ? (input.replaceFont ?? input[key])
        : input[key];
    if (v == null) continue;
    known++;
    if (key === 'dicts') {
      if (!Array.isArray(v) || v.length > 128)
        throw Error('词典列表无效，最多 128 项');
      result.dicts = Array.from(new Set(v.map(path).filter(Boolean)));
    } else if (key in fields) {
      const [min, max] = fields[key as keyof typeof fields];
      if (key === 'maxFps' && (v === -1 || v === 0)) result.maxFps = v;
      else if (typeof v === 'number' && Number.isFinite(v)) {
        const step = key === 'maxFps' ? 1 : 10;
        Object.assign(result, {
          [key]: Math.round(Math.min(max, Math.max(min, v)) * step) / step,
        });
      } else throw Error(key + ' 需要数字');
    } else if (key in choices) {
      if (choices[key as keyof typeof choices].some(([id]) => id === v))
        Object.assign(result, { [key]: v });
    } else if (typeof result[key] === 'string')
      Object.assign(result, { [key]: path(v) });
    else if (typeof v === 'boolean') Object.assign(result, { [key]: v });
    else throw Error(key + ' 需要布尔值');
  }
  if (!known && Object.keys(input).length)
    throw Error('没有识别到国服 Localify 配置项');
  if (result.replaceToCustomFont) result.replaceToBuiltinFont = false;
  if (result.staticEntriesUseTextIdName) result.staticEntriesUseHash = false;
  return result;
}

export function exportProfile(profile: Profile) {
  const copy: Partial<Profile> = { ...profile };
  if (copy.cySpringUpdateMode === -1) delete copy.cySpringUpdateMode;
  return JSON.stringify(copy, null, 2);
}
