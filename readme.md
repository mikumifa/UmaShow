<p align="center">
  <img src="assets/icon.png" alt="UmaShow Icon" width="160">
</p>

<h1 align="center">UmaShow</h1>
<p align="center">
  <!-- GitHub Downloads -->
  <a href="https://github.com/mikumifa/UmaShow/releases">
    <img src="https://img.shields.io/github/downloads/mikumifa/UmaShow/total" alt="GitHub all releases">
  </a>
  <!-- GitHub Release Version -->
  <a href="https://github.com/mikumifa/UmaShow/releases">
    <img src="https://img.shields.io/github/v/release/mikumifa/UmaShow" alt="GitHub release (with filter)">
  </a>
  <!-- GitHub Issues -->
  <a href="https://github.com/mikumifa/UmaShow/issues">
    <img src="https://img.shields.io/github/issues/mikumifa/UmaShow" alt="GitHub issues">
  </a>
  <!-- GitHub Stars -->
  <a href="https://github.com/mikumifa/UmaShow/stargazers">
    <img src="https://img.shields.io/github/stars/mikumifa/UmaShow" alt="GitHub Repo stars">
  </a>
</p>
<p align="center">
  专为《闪耀 优俊少女》打造的游戏助手，集实时监控、比赛复盘于一体。
</p>

## 快速上手

### 安卓本机监控

1. 在已配置 LSPosed 的 Android 8.0 及以上设备上安装 UmaShow APK。手机监控无需安装 Localify 或 AutoUma。
2. 在 LSPosed 中启用 UmaShow，作用域勾选国服「闪耀！优俊少女」(`com.bilibili.umamusu`)。如已安装 Localify，请关闭其数据转发。
3. 打开 UmaShow，默认仅在本机监听 `127.0.0.1:4639`。完全退出并重新启动游戏，分屏打开两个应用。
4. 进入凯旋门或 UAF 训练页后，监控默认占满 UmaShow 窗口。五项训练直接展示伙伴、羁绊、收益和加成。点右上角或按系统返回键退出全屏，应用会记住选择。

手机底栏有「监控」「工具」「连接」三个入口。「监控」自动识别剧本，训练页显示事件提示，金色边框标出推荐行动。

- **凯旋门**的「训练」页展示全员群星槽、所在训练和当前词条图标，点「成员」可查看成员列表。
- **UAF** 的「训练」页顶部显示离下次大会还有几回合、已达标项目数和剩余相谈次数。蓝、红、黄三栏显示各色总等级、距下次爆发还差几级和爆发剩余次数。每项训练标出同色连携数和竞技等级总增量。
- 点「竞技」查看 UAF 全部 15 个项目。彩色格是本回合可选项目，绿色数字是可提升的等级，红色「差」表示离本次大会要求还差几级。达标 12 项可优胜，15 项可全胜。

在「连接 → 凯旋门与 UAF 助手」开启「本机训练推荐」，可调整每批每项模拟次数。「持续计算」默认开启，首次计算后继续累积样本并更新排名。离开监控、切到后台或断开游戏时暂停追加计算。换回合或在同一回合相谈换色后，助手会清空旧结果，按新盘面重新计算。手机使用内置引擎进行完整模拟，不加载 ONNX 模型。

UAF 推荐会比较直接训练、相谈换色后训练，以及当回合可用的休息、外出、比赛和治病。建议换色时，训练卡会标出换色方向和消耗次数。「换前」和「预计总」分别是换色前后的五项属性增量之和，不含技能点。

**两端的 UAF 推荐均支持普通支援卡，可选带都留岐凉花（SSR 30188 或 R 10104）。** 带其他友人卡或团队卡时仍可查看监控面板，暂不提供 UAF 推荐。

比赛复盘、育成记录、比赛统计、LOH 排行榜和继承规划集中在「工具」。赛程规划已移至 uma-tools 的「种马设计」右侧。自动育成使用独立的 AutoUma APK。

### 安卓 Localify 游戏设置

打开「连接 → Localify 游戏设置」。选项自动保存，完全退出国服游戏后重新启动读取。顶部会显示上次读取状态和未能加载的项目。建议停用旧 Localify 的同类功能，避免重复修改画面。

- 分屏自动适配宽度默认开启。进入分屏时，按游戏内容窗口的宽高调整渲染和界面比例，窄窗口优先竖向布局。退出分屏后恢复原方向策略。若系统以固定大小兼容模式运行游戏，系统分配的窗口外仍可能有黑边。
- 画质与帧率支持帧率上限、动画速度、3D 分辨率、画质等级、抗锯齿和物理更新模式。还可设置系统分辨率、强制横屏及比例、加载提示、语音字幕、字体和禁止抽卡。高帧率、高分辨率和持续计算会增加耗电。禁止抽卡仅作用于本机支持的入口，游戏更新可能影响拦截。
- 在「配置管理」导入原 Localify 的 `config.json`，确认后覆盖国服配置。文件引用可填写游戏外部目录下的相对路径，或通过系统选择器重新选择可信的字体包、替换目录、资源包和翻译词典。目录只读取顶层文件。导出不包含资源本体，跨设备需重新选择。切换词典顺序时优先匹配排在前面的词条。
- 「日志与数据」可记录未翻译文本、已显示的静态文本和主数据库文本，输出到游戏外部文件目录 `Android/data/com.bilibili.umamusu/files/UmaShow/`。展示数据历史默认关闭，开启后保留最近 20 条，合计最多 32 MB，可导出 JSON 或 MsgPack。只保存筛选后的展示数据，不记录请求或登录凭据。旧配置的转发地址不会自动启用，电脑连接请使用下方的配对流程。

### 同时在电脑显示

1. 将手机和电脑接入同一可信局域网，在手机「连接」中选择「同时共享给电脑」。
2. 打开新版桌面 UmaShow，确保「应用」中的「手机自动发现」已开启。核对两端的配对码，在手机和电脑上分别确认。后续开启共享时会自动重连。
3. 发现失败时，请检查 Wi-Fi 是否启用了设备隔离，电脑是否允许接收 UDP 4640 及连接手机 TCP 4640。切回「仅本机」即可停止共享。

桌面仍支持原有的 [Localify](https://github.com/mikumifa/umamusume-localify-android-zh) HTTP 转发方式，默认端口为 4639。安卓 UmaShow 的本机端口使用专用协议。

桌面 UAF 面板在五项训练上方直接展示 15 项竞技等级、达标进度和训练加成。将鼠标移到训练卡上，可查看同色连携会提升哪些项目、各升几级。推荐相谈时还会列出换色后预计获得的属性、技能点和竞技等级。

点击桌面首页顶部「助手」，在「推荐设置」中启用推荐。[UmaAi](https://github.com/hzyhhzy/UmaAi) 引擎随凯旋门和 UAF 剧本自动切换。UAF 默认使用内置 ONNX 模型，也可在「ONNX 模型」的 UAF 一栏单独选择[兼容模型](native/monte-carlo-uaf/UPSTREAM.md)。模型不可用、需要治病或手动设置了低于育成上限的属性目标时，UAF 改用完整模拟。

Windows 和 Linux 版内置 `UAF-V1-residual-frozen128.onnx`。启用推荐后，保留「UAF 搜索设置 → 自动选择」即可使用多回合树搜索。自动模式按模型输入维数选择算法，2,249 维使用树搜索，1,121 维使用经典模拟。树搜索先试算合法行动，再逐轮筛选，按预计终分推荐。面板会显示本轮最深推演回合数。已手动选择其他模型的用户可清空 UAF 模型路径，切回内置模型。macOS 暂不支持本机推荐引擎。

### 构建安卓调试包

安装 npm 依赖、JDK 17、Android SDK、NDK `23.1.7779620` 和 CMake `3.22.1` 后，在仓库根目录执行对应命令。

| 应用 | 命令 | 输出路径 |
| --- | --- | --- |
| UmaShow | `npm run umashow:apk` | `android/umashow/build/outputs/apk/debug/umashow-debug.apk` |
| AutoUma | `npm run android:apk` | `android/app/build/outputs/apk/debug/app-debug.apk` |

## 使用场景

- **育成信息展示**：在训练界面随时查看体力与事件提示。
- **复盘**： 分析比赛结果。
- **自动育成**：连接 UmaAutoResearch 后端，通过 `uid + access_key` 管理多个账号的 URA 任务，并显示登录接口进度。

## 自动育成

1. 在 `UmaAutoResearch` 目录运行 `uv sync` 和 `uv run python main.py`。
2. 从 UmaShow 菜单打开“自动育成”，首次填写后端地址（本机默认 `http://127.0.0.1:18765`）。
3. 保持 UmaShow 开启并重新登录游戏，页面会捕获 `buma_uid/buma_access_token`；如果没有捕获，请重新登录一次。
4. 也可以从手机 `/data/user/0/com.bilibili.umamusu/databases/users.db` 导出文件并拖入页面。

凭据分别对应 `uid/access_key`。自动化游戏可能违反服务条款并导致账号受限，请自行评估风险。

## Development

> This section provides guidelines for developers who intend to build UmaShow from source or extend its functionality.

- **Prerequisites**

  - Node.js 14 or later
  - npm 7 or later
  - `protoc` (required only when regenerating protobuf definitions)

- **Install dependencies and start the development environment**
  ```bash
  npm install
  npm start
  ```

* **Build and package the application**

  ```bash
  npm run build
  npm run package
  ```

* **Regenerate protobuf definitions**

  ```bash
  npm run proto:gen
  ```

## 从模拟器增量补图

更新根目录的 `master.mdb` 后，在本项目目录运行以下命令。脚本按主库检查角色、服装、支援卡和技能图标，只补缺图。指定 `--uma-tools` 时还会同步其图标、情报页图片和角色碎片。

```powershell
uv run python/sync_adb_icons.py -s 127.0.0.1:16416 --root --uma-tools ../../uma-tools
```

`--root` 仅适用于允许 ADB root 的开发模拟器。脚本只读取游戏资源索引和对应资源包，结束时恢复原有 ADB 权限。模拟器尚未下载的资源会列为缺失，下载后重跑即可。同步后在 uma-tools 目录运行 `uv run python scripts/update_data.py --build` 刷新页面数据。

## LICENSE

本项目使用 [MIT License](LICENSE) 授权。
