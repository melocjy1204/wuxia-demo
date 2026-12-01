# 改动记录（相对 AI Studio 原始输出）

原始输出：`original/ai-studio-output.txt`（与 Joey 上传的附件逐字一致，未改动）。
原始输出**完整**：7 个文件（types / data / rng / engine / styles.css / App / main）都有，末尾的运行说明和自检要点也在，没有截断。

## 工程搭建（新增文件，不改原代码）
- `package.json`、`tsconfig.json`、`vite.config.ts`、`index.html`：手写的 Vite + React 18 + TypeScript 配置。
- `vite.config.ts` 用 `vite-plugin-singlefile`，把 JS/CSS 全部内联，打成一个 HTML，可以从 `file://` 直接打开，不联网。
- `src/vite-env.d.ts`：补上 Vite 类型声明。这是唯一的 `tsc` 报错来源（`import './styles.css'` 找不到类型），原代码本身无类型错误。

## 对生成代码的修改
1. `src/App.tsx`：藏经阁卡片和招式槽的 `onDragStart` 里补了 `e.dataTransfer.setData(...)`。Chrome/Edge 不加也能拖，Firefox 不加则拖不动。逻辑不变。

除此之外，`types.ts / data.ts / rng.ts / engine.ts / styles.css / main.tsx` 均**原样未改**。引擎按验收清单测下来没有发现需要修的 bug。

## 测试（新增）
- `test/engine.test.ts`（`npm test`）：对照验收清单 49 项断言，全部通过。
- `test/playthrough.py`：无头 Chrome 打开 `wuxia-demo.html`，走 标题→地图→编排→战斗→抽卡→地图，并一路打通整章到通关页；无控制台报错、无外部网络请求。
- `test/drag.py`：拖拽排序 / 从藏经阁拖入槽位。
- `test/draft_ui.py`：抽卡页锁定、重抽涨价、「敌军警觉」提示。
- 截图在 `shots/`。

## 已知的小偏差（未改，供决定）
- 绝学追加的 `damage`（破剑式 9 段）不会触发「处决」；规则原文只说真伤不处决，没说绝学的 damage 也不处决。实际影响极小（夺命一剑已经先把破绽吃光）。
- 若某一招本身就把敌人打死，就直接判胜，不再结算这一招的绝学，因此这次不会记入「已悟绝学」。
- 拖拽到已有秘籍的槽位是「交换」而不是「插入」。

## 重新打包
```
npm install
npm run typecheck && npm test
npm run build && cp dist/index.html wuxia-demo.html
```
