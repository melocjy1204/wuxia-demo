import React, { useCallback, useEffect, useRef, useState } from 'react';
import { COMBO_MAP, DATA } from './data';
import { ROUTE_ROWS, createInitialRun, enterNode, quickEquipSlot, runStageHeadless, startStage, type StageOutcome } from './engine';
import { generateRandomSeedString } from './rng';
import type { ManualInstance, RunState } from './types';
import { FullscreenButton, InkTransition, Stage } from './Stage';
import { RealtimeStage } from './RealtimeStage';
import { Figure } from './Figures';
import { Hub, SchoolChip, type HubTab } from './Hub';

const REDUCED =
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
const COVER_MS = REDUCED ? 120 : 330;
const REVEAL_MS = REDUCED ? 120 : 380;

export default function App() {
  const [seedInput, setSeedInput] = useState<string>(() => generateRandomSeedString());
  const [run, setRunState] = useState<RunState | null>(null);
  const runDbgRef = useRef<RunState | null>(null);
  runDbgRef.current = run;
  const setRun = setRunState;
  const [tab, setTab] = useState<HubTab>('shop');
  const [notice, setNotice] = useState<string | null>(null);

  // 转场与阶段表演
  const [ink, setInk] = useState<'idle' | 'cover' | 'reveal'>('idle');
  const busyRef = useRef(false);
  const [chapterCard, setChapterCard] = useState(false);

  // 调试钩子（仅 #debug）：用于无头测试强制套路
  useEffect(() => {
    if (!location.hash.includes('debug')) return;
    (window as any).__wuxiaDebug = {
      /** 按 id 摆套路：招式依次进招式槽，内功 / 轻功进各自的槽 */
      setRoutine(ids: string[]) {
        setRun((r) => {
          if (!r) return r;
          const lib: ManualInstance[] = ids.map((id, i) => ({ uid: `dbg_${i}`, id, level: 1 }));
          let slots: Array<string | null> = DATA.slots.map(() => null);
          for (const m of lib) slots = quickEquipSlot(slots, lib, m.uid);
          return { ...r, library: lib, slots };
        });
      },
      /** 测试用：往背包塞 n 本（可超过上限），不自动上阵 */
      fillBag(n = 24) {
        setRun((r) => {
          if (!r) return r;
          const ids = DATA.manuals.map((m) => m.id);
          const lib: ManualInstance[] = Array.from({ length: n }, (_, i) => ({
            uid: `dbg_${i}`,
            id: ids[i % ids.length],
            level: (1 + (i % 3)) as 1 | 2 | 3,
            trueForm: i % 5 === 0
          }));
          return { ...r, library: lib, slots: DATA.slots.map(() => null) };
        });
      },
      /** 测试用：在路线页选择节点（绕过 UI；与点「选择」等价，但不走转场） */
      chooseNode(id: string) {
        setRun((r) => {
          if (!r) return r;
          const res = enterNode({ ...r, draftCards: [], draftQueue: [] }, id);
          return res ? res.run : r;
        });
      },
      gotoVictory() {
        setRun((r) => (r ? { ...r, screen: 'victory' } : r));
      },
      getRun() {
        return runDbgRef.current;
      },
      /** 测试用：无动画结算当前副本剩余波次（败北则停在原地）。 */
      clearStage() {
        setRun((r) => {
          if (!r) return r;
          let cur = r;
          if (!cur.stage) {
            // 未选路线时默认走本行第一个可战斗的节点
            const row = cur.route[cur.nodeIndex] ?? [];
            const node = row.find((n) => n.id === cur.routePick[cur.nodeIndex]) ?? row.find((n) => n.stage);
            if (!node?.stage) return r;
            const picks = [...cur.routePick];
            picks[cur.nodeIndex] = node.id;
            cur = startStage({ ...cur, routePick: picks, school: node.school ?? cur.school, draftCards: [], draftQueue: [] });
          }
          const { outcome } = runStageHeadless(cur);
          return outcome.next === 'defeat' ? r : outcome.run;
        });
      }
    };
  }, []);

  useEffect(() => {
    if (!location.hash.includes('debug')) return;
    const d = (window as any).__wuxiaDebug;
    if (d) d.setTab = (t: HubTab) => setTab(t);
  }, []);

  function navigate(fn: () => void) {
    if (busyRef.current) return;
    busyRef.current = true;
    setInk('cover');
    window.setTimeout(() => {
      fn();
      setInk('reveal');
      window.setTimeout(() => {
        setInk('idle');
        busyRef.current = false;
      }, REVEAL_MS);
    }, COVER_MS);
  }

  function handleStartRun() {
    navigate(() => {
      setRun(createInitialRun(seedInput));
      setTab('shop');
      setNotice(null);
      setChapterCard(true);
    });
  }

  function closeChapterCard() {
    navigate(() => setChapterCard(false));
  }

  /** 路线页「选择」：客栈 / 奇遇当场结算；副本则转场进入实时战斗 */
  function handleEnterNode(nodeId: string) {
    if (!run) return;
    const res = enterNode(run, nodeId);
    if (!res) return;
    if (res.effect === 'stage') {
      setNotice(null);
      navigate(() => setRun(res.run));
      return;
    }
    navigate(() => {
      setRun(res.run);
      if (res.effect === 'rest') {
        setNotice(`🏮 客栈疗伤：回复 ${res.heal} 点气血（当前 ${res.run.hp}/${res.run.maxHp}）。`);
        setTab('route');
      } else {
        setNotice(`❓ 奇遇：隐士赠银 ${res.gold} 两，并许你在藏经阁挑一本秘籍。`);
        setTab('shop');
      }
    });
  }

  function handleStageEnd(out: StageOutcome) {
    navigate(() => {
      setRun(out.run);
      if (out.next === 'prep') {
        setTab(out.run.draftCards.length ? 'shop' : 'route');
        setNotice(`副本告破：带回 ${out.goldGain} 银两，藏经阁里有 ${out.run.draftCards.length ? 1 + out.run.draftQueue.length : 0} 次研习待领取。`);
      }
    });
  }

  function handleReturnToTitleKeepSeed() {
    navigate(() => {
      if (run) setSeedInput(run.seed);
      setRun(null);
      setChapterCard(false);
    });
  }

  const hubSetRun = useCallback((fn: (r: RunState) => RunState) => setRun((r) => (r ? fn(r) : r)), []);

  let content: React.ReactNode;

  if (!run) {
    content = <TitleScreen seedInput={seedInput} setSeedInput={setSeedInput} onStart={handleStartRun} />;
  } else if (chapterCard) {
    content = <ChapterCard onClose={closeChapterCard} />;
  } else {
    const hud = <TopHud run={run} onRestart={handleReturnToTitleKeepSeed} />;
    if (run.screen === 'prep') {
      content = <Hub run={run} setRun={hubSetRun} hud={hud} tab={tab} setTab={setTab} onEnterNode={handleEnterNode} notice={notice} />;
    } else if (run.screen === 'stage' && run.stage) {
      content = <RealtimeStage key={`${run.nodeIndex}`} run={run} onEnd={handleStageEnd} onQuit={handleReturnToTitleKeepSeed} />;
    } else {
      content = (
        <div className="screen victory-screen">
          <div className="victory-left">
            <div className="v-chapter">第一章</div>
            <div className="v-title">风陵渡 · 通关</div>
            <div className="v-sub">金刀寨主伏诛，渡口重归太平。</div>
            <div className="v-stats">
              <span>🎲 种子 {run.seed}</span>
              <span>❤️ {run.hp}/{run.maxHp}</span>
              <span>🪙 {run.gold}</span>
              <span>📜 招式槽 {run.slotsCount}</span>
            </div>
            <button className="primary big" onClick={handleReturnToTitleKeepSeed}>返回标题，再开一局</button>
          </div>
          <div className="victory-right panel">
            <h3>本局已悟绝学（{run.discoveredCombos.length}/{DATA.combos.length}）</h3>
            {run.discoveredCombos.length === 0 ? (
              <p className="muted">本局未曾悟出绝学，纯凭基础招式破关！</p>
            ) : (
              run.discoveredCombos.map((cid) => (
                <div key={cid} className="cp-item">★ {COMBO_MAP[cid].name}<small>{COMBO_MAP[cid].desc}</small></div>
              ))
            )}
          </div>
        </div>
      );
    }
  }

  return (
    <Stage guardBack={!!run}>
      {content}
      <InkTransition state={ink} />
    </Stage>
  );
}

// ================= 子组件 =================

function TopHud({ run, onRestart }: { run: RunState; onRestart: () => void }) {
  return (
    <div className="hud-bar">
      <div className="hud-chapter">第一章 · {DATA.chapter.name} <small>第 {Math.min(run.nodeIndex + 1, ROUTE_ROWS)}/{ROUTE_ROWS} 站</small></div>
      <div className="hud-stats">
        <span className="hud-pill hp">❤️ {run.hp}/{run.maxHp}</span>
        <span className="hud-pill">💧 内力 {run.maxQi}</span>
        <span className="hud-pill gold">🪙 {run.gold}</span>
        <span className="hud-pill shop">藏经阁 Lv.{run.shopLevel}</span>
        <span className="hud-pill combo">✨ 绝学 {run.discoveredCombos.length}/{DATA.combos.length}</span>
        <span className="hud-pill school">倾向 <SchoolChip school={run.school} /></span>
      </div>
      <div className="hud-right">
        <span>种子 {run.seed}</span>
        <button className="small" onClick={onRestart}>重开</button>
      </div>
    </div>
  );
}

function TitleScreen({
  seedInput,
  setSeedInput,
  onStart
}: {
  seedInput: string;
  setSeedInput: (s: string) => void;
  onStart: () => void;
}) {
  return (
    <div className="screen title-screen">
      <svg className="title-mountains" viewBox="0 0 1280 720" preserveAspectRatio="none">
        <circle cx="980" cy="200" r="90" fill="#7f1d1d" opacity="0.55" />
        <path d="M0 520 L140 400 L260 470 L420 320 L560 450 L700 360 L860 470 L1010 340 L1150 430 L1280 370 L1280 720 L0 720 Z" fill="#221d19" />
        <path d="M0 600 L200 520 L380 580 L560 500 L760 590 L960 520 L1140 580 L1280 540 L1280 720 L0 720 Z" fill="#171310" />
        <path d="M0 660 Q320 630 640 660 T1280 650 L1280 720 L0 720 Z" fill="#0f0c0a" />
      </svg>
      <div className="title-figure">
        <Figure robe="#e7e5e4" sash="#0f766e" facing={1} weapon="sword" hat="bun" scale={1.3} />
      </div>
      <div className="title-left">
        <div className="title-logo">武学套路</div>
        <div className="title-sub">排秘籍之序 · 成连招之势 · 悟绝学之妙</div>
      </div>
      <div className="title-panel">
        <div className="tp-label">随机种子</div>
        <div className="seed-row">
          <input type="text" value={seedInput} onChange={(e) => setSeedInput(e.target.value)} placeholder="输入种子" aria-label="随机种子" />
          <button onClick={() => setSeedInput(generateRandomSeedString())}>随机</button>
        </div>
        <button className="primary big" onClick={onStart}>踏入风陵渡（开始）</button>
        <FullscreenButton className="fs-title" />
        <div className="pwa-hint">手机建议先「全屏」再开始；iPhone 请用分享 → 添加到主屏幕，从主屏幕打开可避开 Safari 栏和边缘返回。</div>
        <div className="tp-foot">确定性种子 · 单机一章试玩 · 路线自选 · 终局固定</div>
      </div>
    </div>
  );
}

function ChapterCard({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const t = window.setTimeout(onClose, REDUCED ? 1500 : 3200);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="screen chapter-card" onClick={onClose}>
      <div className="cc-ink" />
      <div className="cc-no">第 一 章</div>
      <div className="cc-name">风陵渡</div>
      <div className="cc-poem">黄河九曲，古渡风急；刀客横江，少侠初试锋芒。</div>
      <div className="cc-skip">点击继续</div>
    </div>
  );
}

