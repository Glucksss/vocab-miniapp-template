const storage = require('../../utils/storage.js');

// 三级重置：破坏力逐级递增。清/留清单写死在页面，弹窗里如实告诉用户，
// 不玩"悄悄清数据"那套——竞品翻车的案例基本都是没说清楚。
const LEVELS = [
  {
    key: 'learning',
    level: 1,
    tone: 'green',
    tag: '轻度 · 常用',
    title: '重置学习进度',
    desc: '单词、错词、复习排期归零，从头再背一遍',
    clear: ['已学单词与图鉴', '错词本', '遗忘曲线排期', '关卡星级与最高分'],
    keep: ['宠物与成长值', '能量与碎片', '装扮与徽章', '词卡收藏'],
    action: '清空学习记录',
    method: 'resetLearning',
    success: '学习记录已清空，重新开始吧',
  },
  {
    key: 'pet',
    level: 2,
    tone: 'amber',
    tag: '中度 · 谨慎',
    title: '重置宠物养成',
    desc: '词枭回到词蛋，成长值和装扮清零',
    clear: ['成长值与进化形态', '能量与亲密', '碎片与已合成装扮'],
    keep: ['宠物名字', '全部学习进度', '徽章与词卡', '终极箱资格'],
    action: '让词枭回到词蛋',
    method: 'resetPet',
    success: '养成已重置，它又变回词蛋了',
  },
  {
    key: 'all',
    level: 3,
    tone: 'red',
    tag: '重度 · 不可逆',
    title: '恢复出厂设置',
    desc: '所有数据全部归零，包括宠物、徽章和词卡',
    clear: ['全部学习记录', '宠物与装扮', '徽章与词卡', '能量与碎片'],
    keep: ['无 · 一切从头开始'],
    action: '全部清空',
    method: 'resetAll',
    success: '已恢复出厂设置',
  },
];

Page({
  data: {
    levels: LEVELS,
    confirm: null,      // 当前确认的重置项
    inputValue: '',
    ready: false,       // 重度级输入"重置"后才允许执行
    snapshot: null,     // 当前数据快照，重置前给个明白账
  },

  onShow() { this.refresh(); },

  refresh() {
    const bs = storage.badgeCount() || { earned: 0, total: 0 };
    const pet = storage.petInfo();
    const equip = storage.equipStatus();
    this.setData({
      snapshot: {
        stars: storage.totalStars(),
        words: storage.collectedCount(),
        wrong: storage.wrongCount(),
        exp: pet.exp,
        energy: pet.energy,
        shards: equip ? equip.shards : 0,
        badges: bs.earned,
        cards: storage.drawStatus().total,
      },
    });
  },

  // 点卡片按钮：打开页面内确认弹层（不依赖 wx.showModal，预览环境可能被降级成空函数）
  openReset(e) {
    const key = e.currentTarget.dataset.key;
    const item = LEVELS.find(function (x) { return x.key === key; });
    if (!item) return;
    this.setData({ confirm: item, inputValue: '', ready: item.level < 3 });
  },

  closeReset() {
    this.setData({ confirm: null, inputValue: '', ready: false });
  },

  noop() {},

  onInput(e) {
    const v = e.detail.value || '';
    this.setData({ inputValue: v, ready: v.trim() === '重置' });
  },

  doReset() {
    const item = this.data.confirm;
    if (!item || !this.data.ready) return;
    if (typeof storage[item.method] !== 'function') return;
    storage[item.method]();
    this.setData({ confirm: null, inputValue: '', ready: false });
    this.refresh();
    wx.showToast({ title: item.success, icon: 'none', duration: 2000 });
  },
});
