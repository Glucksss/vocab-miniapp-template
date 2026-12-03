const quiz = require('../../utils/quiz.js');
const storage = require('../../utils/storage.js');
const tts = require('../../utils/tts.js');
const ui = require('../../utils/ui.js');
const ad = require('../../utils/ad.js');
const vp = require('../../utils/volPicker.js');

// 限时风暴：默认全库随机。跨学段「全库混合」放在面板顶部的独立胶囊里，
// 5 个 Tab 保持与 game/spell/recite/map 一致，不额外占一个「全库」Tab。
// 每个分组各有一个「本组全库」（小学全库 / 初中全库 / 高中必修全库 / 高中选必全库 /
// 高考冲刺全库），也可下钻到单册/单元。换范围后立刻重建词池。
// 每组第一项是本组全库，group 用 volPicker 的稳定 key，出词由 quiz.randomPool 按组过滤。
const GROUPS_WITH_ALL = vp.buildCatalog().volGroups.map(function (g) {
  return Object.assign({}, g, {
    items: [{ v: 0, group: g.key, name: g.tabName + '全库', special: true }].concat(g.items),
  });
});
// 选「XX全库」时记一个该组代表册次，让其它玩法默认学段跟随。
const GROUP_REP_V = { primary: 10, junior: 22, h1: 1, h2: 4, sprint: 8 };

// 默认进页面就选中「当前学段全库」：跟随最近一次选的册次所属学段，
// 没选过或册次非法时退回高中必修全库，和首页/打地鼠/拼写/背诵/地图兜底一致。
// 绝不默认选全库混合，也不默认选任何单册。
function defaultGroup() {
  let v = 0;
  try { v = Number(wx.getStorageSync('practice_vol')) || 0; } catch (e) {}
  if (v && vp.SUPPORTED_V.indexOf(v) >= 0) return vp.groupKeyOf(v);
  return 'h1';
}
const DEFAULT_GROUP = defaultGroup();
const DEFAULT_NAME = (function () {
  const g = GROUPS_WITH_ALL.filter(function (x) { return x.key === DEFAULT_GROUP; })[0];
  return g ? (g.tabName + '全库') : '高中必修全库';
})();

Page(Object.assign({}, vp.behavior, {
  data: Object.assign({}, vp.data(), {
    volGroups: GROUPS_WITH_ALL,
    activeVol: 0,
    activeGroup: DEFAULT_GROUP,
    activeVolTab: DEFAULT_GROUP,
    activeVolName: DEFAULT_NAME,
    activeUnit: 0,
    unitOptions: [{ u: 0, name: DEFAULT_NAME }],
    timeLeft: 60,
    score: 0,
    displayScore: 0,   // 结算展示分数：看视频翻倍后变化，原始 score 永远不污染学习货币
    scoreDoubled: false,
    combo: 0,
    correct: 0,
    total: 0,
    currentQ: null,
    feedback: '',
    wrongPick: '',   // 本时间点错的选项，红框标出
    started: false,
    gameOver: false,
    best: 0,
    isNewBest: false,
    progress: 100,
    wrongWords: [],  // 本局答错的词（结算弹窗可点进去查看）
  }),

  onLoad() {
    this.setData({ best: storage.getBest('timed') });
    this.rebuildPool();
    this.timer = null;
  },

  // 按当前分组/册次/单元重建词池：分组全库优先，其次单册，最后跨学段全库
  rebuildPool() {
    const g = this.data.activeGroup || '';
    const v = Number(this.data.activeVol) || 0;
    let scope;
    if (g) scope = { group: g };
    else if (v) scope = { v: v, u: this.data.activeUnit };
    this.pool = quiz.randomPool(200, scope);
    this.qIdx = 0;
  },

  // 「全库混合」与各分组的「XX全库」都是范围终选项：点完直接收起，不进入单元选择
  switchVol(e) {
    const ds = e.currentTarget.dataset;
    const v = Number(ds.v);
    const g = ds.group || '';
    if (!v) {
      const name = g ? this.groupAllName(g) : '全库混合';
      this.setData({
        activeVol: 0, activeGroup: g, activeVolName: name, activeVolTab: g || this.data.activeVolTab,
        activeUnit: 0, unitOptions: [{ u: 0, name: name }], volOpen: false,
      });
      const rep = GROUP_REP_V[g];
      if (rep) {
        try {
          wx.setStorageSync('practice_vol', rep);
          wx.setStorageSync('home_vol', rep);
        } catch (e) {}
      }
      this.rebuildPool();
      return;
    }
    this.setData({ activeGroup: '' });
    vp.behavior.switchVol.call(this, e);
    this.rebuildPool();
  },

  // 分组全库胶囊文案：与面板选项同名，避免两处口径漂移
  groupAllName(g) {
    const group = (this.data.volGroups || []).filter(function (x) { return x.key === g; })[0];
    return group ? (group.tabName + '全库') : '全库混合';
  },

  applyRange() { this.rebuildPool(); },

  onUnload() {
    if (this.timer) clearInterval(this.timer);
    try { tts.stop(); } catch (e) {}
  },

  // 固定「看英文选中文」：题干是英文单词，读英文；中文是选项，不读以免报答案
  speakQuestion() {
    try {
      if (this.data.currentQ) tts.speakEnglish(this.data.currentQ.q);
    } catch (e) {}
  },

  start() {
    this.setData({ started: true, timeLeft: 60, score: 0, displayScore: 0, scoreDoubled: false, combo: 0, correct: 0, total: 0, gameOver: false, wrongWords: [], wrongPick: '' });
    this.nextQuestion();
    const self = this;
    this.timer = setInterval(function () {
      const t = self.data.timeLeft - 1;
      self.setData({ timeLeft: t, progress: t * 100 / 60 });
      if (t <= 0) self.endGame();
    }, 1000);
  },

  // 固定「看英文单词选中文释义」：判题 key 仍是英文原词，选项只多一个 label 展示字段。
  nextQuestion() {
    if (this.qIdx >= this.pool.length) this.qIdx = 0;
    const item = this.pool[this.qIdx++];
    const ans = quiz.toWord(item);
    const rightLabel = quiz.shortMeaning(ans.m);
    const seen = {}; seen[rightLabel] = true;
    const opts = [{ w: ans.w, label: rightLabel }];
    quiz.shuffle(this.pool.filter(function (x) { return x[0] !== ans.w; })).forEach(function (x) {
      if (opts.length >= 4) return;
      const sm = quiz.shortMeaning(x[2]);
      if (!sm || seen[sm]) return;
      seen[sm] = true;
      opts.push({ w: x[0], label: sm });
    });
    this.setData({
      currentQ: { q: ans.w, answer: ans.w, meaning: ans.m, phonetic: ans.p, options: quiz.shuffle(opts) },
      feedback: '', wrongPick: '',
    });
  },

  tapOption(e) {
    if (this.data.feedback || this.data.gameOver) return;
    if (!ui.answerGate(300)) return; // 连点节流：限时风暴 350ms 跳题，用 300ms 阈值不误伤快答
    const word = e.currentTarget.dataset.word;
    const right = word === this.data.currentQ.answer;
    if (right) {
      const combo = this.data.combo + 1;
      const gain = 10 + Math.min(combo, 10) * 2;
      this.setData({
        feedback: 'right', score: this.data.score + gain,
        combo: combo, correct: this.data.correct + 1, total: this.data.total + 1,
      });
      storage.addStat(1, 0);
      storage.recordReview({ w: this.data.currentQ.answer, p: this.data.currentQ.phonetic, m: this.data.currentQ.meaning }, true);
    } else {
      const wrongWord = { w: this.data.currentQ.answer, p: this.data.currentQ.phonetic, m: this.data.currentQ.meaning };
      const list = this.data.wrongWords.slice();
      if (!list.some(function (x) { return x.w === wrongWord.w; })) list.push(wrongWord);
      this.setData({ feedback: 'wrong', wrongPick: word, combo: 0, total: this.data.total + 1, wrongWords: list });
      storage.addWrong(wrongWord);
      ui.notify(this, ui.wrongTip());
      storage.recordReview(wrongWord, false);
      storage.addStat(0, 1);
    }
    const self = this;
    setTimeout(function () { if (!self.data.gameOver) self.nextQuestion(); }, 350);
  },

  endGame() {
    if (this.timer) clearInterval(this.timer);
    const newBest = storage.setBest('timed', this.data.score);
    storage.addPlay('timed');
    this.setData({
      gameOver: true, isNewBest: newBest,
      displayScore: this.data.score, scoreDoubled: false,
      best: Math.max(this.data.best, this.data.score),
      earnedBadges: storage.checkBadges(),
    });
  },

  retry() {
    if (this.timer) clearInterval(this.timer);
    this.qIdx = 0;
    this.start();
  },

  // 看视频 · 分数翻倍：只翻本局展示分数与本地最高分。
  // 能量/成长值/错词在答题时已按真实表现结算，这里一概不碰；每局只能翻一次。
  doubleScoreByAd() {
    if (!this.data.gameOver || this.data.scoreDoubled) return;
    const self = this;
    ad.show('bonus', function () {
      const doubled = self.data.score * 2;
      storage.setBest('timed', doubled);
      self.setData({
        displayScore: doubled,
        scoreDoubled: true,
        isNewBest: true,
        best: Math.max(self.data.best, doubled),
      });
      ui.notify(self, '分数已翻倍！能量和成长按真实答题结算');
    }, function () {
      ui.notify(self, '当前环境暂不支持广告');
    });
  },

  // 结算弹窗：点进去错词本查看本局答错的词（已在 storage 里）
  viewWrong() {
    if (!this.data.wrongWords.length) {
      ui.notify(this, '本局全对，没有错词');
      return;
    }
    wx.navigateTo({ url: '/pages/wrong/wrong' });
  },

  backHome() { wx.navigateBack(); },
}));
