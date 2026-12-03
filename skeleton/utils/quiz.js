// 出题逻辑：从词库生成选义题、拼写题
const levels = require('../data/levels.js');
const volPicker = require('./volPicker.js');

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

function getLevel(index) {
  return levels[index] || null;
}

function levelCount() {
  return levels.length;
}

// 取某关的词
function levelWords(index) {
  const lv = levels[index];
  return lv ? lv.w : [];
}

// 把 [w,p,m] 转成对象
function toWord(arr) {
  return { w: arr[0], p: arr[1] || '', m: arr[2] || '' };
}

// 生成选义题：题干给中文，9个英文选项（1对8干扰）
// pool 为本关词，不够从全局抽
function makeChoiceQuestions(words, count, pool) {
  const base = pool || words;
  const qs = [];
  const picked = shuffle(words).slice(0, count);
  picked.forEach(function (item) {
    const ans = toWord(item);
    let distract = shuffle(base.filter(function (x) { return x[0] !== ans.w; })).slice(0, 8);
    if (distract.length < 8) {
      // 从全部关卡抽补充
      const all = [];
      for (let i = 0; i < levels.length && all.length < 20; i++) {
        all.push.apply(all, levels[i].w);
      }
      distract = distract.concat(shuffle(all.filter(function (x) {
        return x[0] !== ans.w && distract.indexOf(x) < 0;
      })).slice(0, 8 - distract.length));
    }
    const options = shuffle([ans].concat(distract.map(toWord)));
    qs.push({
      q: ans.m,          // 题干：中文释义
      answer: ans.w,     // 正确答案
      options: options,  // [{w,p,m}]
      phonetic: ans.p,
    });
  });
  return qs;
}

// 取短释义：去掉词性前缀(n./vt./adj.等)，取前两个义项，过长截断。
// 判题与选项 label 都调用本函数，改这里两处自动一致。
// 例：'n. 时机，机会' -> '时机，机会'；'a. 年长的,资深的' -> '年长的，资深的'
function shortMeaning(m, maxLen) {
  const cap = maxLen || 14;
  let s = String(m || '').trim();
  // 逐层剥掉前缀：=别名、(过去式/美式/复数)、词性、'&'连接符。
  // 例：'(forgave, forgiven) vt. 原谅，宽恕' -> '原谅，宽恕'
  // 若不剥干净，取前两个义项会把 '(forgave，forgiven)' 当释义，截出来全是英文残片。
  for (let i = 0; i < 8; i++) {
    const t = s.replace(/^[=＝]\s*/, '')
      .replace(/^(?:\([^)]*\)\s*)+/, '')
      .replace(/^(?:n|v|vt|vi|adj|adv|prep|conj|pron|art|num|int|a|abbr)\.\s*/gi, '')
      .replace(/^[a-z]+\.\s*/i, '')
      .replace(/^[&＆、,，]\s*/, '')
      .trim();
    if (t === s) break;
    s = t;
  }
  // 兜底：前缀是纯英文/符号而后头有中文时，直接从第一个中文开始
  const cn = s.search(/[一-龥]/);
  if (cn > 0 && /^[\x00-\x7F\s.,;:()\[\]=&'"\/\\-]+$/.test(s.slice(0, cn))) s = s.slice(cn);
  // 取前两个义项：按逗号/分号/顿号/斜杠切，统一用中文逗号连接
  const parts = s.split(/[，,；;、\/]/).map(function (x) { return x.trim(); }).filter(Boolean);
  let out = parts.slice(0, 2).join('，') || s || '释义';
  if (out.length > cap) out = out.slice(0, cap).replace(/[，,、；;\s]+$/, '');
  return out;
}

// 生成反向选义题：题干给英文单词，4 个中文短释义选项（1 对 3 干扰）。
// answer 仍是英文原词，作为判定与记录的 key，保证错词本/复习/图鉴不受显示反转影响。
function makeReverseChoiceQuestions(words, count, pool) {
  const base = pool || words;
  const qs = [];
  const picked = shuffle(words).slice(0, count);
  picked.forEach(function (item) {
    const ans = toWord(item);
    const ansShort = shortMeaning(ans.m);
    // 干扰项：从词池取 3 个中文短释义不同的词
    const cand = shuffle(base.filter(function (x) {
      return x[0] !== ans.w && shortMeaning(x[2]) !== ansShort;
    }));
    const distract = [];
    for (let i = 0; i < cand.length && distract.length < 3; i++) {
      const sm = shortMeaning(cand[i][2]);
      if (distract.indexOf(sm) < 0 && sm !== ansShort) distract.push(sm);
    }
    // 兜底：词池不够时从全局补
    if (distract.length < 3) {
      const all = [];
      for (let i = 0; i < levels.length && all.length < 40; i++) all.push.apply(all, levels[i].w);
      const more = shuffle(all);
      for (let i = 0; i < more.length && distract.length < 3; i++) {
        const sm = shortMeaning(more[i][2]);
        if (more[i][0] !== ans.w && sm !== ansShort && distract.indexOf(sm) < 0) distract.push(sm);
      }
    }
    const options = shuffle([ansShort].concat(distract)).map(function (sm) {
      return { label: sm };
    });
    qs.push({
      q: ans.w,        // 题干：英文单词
      answer: ans.w,   // 判定与记录 key：仍是英文原词
      meaning: ans.m,  // 完整释义，供反馈显示
      options: options,// [{label:中文短释义}]
      phonetic: ans.p,
    });
  });
  return qs;
}

// 生成正向选义题：题干给中文，4 个英文单词选项（1 对 3 干扰）。
// 与反向题方向相反，训练"中 → 英"回忆。选项统一 {label:英文词}，方便模板复用。
function makeForwardChoiceQuestions(words, count, pool) {
  const base = pool || words;
  const qs = [];
  const picked = shuffle(words).slice(0, count);
  picked.forEach(function (item) {
    const ans = toWord(item);
    const cand = shuffle(base.filter(function (x) { return x[0] !== ans.w; }));
    const distract = [];
    for (let i = 0; i < cand.length && distract.length < 3; i++) {
      if (cand[i][0] !== ans.w && distract.indexOf(cand[i][0]) < 0) distract.push(cand[i][0]);
    }
    if (distract.length < 3) {
      const all = [];
      for (let i = 0; i < levels.length && all.length < 40; i++) all.push.apply(all, levels[i].w);
      const more = shuffle(all);
      for (let i = 0; i < more.length && distract.length < 3; i++) {
        if (more[i][0] !== ans.w && distract.indexOf(more[i][0]) < 0) distract.push(more[i][0]);
      }
    }
    const options = shuffle([ans.w].concat(distract)).map(function (w) { return { label: w }; });
    qs.push({
      q: ans.m,          // 题干：中文释义
      answer: ans.w,     // 判定与记录 key：英文原词
      meaning: ans.m,
      options: options,  // [{label:英文词}]
      phonetic: ans.p,
    });
  });
  return qs;
}

// 生成打字拼写题：中文题干 + 音标，玩家用系统键盘输入英文（不出字母池）。
// 题干用两义项短释义（如"宇航员，航天员"），干净好读；判定仍比对 answer 英文原词。
function makeTypingQuestions(words, count) {
  const qs = [];
  const picked = shuffle(words).slice(0, count);
  picked.forEach(function (item) {
    const ans = toWord(item);
    qs.push({ q: shortMeaning(ans.m), meaning: ans.m, answer: ans.w, phonetic: ans.p });
  });
  return qs;
}

// 生成拼写题：题干给中文+音标，打乱字母
function makeSpellQuestions(words, count) {
  const qs = [];
  const picked = shuffle(words).slice(0, count);
  picked.forEach(function (item) {
    const ans = toWord(item);
    let letters = ans.w.replace(/[^a-zA-Z]/g, '').split('');
    letters = shuffle(letters);
    qs.push({
      q: ans.m,
      answer: ans.w,
      phonetic: ans.p,
      letters: letters,
    });
  });
  return qs;
}

// 从错词本生成混合题：选义题固定「看英文选中文」，拼写题固定「看中文拼写」，不做方向切换。
function makeBossQuestions(wrongWords, count) {
  const qs = [];
  const n = Math.min(count, wrongWords.length);
  shuffle(wrongWords).slice(0, n).forEach(function (ww, i) {
    const ans = { w: ww.w, p: ww.p || '', m: ww.m || '', fromWrong: !!ww.fromWrong };
    if (i % 2 === 0) {
      // 选义题：固定「看英文单词选中文释义」，8 个中文短释义选项排满 2 列 4 行 Boss 技能盘。
      // 判题 key（w / answer）仍是英文原词，options 只多一个 label 展示字段，错词本/复习口径不变。
      const pool = [];
      for (let k = 0; k < levels.length && pool.length < 30; k++) {
        pool.push.apply(pool, levels[k].w);
      }
      const rightLabel = shortMeaning(ans.m);
      const seenB = {};
      seenB[rightLabel] = true;
      const distract = [];
      shuffle(pool).forEach(function (x) {
        if (distract.length >= 7) return;
        const sm = shortMeaning(x[2]);
        if (!x[0] || x[0] === ans.w || !sm || seenB[sm]) return;
        seenB[sm] = true;
        distract.push({ w: x[0], label: sm });
      });
      qs.push({
        type: 'choice',
        q: ans.w,              // 题干：英文单词
        answer: ans.w,         // 判题 key：英文原词
        meaning: ans.m,        // 完整释义，反馈与错词本用
        options: shuffle([{ w: ans.w, label: rightLabel }].concat(distract)),
        phonetic: ans.p,
        word: ans,
      });
    } else {
      // 拼写题
      let letters = shuffle(ans.w.replace(/[^a-zA-Z]/g, '').split(''));
      qs.push({
        type: 'spell',
        q: ans.m,
        answer: ans.w,
        letters: letters,
        phonetic: ans.p,
        word: ans,
      });
    }
  });
  return qs;
}

// 全词库扁平缓存（首次调用时构建），供干扰项不足时补足
let _allWords = null;
function allWordsCache() {
  if (_allWords) return _allWords;
  const all = [];
  for (let i = 0; i < levels.length; i++) all.push.apply(all, levels[i].w || []);
  _allWords = all;
  return all;
}

// 自适应方向选义题：按"练过次数 n"决定看英文还是看中文。
//   n < 3（生词）→ 看英文选中文（认词，降低门槛）
//   n >= 3（熟词）→ 看中文选英文（主动回忆，记得更牢）
// 关键：q 永远是中文释义、answer 永远是英文原词、options[].w 永远是英文原词。
//       错词本/图鉴/复习记录全用 q/answer，判题用 w/answer，故这些字段一律不动。
//       只新增 stem（题干显示文本）和 label（选项显示文本）两个纯展示字段。
function makeAdaptiveChoiceQuestions(words, count, pool, familiarSet, opts) {
  const base = pool || words;
  const o = opts || {};
  const need = o.distractCount || 8;   // 干扰项个数：九宫格8，选义列表3，Boss可传7
  const qs = [];
  const picked = shuffle(words).slice(0, count);
  picked.forEach(function (item) {
    const ans = toWord(item);
    const familiar = !!familiarSet[ans.w];
    // 词库跨册存在同形词，干扰项先按英文词去重，避免选项里出现两个一样的词
    const seenW = {};
    seenW[ans.w] = true;
    const uniq = base.filter(function (x) {
      if (!x[0] || seenW[x[0]]) return false;
      seenW[x[0]] = true;
      return true;
    });
    let distract = shuffle(uniq).slice(0, need);
    if (distract.length < need) {
      const all = shuffle(allWordsCache());
      distract = distract.concat(all.filter(function (x) {
        return x[0] !== ans.w && seenW[x[0]] !== true && (seenW[x[0]] = true);
      }).slice(0, need - distract.length));
    }
    const cap = o.labelCap || 16;
    const options = shuffle([ans].concat(distract.map(toWord))).map(function (w) {
      // 熟词：选项显示英文原词（看中选英）；生词：选项显示中文短释义（看英选中）
      const label = familiar ? w.w : shortMeaning(w.m, cap);
      return { w: w.w, p: w.p, m: w.m, label: label, short: shortMeaning(w.m, cap) };
    });
    // 生词模式的中文短释义可能重复（不同词同义），去重保证唯一可辨
    if (!familiar) {
      const seen = {};
      options.forEach(function (op) {
        if (seen[op.label]) op.label = op.label + ' ' + op.w;
        seen[op.label] = true;
      });
    }
    qs.push({
      q: ans.m,                                   // 恒定：中文释义，供记录/朗读
      answer: ans.w,                              // 恒定：英文原词，判题 key
      phonetic: ans.p,
      stem: familiar ? shortMeaning(ans.m, o.stemCap || 16) : ans.w,  // 题干显示
      dir: familiar ? 'recall' : 'recognition',   // recall=看中选英, recognition=看英选中
      options: options,
    });
  });
  return qs;
}

// 从图鉴收集记录构造熟悉度集合：练过 >=3 次视为熟词
function familiarFromStorage(storage) {
  const set = {};
  try {
    (storage.getCollected() || []).forEach(function (c) {
      if ((c.n || 0) >= 3) set[c.w] = true;
    });
  } catch (e) {}
  return set;
}

// 全局随机词（限时风暴用）：先按单词去重，避免同一局出现重复题。
// opts.v = 指定册次（不传=全库），opts.u = 指定单元（0/undefined=整册）。
// opts.group = 分组全库（primary/junior/h1/h2/sprint），用 volPicker 的分组口径，
//             避免各页写死 v 范围；与 v 同时传时以 group 为准（页面不会同时传）。
// 不传 opts 时行为与旧版完全一致，其他调用方不受影响。
function randomPool(size, opts) {
  const o = opts || {};
  const g = o.group || '';
  const v = Number(o.v) || 0;
  const u = (o.u === undefined || o.u === null || o.u === '') ? -1 : Number(o.u);
  const seen = {};
  const all = [];
  for (let i = 0; i < levels.length; i++) {
    const lv = levels[i];
    if (g && volPicker.groupKeyOf(lv.v) !== g) continue;
    if (!g && v && lv.v !== v) continue;
    // u=0 表示整册，不做单元过滤；u>0 只取该单元
    if (!g && v && u > 0 && lv.u !== u) continue;
    const ws = lv.w || [];
    for (let j = 0; j < ws.length; j++) {
      const w = ws[j][0];
      if (w && !seen[w]) { seen[w] = true; all.push(ws[j]); }
    }
  }
  const want = Math.min(size || 200, all.length);
  return shuffle(all).slice(0, want);
}

module.exports = {
  shuffle, getLevel, levelCount, levelWords, toWord,
  makeChoiceQuestions, makeSpellQuestions, makeBossQuestions, randomPool,
  shortMeaning, makeReverseChoiceQuestions, makeForwardChoiceQuestions, makeTypingQuestions,
  makeAdaptiveChoiceQuestions, familiarFromStorage,
};
