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
└── pkgWordA|B|C/         词卡详情分包（load 页 + data/details.js）
```

## 多学段册次（volPicker.js 是唯一真源）

复刻或扩展册次时，只改 `utils/volPicker.js`，不要在页面里写死册次名或数量：

- `VOL_NAMES`：按 v 值索引的册次名对象。母版译林口径为 1~7 高中、8 高考3500、9 真题高频、10~17 小学 3A~6B、22~27 初中 7A~9B。换词库时整表替换。
- `SUPPORTED_V`：合法册次数组，新增册次只在这里加。
- `isFlat(v)` 平铺词库（无教材单元，地图切 4 虚拟段）；`isPrimary(v)` / `isJunior(v)` 学段判定；`isPaired(v)` 八单元教材两单元合一段（地图固定 4 卡）；`isVirtual(v)` 虚拟分段总判定；`realUnitCount(v)` 真实教材单元数（下拉展示用，不能拿地图 4 段卡数冒充）。
- `buildCatalog()` 返回 `volumes` 与分组 `volGroups`（小学 / 初中 / 高中必修课 / 高中选择性必修课 / 高考冲刺）。首页、练习场复用它；练习场另有一份时需同步分组。
- `activeVolName` 必须维护：activeVol 是册次值（如 22），不能用 `volumes[activeVol-1]` 取，数组会越界显示空白。

地图/章节页段名统一走 `isPaired(v)`：八单元教材显示 `Unit 1-2 / 3-4 / 5-6 / 7-8`，四单元教材（如 9B）用真实 `Unit 1~4`，平铺词库用「第1段~第4段」。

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

`localDetails` → `rich_lite` → `levels` 补音标/中文 → `coll_add` 补固定搭配 → 按需加载 `pkgWordA/pkgWordB/pkgWordC` 分包。分包加载成功后调用 `mergeAdd()`，把 `syn_add.js` / `coll_add_ext.js` 的补充数据并入缓存。已有同义词或搭配不覆盖。预览环境加载分包失败时静默降级到基础词卡。

分三个包的原因：`pkgWordA/B` 放高中专项词卡详情，`pkgWordC` 放教材册（小学/初中）详情，重数据都不占主包；词表本身仍同步留主包 `levels.js`（所有答题页同步读取，应用卡预览不支持分包异步 `require`）。`PKG_OF[v]` 决定每册走哪个分包。

两个易踩坑点：

- **同形词隔离**：教材册（小学 10~17、初中 22~27）与高中大量同形词义项不同。`wordCard.js` 用 `juniorWords`（教材词集合）阻止高中搭配/同义词覆盖教材义项；`basic[]` 里教材词打 `_junior` 标记，保留首次出现（小学 3A → 初中 7A → 高中）。新增学段册时把词纳入教材词集合，否则义项串味。
- **空分包不污染**：`loadPkg()` 里只有分包数据非空才调 `mergeAdd()`。空分包（如未补数据的 pkgWordC）不合并补充数据，避免给教材词卡塞入高中搭配/同义。`pkgWordC/data/details.js` 初始为空数组是安全的。

## 能量经济

- 唯一铸币厂是答题：额度内答对 +2，额度外用完 +1；答错不加能量、不加成长。
- 消耗出口：喂食 3、抽卡 10、装扮合成。
- 装扮只给能量产出 +8%~35% 的效率，不做准入门槛。
- 广告翻倍只翻本局能量快照差值，不翻成长/错词/星级/词卡/补签。
- **同词当日递减**：`growDate` 复用为当天首对标记。同一词当天首次答对给全额并占额度/累积装扮加成，重复答对只给基础 +1、不占额度、不累积装扮。基础 +1 始终保留，不锁学习。
- **成长值节奏**：新词首次答对 +3、复习答对 +1，同一词当天只算一次（含之前答错过的词，判据 `!old || !old.right`）。宠物五段进化 0 / 180 / 540 / 1140 / 6000；`seenStage` 防止老用户退化。
- **答题节流**：`ui.answerGate(gap)` 模块级时间戳，默认 1000ms，限时风暴 300ms、打地鼠 500ms；只拦提交答案一刻，系统自动判错（超时）不接守卫。QA 里连续模拟答题需 mock `ui.answerGate = () => true`。
- 文案口径：写正向引导（「多学新词更划算」「额度用完照常 +1，不锁学习」），不要写「防刷」。

## TTS 路由

- 单个英文单词 → 有道 `dictvoice`。
- 英文短语、英文释义、整句 → 百度 `gettts?lan=en`。
- 中文 → 百度 `gettts?lan=zh`。
- 合法域名只需 `dict.youdao.com` + `fanyi.baidu.com`。

## 朗读防泄题（按题型方向分流，新增朗读入口必查）

铁律：答题阶段只能朗读题干信息，绝不能读出正确选项；作答后用户主动点喇叭才可朗读正确答案。各题型方向不同，不要照搬：

| 题型 | 答题阶段点喇叭 | 作答后 |
|---|---|---|
| 打地鼠（中选英） | 读中文题干 `speakMeaning(q.q)` | 答后出现「读单词」按钮，用户主动点才读英文+中文 |
| 拼写（看中文拼英文） | 读中文提示 | 拼对后自动读完整英文单词 |
| 限时风暴 / 语境辨析（英选中） | 读英文题干 `speakEnglish(q.q)` | 不读中文选项 |
| 遗忘曲线复习（英选中，8 选项 A~H） | 点喇叭只读英文题干，中文是选项答案绝不读 | `tapOption()` 结算后**自动** `speakEnglish(q.answer)`，对错都读正确答案英文；不自动跳题 |
| 真题语境关（填空题） | 跳过挖空答案词，读 `before + ', ' + after` | 读完整句 `before + display + after` |
| 章节闯关五步 | `forward` 读中文题干，其他读英文题干 | 答后只读英文原词，不读中文释义 |
| 错词清剿三遍 | 第 1 遍看英识义读英文（m 留空），后两遍读中文题干 | 答对后读英文+中文 |

实现要点：需要读英文答案时优先用 `speakEnglish()`（内部先 `stop()` 掐断残留音频，不会串音），不要用 `speakWord()`——后者会把中文释义一起读出来。新增朗读按钮前先对照上表确认当前题型方向。

## 页面推进

所有答题页都要有 `qIndex + 1` 或等价推进分支；看词卡的关闭按钮只关词卡，不直接跳题，但要重新挂上推进定时器，避免卡死。
