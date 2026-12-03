// 真·语境关：句子逐字摘自高考真题阅读原文，挖空选词。
// 与「英文释义关」并存：那个练英英释义理解，这个练上下文判断。
const storage = require('../../utils/storage.js');
const tts = require('../../utils/tts.js');
const ui = require('../../utils/ui.js');
const levels = require('../../data/levels.js');
const wordCard = require('../../utils/wordCard.js');
const ad = require('../../utils/ad.js');

const REAL_PATH = '../../pkgWordA/data/context_real.js';
// 主包精简库：应用卡预览环境不支持分包异步 require 时降级用，保证预览可玩。
// 真机始终优先用完整分包库；精简库逐字抽自完整库，未改写。
const LITE_BANK = require('../../data/context_real_lite.js');
let realBank = null;      // 分包加载好的真题句库
let realLoading = null;
const ROUND = 15;

// 主包词表索引：答案的中文释义/音标从这儿取，不在分包里重复存
const WORD_INDEX = {};
levels.forEach(function (lv) {
  (lv.w || []).forEach(function (r) {
    if (!r || !r[0]) return;
    const k = r[0].toLowerCase();
    if (!WORD_INDEX[k]) WORD_INDEX[k] = { w: r[0], p: r[1] || '', m: r[2] || '' };
  });
});

function shuffle(a) {
  const out = a.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = out[i]; out[i] = out[j]; out[j] = t;
  }
  return out;
}

function loadReal(cb) {
  if (realBank) { cb(true); return; }
  if (realLoading) { realLoading.push(cb); return; }
  realLoading = [cb];
  try {
    require(REAL_PATH, function (mod) {
      realBank = (mod && mod.length) ? mod : null;
      const list = realLoading || []; realLoading = null;
      list.forEach(function (f) { f(!!realBank); });
    }, function () {
      const list = realLoading || []; realLoading = null;
      list.forEach(function (f) { f(false); });
    });
  } catch (e) {
    const list = realLoading || []; realLoading = null;
    list.forEach(function (f) { f(false); });
  }
}

// 干扰项：优先同长度±2、同词性的高频词，避免一眼排除
function pickDistractors(answerKey, count) {
  const ans = WORD_INDEX[answerKey] || { w: answerKey, m: '' };
  const len = ans.w.length;
  const pos = String(ans.m || '').trim().match(/^(n|v|vt|vi|a|ad|adj|adv|prep|conj)\./);
  const tag = pos ? pos[1] : '';
  const all = Object.keys(WORD_INDEX);
  const samePos = [], nearLen = [], any = [];
  all.forEach(function (k) {
    if (k === answerKey) return;
    const d = Math.abs(k.length - len);
    const t = (String(WORD_INDEX[k].m || '').trim().match(/^(n|v|vt|vi|a|ad|adj|adv|prep|conj)\./) || [])[1];
    if (tag && t === tag && d <= 3) samePos.push(k);
    else if (d <= 2) nearLen.push(k);
    else any.push(k);
  });
  const picked = [];
  shuffle(samePos).forEach(function (k) { if (picked.length < count && picked.indexOf(k) < 0) picked.push(k); });
  shuffle(nearLen).forEach(function (k) { if (picked.length < count && picked.indexOf(k) < 0) picked.push(k); });
  shuffle(any).forEach(function (k) { if (picked.length < count && picked.indexOf(k) < 0) picked.push(k); });
  return picked;
}

Page({
  data: {
    loading: true,
    degraded: false,
    started: false,
    gameOver: false,
    idx: 0,
    total: ROUND,
    score: 0,
    correct: 0,
    current: null,
    options: [],
    optLetters: ['A', 'B', 'C', 'D'],
    feedback: '',
    wrongPick: '',
    star: 0,
    detailOpen: false,
    detail: null,
    detailSaved: false,
    sessionGain: 0,
    energyDoubled: false,
  },

  onLoad() {
    const self = this;
    loadReal(function (ok) {
      if (ok) { self.setData({ loading: false, degraded: false }); self.buildRound(); return; }
      // 分包不可用（应用卡预览）：用主包精简库降级，仍可正常玩，只是题量较少
      if (LITE_BANK && LITE_BANK.length) {
        realBank = LITE_BANK;
        self.setData({ loading: false, degraded: true });
        self.buildRound();
        return;
      }
      self.setData({ degraded: true, loading: false, dead: true });
    });
  },

  buildRound() {
    if (!realBank) return;
    storage.beginEnergySession(); // 开局记能量快照，结算时算本局产出供翻倍
    const picked = shuffle(realBank).slice(0, ROUND);
    this.bank = picked.map(function (row) {
      const parts = String(row[0]).split('____');
      const key = String(row[1] || '').toLowerCase();
      const info = WORD_INDEX[key] || { w: row[1], p: '', m: '' };
      return {
        before: parts[0] || '',
        after: parts[1] || '',
        answer: key,
        display: info.w,
        meaning: info.m,
        phonetic: info.p,
        src: row[2] || '',
        options: shuffle([key].concat(pickDistractors(key, 3))),
      };
    });
    this.setData({
      started: true, gameOver: false, idx: 0, total: this.bank.length,
      score: 0, correct: 0,
    });
    storage.addPlay('contextReal');
    this.loadQuestion(0);
  },

  loadQuestion(i) {
    const q = this.bank && this.bank[i];
    if (!q) { this.endGame(); return; }
    this.setData({ current: q, options: q.options, feedback: '', wrongPick: '' });
  },

  speakQuestion() {
    try {
      const q = this.data.current;
      if (!q) return;
      if (this.data.feedback) {
        // 已作答：答案已揭晓，读完整句（含正确答案），强化记忆不泄题
        tts.speakEnglish(q.before + ' ' + q.display + ' ' + q.after);
      } else {
        // 答题阶段：跳过挖空处的答案词，只读句子其余部分，逗号制造停顿暗示空位
        const before = String(q.before || '').trim();
        const after = String(q.after || '').trim();
        tts.speakEnglish(before + ', ' + after);
      }
    } catch (e) {}
  },

  tapOption(e) {
    if (this.data.feedback || this.data.gameOver) return;
    if (!ui.answerGate()) return; // 连点/秒选节流：1 秒内不重复结算，防刷奖励
    const q = this.data.current;
    const key = e.currentTarget.dataset.word;
    const right = key === q.answer;
    const rec = { w: q.display, p: q.phonetic, m: q.meaning };
    storage.recordReview(rec, right);
    storage.addStat(right ? 1 : 0, right ? 0 : 1);
    if (!right) { storage.addWrong(rec); ui.notify(this, ui.wrongTip()); }
    this.setData({
      feedback: right ? 'right' : 'wrong',
      wrongPick: right ? '' : key,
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
    const next = this.data.idx + 1;
    if (next >= this.data.total) { this.endGame(); return; }
    this.setData({ idx: next });
    this.loadQuestion(next);
  },

  endGame() {
    const c = this.data.correct;
    let star = 0;
    if (c >= 8) star = 1;
    if (c >= 12) star = 2;
    if (c === 15) star = 3;
    this.setData({
      gameOver: true, star: star,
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

  nextRound() { this.buildRound(); },

  openWordCard() {
    if (this.advanceTimer) { clearTimeout(this.advanceTimer); this.advanceTimer = null; }
    const q = this.data.current;
    if (!q) return;
    const d = wordCard.get(q.display);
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
  retry() { this.buildRound(); },
  backHome() { wx.navigateBack(); },
});
