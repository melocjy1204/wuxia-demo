import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { COMBO_MAP, DATA, ENEMY_EMOJI, MANUAL_MAP, STYLE_EMOJI } from './data';
import {
  FORGET_REFUND,
  LOCK_COST,
  MAX_LIBRARY_SIZE,
  MAX_SLOTS_SIZE,
  SKIP_BONUS,
  afterDraft,
  createInitialRun,
  describeComboDisplay,
  forgetManual,
  formatIntent,
  fuseManuals,
  getRerollCost,
  getShopUpgradeCost,
  getRarityChanceForShopLevel,
  getTrueFormChance,
  getStageDef,
  getVisibleRumors,
  insertIntoSlots,
  moveSlot,
  pickDraftCard,
  previewSequenceCombos,
  refreshShop,
  upgradeShop,
  stageWaves,
  startStage,
  runStageHeadless,
  canPlace,
  quickEquipSlot,
  type StageOutcome
} from './engine';
import { usePointerDrag, type DragOrigin, type DropTarget } from './usePointerDrag';
import { generateRandomSeedString } from './rng';
import type { ManualInstance, RunState, StageDef } from './types';
import { FullscreenButton, InkTransition, Stage } from './Stage';
import { RealtimeStage } from './RealtimeStage';
import { ENEMY_LOOK, Figure } from './Figures';

const REDUCED =
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
const COVER_MS = REDUCED ? 120 : 330;
const REVEAL_MS = REDUCED ? 120 : 380;

// 地图节点坐标（舞台坐标，地图画布 1280×430）
const NODE_POS: Array<[number, number]> = [
  [150, 300],
  [470, 180],
  [800, 280],
  [1110, 150]
];
function buildPath(upTo: number) {
  let d = `M ${NODE_POS[0][0]} ${NODE_POS[0][1]}`;
  for (let i = 1; i <= upTo; i++) {
    const [x0, y0] = NODE_POS[i - 1];
    const [x1, y1] = NODE_POS[i];
    const mx = (x0 + x1) / 2;
    d += ` C ${mx} ${y0}, ${mx} ${y1}, ${x1} ${y1}`;
  }
  return d;
}
const FULL_PATH = buildPath(NODE_POS.length - 1);

export default function App() {
  const [seedInput, setSeedInput] = useState<string>(() => generateRandomSeedString());
  const [run, setRun] = useState<RunState | null>(null);
  const runDbgRef = useRef<RunState | null>(null);
  runDbgRef.current = run;

  // 编排页
  const [fusePickUid, setFusePickUid] = useState<string | null>(null);
  const [bagInspectUid, setBagInspectUid] = useState<string | null>(null);
  const [restNotice, setRestNotice] = useState<string | null>(null);


  // 转场与阶段表演
  const [ink, setInk] = useState<'idle' | 'cover' | 'reveal'>('idle');
  const busyRef = useRef(false);
  const [chapterCard, setChapterCard] = useState(false);
  const markerFromRef = useRef<number>(0);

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
          const cur = r.stage ? r : startStage(r);
          const { outcome } = runStageHeadless(cur);
          return outcome.next === 'defeat' ? r : outcome.run;
        });
      }
    };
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
      const newRun = createInitialRun(seedInput);
      markerFromRef.current = 0;
      setRun(newRun);
      setFusePickUid(null);
      setRestNotice(null);
      setChapterCard(true);
    });
  }

  function closeChapterCard() {
    navigate(() => setChapterCard(false));
  }

  function handleEnterCurrentNode() {
    if (!run) return;
    const node = DATA.chapter.nodes[run.nodeIndex];
    if (!node) return;
    navigate(() => {
      setFusePickUid(null);
      if (node.kind === 'rest') {
        const healAmt = Math.floor(run.maxHp * 0.4);
        const nextHp = Math.min(run.maxHp, run.hp + healAmt);
        const actual = nextHp - run.hp;
        setRun({ ...run, hp: nextHp, screen: 'prep' });
        setRestNotice(`客栈疗伤：回复 ${actual} 点生命（当前 ${nextHp}/${run.maxHp}）。可整顿套路后离开。`);
      } else {
        setRestNotice(null);
        setRun({ ...run, screen: 'prep' });
      }
    });
  }

  function handleLeaveRest() {
    if (!run) return;
    navigate(() => {
      const completed = [...run.completedNodes];
      completed[run.nodeIndex] = true;
      markerFromRef.current = run.nodeIndex;
      setRun({ ...run, completedNodes: completed, nodeIndex: run.nodeIndex + 1, screen: 'map' });
      setRestNotice(null);
    });
  }

  /** 进入副本：套路自此锁定，直到关底 */
  function handleEnterStage() {
    if (!run) return;
    navigate(() => setRun((r) => (r ? startStage(r) : r)));
  }

  function handleStageEnd(out: StageOutcome) {
    navigate(() => {
      markerFromRef.current = out.run.nodeIndex;
      setRun(out.run);
    });
  }

  function handleReturnToTitleKeepSeed() {
    navigate(() => {
      if (run) setSeedInput(run.seed);
      setRun(null);
      setChapterCard(false);
    });
  }

  // ---- 编排 ----
  /** 拖到槽位 = 插入（其余顺移），不再交换 */
  function equipManualToSlot(uid: string, targetSlot: number) {
    if (!run) return;
    setRun({ ...run, slots: insertIntoSlots(run.slots, run.library, uid, targetSlot) });
  }
  function moveSlotTo(from: number, to: number) {
    if (!run || from === to) return;
    setRun({ ...run, slots: moveSlot(run.slots, from, to) });
  }
  function unequipSlot(idx: number) {
    if (!run) return;
    const nextSlots = [...run.slots];
    nextSlots[idx] = null;
    setRun({ ...run, slots: nextSlots });
  }
  const handlePointerDrop = React.useCallback((origin: DragOrigin, target: DropTarget) => {
    setRun((r) => {
      if (!r) return r;
      if (target.kind === 'bag') {
        if (origin.from !== 'slot') return r;
        const next = [...r.slots];
        next[origin.index] = null;
        return { ...r, slots: next };
      }
      if (origin.from === 'bag') {
        return { ...r, slots: insertIntoSlots(r.slots, r.library, origin.uid, target.index) };
      }
      if (origin.index === target.index) return r;
      return { ...r, slots: moveSlot(r.slots, origin.index, target.index) };
    });
  }, []);
  const handleBagTap = React.useCallback((origin: DragOrigin) => {
    if (origin.from !== 'bag') return;
    setBagInspectUid((cur) => (cur === origin.uid ? null : origin.uid));
  }, []);
  const { drag, bindDrag } = usePointerDrag(handlePointerDrop, handleBagTap);
  const dragOverSlot = drag?.over?.kind === 'slot' ? drag.over.index : null;
  const dragOverBag = drag?.over?.kind === 'bag';
  const dragId = run && drag ? run.library.find((m) => m.uid === drag.origin.uid)?.id : undefined;
  function handleFuseClick(uid: string) {
    if (!run) return;
    if (!fusePickUid) return setFusePickUid(uid);
    if (fusePickUid === uid) return setFusePickUid(null);
    const fused = fuseManuals(run, fusePickUid, uid);
    if (fused) {
      setRun(fused);
      setFusePickUid(null);
    } else setFusePickUid(uid);
  }
  function handleForget(uid: string) {
    if (!run) return;
    if (fusePickUid === uid) setFusePickUid(null);
    if (bagInspectUid === uid) setBagInspectUid(null);
    setRun(forgetManual(run, uid));
  }

  // ---- 抽卡 ----
  function handlePickDraftCard(cardId: string) {
    if (!run || run.library.length >= MAX_LIBRARY_SIZE) return;
    navigate(() => {
      markerFromRef.current = run.nodeIndex;
      setRun(pickDraftCard(run, cardId));
    });
  }
  function handleSkipDraft() {
    if (!run) return;
    navigate(() => {
      markerFromRef.current = run.nodeIndex;
      setRun(afterDraft({ ...run, gold: run.gold + SKIP_BONUS }));
    });
  }
  function handleRerollDraft() {
    if (!run) return;
    const next = refreshShop(run);
    if (next) setRun(next);
  }
  function handleUpgradeShop() {
    if (!run) return;
    const next = upgradeShop(run);
    if (next) setRun(next);
  }
  function handleToggleLockDraftCard(cardId: string) {
    if (!run) return;
    if (run.lockedCardId === cardId) {
      setRun({ ...run, lockedCardId: null, draftCards: run.draftCards.map((c) => ({ ...c, locked: false })) });
      return;
    }
    if (run.gold < LOCK_COST) return;
    setRun({
      ...run,
      gold: run.gold - LOCK_COST,
      lockedCardId: cardId,
      draftCards: run.draftCards.map((c) => ({ ...c, locked: c.id === cardId }))
    });
  }

  const prepPreviewCombos = useMemo(() => (run ? previewSequenceCombos(run.slots, run.library) : []), [run]);
  const rumors = useMemo(() => (run ? getVisibleRumors(run.library) : []), [run]);

  let content: React.ReactNode;

  if (!run) {
    content = (
      <TitleScreen
        seedInput={seedInput}
        setSeedInput={setSeedInput}
        onStart={handleStartRun}
      />
    );
  } else if (chapterCard) {
    content = <ChapterCard onClose={closeChapterCard} />;
  } else {
    const libMap = new Map(run.library.map((m) => [m.uid, m]));
    const currentNode = DATA.chapter.nodes[run.nodeIndex];
    const hud = <TopHud run={run} onRestart={handleReturnToTitleKeepSeed} />;

    if (run.screen === 'map') {
      content = (
        <MapScreen
          run={run}
          hud={hud}
          fromIndex={markerFromRef.current}
          onArrive={() => (markerFromRef.current = run.nodeIndex)}
          onEnter={handleEnterCurrentNode}
          rumors={rumors}
        />
      );
    } else if (run.screen === 'prep') {
      const isRest = currentNode?.kind === 'rest';
      const stageDef = getStageDef(run.nodeIndex);
      const alertBonus = run.enemyAlert ? 2 : 0;
      const idCounts: Record<string, number> = {};
      for (const m of run.library) idCounts[m.id] = (idCounts[m.id] ?? 0) + 1;
      const meterCombo = DATA.combos.find((c) => c.type === 'meter')!;
      const meterDisplay = describeComboDisplay(meterCombo.id, run.discoveredCombos);

      content = (
        <div className={`screen prep-screen ${isRest ? 'inn' : ''}`}>
          {hud}
          {isRest && (
            <div className="inn-strip">
              <span className="lantern">🏮</span>
              <div>
                <div className="inn-title">风陵客栈</div>
                <div className="inn-sub">{restNotice ?? '歇脚疗伤，整顿套路。'}</div>
              </div>
              <span className="lantern">🏮</span>
            </div>
          )}
          {!isRest && run.enemyAlert && (
            <div className="alert-strip">⚠️ 敌军警觉生效中：本场敌人所有攻击意图伤害 +2！</div>
          )}
          <div className="prep-body">
            <div className="panel prep-routine">
              <div className="panel-head">
                <h3>武学套路 <small>招式 1 → 6 依次循环出招 · 内功 / 轻功为被动</small></h3>
                <span className="hint">拖动上阵：从背包拖到槽，或从槽拖回背包；槽与槽之间可排序</span>
              </div>
              <div className="slots-list typed">
                {run.slots.map((uid, idx) => {
                  const inst = uid ? libMap.get(uid) : null;
                  const def = inst ? MANUAL_MAP[inst.id] : null;
                  const layout = DATA.slots[idx];
                  const type = layout.type;
                  const valid = dragId ? canPlace(dragId, idx) : true;
                  return (
                    <div
                      key={idx}
                      data-drop-slot={idx}
                      data-slot={idx}
                      data-type={type}
                      {...(inst ? bindDrag({ from: 'slot', index: idx, uid: inst.uid }) : {})}
                      className={`slot-row slot-${type} ${inst ? 'filled' : ''} ${dragOverSlot === idx ? (valid ? 'drag-over' : 'drag-bad') : ''} ${drag && !valid ? 'dim' : ''} ${!layout.unlocked ? 'locked' : ''} ${def ? `phase-${def.phase}` : ''}`}
                    >
                      <div className="slot-idx">{type === 'move' ? idx + 1 : DATA.labels.slot[type].slice(0, 1)}</div>
                      {inst && def ? (
                        <div className="slot-main">
                          <div className="slot-name">
                            {STYLE_EMOJI[def.style]} {def.name}
                            {inst.trueForm && <span className="badge zhenchuan">真传</span>}
                            {type === 'move' && <span className={`badge phase-${def.phase}`}>{DATA.labels.phase[def.phase]}</span>}
                            {type === 'move' && <span className="badge cost">费{def.cost}</span>}
                            <span className="badge lv">Lv.{inst.level}</span>
                          </div>
                          <div className="slot-desc">{def.desc}</div>
                        </div>
                      ) : (
                        <span className="slot-empty">{!layout.unlocked ? '未解锁' : type === 'move' ? '空招式槽' : `空${DATA.labels.slot[type]}槽`}</span>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="combo-preview">
                <div className="cp-title">绝学预览</div>
                {prepPreviewCombos.length === 0 ? (
                  <div className="cp-none">当前排列未构成顺序绝学</div>
                ) : (
                  prepPreviewCombos.map((c) => {
                    const info = describeComboDisplay(c.id, run.discoveredCombos);
                    return (
                      <div key={c.id} className="cp-item">★ {info.name}<small>{info.desc}</small></div>
                    );
                  })
                )}
                {meterCombo.type === 'meter' && (
                  <div className="cp-meter">
                    ⚡ 蓄势：{meterDisplay.name}（
                    {Object.entries(meterCombo.quotas).map(([id, req]) => `${MANUAL_MAP[id].name}×${req}`).join('、')}
                    → {MANUAL_MAP[meterCombo.release].name}）
                  </div>
                )}
              </div>
            </div>

            <div className="col-right prep-intel">
              {stageDef ? (
                <StageIntel stage={stageDef} alertBonus={alertBonus} onEnter={handleEnterStage} canEnter={run.slots.some((u, i) => u && DATA.slots[i].type === 'move')} />
              ) : (
                <div className="panel enemy-intel">
                  <div className="inn-art">🏮🍵🏮</div>
                  <div className="intel-name">客栈小憩</div>
                  <div className="intel-hp">下一站：{getStageDef(run.nodeIndex + 1)?.name ?? '—'}</div>
                  <button className="primary big" onClick={handleLeaveRest}>离开客栈（返回地图）</button>
                </div>
              )}
              <div className="panel rumor-panel">
                <h3>江湖传闻</h3>
                {rumors.length === 0 ? (
                  <div className="muted small">持有某绝学配方中 ≥ 2 本秘籍时显现。</div>
                ) : (
                  rumors.map((c) => (
                    <div key={c.id} className="rumor">📜 {c.hint}{run.discoveredCombos.includes(c.id) ? `（已悟：${c.name}）` : ''}</div>
                  ))
                )}
              </div>
            </div>

            <div
              className={`panel prep-bag ${dragOverBag && drag?.origin.from === 'slot' ? 'drag-over' : ''}`}
              data-drop-bag=""
            >
              <div className="panel-head">
                <h3>背包 <small>{run.library.length}/{MAX_LIBRARY_SIZE}</small></h3>
                {fusePickUid ? (
                  <span className="hint jade">已选融合源，点另一本同名秘籍</span>
                ) : (
                  <span className="hint">点开详情；拖到上方套路槽上阵，或把槽里的秘籍拖回背包卸下</span>
                )}
              </div>
              {(() => {
                const inspect = bagInspectUid ? libMap.get(bagInspectUid) : null;
                const idef = inspect ? MANUAL_MAP[inspect.id] : null;
                if (!inspect || !idef) return null;
                const canFuse =
                  (idCounts[inspect.id] ?? 0) >= 2 &&
                  inspect.level < 3 &&
                  run.library.some(
                    (o) => o.uid !== inspect.uid && o.id === inspect.id && Math.max(o.level, inspect.level) < 3
                  );
                return (
                  <div className="bag-detail">
                    <div className="bag-detail-main">
                      <strong>{STYLE_EMOJI[idef.style]} {idef.name}</strong>
                      {inspect.trueForm && <span className="badge zhenchuan">真传</span>}
                      <span className={`badge slot-${idef.slot}`}>{DATA.labels.slot[idef.slot]}</span>
                      <span className="badge lv">Lv.{inspect.level}</span>
                      <span className="bag-detail-desc">{idef.desc}{inspect.trueForm ? ' 真传功力额外 +50%。' : ''}</span>
                    </div>
                    <div className="bag-detail-btns">
                      {canFuse && (
                        <button className="jade" onClick={() => handleFuseClick(inspect.uid)}>
                          {fusePickUid === inspect.uid ? '取消融合' : '融合'}
                        </button>
                      )}
                      <button className="danger" onClick={() => handleForget(inspect.uid)}>遗忘+{FORGET_REFUND}</button>
                      <button onClick={() => setBagInspectUid(null)}>关闭</button>
                    </div>
                  </div>
                );
              })()}
              <div className="manual-grid">
                {run.library.length === 0 && (
                  <div className="bag-empty">藏经阁中选得的秘籍会收入此处，拖到上方套路槽上阵。</div>
                )}
                {run.library.map((inst) => {
                  const def = MANUAL_MAP[inst.id];
                  const equippedIdx = run.slots.indexOf(inst.uid);
                  const isEquipped = equippedIdx !== -1;
                  const isFuseSelected = fusePickUid === inst.uid;
                  const isInspect = bagInspectUid === inst.uid;
                  return (
                    <div
                      key={inst.uid}
                      data-bag-uid={inst.uid}
                      title={`${def.name}${inst.trueForm ? ' · 真传' : ''}（${DATA.labels.slot[def.slot]} · Lv.${inst.level}）${def.desc}`}
                      {...bindDrag({ from: 'bag', uid: inst.uid }, { touchHoldMs: 150, liftPx: 16 })}
                      className={`manual-card bag-chip rarity-${def.rarity} ${isEquipped ? 'equipped' : ''} ${isFuseSelected ? 'selected-fuse' : ''} ${isInspect ? 'inspected' : ''} ${drag?.origin.uid === inst.uid ? 'dragging' : ''}`}
                    >
                      <div className="manual-head">
                        <span className="mname">{STYLE_EMOJI[def.style]} {def.name}</span>
                        {inst.trueForm && <span className="badge zhenchuan">真传</span>}
                      </div>
                      <div className="badges">
                        <span className={`badge slot-${def.slot}`}>{DATA.labels.slot[def.slot]}</span>
                        <span className="badge lv">Lv.{inst.level}</span>
                        {isEquipped && <span className="badge on">{DATA.slots[equippedIdx].type === 'move' ? `槽${equippedIdx + 1}` : '已装'}</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          {drag && (() => {
            const inst = libMap.get(drag.origin.uid);
            const def = inst ? MANUAL_MAP[inst.id] : null;
            return (
              <div className="drag-ghost" style={{ left: drag.x, top: drag.y }}>
                {def ? `${STYLE_EMOJI[def.style]} ${def.name}${inst?.trueForm ? ' · 真传' : ''}` : '秘籍'}
              </div>
            );
          })()}
        </div>
      );
    } else if (run.screen === 'stage' && run.stage) {
      content = (
        <RealtimeStage
          key={`${run.nodeIndex}`}
          run={run}
          onEnd={handleStageEnd}
          onQuit={handleReturnToTitleKeepSeed}
        />
      );
    } else if (run.screen === 'draft') {
      const rerollCost = getRerollCost(run.wins);
      const upgradeCost = getShopUpgradeCost(run.shopLevel);
      const canUpgrade = run.shopLevel < DATA.shop.maxLevel && run.gold >= upgradeCost;
      const isLibraryFull = run.library.length >= MAX_LIBRARY_SIZE;
      const idCounts: Record<string, number> = {};
      for (const m of run.library) idCounts[m.id] = (idCounts[m.id] ?? 0) + 1;
      const reward = DATA.chapter.rewards[run.draftRewardKind];
      const oddsLevel = run.shopLevel + (reward.rarity_bonus ?? 0);
      const rarityOdds = getRarityChanceForShopLevel(oddsLevel);
      const trueOdds = Math.round(getTrueFormChance(oddsLevel) * 100);
      const startRound = run.draftRewardKind === 'start' ? (run.draftQueue[0] === 'start' ? 1 : 2) : 0;
      content = (
        <div className="screen draft-screen">
          {hud}
          <div className="draft-head">
            <div className="draft-title">藏经阁 · 三选一</div>
            <div className="draft-reward">
              {run.draftRewardKind === 'start'
                ? `初入江湖 · 第 ${startRound} / 2 次选功 · 选一本收入背包，随后在编排页拖进套路槽`
                : <>{run.draftRewardKind === 'boss' ? '关底研习 · ' : '精英战利品 · '}选一本收入背包{run.draftQueue.length > 0 ? ` · 之后还有 ${run.draftQueue.length} 次` : ''}</>}
            </div>
            <div className="shop-odds">
              等级 {run.shopLevel}
              {reward.rarity_bonus ? `（本轮有效 ${oddsLevel}）` : ''}
              {' · '}良品 {rarityOdds.liang - rarityOdds.shang}%
              {' · '}上品 {rarityOdds.shang}%
              {' · '}真传 {trueOdds}%
            </div>
          </div>
          {isLibraryFull && (
            <div className="alert-strip">背包已满（{run.library.length}/{MAX_LIBRARY_SIZE}），请先遗忘或融合，或直接跳过。</div>
          )}
          <div className="draft-row">
            {run.draftCards.map((card, i) => {
              const def = MANUAL_MAP[card.id];
              return (
                <div
                  key={`${card.id}-${!!card.trueForm}-${run.draftRerolls}-${i}`}
                  className={`draft-card rarity-${def.rarity} ${card.locked ? 'locked-card' : ''} ${card.trueForm ? 'true-form' : ''}`}
                  style={{ animationDelay: `${120 + i * 110}ms` }}
                >
                  <div className="dc-style">{STYLE_EMOJI[def.style]}</div>
                  <div className="dc-name">
                    {def.name}
                    {card.trueForm && <span className="badge zhenchuan">真传</span>}
                  </div>
                  <div className="badges center">
                    <span className={`badge slot-${def.slot}`}>{DATA.labels.slot[def.slot]}</span>
                    {def.slot === 'move' && <span className={`badge phase-${def.phase}`}>{DATA.labels.phase[def.phase]}</span>}
                    <span className="badge">{DATA.labels.rarity[String(def.rarity)]}</span>
                    {def.slot === 'move' && <span className="badge cost">费{def.cost}</span>}
                    {def.heavy && <span className="badge heavy">重击</span>}
                    {card.locked && <span className="badge lv">已锁定</span>}
                  </div>
                  <p className="dc-desc">{def.desc}{card.trueForm ? ' 真传功力额外 +50%。' : ''}</p>
                  <div className="dc-btns">
                    <button className="primary" disabled={isLibraryFull} onClick={() => handlePickDraftCard(card.id)}>收入背包</button>
                    <button disabled={!card.locked && run.gold < LOCK_COST} onClick={() => handleToggleLockDraftCard(card.id)}>
                      {card.locked ? '取消锁定（免费）' : `锁定（${LOCK_COST} 银两）`}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="draft-actions shop-actions">
            <button disabled={run.gold < rerollCost} onClick={handleRerollDraft}>
              刷新藏经阁（{rerollCost} 银两）
            </button>
            <button disabled={!canUpgrade} onClick={handleUpgradeShop}>
              {run.shopLevel >= DATA.shop.maxLevel ? '藏经阁已满级' : `提升藏经阁（${upgradeCost} 银两 · 下一等级 ${run.shopLevel + 1}）`}
            </button>
            {run.draftRewardKind !== 'start' && (
              <button onClick={handleSkipDraft}>跳过选卡（+{SKIP_BONUS} 银两）</button>
            )}
          </div>
          <div className="lib-strip">
            <span className="lib-strip-title">背包 {run.library.length}/{MAX_LIBRARY_SIZE}{fusePickUid ? ' · 已选融合源' : ''}</span>
            {run.library.map((inst) => {
              const def = MANUAL_MAP[inst.id];
              const canFuse =
                (idCounts[inst.id] ?? 0) >= 2 &&
                inst.level < 3 &&
                run.library.some((o) => o.uid !== inst.uid && o.id === inst.id && Math.max(o.level, inst.level) < 3);
              return (
                <div key={inst.uid} className={`lib-chip rarity-${def.rarity} ${fusePickUid === inst.uid ? 'selected-fuse' : ''}`} title={def.desc}>
                  <span>{STYLE_EMOJI[def.style]} {def.name}{inst.trueForm ? ' · 真传' : ''} <small>Lv{inst.level}</small></span>
                  {canFuse && <button className="jade" onClick={() => handleFuseClick(inst.uid)}>{fusePickUid === inst.uid ? '取消' : '融'}</button>}
                  <button className="danger" onClick={() => handleForget(inst.uid)}>忘</button>
                </div>
              );
            })}
          </div>
        </div>
      );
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
      <div className="hud-chapter">第一章 · {DATA.chapter.name} <small>{Math.min(run.nodeIndex + 1, DATA.chapter.nodes.length)}/{DATA.chapter.nodes.length}</small></div>
      <div className="hud-stats">
        <span className="hud-pill hp">❤️ {run.hp}/{run.maxHp}</span>
        <span className="hud-pill">💧 内力上限 {run.maxQi}</span>
        <span className="hud-pill gold">🪙 {run.gold}</span>
        <span className="hud-pill shop">藏经阁 Lv.{run.shopLevel}</span>
        <span className="hud-pill">📜 槽 {run.slotsCount}</span>
        <span className="hud-pill combo">✨ 绝学 {run.discoveredCombos.length}/{DATA.combos.length}</span>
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
        <div className="tp-foot">确定性种子 · 单机一章试玩 · 3 个副本 + 客栈</div>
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

function MapScreen({
  run,
  hud,
  fromIndex,
  onArrive,
  onEnter,
  rumors
}: {
  run: RunState;
  hud: React.ReactNode;
  fromIndex: number;
  onArrive: () => void;
  onEnter: () => void;
  rumors: ReturnType<typeof getVisibleRumors>;
}) {
  const pathRef = useRef<SVGPathElement | null>(null);
  const target = Math.min(run.nodeIndex, NODE_POS.length - 1);
  const [marker, setMarker] = useState<[number, number]>(NODE_POS[Math.min(fromIndex, NODE_POS.length - 1)]);
  const [arrived, setArrived] = useState(fromIndex === target);
  const [traveled, setTraveled] = useState(0);

  useLayoutEffect(() => {
    const path = pathRef.current;
    if (!path) return;
    // 每个节点在整条路径上的距离
    const tmp = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.parentNode?.appendChild(tmp);
    const dist = NODE_POS.map((_, i) => {
      if (i === 0) return 0;
      tmp.setAttribute('d', buildPath(i));
      return tmp.getTotalLength();
    });
    tmp.remove();
    const total = path.getTotalLength();
    const d0 = dist[Math.min(fromIndex, NODE_POS.length - 1)];
    const d1 = dist[target];
    setTraveled(d0 / total);
    if (d0 === d1) {
      const p = path.getPointAtLength(d1);
      setMarker([p.x, p.y]);
      setArrived(true);
      setTraveled(d1 / total);
      return;
    }
    let raf = 0;
    const delay = REDUCED ? 0 : 450;
    const dur = REDUCED ? 200 : 1100;
    const start = performance.now() + delay;
    const tick = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - start) / dur));
      const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const d = d0 + (d1 - d0) * e;
      const p = path.getPointAtLength(d);
      setMarker([p.x, p.y]);
      setTraveled(d / total);
      if (t < 1) raf = requestAnimationFrame(tick);
      else {
        setArrived(true);
        onArrive();
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const node = DATA.chapter.nodes[target];
  const stageDef = getStageDef(target);
  const stageBoss = (sd: StageDef | null) => {
    if (!sd) return null;
    const w = stageWaves(sd);
    return w[w.length - 1];
  };

  return (
    <div className="screen map-screen">
      {hud}
      <div className="map-canvas">
        <svg className="map-svg" viewBox="0 0 1280 430">
          <defs>
            <pattern id="paper" width="6" height="6" patternUnits="userSpaceOnUse">
              <rect width="6" height="6" fill="#2a2420" />
              <circle cx="1" cy="1" r="0.6" fill="#332b25" />
            </pattern>
          </defs>
          <rect width="1280" height="430" fill="url(#paper)" />
          <path d="M0 380 Q200 340 400 390 T800 370 T1280 360 L1280 430 L0 430 Z" fill="#1d2a2a" opacity="0.8" />
          <path d="M0 395 Q220 360 420 405 T820 385 T1280 378" stroke="#4b6b6b" strokeWidth="2" fill="none" opacity="0.6" />
          <text x="40" y="415" className="map-river">黄 河</text>
          <path d="M600 110 L660 50 L720 110 Z M690 110 L760 30 L830 110 Z" fill="#3a322b" opacity="0.7" />
          <path ref={pathRef} d={FULL_PATH} stroke="#5c4f43" strokeWidth="4" strokeDasharray="10 10" fill="none" />
          <path
            d={FULL_PATH}
            stroke="#d6b98c"
            strokeWidth="5"
            fill="none"
            pathLength={1}
            strokeDasharray={`${traveled} 1`}
          />
        </svg>
        {DATA.chapter.nodes.map((n, idx) => {
          const [x, y] = NODE_POS[idx];
          const done = run.completedNodes[idx];
          const cur = idx === target;
          const sb = stageBoss(getStageDef(idx));
          const icon = n.kind === 'rest' ? '🏮' : sb ? ENEMY_EMOJI[sb.enemies[0]] : '⚔️';
          return (
            <div
              key={idx}
              className={`map-node ${n.kind === 'rest' ? 'rest' : 'boss'} ${done ? 'done' : cur ? 'current' : 'locked'}`}
              style={{ left: x, top: y }}
            >
              <div className="mn-icon">{icon}</div>
              <div className="mn-label">
                {idx + 1}·{n.kind === 'stage' ? `副本·${getStageDef(idx)!.name}` : '客栈'}
              </div>
              {done && <div className="mn-done">✔</div>}
            </div>
          );
        })}
        <div className={`map-marker ${arrived ? 'arrived' : 'moving'}`} style={{ left: marker[0], top: marker[1] }}>
          <Figure robe="#e7e5e4" sash="#0f766e" facing={1} weapon="sword" hat="bun" scale={0.36} />
        </div>
      </div>
      <div className="map-bottom">
        <div className="panel node-info">
          <div className="ni-kind">第 {target + 1} 站 · {node?.kind === 'rest' ? '客栈' : '副本'}</div>
          <div className="ni-name">{stageDef ? `⛰ ${stageDef.name}` : '🏮 风陵客栈'}</div>
          <div className="ni-desc">
            {stageDef
              ? `${stageDef.sub} · ${stageWaves(stageDef).length} 波 · 关底：${stageBoss(stageDef)!.enemies.map((id) => DATA.enemies[id].name).join('、')}`
              : '回复 40% 生命，可整顿套路。'}
          </div>
          {run.enemyAlert && <div className="ni-alert">⚠️ 敌军警觉：下一场敌人攻击 +2</div>}
          <button className="primary big" disabled={!arrived} onClick={onEnter}>
            {arrived ? '前往' : '赶路中…'}
          </button>
        </div>
        <div className="panel rumor-panel wide">
          <h3>江湖传闻 · 已悟绝学</h3>
          <div className="rumor-cols">
            {run.discoveredCombos.map((cid) => (
              <div key={cid} className="rumor gold">★【{COMBO_MAP[cid].name}】{COMBO_MAP[cid].desc}</div>
            ))}
            {rumors.length === 0 && run.discoveredCombos.length === 0 && (
              <div className="muted small">暂无传闻。持有某绝学配方中 ≥ 2 本秘籍时显现。</div>
            )}
            {rumors.map((c) => (
              <div key={c.id} className="rumor">📜 {c.hint}</div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function intentsBrief(id: string, alertBonus: number) {
  return DATA.enemies[id].intents.map((it) => formatIntent(it, alertBonus).replace(/（.*?）/, '')).join(' → ');
}

/** 编排页右栏：副本情报（波次构成、关底首领），用于进副本前定套路 */
function StageIntel({ stage, alertBonus, onEnter, canEnter }: { stage: StageDef; alertBonus: number; onEnter: () => void; canEnter: boolean }) {
  const waves = stageWaves(stage);
  const boss = waves[waves.length - 1];
  const pills = stage.events.filter((e) => e.type === 'pickup' && e.kind === 'pill').length;
  const silver = stage.events.filter((e) => e.type === 'pickup' && e.kind === 'silver').length;
  return (
    <div className="panel stage-intel">
      <div className="si-head">
        <div className="si-name">副本 · {stage.name}</div>
        <div className="si-sub">{stage.sub} · {waves.length} 波 · 路上：丹药×{pills} 碎银×{silver}</div>
      </div>
      <div className="si-waves">
        {waves.map((w, i) => (
          <div key={i} className={`si-wave ${w.kind}`}>
            <span className="si-idx">{w.kind === 'boss' ? '关底' : w.kind === 'elite' ? '精英' : `第${i + 1}波`}</span>
            <span className="si-enemies">
              {w.enemies.map((id, j) => (
                <span key={j} className="si-enemy" title={intentsBrief(id, alertBonus)}>
                  {ENEMY_EMOJI[id]} {DATA.enemies[id].name}<small>{DATA.enemies[id].hp}</small>
                </span>
              ))}
            </span>
          </div>
        ))}
      </div>
      <div className="si-boss">
        <div className="intel-figure">
          <Figure {...ENEMY_LOOK[boss.enemies[0]]} facing={-1} scale={0.5} />
        </div>
        <div className="si-boss-info">
          {boss.enemies.map((id) => {
            const d = DATA.enemies[id];
            return (
              <div key={id} className="si-boss-one">
                <b>{d.name}</b> 生命 {d.hp} · 每 {d.rt.interval}s 出手{d.boss ? ` · ${Math.round(DATA.realtime.bossResist * 100)}% 抵抗点穴` : ''}
                <div className="si-intents">{intentsBrief(id, alertBonus)}</div>
                {d.phases?.map((p, k) => (
                  <div key={k} className="si-phase">
                    ⚠ {'hpBelow' in p.when ? `半血以下` : '同伴倒下后'}「{p.name}」{p.shield ? `+${p.shield} 护体，` : ''}{p.intents.map((it) => formatIntent(it, alertBonus).replace(/（.*?）/, '')).join(' → ')}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </div>
      <div className="si-rules">实时战斗：主角自动前进、接敌即打，打完继续跑；内力随时间回复，不够就「断招」。波次间气血 / 内力 / ⚡蓄势都带走；过关调息回 {Math.round(DATA.realtime.stageHeal * 100)}% 气血。</div>
      <div className="si-lock">🔒 进入后套路锁定，直到关底告破</div>
      <button className="primary big" disabled={!canEnter} onClick={onEnter}>{canEnter ? '⚔ 开战' : '先把招式秘籍拖进招式槽'}</button>
    </div>
  );
}
