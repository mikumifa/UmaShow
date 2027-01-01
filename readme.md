<p align="center">
  <img src="assets/icon.png" alt="UmaShow Icon" width="160">
</p>

<h1 align="center">UmaShow</h1>
<p align="center">
  <a href="https://github.com/mikumifa/UmaShow/releases">
    <img src="https://img.shields.io/github/downloads/mikumifa/UmaShow/total" alt="GitHub all releases">
  </a>
  <a href="https://github.com/mikumifa/UmaShow/releases">
    <img src="https://img.shields.io/github/v/release/mikumifa/UmaShow" alt="GitHub release (with filter)">
  </a>
  <a href="https://github.com/mikumifa/UmaShow/issues">
    <img src="https://img.shields.io/github/issues/mikumifa/UmaShow" alt="GitHub issues">
  </a>
  <a href="https://github.com/mikumifa/UmaShow/stargazers">
    <img src="https://img.shields.io/github/stars/mikumifa/UmaShow" alt="GitHub Repo stars">
  </a>
</p>
<p align="center">
  专为《闪耀！优俊少女》打造的游戏助手，集实时信息展示与比赛复盘于一体。
</p>

## 安装

### 桌面端

1. 前往 [Releases](https://github.com/mikumifa/UmaShow/releases) 下载对应平台（Windows / macOS / Linux）的安装包并安装。
2. 启动 UmaShow，即可配合手机端共享或现有游戏端连接使用。

### 安卓端

> 需要 Android 8.0 及以上，并已配置 LSPosed。

1. 前往 [Releases](https://github.com/mikumifa/UmaShow/releases) 下载并安装 UmaShow APK。
2. 在 LSPosed 中启用 UmaShow，作用域勾选国服「闪耀！优俊少女」（`com.bilibili.umamusu`）。如已安装其他同类模块，请先关闭其转发功能避免冲突。
3. 完全退出并重新启动游戏，打开 UmaShow 即可分屏查看。
4. 如需同时在电脑查看，确保手机和电脑在同一局域网，在手机端「连接」中开启共享，按提示与桌面端核对配对码即可。

## 从源码运行

需要 Node.js 14+ 与 npm 7+：

```bash
npm install
npm start
```

打包构建：

```bash
npm run build
npm run package
```

## License

本项目基于 [MIT License](LICENSE) 开源。
