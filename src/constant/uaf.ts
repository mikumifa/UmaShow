// single_mode_sport_sport_type, text_data 55. The last digit is the
// attribute in display order, unlike the regular training command IDs.
export const UAF_SPORT_NAMES: Record<number, string> = {
  2101: '机枪接球',
  2102: '魔鬼水球',
  2103: '泰山扣篮',
  2104: '无限颠球',
  2105: '狙击掷球',
  2201: '神速空手道',
  2202: '猛推巨石',
  2203: '推掌击桩',
  2204: '巨力投掷',
  2205: '音速击剑',
  2301: '究极跳远',
  2302: '悬垂攀岩',
  2303: '动感链球',
  2304: '潜艇闭气',
  2305: '特技弓箭',
};
export const uafColor = (id: number) =>
  UAF_SPORT_NAMES[id] ? Math.floor(id / 100) - 20 : 0;
export const uafTarget = (id: number) => (UAF_SPORT_NAMES[id] ? id % 10 : 0);
