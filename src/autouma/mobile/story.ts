import { CapacitorHttp } from '@capacitor/core';

export async function fetchStoryDetail(storyId: number) {
  if (!Number.isInteger(storyId) || storyId <= 0) return null;
  try {
    const response = await CapacitorHttp.get({
      url: `https://le3-api.game.bilibili.com/x/api/umav1/story/detail?story_id=${storyId}`,
      headers: {
        'User-Agent':
          'Dalvik/2.1.0 (Linux; U; Android 12; 22041216C Build/688207e.0)',
      },
      connectTimeout: 10_000,
      readTimeout: 10_000,
    });
    const payload =
      typeof response.data === 'string'
        ? JSON.parse(response.data)
        : response.data;
    if (response.status !== 200 || !payload?.data) return null;
    return {
      storyId,
      optionList: (Array.isArray(payload.data.option_list)
        ? payload.data.option_list
        : []
      ).map((option: any) => ({
        option: String(option?.option ?? ''),
        gainList: Array.isArray(option?.gain_list)
          ? option.gain_list.map(String)
          : [],
      })),
    };
  } catch {
    return null;
  }
}
