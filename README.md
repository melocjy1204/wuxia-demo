# 武侠秘籍自走棋 demo

浏览器里直接玩的单文件静态 demo。横版 1280×720，调试入口 `#debug`。

v0.3 副本卷轴推进（战前排套路，进副本后锁定）。

v0.4 实时战斗、开局三选一、8格类型槽（6招式+内功+轻功）。

v0.4.1 手机全屏、防误触返回、可添加到主屏幕横屏游玩。

v0.5 开局两次三选一、藏经阁刷新/升级、真传秘籍、背包拖动上阵。

v0.5.1 背包紧凑格子与滚动。

v0.6 营地底栏分页、背包格子拖拽、合成独立页、路线选择与流派倾向。

## 在线游玩

打开 [https://melocjy1204.github.io/wuxia-demo/](https://melocjy1204.github.io/wuxia-demo/)。

也可以把仓库根目录的 `index.html` 下载到本地，用浏览器打开（支持 `file://`）。

## 重新构建

源码在 `src-project/`（Vite + React + TypeScript）。在该目录执行：

```bash
cd src-project && npm ci && npm run build
```

然后把单文件产物复制到仓库根目录，覆盖在线页面用的 `index.html`：

```bash
cp src-project/dist/index.html index.html
```
