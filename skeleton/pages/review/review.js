const ui = require('../../utils/ui.js');
const quiz = require('../../utils/quiz.js');
const storage = require('../../utils/storage.js');
const tts = require('../../utils/tts.js');
const ad = require('../../utils/ad.js');
const wordCard = require('../../utils/wordCard.js');

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

// 复习题固定「看英文选中文」：题干是英文原词，8 个选项是中文短释义。
// 判题仍用 correctLabel（中文短释义），记录 key 仍是英文 answer，错词本/遗忘曲线口径不变。
function buildReviewQuestions(list) {
  const pool = quiz.randomPool(600, {});
  return list.map(function (item) {
    const ans = quiz.toWord(item);
    const rightLabel = quiz.shortMeaning(ans.m, 16);
    const seen = {};
    seen[rightLabel] = true;
    const distract = [];
    const candidates = quiz.shuffle(pool.concat(list).filter(function (x) {
      return x && x[0] && x[0] !== ans.w;
    }));
    for (let i = 0; i < candidates.length && distract.length < 7; i++) {
      const sm = quiz.shortMeaning(candidates[i][2], 16);
      if (!sm || seen[sm]) continue;
      seen[sm] = true;
      distract.push({ w: candidates[i][0], label: sm });
    }
    const options = quiz.shuffle([{ w: ans.w, label: rightLabel }].concat(distract)).map(function (o, k) {
      return { key: k, word: o.w, label: o.label, letter: OPTION_LETTERS[k], color: k % 8 };
    });
    return {
      q: ans.w,
      answer: ans.w,
      meaning: ans.m,
      phonetic: ans.p,
      correctLabel: rightLabel,
      options: options,
    };
  });
}

// 遗忘曲线复习：从到期词生成选义题，答对推进阶段
Page({
  data: {
    words: [],
    dueCount: 0,
    stats: null,
    started: false,
    questions: [],
    qIndex: 0,
    total: 0,
    right: 0,
    wrong: 0,
    current: null,
    feedback: '',
    wrongLabel: '',
    gameOver: false,
    sessionGain: 0,
    energyDoubled: false,
    detailOpen: false,   // 词卡弹层
    detail: null,
    detailSaved: false,
  },

  onShow() {
    this.refresh();
  },

  refresh() {
    const words = storage.dueWords();
    this.setData({
      words: words.slice(0, 30),
      dueCount: words.length,
      stats: storage.reviewStats(),
      started: false,
      gameOver: false,
    });
  },

  startReview() {
    storage.beginEnergySession(); // 开局记能量快照，结算时算本局产出供翻倍
    const words = storage.dueWords();
    if (!words.length) {
      ui.notify(this, '今天没有待复习的词');
      return;
    }
    // 转成 quiz 题目格式 [w,p,m]，8 个中文选项从全局词库取且去重
    const list = words.slice(0, 30).map(function (x) { return [x.w, x.p, x.m]; });
    const qs = buildReviewQuestions(list);
    storage.addPlay('review');
    this.bank = qs;
    this.setData({
      questions: qs, total: qs.length, qIndex: 0,
      right: 0, wrong: 0, started: true, gameOver: false,
    });
    this.loadQuestion(0);
  },

  loadQuestion(i) {
    const q = this.bank[i];
    if (!q) { this.setData({ gameOver: true }); return; }
    this.setData({ current: q, options: q.options, feedback: '', wrongLabel: '' });
  },

  // 复习题固定「看英文选中文」：答题阶段点喇叭只读英文题干，中文是选项答案，绝不读出来。
  speakQuestion() {
    try {
      const q = this.data.current;
      if (!q) return;
      tts.speakEnglish(q.q || q.answer);
    } catch (e) {}
  },

  tapOption(e) {
    if (this.data.feedback || this.data.gameOver) return;
    if (!ui.answerGate()) return; // 连点/秒选节流：1 秒内不重复结算，防刷奖励
    const q = this.data.current;
    const picked = e.currentTarget.dataset.label;
    const right = picked === q.correctLabel;
    // 更新遗忘曲线排期（记录 key 仍是英文原词）
    storage.recordReview({ w: q.answer, p: q.phonetic, m: q.meaning }, right);
    storage.addStat(right ? 1 : 0, right ? 0 : 1);
    if (!right) { storage.addWrong({ w: q.answer, p: q.phonetic, m: q.meaning }); ui.notify(this, ui.wrongTip()); }
    // 选完答案自动朗读正确答案英文：无论对错都读 q.answer，强化记忆。
    // speakEnglish 内部会先 stop 掐断答题阶段残留音频，再读答案，不会串成中文。
    try { tts.speakEnglish(q.answer || q.q); } catch (e) {}
    this.setData({
      feedback: right ? 'right' : 'wrong',
      wrongLabel: right ? '' : picked,
      right: this.data.right + (right ? 1 : 0),
      wrong: this.data.wrong + (right ? 0 : 1),
    });
    // 不自动跳题：答完停在本题，用户点「下一题」或看词卡后再走
  },

  // 手动下一题：只有答过题才放行
  nextQuestion() {
    if (!this.data.feedback || this.data.gameOver) return;
    this.advance();
  },

  advance() {
    const next = this.data.qIndex + 1;
    if (next >= this.data.total) {
      const earned = storage.checkBadges();
      this.setData({
        gameOver: true,
        earnedBadges: earned,
        sessionGain: storage.sessionGain(),
        energyDoubled: false,
      });
      return;
    }
    this.setData({ qIndex: next });
    this.loadQuestion(next);
  },

  // 结算页看视频：只翻本局答题产出的能量，不碰成长/词卡/星级/补签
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

  openWordCard() {
    const q = this.data.current;
    if (!q) return;
    const d = wordCard.get(q.answer);
    if (!d) { ui.notify(this, '这词暂无词卡详情'); return; }
    this.setData({ detailOpen: true, detail: d, detailSaved: false });
  },
  closeWordCard() {
    // 只关弹层，不跳题——回到本题继续看反馈，由「下一题」按钮控制
    this.setData({ detailOpen: false });
  },
  closeWordCardAndAdvance() {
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

  backHome() { wx.navigateBack(); },
  onUnload() { try { tts.stop(); } catch (e) {} },
});
