import React, { useEffect, useMemo, useRef, useState } from 'react';
import { COMBO_MAP, DATA, ENEMY_EMOJI, MANUAL_MAP, STYLE_EMOJI } from './data';
import {
  FORGET_REFUND,
  LOCK_COST,
  MAX_LIBRARY_SIZE,
  MAX_SLOTS_SIZE,
  SKIP_BONUS,
  createBattleState,
  createInitialRun,
  describeComboDisplay,
  forgetManual,
  formatIntent,
  fuseManuals,
  getRerollCost,
  getVisibleRumors,
  previewSequenceCombos,
  rerollDraftCards,
  rollDraftCards,
  stepBattle
} from './engine';
import { generateRandomSeedString } from './rng';
import type { BattleEvent, BattleState, ManualInstance, RunState } from './types';

type SpeedKey = 'slow' | 'medium' | 'fast';
const SPEED_MS: Record<SpeedKey, number> = {
  slow: 1250,
  medium: 650,
  fast: 260
};

interface FloatingItem {
  id: number;
  text: string;
  kind: NonNullable<BattleEvent['floatKind']>;
}

export default function App() {
  const [seedInput, setSeedInput] = useState<string>(() => generateRandomSeedString());
  const [run, setRun] = useState<RunState | null>(null);

  // Prep screen states
  const [fusePickUid, setFusePickUid] = useState<string | null>(null);
  const [dragPayload, setDragPayload] = useState<
    { from: 'library'; uid: string } | { from: 'slot'; index: number; uid: string } | null
  >(null);
  const [dragOverSlot, setDragOverSlot] = useState<number | null>(null);
  const [restNotice, setRestNotice] = useState<string | null>(null);

  // Battle screen states
  const [battle, setBattle] = useState<BattleState | null>(null);
  const [battleLogs, setBattleLogs] = useState<BattleEvent[]>([]);
  const [speed, setSpeed] = useState<SpeedKey>('medium');
  const [paused, setPaused] = useState<boolean>(false);
  const [playerFloats, setPlayerFloats] = useState<FloatingItem[]>([]);
  const [enemyFloats, setEnemyFloats] = useState<FloatingItem[]>([]);
  const [bannerText, setBannerText] = useState<string | null>(null);
  const floatIdRef = useRef(1);
  const logBoxRef = useRef<HTMLDivElement | null>(null);

  // Auto-scroll combat log
  useEffect(() => {
    if (logBoxRef.current) {
      logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
    }
  }, [battleLogs]);

  // Auto-advance battle timer
  useEffect(() => {
    if (!run || run.screen !== 'battle' || !battle) return;
    if (paused || battle.phase === 'victory' || battle.phase === 'defeat') return;
    const timer = window.setTimeout(() => {
      handleStepBattle();
    }, SPEED_MS[speed]);
    return () => window.clearTimeout(timer);
  });

  function pushFloats(events: BattleEvent[]) {
    const pNew: FloatingItem[] = [];
    const eNew: FloatingItem[] = [];
    let latestBanner: string | null = null;
    for (const ev of events) {
      if (!ev.floatText || !ev.floatTarget) continue;
      const item: FloatingItem = {
        id: floatIdRef.current++,
        text: ev.floatText,
        kind: ev.floatKind ?? 'dmg'
      };
      if (ev.floatTarget === 'player') pNew.push(item);
      else if (ev.floatTarget === 'enemy') eNew.push(item);
      else if (ev.floatTarget === 'banner') latestBanner = ev.floatText;
    }
    if (pNew.length > 0) setPlayerFloats((prev) => [...prev.slice(-4), ...pNew]);
    if (eNew.length > 0) setEnemyFloats((prev) => [...prev.slice(-4), ...eNew]);
    if (latestBanner) setBannerText(latestBanner);
  }

  function handleStartRun() {
    const newRun = createInitialRun(seedInput);
    setRun(newRun);
    setFusePickUid(null);
    setRestNotice(null);
  }

  function handleEnterCurrentNode() {
    if (!run) return;
    const node = DATA.chapter.nodes[run.nodeIndex];
    if (!node) return;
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
  }

  function handleLeaveRest() {
    if (!run) return;
    const completed = [...run.completedNodes];
    completed[run.nodeIndex] = true;
    setRun({
      ...run,
      completedNodes: completed,
      nodeIndex: run.nodeIndex + 1,
      screen: 'map'
    });
    setRestNotice(null);
  }

  function handleStartBattle() {
    if (!run) return;
    const initialBattle = createBattleState(run, run.nodeIndex);
    setBattle(initialBattle);
    setBattleLogs([]);
    setPlayerFloats([]);
    setEnemyFloats([]);
    setBannerText(null);
    setPaused(false);
    // 本场战斗开始后清除敌军警觉标记（已注入 initialBattle.enemy.alertBoost）
    setRun({
      ...run,
      enemyAlert: false,
      screen: 'battle'
    });
  }

  function handleStepBattle() {
    if (!run || !battle) return;
    if (battle.phase === 'victory' || battle.phase === 'defeat') return;
    const { nextState, nextRngState, events } = stepBattle(
      battle,
      run.rngState,
      run.discoveredCombos
    );
    setBattle(nextState);
    if (events.length > 0) {
      setBattleLogs((prev) => [...prev, ...events]);
      pushFloats(events);
    }
    // 同步 RNG 与新悟出绝学
    const mergedDiscovered = Array.from(
      new Set([...run.discoveredCombos, ...nextState.newlyDiscoveredCombos])
    );
    setRun((prev) =>
      prev
        ? {
            ...prev,
            rngState: nextRngState,
            discoveredCombos: mergedDiscovered
          }
        : prev
    );
  }

  function handleSkipBattle() {
    if (!run || !battle) return;
    let curBattle = battle;
    let curRng = run.rngState;
    const allEvents: BattleEvent[] = [];
    const discovered = new Set(run.discoveredCombos);

    let guard = 0;
    while (curBattle.phase !== 'victory' && curBattle.phase !== 'defeat' && guard < 500) {
      guard += 1;
      const res = stepBattle(curBattle, curRng, Array.from(discovered));
      curBattle = res.nextState;
      curRng = res.nextRngState;
      for (const c of curBattle.newlyDiscoveredCombos) discovered.add(c);
      allEvents.push(...res.events);
    }

    setBattle(curBattle);
    setBattleLogs((prev) => [...prev, ...allEvents]);
    setBannerText(curBattle.phase === 'victory' ? '胜 利' : '战 败');
    setRun({
      ...run,
      rngState: curRng,
      discoveredCombos: Array.from(discovered)
    });
  }

  function handleBattleContinueAfterWin() {
    if (!run || !battle || battle.phase !== 'victory') return;
    const node = DATA.chapter.nodes[run.nodeIndex];
    const reward = DATA.chapter.rewards[battle.rewardKind];
    const completed = [...run.completedNodes];
    completed[run.nodeIndex] = true;

    const newSlotsCount =
      battle.rewardKind === 'boss'
        ? Math.min(MAX_SLOTS_SIZE, run.slotsCount + DATA.chapter.rewards.boss.slot)
        : run.slotsCount;
    const newSlots = [...run.slots];
    while (newSlots.length < newSlotsCount) newSlots.push(null);

    const { cards, nextRngState } = rollDraftCards(
      reward.rarity_bonus,
      run.lockedCardId,
      run.rngState
    );

    setRun({
      ...run,
      rngState: nextRngState,
      hp: Math.max(1, battle.player.hp),
      gold: run.gold + reward.gold,
      wins: run.wins + 1,
      slotsCount: newSlotsCount,
      slots: newSlots,
      completedNodes: completed,
      draftCards: cards,
      draftRerolls: 0,
      draftRewardKind: battle.rewardKind,
      lastVictoryNodeKind: node.kind,
      screen: 'draft'
    });
    setBattle(null);
  }

  function handleReturnToTitleKeepSeed() {
    if (run) setSeedInput(run.seed);
    setRun(null);
    setBattle(null);
    setBattleLogs([]);
  }

  // ---- Prep & Library actions ----
  function equipManualToSlot(uid: string, targetSlot: number) {
    if (!run) return;
    const nextSlots = [...run.slots];
    const existingSlot = nextSlots.indexOf(uid);
    if (existingSlot === targetSlot) return;
    const displaced = nextSlots[targetSlot];
    nextSlots[targetSlot] = uid;
    if (existingSlot !== -1) {
      nextSlots[existingSlot] = displaced;
    }
    setRun({ ...run, slots: nextSlots });
  }

  function swapSlots(idxA: number, idxB: number) {
    if (!run || idxA === idxB) return;
    const nextSlots = [...run.slots];
    const tmp = nextSlots[idxA];
    nextSlots[idxA] = nextSlots[idxB];
    nextSlots[idxB] = tmp;
    setRun({ ...run, slots: nextSlots });
  }

  function unequipSlot(idx: number) {
    if (!run) return;
    const nextSlots = [...run.slots];
    nextSlots[idx] = null;
    setRun({ ...run, slots: nextSlots });
  }

  function quickEquip(uid: string) {
    if (!run) return;
    if (run.slots.includes(uid)) return;
    const emptyIdx = run.slots.findIndex((s) => s === null);
    if (emptyIdx !== -1) {
      equipManualToSlot(uid, emptyIdx);
    }
  }

  function handleFuseClick(uid: string) {
    if (!run) return;
    if (!fusePickUid) {
      setFusePickUid(uid);
      return;
    }
    if (fusePickUid === uid) {
      setFusePickUid(null);
      return;
    }
    const fused = fuseManuals(run, fusePickUid, uid);
    if (fused) {
      setRun(fused);
      setFusePickUid(null);
    } else {
      setFusePickUid(uid);
    }
  }

  function handleForget(uid: string) {
    if (!run) return;
    if (fusePickUid === uid) setFusePickUid(null);
    setRun(forgetManual(run, uid));
  }

  // ---- Draft actions ----
  function handlePickDraftCard(cardId: string) {
    if (!run) return;
    if (run.library.length >= MAX_LIBRARY_SIZE) return;
    const newInst: ManualInstance = {
      uid: `m_${run.nextUid}`,
      id: cardId,
      level: 1
    };
    const nextSlots = [...run.slots];
    const emptyIdx = nextSlots.findIndex((s) => s === null);
    if (emptyIdx !== -1) {
      nextSlots[emptyIdx] = newInst.uid;
    }
    const isBoss = run.lastVictoryNodeKind === 'boss';
    setRun({
      ...run,
      library: [...run.library, newInst],
      slots: nextSlots,
      nextUid: run.nextUid + 1,
      lockedCardId: run.lockedCardId === cardId ? null : run.lockedCardId,
      nodeIndex: isBoss ? run.nodeIndex : run.nodeIndex + 1,
      screen: isBoss ? 'victory' : 'map'
    });
  }

  function handleSkipDraft() {
    if (!run) return;
    const isBoss = run.lastVictoryNodeKind === 'boss';
    setRun({
      ...run,
      gold: run.gold + SKIP_BONUS,
      nodeIndex: isBoss ? run.nodeIndex : run.nodeIndex + 1,
      screen: isBoss ? 'victory' : 'map'
    });
  }

  function handleRerollDraft() {
    if (!run) return;
    const cost = getRerollCost(run.wins, run.draftRerolls);
    if (run.gold < cost) return;
    const reward = DATA.chapter.rewards[run.draftRewardKind];
    const { cards, nextRngState } = rerollDraftCards(
      run.draftCards,
      reward.rarity_bonus,
      run.rngState
    );
    const nextRerolls = run.draftRerolls + 1;
    setRun({
      ...run,
      gold: run.gold - cost,
      rngState: nextRngState,
      draftCards: cards,
      draftRerolls: nextRerolls,
      enemyAlert: run.enemyAlert || nextRerolls >= 2
    });
  }

  function handleToggleLockDraftCard(cardId: string) {
    if (!run) return;
    // 取消锁免费
    if (run.lockedCardId === cardId) {
      setRun({
        ...run,
        lockedCardId: null,
        draftCards: run.draftCards.map((c) => ({ ...c, locked: false }))
      });
      return;
    }
    if (run.gold < LOCK_COST) return;
    setRun({
      ...run,
      gold: run.gold - LOCK_COST,
      lockedCardId: cardId,
      draftCards: run.draftCards.map((c) => ({
        ...c,
        locked: c.id === cardId
      }))
    });
  }

  // Derived data for Prep
  const prepPreviewCombos = useMemo(() => {
    if (!run) return [];
    return previewSequenceCombos(run.slots, run.library);
  }, [run]);

  const rumors = useMemo(() => {
    if (!run) return [];
    return getVisibleRumors(run.library);
  }, [run]);

  // 1. 标题页
  if (!run) {
    return (
      <div className="app-shell">
        <div className="title-card">
          <h1 className="title-logo">武学套路</h1>
          <p className="title-sub">排秘籍顺序，打出连招与绝学</p>
          <div className="seed-row">
            <input
              type="text"
              value={seedInput}
              onChange={(e) => setSeedInput(e.target.value)}
              placeholder="输入种子"
              aria-label="随机种子"
            />
            <button onClick={() => setSeedInput(generateRandomSeedString())}>
              随机种子
            </button>
          </div>
          <button className="primary" style={{ width: '100%', padding: '12px' }} onClick={handleStartRun}>
            踏入风陵渡（开始）
          </button>
          <p style={{ marginTop: 18, fontSize: 12, color: 'var(--muted)' }}>
            确定性种子 RNG · 纯单机一章试玩 · 第 1 章：风陵渡（8 节点）
          </p>
        </div>
      </div>
    );
  }

  const libMap = new Map(run.library.map((m) => [m.uid, m]));
  const currentNode = DATA.chapter.nodes[run.nodeIndex];

  const TopHud = (
    <div className="hud-bar">
      <div className="hud-stats">
        <span className="hud-pill">🗺️ {DATA.chapter.name} ({Math.min(run.nodeIndex + 1, 8)}/8)</span>
        <span className="hud-pill">❤️ 生命 {run.hp}/{run.maxHp}</span>
        <span className="hud-pill">💧 内力上限 {run.maxQi}</span>
        <span className="hud-pill">🪙 银两 {run.gold}</span>
        <span className="hud-pill">📜 招式槽 {run.slotsCount}</span>
        <span className="hud-pill">✨ 已悟绝学 {run.discoveredCombos.length}/{DATA.combos.length}</span>
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, color: 'var(--muted)' }}>
        <span>种子: {run.seed}</span>
        <button onClick={handleReturnToTitleKeepSeed} style={{ padding: '4px 10px', fontSize: 12 }}>
          重开
        </button>
      </div>
    </div>
  );

  // 2. 关卡地图
  if (run.screen === 'map') {
    return (
      <div className="app-shell">
        {TopHud}
        {run.enemyAlert && (
          <div className="alert-banner">
            ⚠️ 敌军警觉：上一场抽卡重抽次数 ≥ 2，下一场战斗敌人所有攻击意图伤害 +2！
          </div>
        )}
        <div className="panel">
          <h3>第一章 · {DATA.chapter.name}</h3>
          <div className="map-track">
            {DATA.chapter.nodes.map((node, idx) => {
              const isDone = run.completedNodes[idx];
              const isCur = idx === run.nodeIndex;
              const statusCls = isDone ? 'done' : isCur ? 'current' : 'locked';
              const enemy = node.enemy ? DATA.enemies[node.enemy] : null;
              const icon = node.kind === 'rest' ? '🏮' : node.enemy ? ENEMY_EMOJI[node.enemy] : '⚔️';
              const kindLabel =
                node.kind === 'rest'
                  ? '客栈'
                  : node.kind === 'elite'
                  ? '精英'
                  : node.kind === 'boss'
                  ? '首领'
                  : '战斗';
              return (
                <div key={idx} className={`node-card ${statusCls}`}>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>第 {idx + 1} 站 · {kindLabel}</div>
                  <div style={{ fontSize: 28 }}>{icon}</div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>
                    {enemy ? enemy.name : '风陵客栈'}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                    {enemy ? `HP ${enemy.hp}` : '回复 40% 生命'}
                  </div>
                  {isDone && <span className="badge">已完成</span>}
                  {isCur && (
                    <button className="primary" style={{ marginTop: 4, width: '100%' }} onClick={handleEnterCurrentNode}>
                      前往
                    </button>
                  )}
                  {!isDone && !isCur && <span className="badge">未到达</span>}
                </div>
              );
            })}
          </div>
        </div>

        <div className="panel">
          <h3>江湖传闻与已悟绝学</h3>
          {run.discoveredCombos.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 13, color: '#fde68a', marginBottom: 6 }}>已悟绝学：</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {run.discoveredCombos.map((cid) => {
                  const c = COMBO_MAP[cid];
                  return (
                    <div key={cid} className="tag combo" style={{ borderRadius: 8, padding: '6px 10px' }}>
                      <strong>【{c.name}】</strong> {c.desc}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 6 }}>江湖传闻（持有配方 ≥ 2 本秘籍显现）：</div>
          {rumors.length === 0 ? (
            <div style={{ fontSize: 13, color: 'var(--muted)' }}>暂无传闻。</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {rumors.map((c) => (
                <div key={c.id} className="tag" style={{ borderRadius: 8, padding: '6px 10px' }}>
                  📜 {c.hint}
                  {run.discoveredCombos.includes(c.id) ? `（已悟：${c.name}）` : ''}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // 3. 套路编排（战斗前 / 客栈）
  if (run.screen === 'prep') {
    const isRest = currentNode?.kind === 'rest';
    const nextEnemyKey = currentNode?.enemy;
    const nextEnemy = nextEnemyKey ? DATA.enemies[nextEnemyKey] : null;
    const alertBonus = run.enemyAlert ? 2 : 0;

    // Group duplicates to show fuse hints
    const idCounts: Record<string, number> = {};
    for (const m of run.library) idCounts[m.id] = (idCounts[m.id] ?? 0) + 1;
    const meterCombo = DATA.combos.find((c) => c.type === 'meter')!;
    const meterDisplay = describeComboDisplay(meterCombo.id, run.discoveredCombos);

    return (
      <div className="app-shell">
        {TopHud}
        {restNotice && (
          <div className="banner-pop" style={{ borderColor: '#10b981', color: '#a7f3d0' }}>
            🏮 {restNotice}
          </div>
        )}
        {!isRest && run.enemyAlert && (
          <div className="alert-banner">
            ⚠️ 敌军警觉生效中：本场敌人所有攻击意图伤害 +2！
          </div>
        )}

        <div className="prep-grid">
          {/* 左侧：藏经阁 */}
          <div className="panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <h3 style={{ margin: 0 }}>藏经阁（{run.library.length}/{MAX_LIBRARY_SIZE}）</h3>
              {fusePickUid && (
                <span style={{ fontSize: 12, color: '#34d399' }}>
                  已选融合源，请点另一本同名秘籍（再点取消）
                </span>
              )}
            </div>
            <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 0 }}>
              拖拽秘籍到右侧招式槽，或点击「上阵」。同名两本可点击「融合」升阶（上限 Lv.3）；「遗忘」+{FORGET_REFUND} 银两。
            </p>
            <div className="manual-grid">
              {run.library.map((inst) => {
                const def = MANUAL_MAP[inst.id];
                const equippedIdx = run.slots.indexOf(inst.uid);
                const isEquipped = equippedIdx !== -1;
                const canFuse =
                  (idCounts[inst.id] ?? 0) >= 2 &&
                  inst.level < 3 &&
                  run.library.some(
                    (other) => other.uid !== inst.uid && other.id === inst.id && Math.max(other.level, inst.level) < 3
                  );
                const isFuseSelected = fusePickUid === inst.uid;
                return (
                  <div
                    key={inst.uid}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('text/plain', inst.uid); // Firefox 需要 setData 才能开始拖拽
                      setDragPayload({ from: 'library', uid: inst.uid });
                    }}
                    onDragEnd={() => {
                      setDragPayload(null);
                      setDragOverSlot(null);
                    }}
                    className={`manual-card rarity-${def.rarity} ${isEquipped ? 'equipped' : ''} ${
                      isFuseSelected ? 'selected-fuse' : ''
                    }`}
                  >
                    <div className="manual-head">
                      <span>
                        {STYLE_EMOJI[def.style]} {def.name}
                      </span>
                      <span className="badge">费 {def.cost}</span>
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                      <span className={`badge phase-${def.phase}`}>{DATA.labels.phase[def.phase]}</span>
                      <span className="badge">{DATA.labels.rarity[String(def.rarity)]}</span>
                      <span className="badge lv">Lv.{inst.level}</span>
                      {def.heavy && <span className="badge heavy">重击</span>}
                      {isEquipped && <span className="badge">槽{equippedIdx + 1}</span>}
                    </div>
                    <div style={{ fontSize: 12, color: '#d6cbbd', minHeight: 34 }}>{def.desc}</div>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {!isEquipped ? (
                        <button
                          style={{ padding: '4px 8px', fontSize: 12 }}
                          disabled={!run.slots.includes(null)}
                          onClick={() => quickEquip(inst.uid)}
                        >
                          上阵
                        </button>
                      ) : (
                        <button
                          style={{ padding: '4px 8px', fontSize: 12 }}
                          onClick={() => unequipSlot(equippedIdx)}
                        >
                          卸下
                        </button>
                      )}
                      {canFuse && (
                        <button
                          style={{ padding: '4px 8px', fontSize: 12, borderColor: '#10b981' }}
                          onClick={() => handleFuseClick(inst.uid)}
                        >
                          {isFuseSelected ? '取消融合' : '融合'}
                        </button>
                      )}
                      <button
                        className="danger"
                        style={{ padding: '4px 8px', fontSize: 12 }}
                        onClick={() => handleForget(inst.uid)}
                      >
                        遗忘(+{FORGET_REFUND})
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 右侧：招式槽 + 绝学预览 + 敌人情报 */}
          <div>
            <div className="panel">
              <h3>招式槽（1 → {run.slotsCount} 依次出招，可拖拽排序）</h3>
              <div
                className="slots-list"
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  // drop outside specific slot ignored
                }}
              >
                {run.slots.map((uid, idx) => {
                  const inst = uid ? libMap.get(uid) : null;
                  const def = inst ? MANUAL_MAP[inst.id] : null;
                  return (
                    <div
                      key={idx}
                      draggable={!!inst}
                      onDragStart={(e) => {
                        if (inst) e.dataTransfer.setData('text/plain', inst.uid); // Firefox 兼容
                        if (inst) setDragPayload({ from: 'slot', index: idx, uid: inst.uid });
                      }}
                      onDragEnd={() => {
                        setDragPayload(null);
                        setDragOverSlot(null);
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragOverSlot(idx);
                      }}
                      onDragLeave={() => setDragOverSlot(null)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOverSlot(null);
                        if (!dragPayload) return;
                        if (dragPayload.from === 'library') {
                          equipManualToSlot(dragPayload.uid, idx);
                        } else if (dragPayload.from === 'slot') {
                          swapSlots(dragPayload.index, idx);
                        }
                        setDragPayload(null);
                      }}
                      className={`slot-row ${inst ? 'filled' : ''} ${dragOverSlot === idx ? 'drag-over' : ''}`}
                    >
                      {inst && def ? (
                        <>
                          <div>
                            <div style={{ fontWeight: 700, fontSize: 14 }}>
                              {idx + 1}. {STYLE_EMOJI[def.style]} {def.name}{' '}
                              <span className="badge lv">Lv.{inst.level}</span>{' '}
                              <span className={`badge phase-${def.phase}`}>{DATA.labels.phase[def.phase]}</span>{' '}
                              <span className="badge">费 {def.cost}</span>
                            </div>
                            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 3 }}>{def.desc}</div>
                          </div>
                          <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                            <button
                              style={{ padding: '4px 7px', fontSize: 12 }}
                              disabled={idx === 0}
                              onClick={() => swapSlots(idx, idx - 1)}
                            >
                              ▲
                            </button>
                            <button
                              style={{ padding: '4px 7px', fontSize: 12 }}
                              disabled={idx === run.slots.length - 1}
                              onClick={() => swapSlots(idx, idx + 1)}
                            >
                              ▼
                            </button>
                            <button
                              style={{ padding: '4px 8px', fontSize: 12 }}
                              onClick={() => unequipSlot(idx)}
                            >
                              卸下
                            </button>
                          </div>
                        </>
                      ) : (
                        <span style={{ fontSize: 13, color: 'var(--muted)' }}>
                          {idx + 1}. 空槽（战斗中跳过，可拖入秘籍）
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="panel">
              <h3>绝学实时预览</h3>
              <div style={{ marginBottom: 10 }}>
                <div style={{ fontSize: 13, color: '#fde68a', marginBottom: 6 }}>
                  当前套路可触发的顺序绝学：
                </div>
                {prepPreviewCombos.length === 0 ? (
                  <div style={{ fontSize: 13, color: 'var(--muted)' }}>当前排列未构成顺序绝学。</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {prepPreviewCombos.map((c) => {
                      const info = describeComboDisplay(c.id, run.discoveredCombos);
                      return (
                        <div key={c.id} className="tag combo" style={{ borderRadius: 8, padding: '8px 10px' }}>
                          <div><strong>★ {info.name}</strong></div>
                          <div style={{ fontSize: 12, marginTop: 2 }}>{info.desc}</div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
                <div style={{ fontSize: 13, color: '#7dd3fc', marginBottom: 4 }}>
                  蓄势绝学：{meterDisplay.name}（战斗外累计：0）
                </div>
                {meterCombo.type === 'meter' && (
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                    {Object.entries(meterCombo.quotas).map(([id, req]) => (
                      <span key={id} style={{ marginRight: 12 }}>
                        {MANUAL_MAP[id].name} 0/{req}
                      </span>
                    ))}
                    <span>→ 释放：{MANUAL_MAP[meterCombo.release].name}</span>
                  </div>
                )}
              </div>
            </div>

            {nextEnemy && nextEnemyKey ? (
              <div className="panel">
                <h3>下战对手：{ENEMY_EMOJI[nextEnemyKey]} {nextEnemy.name}</h3>
                <div style={{ fontSize: 14, marginBottom: 8 }}>
                  生命：<strong>{nextEnemy.hp}</strong>
                  {nextEnemy.boss && <span className="badge heavy" style={{ marginLeft: 8 }}>首领 · 30% 点穴抵抗</span>}
                  {nextEnemy.elite && <span className="badge lv" style={{ marginLeft: 8 }}>精英</span>}
                </div>
                <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 12 }}>
                  意图循环：
                  {nextEnemy.intents
                    .map((it) => formatIntent(it, alertBonus, 0))
                    .join(' → ')}
                </div>
                <button className="primary" style={{ width: '100%', padding: '12px' }} onClick={handleStartBattle}>
                  开战！
                </button>
              </div>
            ) : (
              <div className="panel">
                <button className="primary" style={{ width: '100%', padding: '12px' }} onClick={handleLeaveRest}>
                  离开客栈（返回地图）
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 4. 自动战斗
  if (run.screen === 'battle' && battle) {
    const nextIntent = battle.enemy.intents[battle.enemy.intentIndex];
    const meterCombo = DATA.combos.find((c) => c.type === 'meter')!;
    const meterDisplay = describeComboDisplay(meterCombo.id, run.discoveredCombos);
    const meterProg = battle.meterProgress[meterCombo.id] ?? {};
    const meterFull =
      meterCombo.type === 'meter' &&
      Object.entries(meterCombo.quotas).every(([k, req]) => (meterProg[k] ?? 0) >= req);

    return (
      <div className="app-shell">
        {TopHud}
        {bannerText && <div className="banner-pop">{bannerText}</div>}

        <div className="arena">
          {/* 主角 */}
          <div className="fighter-card">
            <div className="float-layer">
              {playerFloats.map((f) => (
                <div key={f.id} className={`float-pop ${f.kind}`}>{f.text}</div>
              ))}
            </div>
            <div className="fighter-title">
              <span>🥋 少侠</span>
              <span style={{ fontSize: 13, color: 'var(--muted)' }}>第 {battle.turn} / 20 回合</span>
            </div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>
              生命：{battle.player.hp} / {battle.player.maxHp}
            </div>
            <div className="bar-wrap">
              <div
                className="bar-fill-hp"
                style={{ width: `${(battle.player.hp / battle.player.maxHp) * 100}%` }}
              />
            </div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>
              内力：{battle.player.qi} / {battle.player.maxQi}
            </div>
            <div className="bar-wrap">
              <div
                className="bar-fill-qi"
                style={{ width: `${(battle.player.qi / battle.player.maxQi) * 100}%` }}
              />
            </div>
            <div className="status-row">
              <span className="tag shield">🛡️ 护体 {battle.player.shield}</span>
              <span className="tag combo">🔥 连击 {battle.player.combo}</span>
              {battle.player.focus && <span className="tag focus">✨ 凝神(+50%)</span>}
            </div>
          </div>

          {/* 敌人 */}
          <div className="fighter-card">
            <div className="float-layer">
              {enemyFloats.map((f) => (
                <div key={f.id} className={`float-pop ${f.kind}`}>{f.text}</div>
              ))}
            </div>
            <div className="fighter-title">
              <span>{ENEMY_EMOJI[battle.enemy.id]} {battle.enemy.name}</span>
              <span className="tag intent">
                下个意图：{formatIntent(nextIntent, battle.enemy.alertBoost, battle.enemy.chargeMult)}
              </span>
            </div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>
              生命：{battle.enemy.hp} / {battle.enemy.maxHp}
            </div>
            <div className="bar-wrap">
              <div
                className="bar-fill-hp"
                style={{ width: `${(battle.enemy.hp / battle.enemy.maxHp) * 100}%` }}
              />
            </div>
            <div className="status-row">
              <span className="tag shield">🛡️ 护体 {battle.enemy.shield}</span>
              <span className="tag poxian">💥 破绽 {battle.enemy.poxian}</span>
              {battle.enemy.dianxueLayers.length > 0 && (
                <span className="tag dianxue">
                  👆 点穴 ×{battle.enemy.dianxueLayers.length}（{battle.enemy.dianxueLayers.map((t) => (t === 1 ? '完整' : '弱化')).join('/')}）
                </span>
              )}
              {battle.enemy.dianxueAppliedCount >= 2 && (
                <span className="tag closed">🚫 穴道已闭</span>
              )}
              {battle.enemy.chargeMult > 0 && (
                <span className="tag intent">🔥 蓄力 ×{battle.enemy.chargeMult}</span>
              )}
            </div>
          </div>
        </div>

        {/* 蓄势绝学气槽 */}
        {meterCombo.type === 'meter' && (
          <div className="panel" style={{ padding: '10px 14px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', fontSize: 13 }}>
              <strong>⚡ 蓄势气槽（{meterDisplay.name}）：</strong>
              {Object.entries(meterCombo.quotas).map(([id, req]) => (
                <span key={id} className="tag">
                  {MANUAL_MAP[id].name}：{meterProg[id] ?? 0} / {req}
                </span>
              ))}
              <span className={`tag ${meterFull ? 'combo' : ''}`}>
                {meterFull
                  ? `✅ 气槽已满！下次打出「${MANUAL_MAP[meterCombo.release].name}」释放`
                  : `释放招式：${MANUAL_MAP[meterCombo.release].name}`}
              </span>
            </div>
          </div>
        )}

        {/* 套路执行条 */}
        <div className="battle-slots">
          {battle.slots.map((inst, idx) => {
            const def = inst ? MANUAL_MAP[inst.id] : null;
            const isActive = battle.activeSlotIndex === idx;
            return (
              <div
                key={idx}
                className={`battle-slot ${!inst ? 'empty' : ''} ${isActive ? 'active' : ''}`}
              >
                {inst && def ? (
                  <>
                    <div style={{ fontWeight: 700 }}>
                      {idx + 1}. {STYLE_EMOJI[def.style]} {def.name}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                      {DATA.labels.phase[def.phase]} · 费 {def.cost} · Lv.{inst.level}
                    </div>
                  </>
                ) : (
                  <div>{idx + 1}. 空槽</div>
                )}
              </div>
            );
          })}
        </div>

        {/* 播控与结算 */}
        <div className="controls-bar">
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {(['slow', 'medium', 'fast'] as SpeedKey[]).map((k) => (
              <button
                key={k}
                className={speed === k ? 'active-pill' : ''}
                onClick={() => setSpeed(k)}
              >
                {k === 'slow' ? '慢速' : k === 'medium' ? '中速' : '快速'}
              </button>
            ))}
            <button
              onClick={() => setPaused((p) => !p)}
              disabled={battle.phase === 'victory' || battle.phase === 'defeat'}
            >
              {paused ? '继续播放' : '暂停'}
            </button>
            <button
              onClick={handleStepBattle}
              disabled={battle.phase === 'victory' || battle.phase === 'defeat'}
            >
              下一步
            </button>
            <button
              onClick={handleSkipBattle}
              disabled={battle.phase === 'victory' || battle.phase === 'defeat'}
            >
              跳过战斗
            </button>
          </div>

          <div>
            {battle.phase === 'victory' && (
              <button className="primary" onClick={handleBattleContinueAfterWin}>
                胜利！继续领赏 →
              </button>
            )}
            {battle.phase === 'defeat' && (
              <button className="danger" onClick={handleReturnToTitleKeepSeed}>
                战败（{battle.defeatReason}）· 返回标题
              </button>
            )}
          </div>
        </div>

        {/* 战斗日志 */}
        <div className="log-box" ref={logBoxRef}>
          {battleLogs.length === 0 ? (
            <div style={{ color: 'var(--muted)' }}>战斗开始，准备出招……</div>
          ) : (
            battleLogs.map((ev, i) => (
              <div key={i} className={`log-line ${ev.type}`}>
                {ev.text}
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  // 5. 局后抽卡
  if (run.screen === 'draft') {
    const rerollCost = getRerollCost(run.wins, run.draftRerolls);
    const isLibraryFull = run.library.length >= MAX_LIBRARY_SIZE;
    const idCounts: Record<string, number> = {};
    for (const m of run.library) idCounts[m.id] = (idCounts[m.id] ?? 0) + 1;

    return (
      <div className="app-shell">
        {TopHud}
        <div className="panel">
          <h3>战后研习秘籍（三选一）</h3>
          {run.draftRerolls >= 2 && (
            <div className="alert-banner">
              ⚠️ 本界面已重抽 ≥ 2 次，已触发「敌军警觉」（下一场战斗敌人攻击伤害 +2）！
            </div>
          )}
          {isLibraryFull && (
            <div className="alert-banner">
              藏经阁已满（{run.library.length}/{MAX_LIBRARY_SIZE}），请在下方遗忘或融合后再选取新秘籍，或直接跳过。
            </div>
          )}

          <div className="draft-grid">
            {run.draftCards.map((card) => {
              const def = MANUAL_MAP[card.id];
              return (
                <div
                  key={card.id}
                  className={`draft-card rarity-${def.rarity} ${card.locked ? 'locked-card' : ''}`}
                >
                  <div>
                    <div className="manual-head" style={{ fontSize: 16 }}>
                      <span>{STYLE_EMOJI[def.style]} {def.name}</span>
                      <span className="badge">费 {def.cost}</span>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '8px 0' }}>
                      <span className={`badge phase-${def.phase}`}>{DATA.labels.phase[def.phase]}</span>
                      <span className="badge">{DATA.labels.rarity[String(def.rarity)]}</span>
                      <span className="badge">{DATA.labels.style[def.style]}</span>
                      {def.heavy && <span className="badge heavy">重击</span>}
                      {card.locked && <span className="badge lv">已锁定</span>}
                    </div>
                    <p style={{ fontSize: 13, color: '#e7dccb', margin: 0 }}>{def.desc}</p>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <button
                      className="primary"
                      disabled={isLibraryFull}
                      onClick={() => handlePickDraftCard(card.id)}
                    >
                      收入藏经阁
                    </button>
                    <button
                      disabled={!card.locked && run.gold < LOCK_COST}
                      onClick={() => handleToggleLockDraftCard(card.id)}
                    >
                      {card.locked ? '取消锁定（免费）' : `锁定（${LOCK_COST} 银两）`}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'space-between' }}>
            <button
              disabled={run.gold < rerollCost}
              onClick={handleRerollDraft}
            >
              🔄 重抽未锁定（{rerollCost} 银两 · 本次已重抽 {run.draftRerolls} 次）
            </button>
            <button onClick={handleSkipDraft}>
              跳过选卡（+{SKIP_BONUS} 银两）
            </button>
          </div>
        </div>

        {/* 抽卡界面内快速整理藏经阁（满 8 本时可直接遗忘/融合） */}
        <div className="panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>藏经阁管理（{run.library.length}/{MAX_LIBRARY_SIZE}）</h3>
            {fusePickUid && (
              <span style={{ fontSize: 12, color: '#34d399' }}>已选融合源，请点另一本同名秘籍</span>
            )}
          </div>
          <div className="manual-grid">
            {run.library.map((inst) => {
              const def = MANUAL_MAP[inst.id];
              const canFuse =
                (idCounts[inst.id] ?? 0) >= 2 &&
                inst.level < 3 &&
                run.library.some(
                  (other) => other.uid !== inst.uid && other.id === inst.id && Math.max(other.level, inst.level) < 3
                );
              return (
                <div
                  key={inst.uid}
                  className={`manual-card rarity-${def.rarity} ${
                    fusePickUid === inst.uid ? 'selected-fuse' : ''
                  }`}
                >
                  <div className="manual-head">
                    <span>{STYLE_EMOJI[def.style]} {def.name}</span>
                    <span className="badge lv">Lv.{inst.level}</span>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>{def.desc}</div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {canFuse && (
                      <button
                        style={{ padding: '4px 8px', fontSize: 12, borderColor: '#10b981' }}
                        onClick={() => handleFuseClick(inst.uid)}
                      >
                        {fusePickUid === inst.uid ? '取消' : '融合'}
                      </button>
                    )}
                    <button
                      className="danger"
                      style={{ padding: '4px 8px', fontSize: 12 }}
                      onClick={() => handleForget(inst.uid)}
                    >
                      遗忘(+{FORGET_REFUND})
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // 6. 通关页
  return (
    <div className="app-shell">
      <div className="title-card" style={{ maxWidth: 640 }}>
        <h1 className="title-logo" style={{ fontSize: 34, letterSpacing: 3 }}>风陵渡 · 通关</h1>
        <p className="title-sub">金刀寨主伏诛，第一章《风陵渡》圆满收官！</p>
        <div style={{ display: 'flex', justifyContent: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 20 }}>
          <span className="hud-pill">🎲 种子：{run.seed}</span>
          <span className="hud-pill">❤️ 剩余生命：{run.hp}/{run.maxHp}</span>
          <span className="hud-pill">🪙 银两：{run.gold}</span>
          <span className="hud-pill">📜 招式槽：{run.slotsCount}</span>
        </div>

        <div className="panel" style={{ textAlign: 'left' }}>
          <h3>本局已悟绝学（{run.discoveredCombos.length}/{DATA.combos.length}）</h3>
          {run.discoveredCombos.length === 0 ? (
            <p style={{ fontSize: 13, color: 'var(--muted)', margin: 0 }}>本局未曾悟出绝学，纯凭基础招式破关！</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {run.discoveredCombos.map((cid) => {
                const c = COMBO_MAP[cid];
                return (
                  <div key={cid} className="tag combo" style={{ borderRadius: 8, padding: '8px 10px' }}>
                    <strong>★ {c.name}</strong>：{c.desc}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <button className="primary" style={{ width: '100%', padding: '12px' }} onClick={handleReturnToTitleKeepSeed}>
          返回标题，再开一局
        </button>
      </div>
    </div>
  );
}
