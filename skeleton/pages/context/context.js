const storage = require('../../utils/storage.js');
const tts = require('../../utils/tts.js');
const ui = require('../../utils/ui.js');
const levels = require('../../data/levels.js');
const wordCard = require('../../utils/wordCard.js');
const ad = require('../../utils/ad.js');
const vp = require('../../utils/volPicker.js');

// 语境数据的选项只有英文单词，音标从主包词表按单词索引补，答完后在原位置揭晓。
const PHONETIC_INDEX = {};
levels.forEach(function (lv) {
  (lv.w || []).forEach(function (r) {
    if (r && r[0] && r[1] && r[1] !== 'null' && !PHONETIC_INDEX[r[0]]) PHONETIC_INDEX[r[0]] = r[1];
  });
});

// 语境数据已迁到分包A（给主包腾 424KB）。异步加载；预览环境加载失败时
// 用主包 levels.js 的词表降级出简化题（看中文释义选英文词），保证玩法不白屏。
let ctxRaw = null;           // 分包加载好的原始词条（按关分块，不按学段切）
let ctxLevels = null;        // 按当前学段/册次筛过并重新分块的关卡
let ctxLoading = null;       // 正在加载时的回调队列
const CTX_PATH = '../../pkgWordA/data/context_levels.js';
const CHUNK_SIZE = 15;

function loadCtx(cb) {
  if (ctxRaw) { cb(true); return; }
  if (ctxLoading) { ctxLoading.push(cb); return; }
  ctxLoading = [cb];
  try {
    require(CTX_PATH, function (mod) {
      ctxRaw = (mod && mod.length) ? mod : null;
      const list = ctxLoading || []; ctxLoading = null;
      list.forEach(function (f) { f(!!ctxRaw); });
    }, function () {
      const list = ctxLoading || []; ctxLoading = null;
      list.forEach(function (f) { f(false); });
    });
  } catch (e) {
    const list = ctxLoading || []; ctxLoading = null;
    list.forEach(function (f) { f(false); });
  }
}

// 降级原始词条：应用卡预览加载不了分包时，用主包词表出简化题
function fallbackRaw() {
  const all = [];
  levels.forEach(function (lv) {
    (lv.w || []).forEach(function (x) {
      if (x && x[0] && x[2]) all.push({ w: x[0], c: x[2], m: x[2] });
    });
  });
  return [all];
}

// 词 -> 学段索引。跨学段同形词按小学 > 初中 > 高中归类，
// 否则高考3500 收录面太广，会把小学词也判成高中，筛出来学段串味。
const STAGE_INDEX = (function () {
  const idx = {};
  levels.forEach(function (lv) {
    const s = vp.isPrimary(lv.v) ? 'primary' : (vp.isJunior(lv.v) ? 'junior' : 'senior');
    (lv.w || []).forEach(function (r) {
      if (!r || !r[0]) return;
      if (!idx[r[0]]) idx[r[0]] = s;
      else if (s === 'primary') idx[r[0]] = 'primary';
      else if (s === 'junior' && idx[r[0]] !== 'primary') idx[r[0]] = 'junior';
    });
  });
  return idx;
})();

// scope: { stage:'all|primary|junior|senior', v:0 或具体册次 }
// v>0 只出该册词（地图小学/初中第5关用）；v=0 时按学段筛。筛完重新按 15 词分关。
function buildLevels(scope) {
  const stage = scope.stage || 'all';
  const v = Number(scope.v) || 0;
  const volWords = {};
  if (v) {
    levels.forEach(function (lv) {
      if (lv.v !== v) return;
      (lv.w || []).forEach(function (r) { if (r && r[0]) volWords[r[0]] = true; });
    });
  }
  const picked = [];
  const seen = {};
  (ctxRaw || []).forEach(function (chunk) {
    (chunk || []).forEach(function (x) {
      if (!x || !x.w || seen[x.w]) return;
      if (v && !volWords[x.w]) return;
      if (!v && stage !== 'all' && STAGE_INDEX[x.w] !== stage) return;
      seen[x.w] = true;
      picked.push(x);
    });
  });
  const out = [];
  for (let i = 0; i < picked.length; i += CHUNK_SIZE) out.push(picked.slice(i, i + CHUNK_SIZE));
  return out;
}

// 语境辨析关：看真实英文释义，选正确单词
Page({
  data: {
    loading: true,
    stage: 'all',
    stageOptions: [
      { key: 'all', name: '全库' },
      { key: 'primary', name: '小学' },
      { key: 'junior', name: '初中' },
      { key: 'senior', name: '高中' },
    ],
    scopeV: 0,
    scopeName: '',
    levelIndex: 0,
    levelCount: 0,
    words: [],
    started: false,
    questions: [],
    qIndex: 0,
    total: 0,
    score: 0,
    correct: 0,
    current: null,
    options: [],
    // 双列选项的字母编号 + 5色循环（粉/蓝/绿/黄/紫），按 index 取，不改选项数据结构
    optLetters: ['A','B','C','D','E','F','G','H'],
    optColors: ['c0','c1','c2','c3','c4','c0','c1','c2'],
    feedback: '',
    wrongPick: '',
    detailOpen: false,
    detail: null,
    detailSaved: false,
    gameOver: false,
    star: 0,
    ultimateReady: false, // 满星已解锁终极宝箱资格
    sessionGain: 0,
    energyDoubled: false,
  },

  onLoad(options) {
    const self = this;
    const o = options || {};
    const v = Number(o.v) || 0;
    const stage = vp.isPrimary(v) ? 'primary' : (vp.isJunior(v) ? 'junior' : 'senior');
    this.pendingScope = v ? { stage: stage, v: v } : { stage: 'all', v: 0 };
    loadCtx(function (ok) {
      if (!ok) { ctxRaw = fallbackRaw(); self.setData({ degraded: true }); }
      self.applyScope(self.pendingScope);
    });
  },

  // 切学段/册次：重建题库并回到第 1 关。答题中不允许切换，避免成绩串档。
  applyScope(scope) {
    this.pendingScope = scope;
    ctxLevels = buildLevels(scope);
    this.setData({
      stage: scope.stage,
      scopeV: scope.v || 0,
      scopeName: scope.v ? (vp.VOL_NAMES[scope.v] || ('第' + scope.v + '册')) : '',
      levelCount: ctxLevels.length,
      loading: false,
    });
    if (ctxLevels.length) this.loadLevel(0);
    else this.setData({ gameOver: true });
  },

  switchStage(e) {
    const key = e.currentTarget.dataset.stage;
    if (!key || key === 'volume' || this.data.started || this.data.gameOver) return;
    this.applyScope({ stage: key, v: 0 });
  },

  loadLevel(i) {
    if (!ctxLevels || i >= ctxLevels.length) { this.setData({ gameOver: true }); return; }
    this.setData({
      levelIndex: i,
      words: ctxLevels[i],
      started: false,
      gameOver: false,
    });
  },

  start() {
    storage.beginEnergySession(); // 开局记能量快照，结算时算本局产出供翻倍
    const words = this.data.words;
    if (!words || !words.length) return;
    // makeQuestions 直接读对象的 w/c/m 字段，必须传原对象数组，不能转成下标数组
    const qs = this.makeQuestions(words);
    this.bank = qs;
    storage.addPlay('context');
    this.setData({
      questions: qs, total: qs.length, qIndex: 0,
      score: 0, correct: 0, started: true, gameOver: false,
    });
    this.loadQuestion(0);
  },

  // 语境题：题干英文释义，8 个英文选项（1 答案 + 7 干扰）
  makeQuestions(list) {
    const all = [];
    (ctxLevels || []).forEach(function (chunk) { all.push.apply(all, chunk); });
    const allWords = [];
    all.forEach(function (x) { if (x && x.w && allWords.indexOf(x.w) < 0) allWords.push(x.w); });
    const qs = [];
    const shuffled = list.slice().sort(function () { return Math.random() - 0.5; });
    shuffled.forEach(function (item) {
      const pool = allWords.filter(function (w) { return w !== item.w; });
      const distract = [];
      while (distract.length < 7 && pool.length) {
        const k = Math.floor(Math.random() * pool.length);
        const w = pool.splice(k, 1)[0];
        if (distract.indexOf(w) < 0) distract.push(w);
      }
      const opts = [item.w].concat(distract).sort(function () { return Math.random() - 0.5; });
      qs.push({
        q: item.c, answer: item.w, meaning: item.m,
        p: PHONETIC_INDEX[item.w] || '', options: opts,
      });
    });
    return qs;
  },

  loadQuestion(i) {
    const q = this.bank[i];
    if (!q) { this.endGame(); return; }
    // 必须把 q.options 同步到页面数据，wxml 渲染的是 {{options}}，漏掉会导致选项区空白
    this.setData({ current: q, options: q.options || [], feedback: '' });
  },

  speakQuestion() {
    try {
      if (this.data.current) tts.speakEnglish(this.data.current.q);
    } catch (e) {}
  },

  tapOption(e) {
    if (this.data.feedback || this.data.gameOver) return;
    if (!ui.answerGate()) return; // 连点/秒选节流：1 秒内不重复结算，防刷奖励
    const q = this.data.current;
    const word = e.currentTarget.dataset.word;
    const right = word === q.answer;
    const rec = { w: q.answer, p: q.p || '', m: q.meaning };
    storage.recordReview(rec, right);
    storage.addStat(right ? 1 : 0, right ? 0 : 1);
    if (!right) { storage.addWrong(rec); ui.notify(this, ui.wrongTip()); }
    this.setData({
      feedback: right ? 'right' : 'wrong',
      wrongPick: right ? '' : word,
      score: this.data.score + (right ? 10 : 0),
      correct: this.data.correct + (right ? 1 : 0),
    });
    // 不自动跳题：答完停在本题，用户点「下一题」再走
  },

  // 手动下一题：反馈区按钮触发
  nextQuestion() {
    if (!this.data.feedback || this.data.gameOver) return;
    this.advance();
  },

  advance() {
    if (this.data.gameOver) return;
    const next = this.data.qIndex + 1;
    if (next >= this.data.total) { this.endGame(); return; }
    this.setData({ qIndex: next });
    this.loadQuestion(next);
  },

  // 答完后看词卡：暂停自动跳，关掉词卡再继续，避免用户还没看完就跳题
  openWordCard() {
    if (this.advanceTimer) { clearTimeout(this.advanceTimer); this.advanceTimer = null; }
    const q = this.data.current;
    if (!q) return;
    const d = wordCard.get(q.answer);
    if (!d) return;
    this.setData({ detailOpen: true, detail: d, detailSaved: false });
  },
  closeWordCard() {
    // 只关弹层，不跳题——回到本题继续看反馈，由「下一题」按钮控制
    this.setData({ detailOpen: false });
  },
  closeWordCardAndAdvance() {
    if (this.advanceTimer) { clearTimeout(this.advanceTimer); this.advanceTimer = null; }
    this.setData({ detailOpen: false });
    this.advance();
  },
  noop() {},
  addDetailToWrong() {
    const d = this.data.detail;
    if (!d) return;
    storage.addWrong({ w: d.w, p: d.p || '', m: d.cn || '' });
    ui.notify(this, '已加入错词本');
    this.setData({ detailSaved: true });
  },

  endGame() {
    const c = this.data.correct;
    let star = 0;
    if (c >= 8) star = 1;
    if (c >= 12) star = 2;
    if (c === 15) star = 3;

    // 地图第5张BOSS卡 = 语境辨析关。首次在此拿到3星（全对15题）只解锁"开箱资格"，
    // 真正的奖励要回地图点线头的终极宝箱领取，形成"闯关→回地图开箱"的闭环。
    // 能力检测+异常隔离，避免老版本 storage 缺函数导致结算卡死。
    let ultimateReady = false;
    try {
      if (star === 3 && storage.markUltimateReady) {
        ultimateReady = storage.markUltimateReady();
      }
    } catch (e) {}
    // 已经解锁但还没开箱的，也要显示引导；已开箱领取过则不再提示
    if (!ultimateReady) {
      try {
        const us = storage.ultimateStatus ? storage.ultimateStatus() : {};
        ultimateReady = !!(us.qualified && !us.claimed);
      } catch (e) {}
    }

    const earned = storage.checkBadges();
    this.setData({
      gameOver: true,
      star: star,
      earnedBadges: earned,
      ultimateReady: ultimateReady,
      sessionGain: storage.sessionGain(),
      energyDoubled: false,
    });
  },

  // 结算页看视频：只翻本局答题产出的能量，不碰星级/终极箱资格/成长/词卡/补签
  doubleEnergyByAd() {
    if (this.data.energyDoubled || this.data.sessionGain <= 0) return;
    const self = this;
    const gain = this.data.sessionGain;
    ad.show('bonus', function () {
      const r = storage.doubleSessionGain(gain);
      if (!r) { ui.notify(self, '这局没有可翻倍的收益'); return; }
      self.setData({ energyDoubled: true });
      ui.notify(self, '能量 +' + r.energy + ' 已到账');
    }, function () {
      ui.notify(self, '当前环境暂不支持广告');
    });
  },

  // 结算页引导：回地图去线头开终极宝箱
  goUltimateChest() { wx.navigateBack(); },

  nextLevel() {
    this.loadLevel(this.data.levelIndex + 1);
  },

  backHome() { wx.navigateBack(); },
  onUnload() { try { tts.stop(); } catch (e) {} },
});
