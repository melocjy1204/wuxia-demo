import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { COMBO_MAP, DATA, MANUAL_MAP, STYLE_EMOJI } from './data';
import {
  BAG_PAGE_SIZE,
  FORGET_REFUND,
  LOCK_COST,
  MAX_LIBRARY_SIZE,
  ROUTE_ROWS,
  SKIP_BONUS,
  afterDraft,
  canPlace,
  describeComboDisplay,
  forgetManual,
  fuseManuals,
  getNodeStage,
  getRarityChanceForShopLevel,
  getRerollCost,
  getShopUpgradeCost,
  getTrueFormChance,
  getVisibleRumors,
  insertIntoSlots,
  moveSlot,
  pickDraftCard,
  previewSequenceCombos,
  refreshShop,
  stageWaves,
  upgradeShop
} from './engine';
import { useHeldItem, type HeldOrigin, type HeldTarget } from './useHeldItem';
import type { ManualDef, ManualInstance, RouteNode, RouteNodeKind, RunState, School, SlotType } from './types';

/**
 * 营地（≈ Dwarves 大厅 + 底部功能图标栏 NavigationPanel）：一个页面只做一件事，
 * 底部按钮切换页面。页面：套路 / 藏经阁 / 合成 / 路线 / 秘闻。
 */
export type HubTab = 'routine' | 'shop' | 'forge' | 'route' | 'codex';

export const HUB_TABS: Array<{ id: HubTab; icon: string; label: string; key: string }> = [
  { id: 'routine', icon: '⚔️', label: '套路', key: '1' },
  { id: 'shop', icon: '📚', label: '藏经阁', key: '2' },
  { id: 'forge', icon: '🔥', label: '合成', key: '3' },
  { id: 'route', icon: '🗺️', label: '路线', key: '4' },
  { id: 'codex', icon: '📜', label: '秘闻', key: '5' }
];

type SetRun = (fn: (r: RunState) => RunState) => void;

let suppressClickUntil = 0;
/**
 * 按钮：在 pointerup 时触发（同一按钮上按下 + 抬起），随后的 click 被吞掉；键盘回车仍走 click。
 * 原因：手机上刚拖完一本秘籍，浏览器常把紧接着的第一次轻点当作「结束手势」而不发 click，
 * 表现为「翻页 / 合成要点两下」。
 */
function TapButton({ onClick, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const downRef = React.useRef(false);
  return (
    <button
      {...rest}
      onPointerDown={(e) => {
        downRef.current = e.button === 0;
      }}
      onPointerLeave={() => (downRef.current = false)}
      onPointerUp={(e) => {
        if (!downRef.current) return;
        downRef.current = false;
        if (e.currentTarget.disabled) return;
        suppressClickUntil = performance.now() + 600;
        onClick?.(e as unknown as React.MouseEvent<HTMLButtonElement>);
      }}
      onClick={(e) => {
        if (performance.now() < suppressClickUntil) return;
        onClick?.(e);
      }}
    />
  );
}

export interface HubProps {
  run: RunState;
  setRun: SetRun;
  hud: React.ReactNode;
  tab: HubTab;
  setTab: (t: HubTab) => void;
  onEnterNode: (nodeId: string) => void;
  notice: string | null;
}

export const KIND_LABEL: Record<RouteNodeKind, string> = { fight: '副本', elite: '精英副本', rest: '客栈', event: '奇遇', boss: '终局' };
export const KIND_ICON: Record<RouteNodeKind, string> = { fight: '⚔️', elite: '💀', rest: '🏮', event: '❓', boss: '👑' };

export function SchoolChip({ school, long }: { school: School | null; long?: boolean }) {
  if (!school) return <span className="school-chip none">不偏</span>;
  const s = DATA.schools[school];
  return (
    <span className={`school-chip s-${school}`} style={{ borderColor: s.color, color: s.color }}>
      {s.name}·{s.tag}{long ? <small> {s.desc}</small> : null}
    </span>
  );
}

export function Hub({ run, setRun, hud, tab, setTab, onEnterNode, notice }: HubProps) {
  const libMap = useMemo(() => new Map(run.library.map((m) => [m.uid, m])), [run.library]);
  // 合成炉：两格材料 + 一格散功（存 uid；秘籍仍在背包里，只是暂放炉上）
  const [forge, setForge] = useState<Array<string | null>>([null, null, null]);
  const [forgeMsg, setForgeMsg] = useState<string | null>(null);

  // 炉上的秘籍若已不存在（被合成/遗忘/上阵），自动清掉
  useEffect(() => {
    setForge((f) => f.map((u) => (u && libMap.has(u) && !run.slots.includes(u) ? u : null)));
  }, [libMap, run.slots]);

  const onPlace = (origin: HeldOrigin, target: HeldTarget): boolean => {
    if (target.kind === 'forge') {
      if (origin.from === 'slot') return false;
      setForge((f) => {
        const next = f.map((u) => (u === origin.uid ? null : u));
        next[target.index] = origin.uid;
        return next;
      });
      return true;
    }
    if (target.kind === 'bag') {
      if (origin.from === 'bag') return false; // 背包点背包 = 改拿另一本
      if (origin.from === 'forge') {
        setForge((f) => f.map((u) => (u === origin.uid ? null : u)));
        return true;
      }
      setRun((r) => {
        const next = [...r.slots];
        next[origin.index] = null;
        return { ...r, slots: next };
      });
      return true;
    }
    // 放到套路槽
    const inst = libMap.get(origin.uid);
    if (!inst || !canPlace(inst.id, target.index)) return false;
    if (origin.from === 'slot') {
      if (origin.index === target.index) return false;
      setRun((r) => ({ ...r, slots: moveSlot(r.slots, origin.index, target.index) }));
      return true;
    }
    setRun((r) => ({ ...r, slots: insertIntoSlots(r.slots, r.library, origin.uid, target.index) }));
    return true;
  };

  const heldApi = useHeldItem(onPlace);
  const { held, clear } = heldApi;

  // 切页时放下手上的东西
  useEffect(() => clear(), [tab, clear]);

  // 快捷键 1–5（≈ UISymbolNavigation 的热键）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest('input, textarea')) return;
      const t = HUB_TABS.find((x) => x.key === e.key);
      if (t) setTab(t.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setTab]);

  const heldInst = held ? libMap.get(held.origin.uid) ?? null : null;
  const heldDef = heldInst ? MANUAL_MAP[heldInst.id] : null;
  const pending = run.draftCards.length ? 1 + run.draftQueue.length : 0;

  let page: React.ReactNode;
  if (tab === 'routine') page = <RoutinePage run={run} libMap={libMap} api={heldApi} />;
  else if (tab === 'shop') page = <ShopPage run={run} setRun={setRun} />;
  else if (tab === 'forge') page = <ForgePage run={run} setRun={setRun} libMap={libMap} api={heldApi} forge={forge} setForge={setForge} msg={forgeMsg} setMsg={setForgeMsg} />;
  else if (tab === 'route') page = <RoutePage run={run} onEnterNode={onEnterNode} goTab={setTab} />;
  else page = <CodexPage run={run} />;

  return (
    <div className={`screen prep-screen hub-screen tab-${tab} ${held ? 'holding' : ''}`} {...heldApi.rootProps}>
      {hud}
      {notice && <div className="hub-notice">{notice}</div>}
      <div className="hub-page" data-page={tab}>{page}</div>
      <nav className="hub-nav" aria-label="营地功能">
        {HUB_TABS.map((t) => {
          const badge = t.id === 'shop' && pending ? String(pending) : t.id === 'route' && !pending ? '!' : '';
          return (
            <TapButton
              key={t.id}
              className={`nav-btn ${tab === t.id ? 'active' : ''}`}
              data-tab={t.id}
              onClick={() => setTab(t.id)}
              title={`${t.label}（快捷键 ${t.key}）`}
            >
              <span className="nav-icon">{t.icon}</span>
              <span className="nav-label">{t.label}</span>
              {badge && <span className="nav-badge">{badge}</span>}
            </TapButton>
          );
        })}
      </nav>
      {held && held.dragging && heldDef &&
        createPortal(
          <div className={`held-ghost rarity-${heldDef.rarity}`} style={{ left: held.x, top: held.y }}>
            <span className="hg-icon">{STYLE_EMOJI[heldDef.style]}</span>
            <span>{heldDef.name}{heldInst?.trueForm ? ' · 真传' : ''}</span>
          </div>,
          document.body
        )}
    </div>
  );
}

type HeldApi = ReturnType<typeof useHeldItem>;

// ======================= 背包格子（固定格、分页，不滚动） =======================

type BagFilter = 'all' | SlotType;
const FILTERS: Array<{ id: BagFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'move', label: '招式' },
  { id: 'neigong', label: '内功' },
  { id: 'qinggong', label: '轻功' }
];

function ManualFace({ inst, def, compact }: { inst: ManualInstance; def: ManualDef; compact?: boolean }) {
  return (
    <>
      <div className="mf-top">
        <span className={`mf-type slot-${def.slot}`}>{def.slot === 'move' ? DATA.labels.phase[def.phase] : DATA.labels.slot[def.slot]}</span>
        <span className="mf-lv">Lv.{inst.level}</span>
      </div>
      <div className="mf-icon">{STYLE_EMOJI[def.style]}</div>
      <div className="mf-name">{def.name}</div>
      {!compact && <div className="mf-sub">{def.slot === 'move' ? `费${def.cost}` : ''}{def.heavy ? ' · 重击' : ''}</div>}
      {inst.trueForm && <span className="mf-true">真传</span>}
    </>
  );
}

function BagGrid({
  run,
  api,
  filter,
  setFilter,
  exclude,
  mark,
  title
}: {
  run: RunState;
  api: HeldApi;
  filter: BagFilter;
  setFilter: (f: BagFilter) => void;
  exclude?: Set<string>;
  mark?: (inst: ManualInstance) => string | null;
  title: string;
}) {
  const [page, setPage] = useState(0);
  const items = run.library.filter((m) => !run.slots.includes(m.uid) && (filter === 'all' || MANUAL_MAP[m.id].slot === filter));
  const pages = Math.max(1, Math.ceil(items.length / BAG_PAGE_SIZE));
  const cur = Math.min(page, pages - 1);
  const shown = items.slice(cur * BAG_PAGE_SIZE, cur * BAG_PAGE_SIZE + BAG_PAGE_SIZE);
  const cells = Array.from({ length: BAG_PAGE_SIZE }, (_, i) => shown[i] ?? null);
  const { held } = api;
  const overBag = held?.dragging && held.over?.kind === 'bag' && held.origin.from !== 'bag';
  const wantBag = held && held.origin.from !== 'bag';
  return (
    <div className={`bag-panel ${overBag ? 'drag-over' : ''} ${wantBag ? 'want-drop' : ''}`} data-drop-bag="" {...api.targetProps({ kind: 'bag' })}>
      <div className="bag-head">
        <span className="bag-title">{title} <small>{run.library.length}/{MAX_LIBRARY_SIZE}</small></span>
        <div className="bag-filters">
          {FILTERS.map((f) => (
            <TapButton key={f.id} className={`filter-btn ${filter === f.id ? 'active' : ''}`} onClick={() => { setFilter(f.id); setPage(0); }}>
              {f.label}
            </TapButton>
          ))}
        </div>
        <div className="bag-pager">
          <TapButton className="pager-btn" disabled={cur <= 0} onClick={() => setPage(cur - 1)} aria-label="上一页">‹</TapButton>
          <span className="pager-num">{cur + 1}/{pages}</span>
          <TapButton className="pager-btn" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)} aria-label="下一页">›</TapButton>
        </div>
      </div>
      <div className="bag-grid">
        {cells.map((inst, i) => {
          if (!inst) return <div key={`e${i}`} className="bag-cell empty" />;
          const def = MANUAL_MAP[inst.id];
          const isHeld = held?.origin.uid === inst.uid;
          const inForge = exclude?.has(inst.uid);
          const m = mark?.(inst);
          return (
            <div
              key={inst.uid}
              data-bag-uid={inst.uid}
              className={`bag-cell filled rarity-${def.rarity} ${inst.trueForm ? 'true-form' : ''} ${isHeld ? 'held' : ''} ${inForge ? 'in-forge' : ''} ${m ? 'marked' : ''}`}
              title={`${def.name}${inst.trueForm ? ' · 真传' : ''}：${def.desc}`}
              {...api.pickProps({ from: 'bag', uid: inst.uid }, { kind: 'bag' })}
            >
              <ManualFace inst={inst} def={def} compact />
              {m && <span className="cell-mark">{m}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function HeldInfo({ run, api, libMap, fallback }: { run: RunState; api: HeldApi; libMap: Map<string, ManualInstance>; fallback: string }) {
  const inst = api.held ? libMap.get(api.held.origin.uid) : null;
  const def = inst ? MANUAL_MAP[inst.id] : null;
  return (
    <div className={`held-info ${inst ? 'on' : ''}`}>
      {inst && def ? (
        <>
          <b>{STYLE_EMOJI[def.style]} {def.name}</b>
          {inst.trueForm && <span className="badge zhenchuan">真传</span>}
          <span className="badge lv">Lv.{inst.level}</span>
          <SchoolChip school={def.school} />
          <span className="hi-desc">{def.desc}{inst.trueForm ? ' 真传功力额外 +50%。' : ''}</span>
        </>
      ) : (
        <span className="muted">{fallback}{run.library.length === 0 ? ' · 背包还是空的，先去「藏经阁」领秘籍。' : ''}</span>
      )}
    </div>
  );
}

// ======================= 套路页 =======================

function RoutinePage({ run, libMap, api }: { run: RunState; libMap: Map<string, ManualInstance>; api: HeldApi }) {
  const [filter, setFilter] = useState<BagFilter>('all');
  const { held } = api;
  const heldId = held ? libMap.get(held.origin.uid)?.id : undefined;
  const combos = previewSequenceCombos(run.slots, run.library);
  const meter = DATA.combos.find((c) => c.type === 'meter');
  const meterInfo = meter ? describeComboDisplay(meter.id, run.discoveredCombos) : null;
  return (
    <div className="page routine-page">
      <div className="page-head">
        <h2>武学套路</h2>
        <span className="hint">点一下拿起，再点槽放下；也可直接拖。拖回背包 = 卸下。招式 1→6 循环出招，内功 / 轻功为被动。</span>
      </div>
      <div className="slot-bar">
        {run.slots.map((uid, idx) => {
          const inst = uid ? libMap.get(uid) : null;
          const def = inst ? MANUAL_MAP[inst.id] : null;
          const layout = DATA.slots[idx];
          const type = layout.type;
          const valid = heldId ? canPlace(heldId, idx) : false;
          const over = held?.dragging && held.over?.kind === 'slot' && held.over.index === idx;
          const isHeld = !!inst && held?.origin.uid === inst.uid;
          const cls = [
            'slot-cell',
            `slot-${type}`,
            inst ? 'filled' : 'empty',
            def ? `phase-${def.phase}` : '',
            held && !isHeld ? (valid ? 'can-drop' : 'dim') : '',
            over ? (valid ? 'drag-over' : 'drag-bad') : '',
            isHeld ? 'held' : '',
            inst?.trueForm ? 'true-form' : ''
          ].join(' ');
          const props = inst
            ? api.pickProps({ from: 'slot', index: idx, uid: inst.uid }, { kind: 'slot', index: idx })
            : api.targetProps({ kind: 'slot', index: idx });
          return (
            <div key={idx} className={cls} data-drop-slot={idx} data-slot={idx} data-type={type} {...props}>
              <div className="sc-idx">{type === 'move' ? `招式 ${idx + 1}` : DATA.labels.slot[type]}</div>
              {inst && def ? (
                <div className="sc-body">
                  <ManualFace inst={inst} def={def} />
                </div>
              ) : (
                <div className="sc-empty">{type === 'move' ? '空招式槽' : `空${DATA.labels.slot[type]}槽`}</div>
              )}
            </div>
          );
        })}
      </div>
      <div className="combo-strip">
        <span className="cs-title">绝学预览</span>
        {combos.length === 0 ? <span className="muted">当前排列未构成顺序绝学</span> : combos.map((c) => <span key={c.id} className="cs-item">★ {describeComboDisplay(c.id, run.discoveredCombos).name}</span>)}
        {meter && meter.type === 'meter' && meterInfo && (
          <span className="cs-meter">⚡ 蓄势 {meterInfo.name}：{Object.entries(meter.quotas).map(([id, n]) => `${MANUAL_MAP[id].name}×${n}`).join('、')} → {MANUAL_MAP[meter.release].name}</span>
        )}
      </div>
      <HeldInfo run={run} api={api} libMap={libMap} fallback="拿起一本秘籍可看详情；能放的槽会亮起。" />
      <BagGrid run={run} api={api} filter={filter} setFilter={setFilter} title="背包" />
    </div>
  );
}

// ======================= 藏经阁页 =======================

function ShopPage({ run, setRun }: { run: RunState; setRun: SetRun }) {
  const has = run.draftCards.length > 0;
  const rerollCost = getRerollCost(run.wins);
  const upgradeCost = getShopUpgradeCost(run.shopLevel);
  const maxed = run.shopLevel >= DATA.shop.maxLevel;
  const reward = DATA.chapter.rewards[run.draftRewardKind];
  const oddsLevel = run.shopLevel + (has ? reward.rarity_bonus ?? 0 : 0);
  const odds = getRarityChanceForShopLevel(oddsLevel);
  const trueOdds = Math.round(getTrueFormChance(oddsLevel) * 100);
  const full = run.library.length >= MAX_LIBRARY_SIZE;
  const startRound = run.draftRewardKind === 'start' ? (run.draftQueue[0] === 'start' ? 1 : 2) : 0;
  const kindText: Record<string, string> = { start: `初入江湖 · 第 ${startRound} / 2 次选功`, boss: '关底研习', elite: '精英战利品', event: '奇遇所得' };
  const pick = (id: string) => setRun((r) => (r.library.length >= MAX_LIBRARY_SIZE ? r : pickDraftCard(r, id)));
  const skip = () => setRun((r) => afterDraft({ ...r, gold: r.gold + SKIP_BONUS }));
  const toggleLock = (id: string) =>
    setRun((r) => {
      if (r.lockedCardId === id) return { ...r, lockedCardId: null, draftCards: r.draftCards.map((c) => ({ ...c, locked: false })) };
      if (r.gold < LOCK_COST) return r;
      return { ...r, gold: r.gold - LOCK_COST, lockedCardId: id, draftCards: r.draftCards.map((c) => ({ ...c, locked: c.id === id })) };
    });
  return (
    <div className="page shop-page draft-screen">
      <div className="page-head">
        <h2>藏经阁 · 三选一</h2>
        <span className="hint">
          {has ? <>{kindText[run.draftRewardKind]} · 选一本收入背包{run.draftQueue.length ? ` · 之后还有 ${run.draftQueue.length} 次` : ''}</> : '暂无待领取的研习：打完副本或遇到奇遇后在这里三选一。可先提升藏经阁。'}
        </span>
      </div>
      <div className="shop-info">
        <span className="shop-odds">藏经阁 Lv.{run.shopLevel}{has && reward.rarity_bonus ? `（本轮有效 ${oddsLevel}）` : ''} · 良品 {odds.liang - odds.shang}% · 上品 {odds.shang}% · 真传 {trueOdds}%</span>
        <span className="shop-bias">流派倾向 <SchoolChip school={run.draftRewardKind === 'start' ? null : run.school} long /></span>
      </div>
      {full && has && <div className="alert-strip">背包已满（{run.library.length}/{MAX_LIBRARY_SIZE}），先去「合成」页合成或散功，或跳过。</div>}
      <div className="shop-body">
        <div className="draft-row">
          {has ? (
            run.draftCards.map((card, i) => {
              const def = MANUAL_MAP[card.id];
              const biased = run.draftRewardKind !== 'start' && run.school && def.school === run.school;
              return (
                <div key={`${card.id}-${!!card.trueForm}-${run.draftRerolls}-${i}`} className={`draft-card rarity-${def.rarity} ${card.locked ? 'locked-card' : ''} ${card.trueForm ? 'true-form' : ''}`} style={{ animationDelay: `${60 + i * 90}ms` }}>
                  <div className="dc-banner">{DATA.labels.rarity[String(def.rarity)]}</div>
                  <div className="dc-style">{STYLE_EMOJI[def.style]}</div>
                  <div className="dc-name">{def.name}{card.trueForm && <span className="badge zhenchuan">真传</span>}</div>
                  <div className="badges center">
                    <span className={`badge slot-${def.slot}`}>{DATA.labels.slot[def.slot]}</span>
                    {def.slot === 'move' && <span className={`badge phase-${def.phase}`}>{DATA.labels.phase[def.phase]}</span>}
                    {def.slot === 'move' && <span className="badge cost">费{def.cost}</span>}
                    {def.heavy && <span className="badge heavy">重击</span>}
                    <SchoolChip school={def.school} />
                    {biased && <span className="badge on">倾向</span>}
                  </div>
                  <p className="dc-desc">{def.desc}{card.trueForm ? ' 真传功力额外 +50%。' : ''}</p>
                  <div className="dc-btns">
                    <TapButton className="primary pick-btn" disabled={full} onClick={() => pick(card.id)}>选择</TapButton>
                    <TapButton disabled={!card.locked && run.gold < LOCK_COST} onClick={() => toggleLock(card.id)}>{card.locked ? '取消锁定' : `锁定 ${LOCK_COST}🪙`}</TapButton>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="shop-empty">
              <div className="se-icon">📚</div>
              <div>书架暂空</div>
              <small>去「路线」选下一站；打完回来这里领取秘籍。</small>
            </div>
          )}
        </div>
        <div className="shop-side">
          <TapButton className="side-btn" disabled={!has || run.gold < rerollCost} onClick={() => setRun((r) => refreshShop(r) ?? r)}>
            🔄 刷新<small>{rerollCost} 银两</small>
          </TapButton>
          <TapButton className="side-btn" disabled={maxed || run.gold < upgradeCost} onClick={() => setRun((r) => upgradeShop(r) ?? r)}>
            ⬆ 提升藏经阁<small>{maxed ? '已满级' : `${upgradeCost} 银两 → Lv.${run.shopLevel + 1}`}</small>
          </TapButton>
          {has && run.draftRewardKind !== 'start' && (
            <TapButton className="side-btn" onClick={skip}>
              ⏭ 跳过<small>+{SKIP_BONUS} 银两</small>
            </TapButton>
          )}
        </div>
      </div>
    </div>
  );
}

// ======================= 合成页（≈ Dwarves 锻造厅：合成不在背包里做） =======================

function ForgePage({
  run,
  setRun,
  libMap,
  api,
  forge,
  setForge,
  msg,
  setMsg
}: {
  run: RunState;
  setRun: SetRun;
  libMap: Map<string, ManualInstance>;
  api: HeldApi;
  forge: Array<string | null>;
  setForge: React.Dispatch<React.SetStateAction<Array<string | null>>>;
  msg: string | null;
  setMsg: (s: string | null) => void;
}) {
  const [filter, setFilter] = useState<BagFilter>('all');
  const a = forge[0] ? libMap.get(forge[0]) ?? null : null;
  const b = forge[1] ? libMap.get(forge[1]) ?? null : null;
  const f = forge[2] ? libMap.get(forge[2]) ?? null : null;
  const same = !!a && !!b && a.id === b.id;
  const maxLv = a && b ? Math.max(a.level, b.level) : 0;
  const canFuse = same && maxLv < 3;
  const resultLv = canFuse ? (Math.min(3, maxLv + 1) as 1 | 2 | 3) : null;
  const resultTrue = canFuse && (a!.trueForm || b!.trueForm);
  const reason = !a || !b ? '放入两本同名秘籍' : !same ? '两本秘籍不同名' : maxLv >= 3 ? '已到 Lv.3' : '';
  const exclude = new Set(forge.filter(Boolean) as string[]);
  const counts: Record<string, number> = {};
  for (const m of run.library) if (!run.slots.includes(m.uid)) counts[m.id] = (counts[m.id] ?? 0) + 1;
  const mark = (inst: ManualInstance) => (counts[inst.id] >= 2 && inst.level < 3 ? '可合' : null);
  const { held } = api;

  function doFuse() {
    if (!a || !b || !canFuse) return;
    setRun((r) => fuseManuals(r, a.uid, b.uid) ?? r);
    setForge([null, null, forge[2]]);
    setMsg(`合成成功：${MANUAL_MAP[a.id].name} → Lv.${resultLv}${resultTrue ? '（真传保留）' : ''}`);
  }
  function doForget() {
    if (!f) return;
    setRun((r) => forgetManual(r, f.uid));
    setForge([forge[0], forge[1], null]);
    setMsg(`散功：${MANUAL_MAP[f.id].name}，得 ${FORGET_REFUND} 银两`);
  }
  /** 一键：把第一对可合成的同名秘籍放上炉 */
  function autoPair() {
    const free = run.library.filter((m) => !run.slots.includes(m.uid) && m.level < 3);
    for (const m of free) {
      const o = free.find((x) => x.uid !== m.uid && x.id === m.id);
      if (o) {
        setForge([m.uid, o.uid, forge[2] === m.uid || forge[2] === o.uid ? null : forge[2]]);
        return;
      }
    }
    setMsg('背包里没有可合成的同名秘籍');
  }

  const cell = (idx: number, inst: ManualInstance | null, label: string) => {
    const def = inst ? MANUAL_MAP[inst.id] : null;
    const over = held?.dragging && held.over?.kind === 'forge' && held.over.index === idx;
    const want = held && held.origin.from !== 'slot' && held.origin.uid !== inst?.uid;
    const props = inst ? api.pickProps({ from: 'forge', index: idx, uid: inst.uid }, { kind: 'forge', index: idx }) : api.targetProps({ kind: 'forge', index: idx });
    return (
      <div className={`forge-cell ${inst ? 'filled' : 'empty'} ${over ? 'drag-over' : ''} ${want ? 'can-drop' : ''} ${inst && held?.origin.uid === inst.uid ? 'held' : ''} ${def ? `rarity-${def.rarity}` : ''}`} data-drop-forge={idx} data-forge={idx} {...props}>
        {inst && def ? <ManualFace inst={inst} def={def} /> : <span className="fc-label">{label}</span>}
      </div>
    );
  };

  return (
    <div className="page forge-page">
      <div className="page-head">
        <h2>合成 · 散功</h2>
        <span className="hint">把两本同名秘籍放进炉位合成升级（真传会保留）；不要的放进散功位换银两。已上阵的先在「套路」页卸下。</span>
      </div>
      <div className="forge-bench">
        <div className="forge-group">
          <div className="fg-title">合成炉</div>
          <div className="forge-row">
            {cell(0, a, '材料一')}
            <span className="forge-plus">＋</span>
            {cell(1, b, '材料二')}
            <span className="forge-arrow">➜</span>
            <div className={`forge-cell result ${canFuse ? 'ready' : ''}`}>
              {canFuse && a ? (
                <ManualFace inst={{ ...a, level: resultLv!, trueForm: resultTrue }} def={MANUAL_MAP[a.id]} />
              ) : (
                <span className="fc-label">{reason || '成品'}</span>
              )}
            </div>
            <div className="forge-btns">
              <TapButton className="primary big" disabled={!canFuse} onClick={doFuse}>🔥 合成</TapButton>
              <TapButton onClick={autoPair}>自动配对</TapButton>
            </div>
          </div>
        </div>
        <div className="forge-group">
          <div className="fg-title">散功台</div>
          <div className="forge-row">
            {cell(2, f, '放入要散功的秘籍')}
            <TapButton className="danger big" disabled={!f} onClick={doForget}>散功 +{FORGET_REFUND}🪙</TapButton>
          </div>
        </div>
      </div>
      <div className="forge-msg">{msg ?? '\u00a0'}</div>
      <BagGrid run={run} api={api} filter={filter} setFilter={setFilter} exclude={exclude} mark={mark} title="背包（未上阵）" />
    </div>
  );
}

// ======================= 路线页（≈ Dwarves 战斗卡三选一 + 左侧战线进度 + 固定终局首领） =======================

function nodeReward(node: RouteNode): string {
  const r = DATA.chapter.rewards;
  if (node.kind === 'rest') return `回复 ${Math.round(DATA.chapter.restHeal * 100)}% 气血`;
  if (node.kind === 'event') return `${r.event.gold} 银两 + 一次三选一`;
  if (node.kind === 'boss') return '通关本章';
  const extra = node.kind === 'elite' ? ' + 额外精英战利品' : '';
  return `关底研习 ×${r.boss.draws}${extra}`;
}

function RoutePage({ run, onEnterNode, goTab }: { run: RunState; onEnterNode: (id: string) => void; goTab: (t: HubTab) => void }) {
  const row = run.route[run.nodeIndex] ?? [];
  const hasMove = run.slots.some((u, i) => u && DATA.slots[i].type === 'move');
  const pending = run.draftCards.length > 0;
  return (
    <div className="page route-page">
      <div className="route-track">
        <div className="rt-title">{DATA.chapter.name} · 行程</div>
        {DATA.chapter.route.map((def, i) => {
          const pickId = run.routePick[i];
          const picked = run.route[i]?.find((n) => n.id === pickId) ?? null;
          const done = i < run.nodeIndex;
          const cur = i === run.nodeIndex;
          const final = i === ROUTE_ROWS - 1;
          const icon = final ? KIND_ICON.boss : picked ? KIND_ICON[picked.kind] : cur ? '▶' : '？';
          const label = final ? '终局之战' : picked ? (getNodeStage(picked)?.name ?? KIND_LABEL[picked.kind]) : cur ? '选择下一站' : def.kinds.map((k) => KIND_LABEL[k]).filter((v, j, arr) => arr.indexOf(v) === j).join(' / ');
          return (
            <div key={i} className={`rt-node ${done ? 'done' : cur ? 'current' : 'future'} ${final ? 'final' : ''}`} data-row={i}>
              <span className="rt-icon">{icon}</span>
              <span className="rt-text">
                <b>{i + 1}. {label}</b>
                {picked?.school && <SchoolChip school={picked.school} />}
              </span>
              {done && <span className="rt-done">✔</span>}
            </div>
          );
        })}
        <div className="rt-bias">当前倾向 <SchoolChip school={run.school} /></div>
      </div>
      <div className="route-main">
        <div className="page-head">
          <h2>第 {run.nodeIndex + 1} 站 · 选择去处</h2>
          <span className="hint">终点固定，中途的路自己选。选哪一派的路，之后藏经阁就更容易出那一派的秘籍（每张卡约 {Math.round(DATA.chapter.schoolPull * 100)}% 先从该派里抽）。</span>
        </div>
        {(pending || !hasMove) && (
          <div className="alert-strip route-block">
            {pending ? <>还有未领取的研习 <TapButton className="small" onClick={() => goTab('shop')}>去藏经阁</TapButton></> : <>还没有上阵招式 <TapButton className="small" onClick={() => goTab('routine')}>去套路</TapButton></>}
          </div>
        )}
        <div className="route-choices">
          {row.map((node) => {
            const stage = getNodeStage(node);
            const waves = stage ? stageWaves(stage) : [];
            const elites = waves.filter((w) => w.kind === 'elite').length;
            const needsMove = node.kind !== 'rest' && node.kind !== 'event';
            const disabled = pending || (needsMove && !hasMove);
            return (
              <div key={node.id} className={`route-card kind-${node.kind} ${node.school ? `s-${node.school}` : ''}`} data-node={node.id}>
                <div className="rc-kind">{KIND_ICON[node.kind]} {KIND_LABEL[node.kind]}</div>
                <div className="rc-name">{node.kind === 'rest' ? '风陵客栈' : node.kind === 'event' ? '江湖奇遇' : stage?.name ?? '—'}</div>
                <div className="rc-sub">
                  {node.kind === 'boss'
                    ? '一路的终点。打赢即通关本章。'
                    : node.kind === 'rest'
                      ? '歇脚疗伤，整顿套路。'
                      : node.kind === 'event'
                        ? '路遇隐士，赠银传功。'
                        : `${stage?.sub ?? ''} · ${waves.length} 波${elites ? ` · 精英 ×${elites}` : ''}`}
                </div>
                {node.kind !== 'boss' && node.school && (
                  <div className="rc-school">
                    <span className="rc-emblem" style={{ borderColor: DATA.schools[node.school].color, color: DATA.schools[node.school].color }}>{DATA.schools[node.school].name.slice(0, 1)}</span>
                    <div className="rc-school-text">
                      <span>选此路后藏经阁倾向</span>
                      <SchoolChip school={node.school} long />
                    </div>
                  </div>
                )}
                {node.kind !== 'boss' && node.kind !== 'rest' && node.school && (
                  <div className="rc-preview">
                    {DATA.manuals.filter((m) => m.school === node.school).map((m) => (
                      <span key={m.id} className={`rc-man rarity-${m.rarity}`}>{STYLE_EMOJI[m.style]}{m.name}</span>
                    ))}
                  </div>
                )}
                {node.kind === 'boss' && <div className="rc-boss-art">👑</div>}
                {node.kind === 'rest' && <div className="rc-boss-art rest">🏮🍵🏮</div>}
                <div className="rc-reward">🎁 {nodeReward(node)}</div>
                <TapButton className="primary big choose-btn" disabled={disabled} onClick={() => onEnterNode(node.id)}>
                  {node.kind === 'boss' ? '⚔ 决战' : '选择'}
                </TapButton>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ======================= 秘闻页 =======================

function CodexPage({ run }: { run: RunState }) {
  const rumors = getVisibleRumors(run.library);
  return (
    <div className="page codex-page">
      <div className="page-head">
        <h2>江湖秘闻</h2>
        <span className="hint">持有某绝学配方中 ≥ 2 本秘籍时显现传闻；实战触发后显露真容。</span>
      </div>
      <div className="codex-cols">
        <div className="panel">
          <h3>绝学录（{run.discoveredCombos.length}/{DATA.combos.length}）</h3>
          {DATA.combos.map((c) => {
            const info = describeComboDisplay(c.id, run.discoveredCombos);
            const rumor = rumors.some((r) => r.id === c.id);
            return (
              <div key={c.id} className={`codex-item ${info.known ? 'known' : ''}`}>
                <b>★ {info.name}</b>
                <small>{info.known ? info.desc : rumor ? `传闻：${COMBO_MAP[c.id].hint}` : '？？？'}</small>
              </div>
            );
          })}
        </div>
        <div className="panel">
          <h3>三大流派</h3>
          {(Object.keys(DATA.schools) as School[]).map((s) => (
            <div key={s} className="codex-item">
              <SchoolChip school={s} />
              <small>{DATA.schools[s].desc}：{DATA.manuals.filter((m) => m.school === s).map((m) => m.name).join('、')}</small>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
