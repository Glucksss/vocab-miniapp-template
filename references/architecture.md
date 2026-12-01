# 工程架构与数据契约

## 目录

```
<项目>/
├── app.json              页面/分包/TabBar/预下载规则
├── project.config.json   appid 与编译设置
├── pages/                19 个页面（四件套 js/wxml/wxss/json）
├── utils/
│   ├── storage.js        本地存档与全部成长数据（核心）
│   ├── quiz.js           组卷与题型生成
│   ├── wordCard.js       词卡统一加载器（主包 + 分包 + 补充数据）
│   ├── volPicker.js      册次/单元选择器，运行时注入函数与字段
│   ├── tts.js            有道单词 + 百度长文本双通道
│   ├── ad.js             激励视频封装，三场景 + bonus 别名
│   └── ui.js             提示、loading、轻通知
├── data/                 levels / word_details / rich_lite / coll_add / context_real_lite
└── pkgWordA|B/           词卡详情分包（load 页 + data/details.js）
```

## storage.js 关键 API

```js
recordReview(word, right)  // 枢纽：遗忘排期 + 图鉴 + 成长 + 能量 + 补签卡进度
addWrong(word)             // 由页面显式调用，recordReview 不会自动写入错词本
bonusStatus() / expandBonusByAd()
beginEnergySession() / sessionGain()  // 本局能量翻倍用快照差值
openChest(tier, perfect) / doubleChestReward()   // 后者幂等
drawCard(word, minRarity) / drawStatus()
feedPet() / petInfo() / checkEvolution()
equipStatus() / craftEquip() / toggleEquip()
markUltimateReady() / claimUltimate() / doubleUltimateReward()
finishCleanRound(cleared[], missed[]) / getStubbornWords()
streakInfo() / restoreStreakByAd()
checkBadges() / getBadges()
resetLearning() / resetPet() / resetAll()  // 三级重置，均 flush 立即落盘
flush() / saveNow()        // save 有 200ms 防抖，测试跨天要先 flush
```

## quiz.js 参数约定

| 函数 | 第一个参数 | 产出结构 |
|---|---|---|
| `makeChoiceQuestions(words, n, pool)` | 原始 `[w,p,m]` 数组 | `q=中文`，`options=英文` |
| `makeReverseChoiceQuestions(words, n, pool)` | 原始数组 | `q=英文`，`options=[{label:中文}]` |
| `makeForwardChoiceQuestions(words, n, pool)` | 原始数组 | 正向选义 |
| `makeSpellQuestions(words, n)` / `makeTypingQuestions` | 原始数组 | `letters` / `q=中文释义`, `answer=英文` |

所有 `make*` 函数内部会 `toWord(item)`，传已转换的对象会导致 `q` 为空。

## wordCard.js 加载链

`localDetails` → `rich_lite` → `levels` 补音标/中文 → `coll_add` 补固定搭配 → 按需加载 `pkgWordA/pkgWordB` 分包。分包加载成功后调用 `mergeAdd()`，把 `syn_add.js` / `coll_add_ext.js` 的补充数据并入缓存。已有同义词或搭配不覆盖。预览环境加载分包失败时静默降级到基础词卡。

## 能量经济

- 唯一铸币厂是答题：额度内答对 +2，额度外用完 +1；答错不加能量、不加成长。
- 消耗出口：喂食 3、抽卡 10、装扮合成。
- 装扮只给能量产出 +8%~35% 的效率，不做准入门槛。
- 广告翻倍只翻本局能量快照差值，不翻成长/错词/星级/词卡/补签。

## TTS 路由

- 单个英文单词 → 有道 `dictvoice`。
- 英文短语、英文释义、整句 → 百度 `gettts?lan=en`。
- 中文 → 百度 `gettts?lan=zh`。
- 答题阶段只读题干，答完后只读正确答案英文，避免泄题。

## 页面推进

所有答题页都要有 `qIndex + 1` 或等价推进分支；看词卡的关闭按钮只关词卡，不直接跳题，但要重新挂上推进定时器，避免卡死。
