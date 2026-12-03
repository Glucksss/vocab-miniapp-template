// 星际词卡统一加载器
// - 必修一 v=1 的完整人工词卡随主包（local）
// - 其余册词卡在分包 A/B，按需异步加载并注册进内存缓存
// - 对外：get(w) 同步取；ensure(v, cb) 确保某册数据已加载；hasData(w) 是否有词卡
const localDetails = require('../data/word_details.js');
const levels = require('../data/levels.js');
// 主包精简丰富词卡：2797 词的搭配(含中文)+同义词，预览卡环境不依赖分包也能看到
const richLite = require('../data/rich_lite.js');
// 人工逐册核对的固定搭配补充：只补 richLite 里还没有搭配的词
const collAdd = require('../data/coll_add.js');

// 教材册(小学10~17、初中22~27)与高中大量同形词，但义项不同。词卡按词全局索引，
// 这里优先采用教材中文，且不让高中搭配/同义词污染教材词卡。
const juniorWords = {};
levels.forEach(function (lv) {
  const isTextbook = (lv.v >= 10 && lv.v <= 17) || (lv.v >= 22 && lv.v <= 27);
  if (!isTextbook) return;
  (lv.w || []).forEach(function (row) { if (row && row[0]) juniorWords[row[0]] = true; });
});

// 册次 -> 分包数据路径（相对本文件）
const PKG_OF = {};
[2, 3, 4, 5, 6, 7, 9].forEach(function (v) { PKG_OF[v] = '../pkgWordA/data/details.js'; });
PKG_OF[8] = '../pkgWordB/data/details.js';
// 教材册(小学10~17、初中22~27)词卡详情统一走分包C（重数据不占主包），数据在同一个
// details.js 里，按册次顺序 3a→9b 排列，同形词首次出现优先（低年级义项为准）。
// 词表仍留主包 levels.js。
[10, 11, 12, 13, 14, 15, 16, 17, 22, 23, 24, 25, 26, 27].forEach(function (v) {
  PKG_OF[v] = '../pkgWordC/data/details.js';
});

const cache = {};        // w -> detail 对象（人工/分包丰富词卡）
const basic = {};        // w -> 基础词卡兜底（来自 levels.js，主包内，任何环境都有）
const loadedPkg = {};     // 分包路径 -> true
const loadingPkg = {};    // 分包路径 -> [cb]

// 全册关卡词表本身带 [单词, 音标, 中文释义]，在主包里。
// 即使预览环境加载不了分包，也要保证每个词都能开出一张至少含释义的词卡。
levels.forEach(function (lv) {
  (lv.w || []).forEach(function (row) {
    if (!row || !row[0]) return;
    const isTextbook = (lv.v >= 10 && lv.v <= 17) || (lv.v >= 22 && lv.v <= 27);
    // 已有教材义项就保留首次出现（小学3A→初中7A→高中）；高中义项可被教材义项覆盖。
    if (basic[row[0]] && (!isTextbook || basic[row[0]]._junior)) return;
    basic[row[0]] = {
      w: row[0], p: row[1] || '', cn: row[2] || '', en: '',
      collocations: [], synonyms: [], source: '基础词卡', _basic: true,
      _junior: isTextbook,
    };
  });
});

// 紧凑数组 -> 展示对象
function expand(row) {
  if (!row || !row[0]) return null;
  return {
    w: row[0],
    p: row[1] || '',
    cn: row[2] || '',
    // 分包 en 取自 ECDICT 第一义项，与高中中文释义大量错配（a=罗马字母、brave=印第安勇士等）。
    // 宁可少显示，也不给用户看错译，故统一不展示英文释义。
    en: '',
    collocations: (row[4] || []).map(function (c) { return { en: c[0], cn: c[1] }; }),
    synonyms: row[5] || [],
    source: 'ECDICT(MIT) · 词表 · 人工核对',
  };
}

// 注册主包本地数据（启动时）
// 英文释义统一不展示：分包 en 来自 ECDICT 第一义项错配多，主包人工 en 再准也保持口径一致。
Object.keys(localDetails).forEach(function (k) {
  if (juniorWords[k]) return;
  cache[k] = Object.assign({}, localDetails[k], { en: '' });
});

// 精简串解包："搭配EN=中文|搭配EN=中文" / "同义1,同义2"
function expandLite(w, collStr, synStr) {
  const collocations = String(collStr || '').split('|').map(function (x) {
    if (!x) return null;
    const p = x.indexOf('=');
    return p < 0 ? { en: x, cn: '' } : { en: x.slice(0, p), cn: x.slice(p + 1) };
  }).filter(Boolean);
  const synonyms = String(synStr || '').split(',').filter(Boolean);
  return {
    w: w, p: '', cn: '', en: '',
    collocations: collocations, synonyms: synonyms,
    source: 'ECDICT(MIT) · 词表 · 人工核对',
  };
}
// 精简数据补进 cache：不覆盖已有人工词卡；把基础兜底升级为带搭配/同义词
richLite.forEach(function (r) {
  const w = r[0];
  if (!w || juniorWords[w] || (cache[w] && !cache[w]._basic)) return;
  cache[w] = expandLite(w, r[1], r[2]);
});
// 精简数据没有音标/中文释义，从 levels 索引补回，保证展示完整
levels.forEach(function (lv) {
  (lv.w || []).forEach(function (row) {
    if (!row || !row[0] || !cache[row[0]]) return;
    if (!cache[row[0]].cn && row[2]) cache[row[0]].cn = row[2];
    // 音标：跳过历史遗留的 'null' 字面量；同形词后一条有音标时也能补齐
    if (!cache[row[0]].p && row[1] && row[1] !== 'null' && row[1] !== 'undefined') {
      cache[row[0]].p = row[1];
    }
  });
});

// 人工搭配补充：只给还没有搭配的词补，已有的不覆盖（人工优先）
Object.keys(collAdd).forEach(function (vk) {
  const dict = collAdd[vk] || {};
  Object.keys(dict).forEach(function (w) {
    if (!w || juniorWords[w]) return;
    const d = cache[w];
    if (d && (d.collocations || []).length) return; // 已有搭配，跳过
    const added = expandLite(w, dict[w], '').collocations;
    if (d && !d._basic) {
      d.collocations = added;
    } else {
      const base = (basic[w] || {});
      cache[w] = {
        w: w, p: base.p || '', cn: base.cn || '', en: '',
        collocations: added, synonyms: (d && d.synonyms) || [],
        source: '人工核对搭配',
      };
    }
  });
});

function registerRows(rows) {
  if (!Array.isArray(rows)) return;
  rows.forEach(function (row) {
    const w = row && row[0];
    if (!w) return;
    // 已有人工核对/丰富数据优先；基础兜底可以被丰富数据覆盖
    if (cache[w] && !cache[w]._basic) return;
    cache[w] = expand(row);
  });
}

// 分包补充数据：同义词 + 固定搭配，均双源核对，只补缺的词。
// 在分包加载成功后并入，不占主包；预览环境加载不了分包时静默跳过。
let addMerged = false;
function mergeAdd() {
  if (addMerged) return;
  addMerged = true;
  let synDict, collDict;
  // 这两个补充表体量很小（压缩后约 11KB），放在主包里同步取，
  // 不让主包代码去同步 require 分包——上架环境不支持，会静默丢掉高中搭配/同义词。
  try { synDict = require('../data/syn_add_ext.js'); } catch (e) {}
  try { collDict = require('../data/coll_add_ext.js'); } catch (e) {}
  Object.keys(synDict || {}).forEach(function (w) {
    if (juniorWords[w]) return;
    const d = cache[w] || basic[w];
    if (!d || (d.synonyms || []).length) return; // 已有同义词不覆盖
    d.synonyms = String(synDict[w] || '').split(',').filter(Boolean);
  });
  Object.keys(collDict || {}).forEach(function (w) {
    if (juniorWords[w]) return;
    const d = cache[w] || basic[w];
    if (!d || (d.collocations || []).length) return; // 已有搭配不覆盖
    d.collocations = String(collDict[w] || '').split('|').filter(Boolean).map(function (x) {
      const p = x.indexOf('=');
      return p < 0 ? { en: x, cn: '' } : { en: x.slice(0, p), cn: x.slice(p + 1) };
    });
  });
}

function loadPkg(path, done) {
  if (loadedPkg[path]) { done(true); return; }
  if (loadingPkg[path]) { loadingPkg[path].push(done); return; }
  loadingPkg[path] = [done];
  try {
    require(path, function (mod) {
      if (mod) registerRows(mod);
      // 补充数据按词索引，跟册次无关；任一分包含有数据时才并一次。
      // 空分包(如尚未补数据的 pkgWordC)跳过，避免给初中词卡意外塞入高中搭配/同义。
      if (Array.isArray(mod) ? mod.length > 0 : !!mod) mergeAdd();
      loadedPkg[path] = true;
      const cbs = loadingPkg[path] || [];
      delete loadingPkg[path];
      cbs.forEach(function (cb) { cb(true); });
    }, function () {
      const cbs = loadingPkg[path] || [];
      delete loadingPkg[path];
      cbs.forEach(function (cb) { cb(false); });
    });
  } catch (e) {
    // 分包不可用时（如预览环境），静默降级：词卡入口不显示，不影响答题
    const cbs = loadingPkg[path] || [];
    delete loadingPkg[path];
    cbs.forEach(function (cb) { cb(false); });
  }
}

module.exports = {
  // 同步取词卡：丰富词卡优先，没有就用主包基础词卡兜底
  get: function (w) { return (w && (cache[w] || basic[w])) || null; },

  // 是否已有某词的词卡数据（基础词卡也算有）
  hasData: function (w) { return !!(w && (cache[w] || basic[w])); },

  // 当前是否只是基础兜底（用于后台继续加载丰富词卡）
  isBasic: function (w) { return !!(w && (!cache[w] || cache[w]._basic) && basic[w]); },

  // 确保某册数据加载完成（幂等）；cb(success)
  ensure: function (v, cb) {
    const path = PKG_OF[Number(v)];
    if (!path) { if (cb) cb(false); return; }
    loadPkg(path, function (ok) { if (cb) cb(ok); });
  },

  // 预加载某册（无回调）
  preload: function (v) { this.ensure(v, function () {}); },
};
