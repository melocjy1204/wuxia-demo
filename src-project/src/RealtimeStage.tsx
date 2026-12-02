import React, { useEffect, useMemo, useRef, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { COMBO_MAP, DATA, MANUAL_MAP, STYLE_EMOJI } from './data';
import { createStageWorld, finishStage, getStageDef, stageWaves, type StageOutcome } from './engine';
import { DT, frontline, stepWorld, type RtEvent, type Unit, type World } from './rt/world';
import { AREA_H, BossGate, GROUND_Y, GroundLayer, THEMES, buildBackdrop, gateX } from './Backdrop';
import { ENEMY_LOOK, Figure } from './Figures';
import type { ManualInstance, RunState } from './types';

/**
 * 实时副本画面。
 * - 模拟：固定步长 stepWorld（60Hz，纯函数式、带种子），这里只负责按真实时间累加步数；
 * - 画面：canvas 2D 每帧按 alpha 在 prevX → x 之间插值；背景层与 HUD 只改 transform / 文本（ref 直写），整场战斗不触发 React 重渲；
 * - 手感：重击 / 暴击的顿帧（只停画面侧的时间累加，不影响模拟）、绝学震屏、刀光残影、火花、击退、飘字；
 * - 小怪波次没有任何横幅 / 弹窗；首领有登场横幅，变阶是一闪而过的短横幅。
 */

const R = DATA.realtime;
const W = 1280;
const FEET = GROUND_Y + 6;
const REDUCED = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)').matches : false;
const DEBUG = typeof location !== 'undefined' && location.hash.includes('debug');
const HERO_LOOK = { robe: '#e7e5e4', sash: '#0f766e', weapon: 'sword' as const, hat: 'bun' as const, scale: 1 };

// ---------------- 精灵：把现有 SVG 人形栅格化一次，另做一张白色剪影用于受击闪白 ----------------
interface Sprite { img: HTMLCanvasElement; flash: HTMLCanvasElement; tint: HTMLCanvasElement; scale: number; ready: boolean }
const SPRITES = new Map<string, Sprite>();
function sprite(key: string): Sprite {
  let s = SPRITES.get(key);
  if (s) return s;
  const look = key === 'hero' ? HERO_LOOK : { scale: 1, ...(ENEMY_LOOK[key] ?? ENEMY_LOOK.bandit) };
  const sc = look.scale ?? 1;
  const RES = 2;
  const mk = () => { const c = document.createElement('canvas'); c.width = 120 * RES; c.height = 190 * RES; return c; };
  s = { img: mk(), flash: mk(), tint: mk(), scale: sc, ready: false };
  SPRITES.set(key, s);
  let svg = renderToStaticMarkup(<Figure robe={look.robe} sash={look.sash} facing={1} weapon={look.weapon} hat={look.hat} scale={1} />);
  svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"').replace(/ style="[^"]*"/, '').replace(/width="[^"]*" height="[^"]*"/, `width="${120 * RES}" height="${190 * RES}"`);
  const im = new Image();
  const ss = s;
  im.onload = () => {
    ss.img.getContext('2d')!.drawImage(im, 0, 0, 120 * RES, 190 * RES);
    for (const [c, col] of [[ss.flash, '#ffffff'], [ss.tint, '#ef4444']] as const) {
      const g = c.getContext('2d')!;
      g.drawImage(im, 0, 0, 120 * RES, 190 * RES);
      g.globalCompositeOperation = 'source-in';
      g.fillStyle = col;
      g.fillRect(0, 0, c.width, c.height);
    }
    ss.ready = true;
  };
  im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  return s;
}

// ---------------- 画面侧特效 ----------------
interface Float { x: number; y: number; text: string; color: string; size: number; life: number; max: number; vy: number }
interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; w: number }
interface Strike { x: number; y: number; style: string; life: number; max: number; crit: boolean; fromX?: number }
interface Ghost { x: number; key: string; facing: number; life: number }
interface Callout { text: string; sub: string; life: number; max: number }
interface Delayed { at: number; e: RtEvent }

const STYLE_COLOR: Record<string, string> = { sword: '#bae6fd', palm: '#fbbf24', fist: '#fb923c', finger: '#67e8f9', leg: '#c084fc', inner: '#5eead4', light: '#e0f2fe', true: '#fde047' };

export function RealtimeStage({ run, onEnd, onQuit }: { run: RunState; onEnd: (o: StageOutcome) => void; onQuit: () => void }) {
  const stage = getStageDef(run)!;
  const waves = useMemo(() => stageWaves(stage), [stage]);
  const layers = useMemo(() => buildBackdrop(stage), [stage]);
  const theme = THEMES[stage.theme ?? stage.id] ?? THEMES.dukou;
  const [world] = useState<World>(() => createStageWorld(run));
  const libMap = useMemo(() => new Map(run.library.map((m) => [m.uid, m])), [run.library]);
  const slots = run.slots.map((u) => (u ? libMap.get(u) ?? null : null));

  const [speed, setSpeed] = useState<1 | 2>(1);
  const speedRef = useRef<1 | 2>(1);
  speedRef.current = speed;
  const [bossIntro, setBossIntro] = useState(false);
  const [phaseFx, setPhaseFx] = useState<{ name: string; shout: string; k: number } | null>(null);
  const [ending, setEnding] = useState<'none' | 'cleared' | 'defeat'>('none');
  const [titleOn, setTitleOn] = useState(true);

  // DOM refs（每帧直写）
  const areaRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sunRef = useRef<HTMLDivElement>(null);
  const farRef = useRef<HTMLDivElement>(null);
  const midRef = useRef<HTMLDivElement>(null);
  const nearRef = useRef<HTMLDivElement>(null);
  const gndRef = useRef<HTMLDivElement>(null);
  const hpFill = useRef<HTMLDivElement>(null);
  const hpLabel = useRef<HTMLSpanElement>(null);
  const qiFill = useRef<HTMLDivElement>(null);
  const qiLabel = useRef<HTMLSpanElement>(null);
  const shieldRef = useRef<HTMLSpanElement>(null);
  const comboRef = useRef<HTMLDivElement>(null);
  const comboNum = useRef<HTMLSpanElement>(null);
  const comboBar = useRef<HTMLDivElement>(null);
  const goldRef = useRef<HTMLSpanElement>(null);
  const meterRef = useRef<HTMLDivElement>(null);
  const progFill = useRef<HTMLDivElement>(null);
  const progHero = useRef<HTMLDivElement>(null);
  const waveDots = useRef<Array<HTMLDivElement | null>>([]);
  const bossBox = useRef<HTMLDivElement>(null);
  const bossFill = useRef<HTMLDivElement>(null);
  const bossLabel = useRef<HTMLSpanElement>(null);
  const slotEls = useRef<Array<HTMLDivElement | null>>([]);
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;

  useEffect(() => {
    const t = window.setTimeout(() => setTitleOn(false), REDUCED ? 500 : 1500);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    const w = world;
    const canvas = canvasRef.current!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = W * dpr;
    canvas.height = AREA_H * dpr;
    const ctx = canvas.getContext('2d')!;
    // 预热精灵
    sprite('hero');
    w.units.forEach((u) => u.side === 'enemy' && sprite(u.defId));

    const floats: Float[] = [];
    const parts: Particle[] = [];
    const strikes: Strike[] = [];
    const ghosts: Ghost[] = [];
    const delayed: Delayed[] = [];
    let callout: Callout | null = null;
    let flash = 0;
    let shake = 0;
    let hitStop = 0;
    let bullet = 0;
    let acc = 0;
    let last = performance.now();
    let realT = 0;
    let cam = Math.max(0, w.hero.x - 380);
    let goldShown = run.gold;
    let endTimer = -1;
    let raf = 0;
    let lastHpTxt = '', lastQiTxt = '', lastShieldTxt = '', lastComboTxt = '', lastMeterTxt = '';
    let activeSlot = -1;
    const perf: { frames: Array<[number, number]>; } = { frames: [] };
    if (DEBUG) (window as any).__wuxiaStage = { world: w, perf, setSpeed: (s: 1 | 2) => setSpeed(s) };

    const unitX = (u: Unit, a: number) => u.prevX + (u.x - u.prevX) * a;
    const headY = (u: Unit) => FEET - 190 * (u.side === 'hero' ? 1 : sprite(u.defId).scale) - 6;
    const addFloat = (x: number, y: number, text: string, color: string, size = 20, life = 0.9) =>
      floats.push({ x: x + (Math.random() - 0.5) * 24, y, text, color, size, life, max: life, vy: -70 });
    const sparks = (x: number, y: number, n: number, color: string, power = 1) => {
      for (let i = 0; i < n; i++) {
        const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4;
        const sp = (180 + Math.random() * 320) * power;
        parts.push({ x, y, vx: Math.cos(a) * sp + 120, vy: Math.sin(a) * sp, life: 0.25 + Math.random() * 0.2, max: 0.45, color, w: 1.5 + Math.random() * 2 });
      }
    };
    const setSlot = (i: number, cls: 'active' | 'fizzle') => {
      if (cls === 'active') {
        if (activeSlot >= 0) slotEls.current[activeSlot]?.classList.remove('active');
        activeSlot = i;
      }
      const el = slotEls.current[i];
      if (!el) return;
      el.classList.remove(cls);
      void el.offsetWidth;
      el.classList.add(cls);
      if (cls === 'fizzle') window.setTimeout(() => el.classList.remove('fizzle'), 420);
    };

    function handle(e: RtEvent) {
      const u = e.uid != null ? w.units[e.uid] : null;
      const ux = u ? u.x : w.hero.x;
      switch (e.type) {
        case 'cast':
          setSlot(e.slot!, 'active');
          break;
        case 'fizzle':
          setSlot(e.slot!, 'fizzle');
          addFloat(w.hero.x, headY(w.hero) - 10, '断招', '#f87171', 24, 1);
          break;
        case 'hit': {
          if (!u) break;
          const y = FEET - 95 * (u.side === 'hero' ? 1 : sprite(u.defId).scale);
          if (e.src === 0) {
            const style = e.style ?? 'fist';
            strikes.push({ x: u.x, y, style, life: 0.26, max: 0.26, crit: !!e.crit, fromX: w.hero.x + 40 });
            sparks(u.x, y, e.crit ? 16 : 8, e.crit ? '#fde047' : STYLE_COLOR[style] ?? '#fff', e.crit ? 1.4 : 1);
            const big = e.crit || e.kind === 'combo';
            addFloat(u.x, y - 70, `${e.value}${e.crit ? '!' : ''}`, e.kind === 'combo' ? '#fde047' : e.crit ? '#fb923c' : '#f5f5f4', big ? 34 : 22, big ? 1.1 : 0.8);
            if (e.text) addFloat(u.x, y - 100, e.text, '#fcd34d', 14);
            if (!REDUCED && (e.crit || e.heavy)) hitStop = Math.max(hitStop, e.crit ? 0.07 : 0.05);
          } else {
            sparks(u.x, y, 10, '#ef4444', 1.1);
            addFloat(u.x, y - 80, `-${e.value}`, '#f87171', e.crit ? 30 : 24, 0.9);
            if (e.text) addFloat(u.x, y - 110, e.text, '#fcd34d', 14);
            if (!REDUCED && e.heavy) { shake = Math.max(shake, 5); hitStop = Math.max(hitStop, 0.05); }
          }
          break;
        }
        case 'execute':
          if (!u) break;
          addFloat(u.x, headY(u) - 30, '处 决', '#ef4444', 40, 1.2);
          strikes.push({ x: u.x, y: FEET - 100, style: 'execute', life: 0.4, max: 0.4, crit: true });
          if (!REDUCED) { shake = Math.max(shake, 7); hitStop = Math.max(hitStop, 0.09); }
          break;
        case 'shatter':
          if (u) addFloat(u.x, headY(u) - 20, '破穴 · 必暴', '#67e8f9', 18);
          break;
        case 'combo':
          callout = { text: e.text ?? '', sub: e.kind === 'meter' ? '蓄势 · 释放' : '绝 学', life: 1.3, max: 1.3 };
          flash = 0.5;
          if (!REDUCED) shake = Math.max(shake, 12);
          sparks(w.hero.x + 120, FEET - 120, 40, '#fde047', 1.8);
          break;
        case 'status':
          if (!u || !e.text) break;
          addFloat(u.x, headY(u) - 4, e.text, e.kind === 'dianxue' ? '#67e8f9' : '#fca5a5', 15, 0.8);
          break;
        case 'resist':
          if (u) addFloat(u.x, headY(u) - 4, e.text ?? '抵抗', '#a8a29e', 15);
          break;
        case 'enemy_interrupt':
          if (u) addFloat(u.x, headY(u) - 24, '打断', '#67e8f9', 18);
          break;
        case 'enemy_act':
          if (u && e.text) addFloat(u.x, headY(u) - 4, e.text, e.kind === 'drain' ? '#a78bfa' : e.kind === 'charge' ? '#fb923c' : '#fcd34d', 16);
          break;
        case 'whiff':
          if (u && u.side === 'enemy') addFloat(u.x, headY(u), '落空', '#a8a29e', 14, 0.6);
          break;
        case 'float': {
          const col = { qi: '#7dd3fc', shield: '#fcd34d', heal: '#86efac', dodge: '#5eead4', dash: '#f5f5f4' }[e.kind ?? ''] ?? '#fff';
          addFloat(ux, headY(w.hero) - 4, e.text ?? '', col, 16, 0.8);
          if (e.kind === 'dash') ghosts.push({ x: w.hero.x, key: 'hero', facing: 1, life: 0.3 });
          break;
        }
        case 'down':
          if (u) { sparks(u.x, FEET - 80, 18, '#fca5a5', 1.3); if (u.boss && !REDUCED) shake = Math.max(shake, 8); }
          break;
        case 'phase':
          if (u) { setPhaseFx({ name: e.id ?? '', shout: e.text ?? '', k: Date.now() }); if (!REDUCED) shake = Math.max(shake, 8); flash = 0.25; }
          break;
        case 'pickup':
          addFloat(w.hero.x, headY(w.hero) - 10, e.text ?? '', e.kind === 'pill' ? '#86efac' : '#e2e8f0', 18, 1);
          sparks(w.hero.x, FEET - 60, 10, e.kind === 'pill' ? '#86efac' : '#e2e8f0', 0.7);
          break;
        case 'wave_clear': {
          const el = waveDots.current[e.value!];
          if (el) { el.classList.add('done'); el.classList.remove('now'); }
          break;
        }
        case 'wave_engage': {
          const el = waveDots.current[e.value!];
          if (el) el.classList.add('now');
          break;
        }
        case 'boss_intro':
          setBossIntro(true);
          window.setTimeout(() => setBossIntro(false), R.bossIntro * 1000 + 200);
          break;
        case 'stage_clear':
          bullet = R.bulletTime;
          endTimer = R.bulletTime + 0.9;
          if (activeSlot >= 0) slotEls.current[activeSlot]?.classList.remove('active');
          window.setTimeout(() => setEnding('cleared'), R.bulletTime * 600);
          break;
        case 'defeat':
          bullet = 0.8;
          window.setTimeout(() => setEnding('defeat'), 700);
          break;
      }
    }

    function drawUnit(u: Unit, x: number) {
      const isHero = u.side === 'hero';
      const sp = sprite(isHero ? 'hero' : u.defId);
      const s = sp.scale;
      const facing = isHero ? 1 : -1;
      let rot = 0, dx = 0, dy = 0, alpha = 1;
      if (u.dead) {
        const k = Math.min(1, (w.t - u.deadAt) / 0.35);
        rot = 1.35 * k * -facing;
        dy = -6 * Math.sin(k * Math.PI);
        alpha = 1 - Math.max(0, Math.min(1, (w.t - u.deadAt - 0.7) / 0.6));
        if (alpha <= 0) return;
      } else {
        const moving = Math.abs(u.vx) > 30;
        if (moving) { dy = -Math.abs(Math.sin(w.t * 14 + u.uid)) * 5; rot = 0.07 * facing; }
        else rot = Math.sin(w.t * 2.4 + u.uid) * 0.015;
        const p = u.actDur > 0 ? 1 - u.actT / u.actDur : 0;
        if (u.act === 'windup') { rot = -0.13 * p * facing; dx = -9 * p * facing; }
        else if (u.act === 'recover') { const q = 1 - p; rot = 0.18 * q * facing; dx = 24 * q * facing; }
        else if (u.act === 'stagger') { dx = Math.sin(w.t * 70) * 3; rot = -0.1 * facing; }
        else if (u.act === 'roar') { dy = -4 * Math.sin(p * Math.PI); }
        if (Math.abs(u.kx) > 60) rot -= Math.sign(u.kx) * 0.12 * facing * facing;
      }
      // 影子
      ctx.globalAlpha = 0.45 * alpha;
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.ellipse(x, FEET - 2, 38 * s, 6 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      // 敌方前摇：脚下收缩的红圈 = 出手预警
      if (!u.dead && !isHero && u.act === 'windup' && u.pendingIntent?.type === 'attack') {
        const p = 1 - u.actT / u.actDur;
        ctx.globalAlpha = 0.35 + 0.5 * p;
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(x - 30, FEET - 2, 70 * (1.4 - p * 0.6), 12, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = alpha;
      ctx.save();
      ctx.translate(x + dx, FEET + dy);
      ctx.rotate(rot);
      ctx.scale(facing * s, s);
      if (sp.ready) {
        ctx.drawImage(sp.img, -60, -184, 120, 190);
        const since = w.t - u.lastHitAt;
        if (!u.dead && since < 0.09) { ctx.globalAlpha = alpha * 0.85; ctx.drawImage(sp.flash, -60, -184, 120, 190); }
        if (!isHero && !u.dead && u.act === 'windup') {
          const p = 1 - u.actT / u.actDur;
          ctx.globalAlpha = alpha * (0.08 + 0.3 * p) * (0.75 + 0.25 * Math.sin(w.t * 40));
          ctx.drawImage(sp.tint, -60, -184, 120, 190);
        }
        if (isHero && u.act === 'stagger') { ctx.globalAlpha = 0.35; ctx.drawImage(sp.tint, -60, -184, 120, 190); }
      } else {
        ctx.fillStyle = isHero ? '#e7e5e4' : '#7f1d1d';
        ctx.fillRect(-25, -170, 50, 170);
      }
      ctx.restore();
      ctx.globalAlpha = 1;
      if (u.dead) return;
      const top = FEET - 190 * s;
      // 护体
      if (u.status.buffs.shield.activeTimer > 0 && u.status.buffs.shield.quantity > 0) {
        ctx.globalAlpha = 0.18 + 0.05 * Math.sin(w.t * 6);
        ctx.fillStyle = '#fcd34d';
        ctx.beginPath();
        ctx.ellipse(x, FEET - 95 * s, 62 * s, 104 * s, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      // 点穴：青色定身环
      if (u.status.debuffs.dianxue.activeTimer > 0) {
        ctx.strokeStyle = '#67e8f9';
        ctx.lineWidth = 2;
        for (let i = 0; i < 2; i++) {
          ctx.globalAlpha = 0.8;
          ctx.beginPath();
          ctx.ellipse(x, FEET - 60 * s - i * 50 * s, 46 * s, 10 * s, 0, w.t * 4 + i, w.t * 4 + i + Math.PI * 1.6);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
      if (!isHero) {
        // 血条 + 破绽层数
        const bw = u.boss ? 110 : 70;
        const by = top - 16;
        ctx.fillStyle = 'rgba(0,0,0,.65)';
        ctx.fillRect(x - bw / 2 - 1, by - 1, bw + 2, 8);
        ctx.fillStyle = u.boss ? '#dc2626' : u.elite ? '#f97316' : '#b91c1c';
        ctx.fillRect(x - bw / 2, by, bw * Math.max(0, u.hp / u.maxHp), 6);
        const px = u.status.debuffs.poxian.activeTimer > 0 ? u.status.debuffs.poxian.numStacks : 0;
        for (let i = 0; i < px; i++) {
          ctx.fillStyle = '#f87171';
          ctx.beginPath();
          const cx = x - bw / 2 + 6 + i * 12, cy = by - 9;
          ctx.moveTo(cx, cy - 5); ctx.lineTo(cx + 4, cy); ctx.lineTo(cx, cy + 5); ctx.lineTo(cx - 4, cy); ctx.fill();
        }
        if (u.act === 'windup' && u.pendingIntent) {
          ctx.font = 'bold 22px serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = u.pendingIntent.type === 'attack' ? '#ef4444' : '#fcd34d';
          ctx.fillText(u.pendingIntent.type === 'attack' ? '！' : u.pendingIntent.type === 'defend' ? '盾' : u.pendingIntent.type === 'charge' ? '蓄' : '吸', x, by - 18);
        }
      }
    }

    function drawStrike(k: Strike) {
      const p = 1 - k.life / k.max;
      const col = k.crit ? '#fde047' : STYLE_COLOR[k.style] ?? '#fff';
      ctx.save();
      ctx.translate(k.x, k.y);
      ctx.globalAlpha = 1 - p;
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      const sc = (k.crit ? 1.35 : 1) * (0.7 + p * 0.6);
      switch (k.style) {
        case 'sword':
        case 'light':
          ctx.lineWidth = 6 * (1 - p) + 1;
          ctx.beginPath(); ctx.arc(-20, 10, 70 * sc, -1.9, -0.2); ctx.stroke();
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(-30, 30, 80 * sc, -1.7, -0.4); ctx.stroke();
          break;
        case 'palm':
          for (let i = 0; i < 3; i++) { ctx.lineWidth = 4 - i; ctx.beginPath(); ctx.arc(0, 0, (20 + i * 18) * sc + p * 40, 0, Math.PI * 2); ctx.stroke(); }
          break;
        case 'finger':
          ctx.lineWidth = 4 * (1 - p) + 1;
          ctx.beginPath(); ctx.moveTo((k.fromX ?? k.x - 200) - k.x, -10); ctx.lineTo(0, 0); ctx.stroke();
          ctx.beginPath(); ctx.arc(0, 0, 10 * sc, 0, Math.PI * 2); ctx.fill();
          break;
        case 'leg':
          ctx.lineWidth = 7 * (1 - p) + 1;
          ctx.beginPath(); ctx.ellipse(-10, 50, 90 * sc, 30 * sc, 0, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
          break;
        case 'execute':
          ctx.lineWidth = 8 * (1 - p) + 2;
          ctx.strokeStyle = '#ef4444';
          ctx.beginPath(); ctx.moveTo(-90 * sc, -90 * sc); ctx.lineTo(90 * sc, 90 * sc); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(90 * sc, -90 * sc); ctx.lineTo(-90 * sc, 90 * sc); ctx.stroke();
          break;
        case 'true':
        case 'inner': {
          const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 90 * sc);
          g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.arc(0, 0, 90 * sc, 0, Math.PI * 2); ctx.fill();
          break;
        }
        default: {
          // fist：星芒
          ctx.beginPath();
          for (let i = 0; i < 10; i++) {
            const r = (i % 2 ? 16 : 46) * sc;
            const a = (i / 10) * Math.PI * 2;
            ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
          }
          ctx.closePath();
          ctx.globalAlpha = (1 - p) * 0.85;
          ctx.fill();
        }
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    }

    function render(a: number, dt: number) {
      const hero = w.hero;
      const hx = unitX(hero, a);
      // 镜头：主角在画面左 30%；接敌时往敌群方向多看一点，指数平滑跟随
      const front = frontline(w);
      let target = hx - 380;
      if (front && front.x - hero.x < 700) target = (hx + front.x) / 2 - 600;
      target = Math.max(0, Math.min(w.length - W, target));
      cam += (target - cam) * (1 - Math.exp(-dt * 5));
      const sx = shake > 0 ? (Math.random() - 0.5) * shake : 0;
      const sy = shake > 0 ? (Math.random() - 0.5) * shake * 0.6 : 0;
      shake = Math.max(0, shake - dt * 30);
      // 背景视差（只写 transform）
      sunRef.current!.style.transform = `translate3d(${-cam * 0.03}px,0,0)`;
      farRef.current!.style.transform = `translate3d(${-cam * 0.12}px,0,0)`;
      midRef.current!.style.transform = `translate3d(${-cam * 0.35}px,0,0)`;
      nearRef.current!.style.transform = `translate3d(${-cam * 0.7}px,0,0)`;
      gndRef.current!.style.transform = `translate3d(${-cam}px,0,0)`;
      areaRef.current!.style.transform = sx || sy ? `translate3d(${sx}px,${sy}px,0)` : '';

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, AREA_H);
      ctx.save();
      ctx.translate(-cam, 0);
      // 路上道具
      w.stageEvents.forEach((e, i) => {
        if (e.type !== 'pickup' || w.taken.includes(i)) return;
        if (e.x < cam - 60 || e.x > cam + W + 60) return;
        const y = FEET - 40 + Math.sin(realT * 3 + i) * 6;
        const g = ctx.createRadialGradient(e.x - 5, y - 5, 2, e.x, y, 20);
        g.addColorStop(0, e.kind === 'pill' ? '#bbf7d0' : '#f8fafc');
        g.addColorStop(1, e.kind === 'pill' ? '#15803d' : '#94a3b8');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(e.x, y, 18, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#052e16';
        ctx.font = 'bold 18px serif';
        ctx.textAlign = 'center';
        ctx.fillText(e.kind === 'pill' ? '丹' : '銀', e.x, y + 6);
      });
      // 残影
      for (const g of ghosts) {
        const sp = sprite(g.key);
        if (!sp.ready) continue;
        ctx.globalAlpha = 0.25 * (g.life / 0.3);
        ctx.save(); ctx.translate(g.x, FEET); ctx.scale(g.facing, 1); ctx.drawImage(sp.img, -60, -184, 120, 190); ctx.restore();
      }
      ctx.globalAlpha = 1;
      // 单位：远的先画
      const order = w.units.filter((u) => u.x > cam - 200 && u.x < cam + W + 200).sort((p, q) => (p.dead ? 0 : 1) - (q.dead ? 0 : 1) || q.x - p.x);
      for (const u of order) drawUnit(u, unitX(u, a));
      for (const k of strikes) drawStrike(k);
      // 火花
      for (const p of parts) {
        ctx.globalAlpha = Math.max(0, p.life / p.max);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.w;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // 飘字
      ctx.textAlign = 'center';
      for (const f of floats) {
        const k = f.life / f.max;
        ctx.globalAlpha = Math.min(1, k * 2.2);
        const pop = k > 0.85 ? 1 + (k - 0.85) * 3 : 1;
        ctx.font = `900 ${Math.round(f.size * pop)}px "STKaiti","KaiTi",serif`;
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(0,0,0,.8)';
        ctx.strokeText(f.text, f.x, f.y);
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, f.x, f.y);
      }
      ctx.globalAlpha = 1;
      ctx.restore();
      // 绝学字幕（不挡操作的短暂书法字，不是横幅）
      if (callout) {
        const k = 1 - callout.life / callout.max;
        const inA = Math.min(1, k * 6), outA = Math.min(1, callout.life * 3);
        ctx.globalAlpha = Math.min(inA, outA);
        ctx.textAlign = 'center';
        ctx.font = `900 ${Math.round(70 + (1 - inA) * 40)}px "STKaiti","KaiTi",serif`;
        ctx.lineWidth = 8;
        ctx.strokeStyle = '#450a0a';
        ctx.strokeText(callout.text, W / 2, 190);
        ctx.fillStyle = '#fde68a';
        ctx.fillText(callout.text, W / 2, 190);
        ctx.font = '600 18px serif';
        ctx.fillStyle = '#fca5a5';
        ctx.fillText(callout.sub, W / 2, 222);
        ctx.globalAlpha = 1;
      }
      if (flash > 0) {
        ctx.fillStyle = `rgba(255,248,220,${Math.min(0.5, flash)})`;
        ctx.fillRect(0, 0, W, AREA_H);
      }
      if (bullet > 0) {
        ctx.fillStyle = `rgba(0,0,0,${0.25 * Math.min(1, bullet)})`;
        ctx.fillRect(0, 0, W, AREA_H);
      }
    }

    function hud() {
      const hero = w.hero, h = w.h;
      const hpTxt = `${Math.max(0, Math.ceil(hero.hp))}/${hero.maxHp}`;
      if (hpTxt !== lastHpTxt) {
        lastHpTxt = hpTxt;
        hpFill.current!.style.width = `${Math.max(0, (hero.hp / hero.maxHp) * 100)}%`;
        hpLabel.current!.textContent = `气血 ${hpTxt}`;
      }
      const qiTxt = `${h.qi.toFixed(1)}/${h.maxQi}`;
      if (qiTxt !== lastQiTxt) {
        lastQiTxt = qiTxt;
        qiFill.current!.style.width = `${(h.qi / h.maxQi) * 100}%`;
        qiLabel.current!.textContent = `内力 ${qiTxt}`;
      }
      const sh = hero.status.buffs.shield.activeTimer > 0 ? Math.round(hero.status.buffs.shield.quantity) : 0;
      const shTxt = sh > 0 ? `🛡 ${sh}` : '';
      if (shTxt !== lastShieldTxt) { lastShieldTxt = shTxt; shieldRef.current!.textContent = shTxt; }
      const cTxt = h.combo > 1 ? String(h.combo) : '';
      if (cTxt !== lastComboTxt) {
        lastComboTxt = cTxt;
        comboNum.current!.textContent = cTxt;
        comboRef.current!.style.opacity = cTxt ? '1' : '0';
        if (cTxt) { comboRef.current!.classList.remove('bump'); void comboRef.current!.offsetWidth; comboRef.current!.classList.add('bump'); }
      }
      if (cTxt) comboBar.current!.style.transform = `scaleX(${Math.max(0, h.comboTimer / R.comboWindow)})`;
      const mc = DATA.combos.find((c) => c.type === 'meter');
      if (mc && mc.type === 'meter') {
        const prog = h.meter[mc.id] ?? {};
        const mTxt = Object.entries(mc.quotas).map(([id, q]) => `${MANUAL_MAP[id].name} ${Math.min(q, prog[id] ?? 0)}/${q}`).join(' · ');
        if (mTxt !== lastMeterTxt) { lastMeterTxt = mTxt; meterRef.current!.textContent = `⚡ ${mTxt}`; }
      }
      const target = run.gold + w.gold;
      if (goldShown < target) {
        goldShown = Math.min(target, goldShown + Math.max(1, Math.ceil((target - goldShown) / 8)));
        goldRef.current!.textContent = String(goldShown);
      }
      progFill.current!.style.transform = `scaleX(${Math.min(1, hero.x / (w.length - 300))})`;
      progHero.current!.style.left = `${Math.min(100, (hero.x / (w.length - 300)) * 100)}%`;
      const bw = w.waves[w.waves.length - 1];
      if (bw && bw.kind === 'boss' && bw.state !== 'dormant') {
        const us = bw.units.map((id) => w.units[id]);
        const hp = us.reduce((s, u) => s + Math.max(0, u.hp), 0), mx = us.reduce((s, u) => s + u.maxHp, 0);
        bossBox.current!.style.opacity = bw.state === 'cleared' ? '0' : '1';
        bossFill.current!.style.width = `${(hp / mx) * 100}%`;
        bossLabel.current!.textContent = `${us.map((u) => u.name + (u.phaseName ? `·${u.phaseName}` : '')).join(' / ')}  ${Math.ceil(hp)}/${mx}`;
      }
    }

    const frame = (now: number) => {
      const dtReal = Math.min(0.1, (now - last) / 1000);
      if (DEBUG) perf.frames.push([now - last, w.h.inCombat ? 1 : 0]);
      last = now;
      realT += dtReal;
      if (hitStop > 0) hitStop -= dtReal;
      else {
        let scale = speedRef.current;
        if (bullet > 0) { scale *= 0.3; bullet -= dtReal; }
        acc += dtReal * scale;
        let n = 0;
        while (acc >= DT && n < 10) {
          stepWorld(w);
          for (const e of w.events) {
            if (e.delay && e.delay > 0) delayed.push({ at: realT + e.delay / speedRef.current, e });
            else handle(e);
          }
          w.events.length = 0;
          acc -= DT;
          n++;
        }
        if (n >= 10) acc = 0;
      }
      for (let i = delayed.length - 1; i >= 0; i--) if (delayed[i].at <= realT) { handle(delayed[i].e); delayed.splice(i, 1); }
      // 画面侧特效计时
      const fdt = dtReal;
      for (let i = floats.length - 1; i >= 0; i--) { const f = floats[i]; f.life -= fdt; f.y += f.vy * fdt; f.vy *= 0.94; if (f.life <= 0) floats.splice(i, 1); }
      for (let i = parts.length - 1; i >= 0; i--) { const p = parts[i]; p.life -= fdt; p.x += p.vx * fdt; p.y += p.vy * fdt; p.vy += 900 * fdt; if (p.life <= 0) parts.splice(i, 1); }
      for (let i = strikes.length - 1; i >= 0; i--) { strikes[i].life -= fdt; if (strikes[i].life <= 0) strikes.splice(i, 1); }
      for (let i = ghosts.length - 1; i >= 0; i--) { ghosts[i].life -= fdt; if (ghosts[i].life <= 0) ghosts.splice(i, 1); }
      // 收招 / 突进时留残影
      if (!w.hero.dead && (w.hero.act === 'recover' && w.hero.actT > w.hero.actDur * 0.6 || Math.abs(w.hero.kx) > 300) && Math.random() < 0.5)
        ghosts.push({ x: w.hero.x, key: 'hero', facing: 1, life: 0.18 });
      if (callout) { callout.life -= fdt; if (callout.life <= 0) callout = null; }
      if (flash > 0) flash -= fdt * 2;
      const alpha = Math.max(0, Math.min(1, acc / DT));
      render(alpha, fdt);
      hud();
      if (endTimer > 0) {
        endTimer -= dtReal;
        if (endTimer <= 0) { onEndRef.current(finishStage(run, w)); return; }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const bossWave = waves[waves.length - 1];
  const bossDef = DATA.enemies[bossWave.enemies[0]];
  const L = stage.length - 300;
  const meter = DATA.combos.find((c) => c.type === 'meter');

  return (
    <div className={`screen stage-screen rt-stage theme-${stage.id}`}>
      <div className="rt-top">
        <div className="sp-name">{stage.name}</div>
        <div className="sp-track">
          <div className="sp-fill rt-fill" ref={progFill} />
          {stage.events.map((e, i) => (e.type === 'pickup' ? <div key={i} className={`sp-pick ${e.kind}`} style={{ left: `${(e.x / L) * 100}%` }} /> : null))}
          {waves.map((wv, i) => (
            <div key={i} ref={(el) => (waveDots.current[i] = el)} className={`sp-wave ${wv.kind}`} style={{ left: `${Math.min(100, (wv.x / L) * 100)}%` }}>
              {wv.kind === 'boss' ? '首' : wv.kind === 'elite' ? '精' : i + 1}
            </div>
          ))}
          <div className="sp-hero" ref={progHero}>🥋</div>
        </div>
        <div className="rt-gold">🪙 <span ref={goldRef}>{run.gold}</span></div>
        <button className="small" onClick={onQuit}>撤退</button>
      </div>
      <div className="dg-area rt-area">
        <div className="rt-shake" ref={areaRef}>
          <div className="dg-sky" style={{ background: theme.sky }} />
          <div className="dg-sun" ref={sunRef} style={{ background: theme.sun }} />
          <div className="dg-layer far" ref={farRef}>{layers.far}</div>
          <div className="dg-mist" />
          <div className="dg-layer mid" ref={midRef}>{layers.mid}</div>
          <div className="dg-layer near" ref={nearRef}>{layers.near}</div>
          <div className="dg-layer gnd" ref={gndRef}>
            <GroundLayer stage={stage} />
            <BossGate x={gateX(bossWave)} open={true} name={stage.name} />
          </div>
          <canvas ref={canvasRef} className="rt-canvas" style={{ width: W, height: AREA_H }} />
          <div className="dg-tint" style={{ background: theme.tint }} />
        </div>
        <div className="rt-combo" ref={comboRef} style={{ opacity: 0 }}>
          <span className="rc-num" ref={comboNum} />
          <span className="rc-label">连击</span>
          <div className="rc-bar"><div ref={comboBar} /></div>
        </div>
        <div className="rt-boss" ref={bossBox} style={{ opacity: 0 }}>
          <div className="bar hp boss-hp"><div className="bar-fill" ref={bossFill} /><span className="bar-label" ref={bossLabel} /></div>
        </div>
        {titleOn && (
          <div className="stage-banner stage-title">
            <div className="banner-ink" />
            <div className="banner-text">{stage.name}</div>
            <div className="banner-sub">副本 · {stage.sub}</div>
          </div>
        )}
        {bossIntro && (
          <div className="boss-intro">
            <div className="bi-vignette" />
            <div className="bi-band" />
            <div className="bi-label">关 底 首 领</div>
            <div className="bi-name">{bossWave.enemies.map((id) => DATA.enemies[id].name).join(' · ')}</div>
            <div className="bi-sub">
              {bossWave.enemies.length > 1 ? '二人同心 · 一人倒下，另一人狂化' : `生命 ${bossDef.hp}${bossDef.phases?.length ? ` · 半血后「${bossDef.phases[0].name}」` : ''} · ${Math.round(R.bossResist * 100)}% 抵抗点穴`}
            </div>
          </div>
        )}
        {phaseFx && (
          <div key={phaseFx.k} className="stage-banner phase quick" onAnimationEnd={() => setPhaseFx(null)}>
            <div className="banner-ink" />
            <div className="banner-text">{phaseFx.name}</div>
            <div className="banner-sub">{phaseFx.shout}</div>
          </div>
        )}
        {ending === 'cleared' && (
          <div className="stage-banner victory">
            <div className="banner-ink" />
            <div className="banner-text">告 破</div>
            <div className="banner-sub">{stage.name} · 关底伏诛</div>
          </div>
        )}
        {ending === 'defeat' && (
          <div className="rt-defeat">
            <div className="stage-banner defeat">
              <div className="banner-ink" />
              <div className="banner-text">败</div>
              <div className="banner-sub">胜败乃兵家常事</div>
            </div>
            <button className="primary big" onClick={onQuit}>返回标题</button>
          </div>
        )}
      </div>
      <div className="battle-bottom rt-bottom">
        <RoutineBar slots={slots} slotRef={(i, el) => (slotEls.current[i] = el)} />
        <div className="battle-side rt-side">
          <div className="bar hp"><div className="bar-fill" ref={hpFill} /><span className="bar-label" ref={hpLabel} /></div>
          <div className="bar qi"><div className="bar-fill" ref={qiFill} /><span className="bar-label" ref={qiLabel} /></div>
          <div className="rt-side-row">
            <span className="rt-shield" ref={shieldRef} />
            {meter && <div className="rt-meter" ref={meterRef} />}
            <div className="controls">
              {([1, 2] as const).map((s) => (
                <button key={s} className={speed === s ? 'active-pill' : ''} onClick={() => setSpeed(s)}>{s}x</button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** 底部套路条（副本内锁定，只读）：6 招式 + 内功 + 轻功；高亮由画面循环直接改 class */
export function RoutineBar({ slots, slotRef }: { slots: Array<ManualInstance | null>; slotRef?: (i: number, el: HTMLDivElement | null) => void }) {
  return (
    <div className="routine-bar">
      <div className="routine-lock" title="套路在进副本前编排，副本内全程锁定">🔒<span>套路<br />锁定</span></div>
      {slots.map((inst, idx) => {
        const def = inst ? MANUAL_MAP[inst.id] : null;
        const type = DATA.slots[idx]?.type ?? 'move';
        return (
          <div
            key={idx}
            ref={(el) => slotRef?.(idx, el)}
            className={`routine-slot slot-${type} ${!inst ? 'empty' : ''} ${def ? `phase-${def.phase}` : ''}`}
          >
            <div className="rs-idx">{type === 'move' ? idx + 1 : DATA.labels.slot[type]}</div>
            {inst && def ? (
              <>
                <div className="rs-name">{STYLE_EMOJI[def.style]} {def.name}</div>
                <div className="rs-meta">{type === 'move' ? `${DATA.labels.phase[def.phase]} · 费${def.cost}` : '被动'} · Lv{inst.level}</div>
              </>
            ) : (
              <div className="rs-meta">{type === 'move' ? '空槽' : `空·${DATA.labels.slot[type]}`}</div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function Bar({ cls, v, max, label }: { cls: string; v: number; max: number; label: string }) {
  return (
    <div className={`bar ${cls}`}>
      <div className="bar-fill" style={{ width: `${Math.max(0, Math.min(100, (v / max) * 100))}%` }} />
      <span className="bar-label">{label}</span>
    </div>
  );
}

export { COMBO_MAP };
