# dsh-notify — reply and approval notifications for DeepSeek Harness

[![npm version](https://img.shields.io/npm/v/@cui-lab/dsh-notify.svg)](https://www.npmjs.com/package/@cui-lab/dsh-notify)
[![CI](https://github.com/cui-lab-cn/dsh-notify/actions/workflows/ci.yml/badge.svg)](https://github.com/cui-lab-cn/dsh-notify/actions/workflows/ci.yml)
[![license](https://img.shields.io/npm/l/@cui-lab/dsh-notify.svg)](LICENSE)

English | [中文](#中文)

A bundle for the DeepSeek Harness Desktop app: when a conversation finishes a
reply, fails a turn, or waits for your approval, your answer, or a plan review,
DSH raises a desktop notification and plays a short chime — even while the
window is behind another app or hidden to the tray. A small card counts the
replies you have not opened yet.

When you come back, the card tells you how many conversations have new replies,
lists them, and opens the one you click.

## What you get

| Signal | What happens |
|---|---|
| A turn finished | A notification with the conversation title, unless you are already looking at that conversation |
| A turn failed | The same, worded as a failed turn instead of a finished reply |
| An approval request | A notification naming the tool or action that waits |
| A plan review, a question, an input request | A notification saying the conversation waits for you |
| Unopened replies | A card: “3 conversations have new replies”, the three newest listed and clickable |

A burst of completions — a parent turn plus its subagents — plays one chime and
keeps one notification per conversation.

## Settings

All seven rows live in **Settings → General** and are stored in the profile, so
every browser of that profile shares them:

- **Notifications** — master switch. Off silences every notification, the chime,
  and the unread card.
- **When a conversation finishes** — Never / Only when unfocused / Always.
  *Only when unfocused* (the default) stays quiet for the conversation you are
  looking at; *Always* announces it too.
- **Approval requests** — whether a waiting approval notifies.
- **Pending questions** — whether plan reviews, questions, and input requests notify.
- **Notification sound** — Off / Default / Custom. *Default* is a generated
  two-tone chime, so no audio file ships with the bundle. Choosing *Custom*
  opens the file picker straight away and accepts a local `wav`, `mp3`, `ogg`,
  or `m4a` file up to 1 MB and 5 seconds; choose *Custom* again to replace it,
  and *Preview* plays the current choice. The file stays on this machine.
- **Hide conversation titles** — announces “new reply” instead of the title, in
  notifications and in the unread card.
- **Unread replies** — whether the unread card appears at all.

The chevron at the end of the master row opens and closes its six sub-rows —
hover it for “More notification settings”. They start collapsed; expanded, they
are indented and marked with a leading dash, and they disappear when the switch
is off, which also dims the chevron. The switch itself uses the same track and
knob as the shipped General settings, so it reads as one of them.

## The unread card

The card appears where the composer's send button is not: 20 px from the right
and 140 px above the bottom. Drag it by its title to any spot; the drop position
is stored in the profile, so it survives a restart and an update of DSH. A resize
keeps the card on screen, and a drag can never push it off the edge.

Its close button asks first: pressing it opens a footer that says the card stays
hidden for this run, with **Cancel** and **Hide**. **Hide** silences the card
until DSH restarts, or until you switch **Unread replies** off and on again;
**Cancel** (or a second press on the ×) puts the card back as it was. Click a
listed conversation to open it; the card then recounts the ones still unread.

## Known limitations

- **Clicking a notification switches the conversation, not the window.** The
  Desktop shell gives the page no window-control API, so a window that sits
  behind another app or in the tray stays there: the click opens the right
  conversation, and you still bring the window forward yourself with the tray or
  taskbar. This is a platform limit (Windows foreground lock), not a bug this
  bundle can fix.
- **Windows must allow notifications** for DeepSeek Harness in *Settings → System
  → Notifications*. A blocked app produces no toast; the chime and the card keep
  working.
- **Sound needs one interaction with the page after it loads** — a click or a key
  press unlocks WebAudio, following the browser autoplay policy.
- **A reply completed before the page loaded is not announced**, and neither is a
  blank draft conversation. Replies finished in an earlier session still appear
  in the unread card, which reads DSH's own unread marks.
- **Scheduled tasks cannot be selected separately.** A scheduled run happens in an
  ordinary conversation, so it is announced like any other turn.
- **The window stays silent while you are reading that conversation.** Leaving the
  Conversation panel for Settings or Plugins counts as not reading it.
- **Quitting the app stops the reminders.** Hiding it to the tray does not.
- **Desktop only.** Windows is the tested platform; macOS is expected to work but
  its notification-click activation differs; Linux is not supported by this
  version.
- **Without the settings transport** a browser falls back to its own storage and
  contributes no Settings rows; notifications keep working, but the choices are
  per browser.

## Install

In DSH, open **Plugins → Add plugin** and pick this directory, or install the
published package into a profile. The bundle needs DSH `>=0.2.2-rc.0 <0.3.0`
(the range names the 0.2.2 prereleases explicitly, because DSH's engine check
follows semantic versioning and a prerelease runtime does not satisfy
`>=0.2.2`).

Disable the row in **Plugins** to stop every effect, or remove the bundle. Its
settings stay in the profile patch and come back with a reinstall.

## What it stores

- The seven preferences, including the card's stored position, live in the
  profile's `cordis.patch.yml` through the settings transport, keyed by the
  `dsh-notify` loader row. That is what makes the dragged position survive a
  restart and an update.
- The dismissed state of the card is memory only: it ends with the run.
- A custom sound is a Data URL in this browser's `localStorage`
  (`dsh-notify.audio.v1`); it is never written to the profile.
- Without the settings transport, the seven preferences fall back to
  `localStorage` (`dsh-notify.prefs.v1`) — including the card position, which
  then survives only as long as that page origin does.
- On the first run, the preferences of the earlier `dsh-reply-notify` plugin
  (`dsh-reply-notify.prefs.v1`) are migrated once and the old key is removed.

No conversation content is collected, sent, or logged: the notification body is
the title DSH already shows in the sidebar, and *Hide conversation titles*
removes even that.

## Develop

```sh
node test/notify.test.mjs
```

The suite loads the browser half in a Node VM with stubbed DSH services and
asserts the event states, notification shape, sound rules, the unread card
(contents, placement, drag, dismissal), settings rows, preference migration,
locale parity, and custom-sound validation.

Repository layout: `index.js` is the host half (Config schema and settings
presentation), `client.js` is the browser half (everything else),
`cordis.patch.yml` inserts the loader row whose id is the settings namespace.

## License

MIT.

---

## 中文

DeepSeek Harness 桌面版的通知插件：对话完成一轮回复、本轮出错，或正在等待你
批准、回答、审阅计划时，弹出桌面通知并播放短提示音 —— 即使窗口被其他应用挡住、
或收进了托盘。角落里的未读卡片会累计你还没打开的回复。

回来时，卡片告诉你有几个对话有新回复、列出最近三个，点哪条开哪条。

### 提醒内容

| 信号 | 行为 |
|---|---|
| 一轮回复完成 | 弹出带会话标题的通知；你正在看这个对话时不打扰 |
| 本轮出错 | 同样的通知，但写明本轮未完成，不谎报完成 |
| 权限请求 | 通知里说明有工具或操作在等你批准 |
| 计划待审、提问、待填写 | 通知里说明对话在等你处理 |
| 未打开的回复 | 一张卡片：“有 3 个对话收到新回复”，并列出最近三条可点 |

父会话加子代理同时完成时只响一次提示音，每个对话各自保留一条通知。

### 设置

七行都在 **设置 → 通用设置**，写进 profile，因此同一 profile 的浏览器共享：

- **通知提醒** —— 总开关。关闭后不再有任何通知、提示音和未读卡片。
- **会话轮次完成通知** —— 从不 / 仅在未聚焦时 / 始终。默认“仅在未聚焦时”，
  你正在看的那个对话保持安静；“始终”连它一起提醒。
- **权限请求通知** —— 是否提醒等待中的批准。
- **待处理问题通知** —— 是否提醒计划审阅、提问和待填写。
- **通知提示音** —— 关闭 / 默认 / 自定义。“默认”是现场生成的双音，插件不带音频
  文件；选“自定义”会立刻弹出文件选择框，接受本机 `wav`、`mp3`、`ogg`、`m4a`
  文件，不超过 1 MB、5 秒，再选一次“自定义”即可换文件，“试听”播放当前选择；
  文件只留在本机。
- **隐藏会话标题** —— 通知与未读卡片里只说“有新回复”，不显示标题。
- **未读提示** —— 是否显示未读卡片。

总开关右侧的箭头用于展开、收起下面六个子项（悬停显示「更多通知提醒设置」）；子项
默认收起，展开后整体缩进并以「—」开头，总开关关闭时不显示、箭头同时变灰。开关本身
沿用客户端通用设置里开关的轨道与滑块样式，看起来和其他设置项一致。

### 未读卡片

卡片默认落在不压住输入框发送按钮的位置：距右边缘 20px、距底边 140px。按住标题即可
拖到任意位置；松手后的位置写进 profile，因此重启 DSH、更新 DSH 都会保留；窗口缩放
会把卡片限制在可见区域内，拖出边界也会被拉回。

卡片右上角的关闭按钮会先问一次：底部出现一条说明「本次运行内不再显示」，配
「取消」和「隐藏」两个按钮。「隐藏」会让卡片一直隐藏到 DSH 重启，或你把
「未读提示」关掉再打开；「取消」（或再点一次 ×）就恢复原样。点击卡片里列出的
对话会直接打开它；打开后卡片按剩余的未读数重新统计。

### 已知限制

- **点通知只切换对话，不唤醒窗口。** 桌面外壳没有给页面窗口控制 API，被遮挡或
  收进托盘的窗口仍在原处：点击会切到正确的对话，窗口仍需要你用托盘或任务栏调出。
  这是平台限制（Windows 前台锁），不是本插件能修的问题。
- **Windows 必须在“设置 → 系统 → 通知”里允许 DeepSeek Harness** 发送通知；被禁用
  时不弹通知，但提示音和未读卡片照常。
- **加载后需与页面交互一次**（点击或按键）才能解锁声音，这是浏览器自动播放策略。
- **页面加载前就已结束的回复不会补提醒**，空白草稿会话也不提醒；但那些会话仍会出
  现在未读卡片里 —— 它读的是 DSH 自己的未读标记。
- **定时任务无法单独选择**：定时任务跑在普通会话里，按普通轮次提醒。
- **你正在读这个对话时保持安静**；切到设置页或插件页算作不在读。
- **完全退出应用后不再提醒**，收进托盘仍有效。
- **仅桌面版**：Windows 为已测平台；macOS 预期可用但点通知激活应用的行为不同；
  Linux 本版本不支持。
- **没有设置通道时**浏览器回退到自己的存储，且不显示设置行：通知仍工作，但选择
  只在那个浏览器里生效。

### 安装

在 DSH 里打开 **插件 → 添加插件**，选择本目录；或把已发布的包安装到 profile。
需要 DSH `>=0.2.2 <0.3.0`。

在 **插件** 页停用该行即可停止全部效果，也可以卸载。设置保存在 profile 的 patch
里，重新安装后会回来。

### 存了什么

- 七项偏好（含卡片位置）通过设置通道写进 profile 的 `cordis.patch.yml`，键是
  加载器行 id `dsh-notify` —— 拖动后的位置就是靠它跨重启、跨版本保留的。
- 卡片的“已关闭”状态只存在内存里，随本次运行结束。
- 自定义提示音是这个浏览器 `localStorage` 里的 Data URL
  （`dsh-notify.audio.v1`），从不写进 profile。
- 没有设置通道时，七项偏好回退到 `localStorage`（`dsh-notify.prefs.v1`），
  卡片位置也只能跟着那个页面来源保留。
- 首次运行会把旧插件 `dsh-reply-notify` 的偏好（`dsh-reply-notify.prefs.v1`）
  迁移一次，然后删掉旧键。

不收集、不上传、不记录对话内容：通知正文就是侧栏已经显示的标题，开启“隐藏会话
标题”后连标题也不出现。

### 开发

```sh
node test/notify.test.mjs
```

这套测试在 Node 的 VM 里加载浏览器半侧，用桩替换 DSH 服务，覆盖事件状态机、通知
形状、声音规则、未读卡片（内容、位置、拖动、关闭）、设置行、偏好迁移、八语言键
一致性和自定义音频校验。

仓库结构：`index.js` 是 Host 半侧（Config schema 与设置呈现策略），`client.js` 是
浏览器半侧（其余全部），`cordis.patch.yml` 插入加载器行，其 id 即设置命名空间。

### 许可

MIT。
