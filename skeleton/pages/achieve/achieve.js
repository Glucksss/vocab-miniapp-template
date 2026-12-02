const storage = require('../../utils/storage.js');

Page({
  data: {
    tab: 'badge',       // badge | book
    badges: [],
    badgeStat: { earned: 0, total: 0, pct: 0 },
    collected: [],
    collectedCount: 0,
    filter: '',
    shown: [],
  },

  onShow() {
    this.refresh();
  },

  refresh() {
    const all = storage.getCollected();
    const earned = storage.checkBadges();
    this.allCollected = all;
    // 百分比在 JS 侧算成整数再传给模板，避免 33.33333333333333% 这种长小数
    const stat = storage.badgeCount() || { earned: 0, total: 0 };
    stat.pct = stat.total > 0 ? Math.round(stat.earned * 100 / stat.total) : 0;
    this.setData({
      badges: storage.getBadges(),
      badgeStat: stat,
      collected: all.slice(0, 60),
      collectedCount: all.length,
      shown: all.slice(0, 60),
      newBadges: earned,
    });
  },

  switchTab(e) {
    this.setData({ tab: e.currentTarget.dataset.tab });
  },

  onFilter(e) {
    const key = String(e.detail.value || '').trim().toLowerCase();
    const list = this.allCollected.filter(function (x) {
      return !key || x.w.toLowerCase().indexOf(key) >= 0 || x.m.indexOf(key) >= 0;
    });
    this.setData({ filter: key, shown: list.slice(0, 100) });
  },

  backHome() { wx.navigateBack(); },
});
