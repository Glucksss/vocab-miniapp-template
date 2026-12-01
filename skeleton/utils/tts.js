// 朗读模块：双通道 TTS，全程静默失败保护
// 重要：任何异常都不得冒泡到答题流程，否则会导致游戏卡住
//
// 通道选择（实测结论，勿轻易改回）：
//   英文 → 有道 dictvoice（英语词典发音，质量高，单词稳定返回 200）
//   中文 → 百度 gettts（有道 dictvoice 基本不支持中文：连"时机""集中"都返回 500，
//           "苹果"虽 200 但只有 0.096 秒异常音；百度中文释义稳定 200 且时长正常）
//
// 个人主体小程序无法使用「微信同声传译」插件（仅企业/组织主体开放），故不用插件。
// 合法域名（公众平台 → 开发管理 → 开发设置 → 服务器域名 → downloadFile）：
//   https://dict.youdao.com
//   https://fanyi.baidu.com
//
// 用法：
//   tts.speakWord({ w, p, m })        读「英文 → 中文」
//   tts.speakMeaning(m)               只读中文（答题阶段用，不泄答案）
//   tts.speakEnglish(w)               只读英文
//   tts.stop()                        停止当前播放

let audioCtx = null;
let audioChecked = false;

// 能力检测：预览卡等环境可能没有 createInnerAudioContext
function getAudio() {
  if (audioChecked) return audioCtx;
  audioChecked = true;
  try {
    if (typeof wx === 'undefined' || !wx || typeof wx.createInnerAudioContext !== 'function') {
      audioCtx = null;
      return null;
    }
    audioCtx = wx.createInnerAudioContext();
    audioCtx.obeyMuteSwitch = false;
  } catch (e) {
    audioCtx = null;
  }
  return audioCtx;
}

// 清理中文释义：剥净词性/符号前缀，取前两个义项，保证交给百度的是纯中文。
// 与 quiz.js 的 shortMeaning 同源逻辑，避免"题目显示干净、朗读却读出一堆符号"。
function cleanMeaning(m) {
  try {
    let s = String(m || '').trim();
    // 逐层剥掉：=别名、[标签]、(过去式等)、词性、& 连接符、标点前缀
    // 例：'(forgave, forgiven) vt. 原谅，宽恕' -> '原谅，宽恕'
    //     'n.& v.顶端，尖端' -> '顶端，尖端'
    //     'v. / n.集中（注意力，精力）于，焦点' -> '集中注意力精力于，焦点'
    for (let i = 0; i < 10; i++) {
      const t = s
        .replace(/^[=＝]\s*/, '')
        .replace(/^(?:\[[^\]]*\]\s*)+/, '')
        .replace(/^(?:\([^)]*\)\s*)+/, '')
        .replace(/^(?:n|v|vt|vi|adj|adv|prep|conj|pron|art|num|int|a|abbr)\.\s*/gi, '')
        .replace(/^[a-z]+\.\s*/i, '')
        .replace(/^[&＆、,，;；\/]\s*/, '')
        .trim();
      if (t === s) break;
      s = t;
    }
    // 兜底：前缀是英文/符号而后头有中文时，直接从第一个中文开始
    const cn = s.search(/[一-龥]/);
    if (cn > 0 && /^[\x00-\x7F\s.,;:()\[\]=&'"\/\\-]+$/.test(s.slice(0, cn))) s = s.slice(cn);
    // 义项之间也会夹词性（如 "n. 个人；adj. 单独的"），全文再清一遍
    s = s.replace(/(?:n|v|vt|vi|adj|adv|prep|conj|pron|art|num|int|abbr|a)\.\s*/gi, '');
    // 去掉行内残留的方括号注释与 "= 英文"
    s = s.replace(/\[[^\]]*\]/g, '')
         .replace(/【[^】]*】/g, '')
         .replace(/=\s*[a-zA-Z][a-zA-Z\s]*/g, '')
         .replace(/\.{2,}/g, '')
         .replace(/\s+/g, ' ')
         .trim();
    // 取前两个义项，统一用中文逗号连接（百度能正常读中文逗号）
    const parts = s.split(/[，,；;、\/]/).map(function (x) { return x.trim(); }).filter(Boolean);
    const out = parts.slice(0, 2).join('，').trim();
    // 没有中文就别用中文通道读，避免读出英文残片
    if (!/[一-龥]/.test(out)) return '';
    return out;
  } catch (e) {
    return '';
  }
}

// 根据语言选音源：中文走百度，英文单词走有道，英文短语/句子走百度。
// 实测（2026-11-28）：有道 dictvoice 只吃单个单词，含空格的短语/句子一律 HTTP 500
// （"express or state indirectly"、"Such is the nature of factories" 全 500），
// 这正是英文释义关/真题语境关喇叭无声的根因——那两关读的是英文释义和整句。
// 百度 gettts lan=en 对单词/短语/长句都稳定 200，且 fanyi.baidu.com 已在合法域名里，
// 无需新增域名。故：纯单词保留有道（音质好、老用户习惯），带空格的英文自动切百度。
function audioUrl(item) {
  if (item.lang === 'zh_CN') {
    return 'https://fanyi.baidu.com/gettts?lan=zh&text=' + encodeURIComponent(item.text) + '&spd=3&source=web';
  }
  if (/\s/.test(String(item.text || '').trim())) {
    return 'https://fanyi.baidu.com/gettts?lan=en&text=' + encodeURIComponent(item.text) + '&spd=3&source=web';
  }
  return 'https://dict.youdao.com/dictvoice?audio=' + encodeURIComponent(item.text) + '&type=2';
}

// 播放一个音源，结束后回调 next
function playFile(src, gap, next) {
  const a = getAudio();
  if (!a) { setTimeout(next, 0); return; }
  let done = false;
  function finish() {
    if (done) return;
    done = true;
    try { a.offEnded(onEnded); } catch (e) {}
    try { a.offError(onError); } catch (e) {}
    setTimeout(next, gap || 100);
  }
  function onEnded() { finish(); }
  function onError() { finish(); }
  try {
    // 先 stop 再绑定回调，避免 stop() 触发上一次播放的 onEnded 造成"秒跳"
    a.stop();
    a.src = src;
    a.onEnded(onEnded);
    a.onError(onError);
    a.play();
  } catch (e) {
    finish();
  }
  // 兜底：音源无回调时 8 秒后强制继续（中文长句可能超过 6 秒）
  setTimeout(finish, 8000);
}

function speakItem(item, next) {
  const text = String(item.text || '').trim();
  if (!text) { next(); return; }
  if (!getAudio()) { next(); return; }
  playFile(audioUrl(item), item.gap, next);
}

function runQueue(items, i, onDone) {
  if (i >= items.length) {
    try { if (typeof onDone === 'function') onDone(); } catch (e) {}
    return;
  }
  const item = items[i];
  const next = function () { runQueue(items, i + 1, onDone); };
  if (!getAudio()) {
    // 环境不支持音频：算作已完成，让上层照常推进
    try { if (typeof onDone === 'function') onDone(); } catch (e) {}
    return;
  }
  try {
    speakItem(item, next);
  } catch (e) {
    next();
  }
}

function stop() {
  try {
    const a = getAudio();
    if (a) a.stop();
  } catch (e) {}
}

// 读英文 + 中文（对外接口，整体保护，绝不抛错）
function speakWord(word, opts) {
  try {
    if (!word) return;
    const o = opts || {};
    stop();
    const items = [];
    if (!o.chineseOnly && word.w) items.push({ text: word.w, lang: 'en_US', gap: 280 });
    if (!o.englishOnly && word.m) {
      const meaning = cleanMeaning(word.m);
      if (meaning) items.push({ text: meaning, lang: 'zh_CN', gap: 60 });
    }
    if (!items.length) { if (typeof o.onDone === 'function') o.onDone(); return; }
    runQueue(items, 0, o.onDone);
  } catch (e) {
    try { if (o && typeof o.onDone === 'function') o.onDone(); } catch (e2) {}
  }
}

// 只读中文（答题阶段用，不泄露英文答案）
function speakMeaning(m) {
  try {
    const meaning = cleanMeaning(m);
    if (!meaning) return;
    stop();
    runQueue([{ text: meaning, lang: 'zh_CN', gap: 0 }], 0);
  } catch (e) {}
}

// 只读英文
function speakEnglish(w) {
  try {
    if (!w) return;
    stop();
    runQueue([{ text: w, lang: 'en_US', gap: 0 }], 0);
  } catch (e) {}
}

module.exports = {
  speakWord, speakMeaning, speakEnglish, stop, cleanMeaning,
};
