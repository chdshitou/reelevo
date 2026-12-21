import { describe, expect, it } from 'vitest';
import { doubanInfoFromApiEntry, doubanInfoFromSuggestEntry, pickDoubanInfo } from './douban';

describe('豆瓣 API 条目归一', () => {
  it('解析 v2 API 的片名/年份/评分/票数/类别/简介', () => {
    const info = doubanInfoFromApiEntry({
      id: '35190085',
      title: '超级骑警3',
      original_title: 'Super Troopers 3',
      year: '2026',
      rating: { max: 10, average: 6.6, votes: 14177 },
      genres: ['剧情', '喜剧', '动作'],
      summary: '超级巡警们摧毁新型毒品团伙。',
    });
    expect(info).toEqual({
      doubanId: '35190085',
      title: '超级骑警3',
      originalTitle: 'Super Troopers 3',
      englishTitle: 'Super Troopers 3',
      year: '2026',
      rating: '6.6',
      votes: '14,177',
      genres: '剧情/喜剧/动作',
      overview: '超级巡警们摧毁新型毒品团伙。',
      posterUrl: undefined,
    });
  });

  it('提取原片名与主要演员（照片 / 中英文名 / 角色）', () => {
    const info = doubanInfoFromApiEntry({
      id: '36828393',
      title: '野兽之心',
      original_title: 'Heart of the Beast',
      casts: [
        { name: '布拉德·皮特', name_en: 'Brad Pitt', character: 'James Belmont', avatars: { large: 'https://img2.doubanio.com/view/celebrity/s_ratio_celebrity/public/p1.jpg' } },
        { name: 'J·K·西蒙斯', name_en: 'J.K. Simmons', avatars: { medium: 'https://img2.doubanio.com/view/celebrity/s_ratio_celebrity/public/p2.jpg' } },
        { name: '' },
      ],
    });
    expect(info?.originalTitle).toBe('Heart of the Beast');
    expect(info?.casts).toEqual([
      { name: '布拉德·皮特', nameEn: 'Brad Pitt', role: 'James Belmont', avatar: 'https://img9.doubanio.com/view/celebrity/l_ratio_celebrity/public/p1.jpg' },
      { name: 'J·K·西蒙斯', nameEn: 'J.K. Simmons', avatar: 'https://img9.doubanio.com/view/celebrity/l_ratio_celebrity/public/p2.jpg' },
    ]);
  });

  it('无演员 / 无原片名时不出这些字段，角色缺省只留演员本人', () => {
    const info = doubanInfoFromApiEntry({ id: '1', title: '某片', casts: [{ name: '某人' }] });
    expect(info?.originalTitle).toBeUndefined();
    expect(info?.casts).toEqual([{ name: '某人' }]);
    expect(doubanInfoFromApiEntry({ id: '1', title: '某片' })?.casts).toBeUndefined();
  });

  it('从 images 取海报并升级为大图', () => {
    const info = doubanInfoFromApiEntry({
      id: '1', title: '某片',
      images: { small: 'https://img2.doubanio.com/view/photo/s_ratio_poster/public/p1.jpg', large: 'https://img9.doubanio.com/view/photo/l_ratio_poster/public/p1.jpg' },
    });
    expect(info?.posterUrl).toBe('https://img9.doubanio.com/view/photo/l_ratio_poster/public/p1.jpg');
  });

  it('suggest 条目的小图海报升级为大图（尺寸 + CDN 节点，与 DouBan-Info-for-PT 一致）', () => {
    const info = doubanInfoFromSuggestEntry({ id: '1', sub_title: '某片', img: 'https://img2.doubanio.com/view/photo/s_ratio_poster/public/p1.jpg' });
    expect(info?.posterUrl).toBe('https://img9.doubanio.com/view/photo/l_ratio_poster/public/p1.jpg');
  });

  it('无评分时不产出评分，暂无简介视为空', () => {
    const info = doubanInfoFromApiEntry({ id: '1', title: '某片', rating: { max: 10, average: 0 }, summary: '暂无相关剧情介绍' });
    expect(info?.rating).toBeUndefined();
    expect(info?.overview).toBe('');
  });

  it('兼容评分直接为数字的形态', () => {
    expect(doubanInfoFromApiEntry({ title: '某片', rating: 7.2 })?.rating).toBe('7.2');
  });

  it('兼容旧格式 /imdb/：海报取 image、年份取 attrs.year、演员拆 attrs.cast（无头像兜底）', () => {
    const info = doubanInfoFromApiEntry({
      id: 'https://api.douban.com/movie/35190085',
      title: 'Super Troopers 3',
      image: 'https://img3.doubanio.com/view/photo/s_ratio_poster/public/p2931804518.jpg',
      summary: '一场混乱的订婚仪式。',
      rating: { average: 6.6 },
      attrs: { year: ['2026'], cast: ['凯文·赫夫南 Kevin Heffernan', 'Brendan Abbott', '汉娜·西蒙尼 Hannah Simone'] },
    });
    // 海报走旧格式单张 image 并升级为大图
    expect(info?.posterUrl).toBe('https://img9.doubanio.com/view/photo/l_ratio_poster/public/p2931804518.jpg');
    // 年份在 attrs.year 数组里
    expect(info?.year).toBe('2026');
    // 演员：中英文拆分，纯英文整体作名，都没有头像
    expect(info?.casts).toEqual([
      { name: '凯文·赫夫南', nameEn: 'Kevin Heffernan' },
      { name: 'Brendan Abbott' },
      { name: '汉娜·西蒙尼', nameEn: 'Hannah Simone' },
    ]);
  });

  it('新格式 casts（带头像）优先于旧格式 attrs.cast', () => {
    const info = doubanInfoFromApiEntry({
      id: '1', title: '某片',
      casts: [{ name: '布拉德·皮特', avatars: { large: 'https://img2.doubanio.com/view/celebrity/s_ratio_celebrity/public/p1.jpg' } }],
      attrs: { cast: ['某人 Someone'] },
    });
    expect(info?.casts).toEqual([{ name: '布拉德·皮特', avatar: 'https://img9.doubanio.com/view/celebrity/l_ratio_celebrity/public/p1.jpg' }]);
  });
});

describe('豆瓣 suggest 条目归一', () => {
  it('中文片名取 sub_title，回退 title', () => {
    expect(doubanInfoFromSuggestEntry({ id: '1', sub_title: '爱是妥协', title: "Something's Gotta Give", year: '2003' })?.title).toBe('爱是妥协');
    expect(doubanInfoFromSuggestEntry({ id: '1', title: '爱是妥协', year: '2003' })?.title).toBe('爱是妥协');
  });

  it('suggest 的 title 是原片名：与中文片名不同才留下（精准匹配候选要靠它区分同名影片）', () => {
    const info = doubanInfoFromSuggestEntry({ id: '1', sub_title: '野兽之心', title: 'Heart of the Beast', year: '2026' });
    expect(info?.title).toBe('野兽之心');
    expect(info?.originalTitle).toBe('Heart of the Beast');
    // 中英文同名时不留原片名，免得卡片里出现两行一样的字
    expect(doubanInfoFromSuggestEntry({ id: '1', sub_title: '野兽之心', title: '野兽之心' })?.originalTitle).toBeUndefined();
  });

  it('缺片名的条目返回 null，缺 id 时仍保留片名（无法再取详情）', () => {
    expect(doubanInfoFromSuggestEntry({ title: 'x' })?.doubanId).toBeUndefined();
    expect(doubanInfoFromSuggestEntry({ sub_title: 'x' })?.title).toBe('x');
    expect(doubanInfoFromSuggestEntry(null)).toBeNull();
    expect(doubanInfoFromSuggestEntry({ id: '1' })).toBeNull();
  });
});

describe('豆瓣候选挑选', () => {
  it('优先年份一致且有中文片名的条目', () => {
    const picked = pickDoubanInfo([
      { id: '1', sub_title: '旧片', year: '1999' },
      { id: '2', sub_title: '新片', year: '2026', rating: { average: 7 } },
    ], '2026');
    expect(picked?.doubanId).toBe('2');
  });

  it('空结果返回 null', () => {
    expect(pickDoubanInfo([], '2026')).toBeNull();
  });
});

describe('豆瓣评分人数来源', () => {
 it.each([
  [{ rating: { average: 7.7 }, ratings_count: 44000 }, '44,000'],
  [{ rating: { average: 7.7, numRaters: 44123 } }, '44,123'],
  [{ rating: 7.7, rating_count: 44000 }, '44,000'],
  [{ rating: 7.7 }, undefined],
 ])('兼容不同接口并避免把评分当成人数：%j', (fields, votes) => {
  expect(doubanInfoFromApiEntry({ id: '1', title: '影片', ...fields })?.votes).toBe(votes);
 });
});

it('主字段为英文时优先 chinese_title', () => {
 expect(doubanInfoFromApiEntry({ id: '11111', title: 'Severance', chinese_title: '人生切割术', original_title: 'Severance' })?.title).toBe('人生切割术');
});
