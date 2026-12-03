// 共享「册次 + 单元范围」选择器：打地鼠/单词拼图/大地图页共用。
// 用法：
//   const vp = require('../../utils/volPicker.js');
//   Page(Object.assign({}, vp.behavior, {
//     data: Object.assign({}, vp.data(), { /* 本页字段 */ }),
//     onLoad(o) { vp.init(this, o); ... },
//     applyRange(v, u) { /* 本页按新范围重新出题 */ },
//   }));
// 注意：WXML 选择器已改为各页内联（预览卡对 <import>/<template> 渲染不可靠），
//       本模块只提供 data/behavior 逻辑，样式在 app.wxss 的 .vol-* 全局类。
const levels = require('../data/levels.js');

// 册次名按 v 值索引（不能再用数组 v-1 下标）：
//   1~7 高中必修/选择性必修，8~9 专项，10~17 小学译林 3A~6B，22~27 初中译林 7A~9B
const VOL_NAMES = {
  1: '必修一', 2: '必修二', 3: '必修三', 4: '选择性必修一', 5: '选择性必修二',
  6: '选择性必修三', 7: '选择性必修四', 8: '高考3500', 9: '真题高频',
  10: '三年级上 · 译林', 11: '三年级下 · 译林',
  12: '四年级上 · 译林', 13: '四年级下 · 译林',
  14: '五年级上 · 译林', 15: '五年级下 · 译林',
  16: '六年级上 · 译林', 17: '六年级下 · 译林',
  22: '七年级上 · 译林', 23: '七年级下 · 译林',
  24: '八年级上 · 译林', 25: '八年级下 · 译林',
  26: '九年级上 · 译林', 27: '九年级下 · 译林',
};
// 合法册次集合：高中 1~9 + 小学译林 3A~6B(10~17) + 初中译林 7A~9B(22~27)。以后新增册次只在这里加。
const SUPPORTED_V = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 22, 23, 24, 25, 26, 27];
// 平铺词库（无教材真实单元）：高考3500 / 真题高频
function isFlat(v) { v = Number(v); return v === 8 || v === 9; }
// 小学译林册（3A~6B）
function isPrimary(v) { v = Number(v); return v >= 10 && v <= 17; }
// 初中译林册（7A~9B）。统一判段名、单元数、地图入口，避免各页写死册次。
function isJunior(v) { v = Number(v); return v >= 22 && v <= 27; }
// 小学中确认有 8 个真实单元、需双单元合段的册
const PRIMARY_PAIRED = [10, 11, 12, 13, 14, 15, 16, 17];
// 有 8 个真实单元、地图固定 4 卡，需两单元合成一段的册：
// 初中 7A~9A(22~26)；小学册按实际单元数定（数据接入后复核）。
function isPaired(v) {
  v = Number(v);
  if (v >= 22 && v <= 26) return true;
  return PRIMARY_PAIRED.indexOf(v) >= 0;
}
// 地图/章节页固定 4 卡布局，这些册要按关卡顺序切成 4 个虚拟段
function isVirtual(v) { v = Number(v); return v === 8 || v === 9 || isPaired(v); }

function buildCatalog() {
  const volumes = [];
  SUPPORTED_V.forEach(function (v) {
    let count = 0;
    for (let i = 0; i < levels.length; i++) if (levels[i].v === v) count++;
    volumes.push({ v: v, name: VOL_NAMES[v], count: count, special: isFlat(v) });
  });
  const byV = {};
  volumes.forEach(function (x) { byV[x.v] = x; });
  const pick = function (vs) { return vs.map(function (v) { return byV[v]; }).filter(Boolean); };
  // title 是分组全称（首页/宠物页分组标题用），tabName 是弹出面板 Tab 的短名（窄屏一行放得下）。
  const volGroups = [
    { key: 'primary', title: '小学', tabName: '小学', hint: '译林 · 三至六年级', items: pick([10, 11, 12, 13, 14, 15, 16, 17]) },
    { key: 'junior', title: '初中', tabName: '初中', hint: '译林 · 七至九年级', items: pick([22, 23, 24, 25, 26, 27]) },
    { key: 'h1', title: '高中必修课', tabName: '高中必修', hint: '译林 · 第一至三册', items: pick([1, 2, 3]) },
    { key: 'h2', title: '高中选择性必修课', tabName: '高中选必', hint: '译林 · 第一至四册', items: pick([4, 5, 6, 7]) },
    { key: 'sprint', title: '高考冲刺', tabName: '高考冲刺', hint: '真题与高频词', items: pick([8, 9]) },
  ];
  return { volumes: volumes, volGroups: volGroups };
}

// 某册次属于哪个分组（用于下拉默认展开该组 Tab）
function groupKeyOf(v) {
  v = Number(v);
  if (isPrimary(v)) return 'primary';
  if (isJunior(v)) return 'junior';
  if (v >= 1 && v <= 3) return 'h1';
  if (v >= 4 && v <= 7) return 'h2';
  return 'sprint';
}

function unitsOf(v, virtual) {
  // 平铺词库(8/9)与初中译林册在地图/章节页按关卡顺序切成 4 个虚拟段，
  // 完整复用卡片+宝箱+BOSS 链路；初中段名用真实单元范围，不暴露"虚拟"字样。
  if (virtual && isVirtual(v)) {
    const names = isPaired(v)
      ? ['Unit 1-2', 'Unit 3-4', 'Unit 5-6', 'Unit 7-8']
      : ['第1段', '第2段', '第3段', '第4段'];
    return [1, 2, 3, 4].map(function (u) { return { u: u, name: names[u - 1] }; });
  }
  const seen = {};
  const opts = [{ u: 0, name: '整册混合' }];
  for (let i = 0; i < levels.length; i++) {
    const lv = levels[i];
    if (lv.v !== v || !lv.u || seen[lv.u]) continue;
    seen[lv.u] = 1;
    opts.push({ u: lv.u, name: 'Unit ' + lv.u });
  }
  return opts;
}

// 某册「真实教材单元数」：用于下拉胶囊/信息条的单元数展示，避免把 7A 的 8 个单元误显示成 4。
// - 平铺词库 v8/v9 没有教材单元，沿用地图 4 段口径返回 4（不改高中口径）
// - 译林册（含初中 7A~9B 与后续小学册）按 levels 里真实 u 去重计数，未来加册自动生效
function realUnitCount(v) {
  v = Number(v);
  if (isFlat(v)) return 4;
  const seen = {};
  let n = 0;
  for (let i = 0; i < levels.length; i++) {
    const lv = levels[i];
    if (lv.v === v && lv.u > 0 && !seen[lv.u]) { seen[lv.u] = 1; n++; }
  }
  return n || 4;
}

// 取某册全部关卡并附上（虚拟）单元号。
// 译林册用真实 u；v8/v9 按数据顺序均分 4 段，段号 1~4。
function levelsWithUnit(v, virtual) {
  const rows = [];
  let total = 0;
  levels.forEach(function (lv) { if (lv.v === v) total++; });
  let idx = 0;
  levels.forEach(function (lv) {
    if (lv.v !== v) return;
    const u = (virtual && isVirtual(v) && total)
      ? Math.min(4, Math.floor(idx * 4 / total) + 1)
      : lv.u;
    rows.push({ lv: lv, u: u });
    idx++;
  });
  return rows;
}

// 取某册某（虚拟）单元的全部词 [w,p,m]
function wordsOfUnit(v, u, virtual) {
  const out = [];
  levelsWithUnit(v, virtual).forEach(function (r) {
    if (r.u !== u) return;
    (r.lv.w || []).forEach(function (w) { out.push(w); });
  });
  return out;
}

// 页内选择器 data：注意只放选择器字段，业务字段由页面自己合入
function data() {
  const cat = buildCatalog();
  return {
    volumes: cat.volumes,
    volGroups: cat.volGroups,
    activeVol: 1,
    activeVolName: VOL_NAMES[1], // 当前册次名：activeVol 是册次值(如22)，不能用 volumes[activeVol-1] 取
    activeUnit: 0,
    unitOptions: unitsOf(1),
    volOpen: false,
    activeVolTab: groupKeyOf(1), // 下拉默认展开当前册次所在分组
  };
}

// 初始化：优先用传入的 v/u，其次用 storage，最后默认必修一整册
function init(page, options, opts) {
  const o = options || {};
  const cfg = opts || {};
  const storedV = Number(wx.getStorageSync('practice_vol')) || 1;
  const rawV = Number(o.v) || 0;
  const validV = function (x) { return SUPPORTED_V.indexOf(Number(x)) >= 0; };
  const inV = validV(rawV) ? rawV : 0;
  let v = inV || (validV(storedV) ? storedV : 1);
  // cfg.maxVol 为大地图/章节页的数字上限（含初中 22）；超出则回退默认册
  if (cfg.maxVol && Number(v) > cfg.maxVol) v = 1;
  let optsU = unitsOf(v, cfg.virtualUnits);
  // 章节页按单元闯关，不支持"整册混合"
  if (cfg.noMixed) optsU = optsU.filter(function (x) { return x.u !== 0; });
  const valid = function (u) {
    for (let i = 0; i < optsU.length; i++) if (optsU[i].u === u) return true;
    return false;
  };
  const storedU = Number(wx.getStorageSync('practice_unit'));
  let u = Number(o.u);
  if (!valid(u)) u = valid(storedU) ? storedU : (cfg.minUnit || 0);
  page._vpCfg = cfg;
  page.setData({
    activeVol: v,
    activeVolName: VOL_NAMES[v] || ('第' + v + '册'),
    activeUnit: u,
    unitOptions: optsU,
    volOpen: false,
    activeVolTab: groupKeyOf(v),
  });
  return { v: v, u: u };
}

function toggleVolMenu() { this.setData({ volOpen: !this.data.volOpen }); }
function closeVolMenu() { this.setData({ volOpen: false }); }

function switchVol(e) {
  const v = Number(e.currentTarget.dataset.v);
  const cfg = this._vpCfg || {};
  let opts = unitsOf(v, cfg.virtualUnits);
  if (cfg.noMixed) opts = opts.filter(function (x) { return x.u !== 0; });
  const unit = opts.length ? opts[0].u : 0;
  // 选册次不收起，让用户接着选出题范围
  this.setData({
    activeVol: v,
    activeVolName: VOL_NAMES[v] || ('第' + v + '册'),
    unitOptions: opts,
    activeUnit: unit,
    activeVolTab: groupKeyOf(v),
  });
  // 选完册次就记全局偏好：其它玩法与首页下次进入都跟随这个学段。
  wx.setStorageSync('practice_vol', v);
  wx.setStorageSync('practice_unit', unit);
  wx.setStorageSync('home_vol', v);
}

// 切换册次下拉顶部的分组 Tab（只改高亮，不换册次、不换单元）
function switchVolTab(e) {
  const key = e.currentTarget.dataset.tab;
  if (!key) return;
  this.setData({ activeVolTab: key });
}

function switchUnit(e) {
  const u = Number(e.currentTarget.dataset.u);
  // 范围选定才收起，并让本页用新范围重出题
  this.setData({ activeUnit: u, volOpen: false });
  wx.setStorageSync('practice_vol', this.data.activeVol);
  wx.setStorageSync('practice_unit', u);
  wx.setStorageSync('home_vol', this.data.activeVol);
  if (typeof this.applyRange === 'function') {
    this.applyRange(this.data.activeVol, u);
  }
}

const behavior = {
  toggleVolMenu: toggleVolMenu,
  closeVolMenu: closeVolMenu,
  switchVol: switchVol,
  switchUnit: switchUnit,
  switchVolTab: switchVolTab,
};

module.exports = {
  data: data,
  init: init,
  behavior: behavior,
  unitsOf: unitsOf,
  levelsWithUnit: levelsWithUnit,
  wordsOfUnit: wordsOfUnit,
  realUnitCount: realUnitCount,
  buildCatalog: buildCatalog,
  groupKeyOf: groupKeyOf,
  VOL_NAMES: VOL_NAMES,
  SUPPORTED_V: SUPPORTED_V,
  isFlat: isFlat,
  isPrimary: isPrimary,
  isJunior: isJunior,
  isPaired: isPaired,
  isVirtual: isVirtual,
};
