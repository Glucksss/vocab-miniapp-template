const ui = require('../../utils/ui.js');
const levels = require('../../data/levels.js');
const storage = require('../../utils/storage.js');
const ad = require('../../utils/ad.js');
const vp = require('../../utils/volPicker.js');

// 首次引导学段选择：小学取 3A，初中取 7A，高中兜底取必修一。
// 选择结果写 practice_vol + home_vol，所有玩法默认跟随；没选过就按高中必修一。
const GUIDE_STAGE_V = { primary: 10, junior: 22, high: 1 };
function guideStageOfV(v) {
  const k = vp.groupKeyOf(v);
  return k === 'primary' || k === 'junior' ? k : 'high';
}

// 首页 = 下一步导向：状态行 + 继续闯关大卡（唯一地图入口）+ 今日任务 + 小入口。
// 打地鼠关卡网格已下沉到「练习」Tab，首页只保留一个闯关入口，避免长列表劝退。
Page({
  data: {
    totalStars: 0,
    streak: 0,
    energy: 0,
    volumes: [],
    activeVol: 0,
    currentVol: null,
    doneCount: 0,
    volLevelCount: 0,
    nextLevelName: '',
    dueCount: 0,
    drawFreeLeft: 0,
    wrongCount: 0,
    badgeEarned: 0,
    badgeTotal: 0,
    volOpen: false,
    volGroups: [],
    // 顶部三胶囊说明弹层：'' | 'star' | 'fire' | 'energy'
    infoPanel: '',
    // 奖励速览条：默认折叠，只露一行提示，点开再看完整规则
    rewardOpen: false,
    // 首次三步引导浮层：新用户第一次进首页自动弹一次，看过写本地标记不再打扰
    guideOpen: false,
    guideStage: 'high',
    guidePicked: false,
    maxStars: 0,
    streakBest: 0,
    freezes: 0,
    week: [],
  },

  onShow() {
    this.refresh();
    // 首次引导：只弹一次，本地标记持久化（用独立 key，不污染主存档）
    // 弹出前先同步已有学段；老用户即使重看引导也不会被兜底默认覆盖。
    try {
      if (!wx.getStorageSync('guide_seen_v1')) {
        this.syncGuideStage();
        this.setData({ guideOpen: true });
      }
    } catch (e) {}
    // 章节页/地图换册次后同步过来的当前册次（含初中 22）
    const hv = Number(wx.getStorageSync('home_vol'));
    let hi = -1;
    for (let i = 0; i < this.data.volumes.length; i++) {
      if (this.data.volumes[i].v === hv) { hi = i; break; }
    }
    if (hi >= 0 && hi !== this.data.activeVol) this.buildVol(hi);
    // 答题攒够成长值后回到首页，提示宠物进化
    const evo = storage.checkEvolution();
    if (evo) {
      const self = this;
      wx.showModal({
        title: '✨ 宠物进化了！',
        content: '你的词枭进化成了「' + evo.name + ' · ' + evo.title + '」，快去看看！',
        confirmText: '去看看',
        cancelText: '稍后',
        success: function (r) {
          if (r.confirm) self.openPet();
        },
      });
    }
  },

  refresh() {
    const volMap = {};
    levels.forEach(function (lv, idx) {
      if (!volMap[lv.v]) volMap[lv.v] = [];
      volMap[lv.v].push(idx);
    });
    const volumes = [];
    vp.SUPPORTED_V.forEach(function (v) {
      const idxs = volMap[v] || [];
      const stars = idxs.reduce(function (s, i) { return s + storage.getStar(levels[i].id); }, 0);
      volumes.push({
        v: v,
        name: vp.VOL_NAMES[v],
        count: idxs.length,
        stars: stars,
        special: vp.isFlat(v),
      });
    });
    const ds = storage.drawStatus();
    const bs = storage.badgeCount();
    const si = storage.streakInfo();
    // 册次下拉按「初中 / 必修课 / 选择性必修课 / 高考冲刺」分组，idx = volumes 下标
    const idxOf = {};
    volumes.forEach(function (x, i) { idxOf[x.v] = i; });
    const cat = vp.buildCatalog();
    const volGroups = cat.volGroups.map(function (g) {
      return {
        title: g.title, hint: g.hint,
        items: g.items.map(function (x) {
          const full = idxOf[x.v] != null ? volumes[idxOf[x.v]] : x;
          full.idx = idxOf[x.v];
          return full;
        }),
      };
    });
    this.setData({
      totalStars: storage.totalStars(),
      maxStars: levels.length * 3,
      streak: storage.streakDays(),
      streakBest: si.best,
      freezes: si.freezes,
      week: storage.weeklyReport(),
      energy: storage.getEnergy(),
      volumes: volumes,
      volGroups: volGroups,
      dueCount: storage.reviewCount(),
      drawFreeLeft: ds.freeLeft,
      wrongCount: storage.wrongCount(),
      badgeEarned: bs.earned,
      badgeTotal: bs.total,
    });
    this.buildVol(this.data.activeVol);
  },

  // 计算当前册进度与下一站
  buildVol(activeIdx) {
    const vol = this.data.volumes[activeIdx] || {};
    const v = vol.v || 1;
    let done = 0;
    let count = 0;
    let nextName = '';
    let seq = 0;
    for (let i = 0; i < levels.length; i++) {
      if (levels[i].v !== v) continue;
      seq++;
      const star = storage.getStar(levels[i].id);
      count++;
      if (star > 0) done++;
      else if (!nextName) nextName = vp.isFlat(v) ? ('第' + seq + '关') : ('Unit ' + levels[i].u);
    }
    if (!nextName) nextName = count ? '全部通关 · 再来一轮' : '开始闯关';
    this.setData({
      activeVol: activeIdx,
      currentVol: this.data.volumes[activeIdx] || null,
      doneCount: done,
      volLevelCount: count,
      nextLevelName: nextName,
    });
  },

  toggleVolMenu() {
    this.setData({ volOpen: !this.data.volOpen });
  },

  closeVolMenu() {
    this.setData({ volOpen: false });
  },

  switchVol(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    this.buildVol(idx);
    // 首页换册次即写入统一偏好，进打地鼠/拼写/背诵/地图都跟随这个学段。
    const vol = this.data.volumes[idx] || {};
    if (vol.v) {
      try {
        wx.setStorageSync('practice_vol', vol.v);
        wx.setStorageSync('home_vol', vol.v);
      } catch (err) {}
    }
    this.setData({ volOpen: false });
  },

  // 顶部 ⭐🔥⚡ + 签到长条：打开对应说明层（fire 被长条和顶部🔥共用）
  openInfo(e) {
    this.setData({ infoPanel: e.currentTarget.dataset.panel, volOpen: false });
  },
  closeInfo() {
    this.setData({ infoPanel: '' });
  },
  // 奖励速览条折叠/展开
  toggleReward() {
    this.setData({ rewardOpen: !this.data.rewardOpen });
  },

  // 首次引导：把已有学段同步到选择区。没有偏好时高亮高中，但 guidePicked=false，
  // 点跳过/开始才写兜底默认，避免用户只是重看引导就被改回必修一。
  syncGuideStage() {
    let v = 0;
    try {
      v = Number(wx.getStorageSync('practice_vol')) || 0;
      if (!v) v = Number(wx.getStorageSync('home_vol')) || 0;
    } catch (e) {}
    if (v && vp.SUPPORTED_V.indexOf(v) >= 0) {
      this.setData({ guideStage: guideStageOfV(v), guidePicked: true });
    } else {
      this.setData({ guideStage: 'high', guidePicked: false });
    }
  },
  applyGuideVolume(v) {
    try {
      wx.setStorageSync('practice_vol', v);
      wx.setStorageSync('home_vol', v);
    } catch (e) {}
    let idx = -1;
    for (let i = 0; i < this.data.volumes.length; i++) {
      if (this.data.volumes[i].v === v) { idx = i; break; }
    }
    this.buildVol(idx >= 0 ? idx : this.data.activeVol);
  },
  selectGuideStage(e) {
    const stage = e.currentTarget.dataset.stage;
    const v = GUIDE_STAGE_V[stage];
    if (!v) return;
    this.setData({ guideStage: stage, guidePicked: true });
    this.applyGuideVolume(v);
  },
  finishGuide(go) {
    // 没手动选过学段：按确认过的兜底默认写高中必修一。
    if (!this.data.guidePicked) this.applyGuideVolume(GUIDE_STAGE_V.high);
    try { wx.setStorageSync('guide_seen_v1', true); } catch (e) {}
    this.setData({ guideOpen: false });
    if (go) wx.navigateTo({ url: '/pages/game/game' });
  },
  closeGuide() {
    this.finishGuide(false);
  },
  startGuide() {
    this.finishGuide(true);
  },
  // 标题旁「?」：随时重看三步引导（不重写标记）
  openGuide() {
    this.syncGuideStage();
    this.setData({ guideOpen: true });
  },
  // 断签时用补签卡恢复连续天数
  useFreeze() {
    if (storage.useFreeze()) {
      ui.notify(this, '已恢复连续打卡！');
      this.refresh();
      this.setData({ infoPanel: '' });
    } else {
      ui.notify(this, '暂时无法使用');
    }
  },
  // 看广告补签：看完激励视频恢复连续天数（能力检测，预览环境静默降级）
  freezeByAd() {
    const self = this;
    ad.show('freeze', function () {
      // 看广告补签：不消耗补签卡
      const ok = storage.restoreStreakByAd();
      ui.notify(self, ok ? '已恢复连续打卡！' : '今天已点亮，明天见');
      self.refresh();
      self.setData({ infoPanel: '' });
    }, function () {
      ui.notify(self, '当前环境暂不支持广告，可用补签卡');
    });
  },

  // 闯关唯一入口：跟随当前册次进大地图
  openMap() {
    const vol = this.data.volumes[this.data.activeVol] || {};
    const v = vol.v || 1;
    wx.navigateTo({ url: '/pages/map/map?v=' + v });
  },

  // 速玩：进练习Tab（打地鼠第一张卡）
  quickPlay() {
    wx.switchTab({ url: '/pages/practice/practice' });
  },

  // 宠物页已升为Tab页
  openPet() {
    wx.switchTab({ url: '/pages/pet/pet' });
  },

  openReview() { wx.navigateTo({ url: '/pages/review/review' }); },
  openCards() { wx.navigateTo({ url: '/pages/cards/cards' }); },
  openAchieve() { wx.navigateTo({ url: '/pages/achieve/achieve' }); },
  openContext() { wx.navigateTo({ url: '/pages/contextReal/contextReal' }); },
  goWrong() { wx.navigateTo({ url: '/pages/wrong/wrong' }); },

  onShareAppMessage() {
    return { title: '译林英语单词闯关，边玩边记！', path: '/pages/index/index' };
  },
});
