// 词云分词/词频启发式 —— 零依赖、无分词库、无 AI（遵守 NFR1/NFR4）。
//
// 思路：中文虚词（的/了/在/是……）本身就是词与词之间的"天然分隔符"。
// 以虚词字符切开中文串，剩下的连续内容块（2–4 字）即视为候选词，
// 再按 词频 × 字长权重 排序，使能反映生活主题的多字词优先于通用双字词。
//
// 名词性过滤（零依赖方案）：
// - 动词前缀过滤：以常见动词开头字（想/要/会/能…）或双字动词（开始/希望…）开头的词滤除
// - 语气词后缀过滤：以语气词（啥/吗/吧/呢…）结尾的词滤除
// - 名词后缀权重提升：以常见名词后缀（公司/问题/方法…）结尾的词加权分 ×1.5

import type { WordFrequency } from '../types';

// 语气词 / 助词 / 代词 / 副词 / 介词 / 连词 / 量词等"虚词字符"。
// 作为分隔符：任一内容块中不含这些字符，块内相邻字才被视为同一个词。
// 持续发现的常见误切字也逐步并入。
const FUNCTION_CHARS = new Set(
  (
    '的了在是我有和就不都一也很到说要去你会着看好这那什么吗吧呢啊哦嗯呀哈啦' +
    '他她它们个之与及或但而且因为所以如果虽然还把被让给对从向往被得地把' +
    '上下里外前后中间时候已经曾经然后于是就是还是只是不过可是就算即使' +
    '我们你们他们她们自己大家谁哪怎么这样那样一样这些那些每每次每天' +
    '没没有再又才刚正在将要能可以应该必须一直总是常常经常有点有些非常十分' +
    '其实当然反正毕竟居然竟然难道简直几乎差不多大概也许可能一些一点点儿些' +
    '更随最'
  ) // 仅保留确定性高的文言/副词分隔符；去除定况体全并各某另等易切碎实词的字符
    .split(''),
);

// 完整停用词（即便成块也过滤）—— 高频但无主题意义的常见短语。
// 来源于日常使用中遇到的碎片词，持续增补。
// 注意：FUNCTION_CHARS 中字符会在切词阶段打断 chunk 形成，因此以下条目中
// 如包含 FUNCTION_CHARS 内字符则永远不会匹配到（例如"觉得"含"得"——"觉"积累后
// 遇到"得"会 flush，形成单字块"觉"后被丢弃）。此列表仍保留这些条目作为文档参考，
// 但新增条目时应避免加入含 FUNCTION_CHARS 字符的短语。
const STOP_WORDS = new Set([
  '知道',
  '觉得',
  '感觉',
  '发现',
  '希望',
  '开始',
  '结束',
  '时间',
  '今天',
  '昨天',
  '明天',
  '现在',
  '以后',
  '之前',
  '之后',
  '一下',
  '一点',
  '这个',
  '那个',
  '东西',
  '事情',
  '问题',
  '样子',
  '地方',
  '所有',
  '这里',
  '那里',
  '什么样',
  '还有',
  '并且',
  '而且',
  '虽然',
  '因为',
  '所以',
  '可以',
  '应该',
  '必须',
  '已经',
  '曾经',
  '一直',
  '总是',
  '常常',
  '经常',
  '非常',
  '十分',
  '可能',
  '关于',
  '对于',
  '按照',
  '根据',
  '除了',
  '通过',
  '为了',
  '由于',
  '作为',
  '自己',
  '大家',
  '什么',
  '怎么',
  '这样',
  '那样',
  '这些',
  '那些',
  '每次',
  '每天',
  '每个',
  '再次',
  // 常用动词/形容词——无主题意义的高频词
  '看到',
  '看见',
  '听到',
  '听说',
  '想到',
  '想要',
  '需要',
  '喜欢',
  '使用',
  '利用',
  '采用',
  '进行',
  '进入',
  '参加',
  '决定',
  '选择',
  '考虑',
  '认为',
  '以为',
  '表示',
  '表达',
  '提出',
  '提供',
  '得到',
  '获得',
  '给予',
  '成为',
  '作为',
  '当作',
  '遇到',
  '遇见',
  '经历',
  '体验',
  '感受',
  '享受',
  '继续',
  '保持',
  '改变',
  '变成',
  '增加',
  '减少',
  '提升',
  '降低',
  '改善',
  '完成',
  '实现',
  '达到',
  '超过',
  '带来',
  '引起',
  '造成',
  '导致',
  '促使',
  '相比',
  '比较',
  '不过',
  '不如',
  '不仅',
  '不但',
  '不论',
  '无论',
  '以及',
  '例如',
  '比如',
  '好像',
  '仿佛',
  '似乎',
  '应当',
  '必须',
  '回复',
  '回答',
  '答应',
  '承认',
  '否认',
  '拒绝',
  '接受',
  '支持',
  '反对',
  '建立',
  '建设',
  '创造',
  '开发',
  '设计',
  '计划',
  '安排',
  '准备',
  '打算',
  '回来',
  '回去',
  '进来',
  '进去',
  '出来',
  '出去',
  '上来',
  '上去',
  '下来',
  '下去',
  '过来',
  '过去',
  '起来',
  '来到',
  '到达',
  '离开',
  '正在',
  '想学',
  '想要学',
  '想学习',
  '想去做',
  '想做',
  '想买',
  '想去',
  '学到',
  '学到什么',
  '学到很多',
  '学起来',
  '学下去',
  // 函数字切偏导致的 4 字碎片（无主题意义）
  '午显示器',
  '台台式机',
  '纳豆小打',
  '感觉初创',
  '本来想学',
  // 通用动宾碎片
  '喜欢吃',
  '很喜欢',
  '不喜欢',
  '想出来',
  '想进去',
  '想过去',
]);

// 单字动词前缀 —— 词以此开头 → 极大概是动词短语。
// 注意：仅保留在 FUNCTION_CHARS 中的字（要/会/能/去/让/没），因为 FUNCTION_CHARS
// 会将这些字作为分隔符，chunk 不会以它们开头——isVerbPrefix 不会因它们而过滤。
// 不在 FUNCTION_CHARS 中的字（如 想/爱/来）会导致名词误杀（想法、爱好、来年），
// 这些字不应放在此集合中，应通过 STOP_WORDS 或上下文启发式单独处理。
const VERB_PREFIX_1 = new Set('要会能去让没');

// 双字动词前缀
const VERB_PREFIX_2 = new Set([
  '开始',
  '希望',
  '觉得',
  '喜欢',
  '需要',
  '可以',
  '应该',
  '能够',
  '进行',
  '继续',
  '打算',
  '准备',
  '决定',
  '认为',
  '感觉',
  '建议',
  '表示',
  '想要',
  '去吃',
  '来看',
  '去找',
  '来参',
]);

// 语气词后缀 —— 词以此结尾 → 碎片词，不显示
const PARTICLE_SUFFIX = new Set('啥吗吧呢呀哦嗯哈啦');

// 常见名词后缀 —— 词以此结尾 → 更可能是名词，加权分 ×1.5 提升排序
const NOUN_SUFFIXES = new Set([
  '公司',
  '问题',
  '方法',
  '价格',
  '学校',
  '市场',
  '系统',
  '中心',
  '服务',
  '方向',
  '技术',
  '管理',
  '模式',
  '能力',
  '质量',
  '水平',
  '状态',
  '情况',
  '时候',
  '地方',
  '东西',
  '事情',
  '朋友',
  '老师',
  '同学',
  '家人',
  '孩子',
  '生活',
  '工作',
  '学习',
  '运动',
  '音乐',
  '电影',
  '游戏',
  '故事',
  '语言',
  '文化',
  '历史',
  '世界',
  '结果',
  '原因',
  '目的',
  '意义',
  '价值',
  '机会',
  '挑战',
  '目标',
  '收入',
  '支出',
  '成本',
  '利润',
  '预算',
  '奖金',
  '工资',
  '价位',
  '会议',
  '项目',
  '任务',
  '需求',
  '方案',
  '计划',
  '报告',
  '平台',
  '活动',
  '内容',
  '信息',
  '数据',
  '资源',
  '工具',
  '设备',
  '产品',
  '行业',
  '领域',
  '市场',
  '趋势',
  '方向',
  '策略',
  '路线',
  '阶段',
]);

const CHINESE_RUN = /[一-龥]+/g;

// 字长权重：多字词更可能承载生活主题，给予更高排序权重。
const lengthWeight = (len: number): number => {
  if (len >= 4) return 2.0;
  if (len === 3) return 1.6;
  return 1.0; // 2 字
};

const MIN_LEN = 2;
const MAX_LEN = 4;

/**
 * 候选词的计数结构：分离原始频次与加权排序分。
 * - raw：词实际出现的次数（用于分级，决定颜色/大小）
 * - weighted：字长加权后的分数（用于排序，仅排序用途）
 */
export interface WordCount {
  raw: number;
  weighted: number;
}

/** 词云固定展示 Top 20；原始频次下限沿用既有口径（raw >= 1）。 */
const WORD_CLOUD_TOP_N = 20;
const WORD_CLOUD_MIN_RAW = 1;

/**
 * 把词频 Map 映射为词云展示数据（Top 20 + 1–5 级）。
 * 原始频次（raw）用于计算 level（决定颜色/大小），加权分（weighted）仅用于排序。
 * 动词前缀/语气词后缀已在 accumulateWordFrequency 层过滤，raw >= 1 即可
 * （#10 原 MIN_FREQ=2 因加权分混用导致全 level 3）。
 */
export const buildWordCloudData = (wordFreq: Map<string, WordCount>): WordFrequency[] => {
  const sortedWords = Array.from(wordFreq.entries())
    .filter(([, wc]) => wc.raw >= WORD_CLOUD_MIN_RAW)
    .sort((a, b) => b[1].weighted - a[1].weighted)
    .slice(0, WORD_CLOUD_TOP_N);

  const maxRaw = sortedWords.length > 0 ? Math.max(...sortedWords.map(([, wc]) => wc.raw)) : 1;

  return sortedWords.map(([word, wc]) => {
    const ratio = wc.raw / maxRaw;
    let level: 1 | 2 | 3 | 4 | 5 = 1;
    if (ratio > 0.8) level = 5;
    else if (ratio > 0.6) level = 4;
    else if (ratio > 0.4) level = 3;
    else if (ratio > 0.2) level = 2;

    return { word, count: wc.raw, level };
  });
};

/**
 * 判断词是否以动词前缀开头 → 极大概是动词短语，应过滤。
 */
const isVerbPrefix = (word: string): boolean => {
  if (word.length === 0) return false;
  // 检查单字动词前缀
  if (VERB_PREFIX_1.has(word[0])) return true;
  // 检查双字动词前缀
  if (word.length >= 2 && VERB_PREFIX_2.has(word.slice(0, 2))) return true;
  return false;
};

/**
 * 判断词是否以语气词结尾 → 碎片词，应过滤。
 */
const hasParticleSuffix = (word: string): boolean => {
  if (word.length === 0) return false;
  return PARTICLE_SUFFIX.has(word[word.length - 1]);
};

/**
 * 判断词是否以名词后缀结尾 → 提升加权分。
 */
const hasNounSuffix = (word: string): boolean => {
  if (word.length < 3) return false; // 1 字修饰 + 2 字后缀 = 3 字即可（如"新公司"）
  return NOUN_SUFFIXES.has(word.slice(-2));
};

/**
 * 从一段文本累加加权词频到给定 map。
 * 返回的结构体同时追踪原始频次（raw）和加权分（weighted），
 * 便于下游分别用于分级和排序。
 */
export const accumulateWordFrequency = (text: string, wordCount: Map<string, WordCount>): void => {
  const runs = text.match(CHINESE_RUN);
  if (!runs) return;

  for (const run of runs) {
    // 以虚词字符为分隔，切出内容块
    let chunk = '';
    const flush = () => {
      if (chunk.length >= MIN_LEN) {
        emitChunk(chunk, wordCount);
      }
      chunk = '';
    };

    for (const ch of run) {
      if (FUNCTION_CHARS.has(ch)) {
        flush();
      } else {
        chunk += ch;
      }
    }
    flush();
  }
};

const emitChunk = (chunk: string, wordCount: Map<string, WordCount>): void => {
  // 仅接受虚词字符自然切出的 2–4 字块。超过 4 字的块（整句粘连）不提取子串，
  // 因为任何滑动窗口都会产生"本来想学""来想学日"式噪声——零依赖分词做不到精准。
  // 这类词若真有主题价值，会在其他上下文中作为 2–4 字块自然出现。
  if (chunk.length < MIN_LEN || chunk.length > MAX_LEN) return;

  // 动词前缀过滤 —— 词以"想/要/会/能"或"开始/希望"开头 → 动词短语，不显示
  if (isVerbPrefix(chunk)) return;

  // 语气词后缀过滤 —— 词以"啥/吗/吧/呢"结尾 → 碎片词，不显示
  if (hasParticleSuffix(chunk)) return;

  addWord(chunk, wordCount);
};

const addWord = (word: string, wordCount: Map<string, WordCount>): void => {
  if (STOP_WORDS.has(word)) return;

  const existing = wordCount.get(word);
  const weighted = lengthWeight(word.length) * (hasNounSuffix(word) ? 1.5 : 1.0);

  if (existing) {
    existing.raw += 1;
    existing.weighted += weighted;
  } else {
    wordCount.set(word, { raw: 1, weighted });
  }
};
