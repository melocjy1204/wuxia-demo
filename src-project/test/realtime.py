"""实时战斗整章无头验证：python3 test/realtime.py
开局三选一 → 编排页（拖拽进类型槽）→ 开战 → 3 个副本 + 客栈 → 通关。
测帧间隔（rAF Δt，区分战斗中 / 跑图），截图 → shots/realtime/，检查控制台无报错、无外部请求。"""
import json, statistics
from playwright.sync_api import sync_playwright

URL = 'file:///workspace/wuxia-web-demo/wuxia-demo.html#debug'
OUT = 'shots/realtime'
ROUTINE = "['tuna','chansi','youlong','kaishan','luohan','lianhuan','yijin','lingbo']"  # 亢龙有悔 + 降龙 + 内功/轻功
errors, ext, perf_all = [], [], []

def shot(pg, name):
    pg.screenshot(path=f'{OUT}/{name}.png'); print('shot', name, flush=True)

def run_state(pg):
    return pg.evaluate("(() => { const r = window.__wuxiaDebug.getRun(); return r && { screen: r.screen, node: r.nodeIndex, hp: r.hp, gold: r.gold, kind: r.draftRewardKind, lib: r.library.length, combos: r.discoveredCombos }; })()")

def stage_info(pg):
    return pg.evaluate("(() => { const s = window.__wuxiaStage; if (!s) return null; const w = s.world; return { t: w.t, inCombat: w.h.inCombat, status: w.status, waves: w.waves.map(x => x.state), hp: w.hero.hp, combos: w.h.combosTriggered, fizzles: w.h.fizzles }; })()")

def grab_perf(pg, label):
    fr = pg.evaluate("window.__wuxiaStage.perf.frames.slice(5)")
    d = [f[0] for f in fr]; dc = [f[0] for f in fr if f[1]]
    res = {
        'stage': label, 'frames': len(d), 'avg_fps': round(1000 / statistics.mean(d), 1),
        'p95_ms': round(sorted(d)[int(len(d) * .95)], 1), 'max_ms': round(max(d), 1),
        'over50_all': sum(1 for x in d if x > 50), 'combat_frames': len(dc),
        'over50_combat': sum(1 for x in dc if x > 50), 'max_combat_ms': round(max(dc), 1) if dc else 0,
    }
    print('perf', res, flush=True); perf_all.append(res)

def play_stage(pg, label, fast, shots_on):
    pg.wait_for_selector('.rt-stage')
    if shots_on:
        pg.wait_for_timeout(700); shot(pg, f'{label}-01-title')
        pg.wait_for_timeout(900); shot(pg, f'{label}-02-running')
        pg.wait_for_function("window.__wuxiaStage && window.__wuxiaStage.world.h.inCombat", timeout=20000)
        pg.wait_for_timeout(450); shot(pg, f'{label}-03-fight')
        pg.wait_for_function("window.__wuxiaStage.world.h.casts > 6", timeout=20000)
        pg.wait_for_timeout(120); shot(pg, f'{label}-04-fight-fx')
        pg.wait_for_function("(() => { const w = window.__wuxiaStage.world; return w.waves[0].state === 'cleared' && !w.h.inCombat; })()", timeout=30000)
        pg.wait_for_timeout(250); shot(pg, f'{label}-05-run-after-wave')
    if fast:
        pg.get_by_role('button', name='2x').click()
    pg.wait_for_selector('.boss-intro', timeout=120000); pg.wait_for_timeout(900); shot(pg, f'{label}-06-boss-banner')
    pg.wait_for_selector('.stage-banner.phase, .stage-banner.victory, .rt-defeat', timeout=120000)
    if pg.locator('.stage-banner.phase').count():
        pg.wait_for_timeout(120); shot(pg, f'{label}-07-boss-phase')
    pg.wait_for_selector('.stage-banner.victory, .rt-defeat', timeout=120000)
    info = stage_info(pg); print(label, 'end', info, flush=True)
    grab_perf(pg, label)
    shot(pg, f'{label}-08-end')
    assert info['status'] == 'cleared', info

def drafts_until_map(pg):
    n = 0
    while True:
        st = run_state(pg)
        if st['screen'] in ('map', 'victory'):
            return n
        if st['screen'] == 'draft':
            if n == 0: shot(pg, 'draft-after-stage')
            pg.locator('.draft-card button.primary').first.click(); pg.wait_for_timeout(900); n += 1
        else:
            pg.wait_for_timeout(300)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1280, 'height': 720})
    pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.on('request', lambda r: ext.append(r.url) if not r.url.startswith(('file:', 'data:', 'blob:')) else None)
    pg.goto(URL); pg.wait_for_timeout(800)
    pg.locator('input').first.fill('20261201')
    pg.get_by_text('踏入风陵渡').click(); pg.wait_for_selector('.chapter-card'); pg.wait_for_timeout(400); pg.locator('.chapter-card').click()
    # —— 开局三选一（不能跳过）——
    pg.wait_for_selector('.draft-screen'); pg.wait_for_timeout(900); shot(pg, '00-start-draft')
    assert pg.get_by_text('跳过选卡').count() == 0
    st = run_state(pg); assert st['kind'] == 'start' and st['lib'] == 0, st
    pg.locator('.draft-card button.primary').first.click()
    # —— 直接进编排页：开战按钮在招式槽为空时禁用 ——
    pg.wait_for_selector('.prep-screen'); pg.wait_for_timeout(600)
    assert pg.locator('.stage-intel button.primary').is_disabled()
    shot(pg, '01-prep-empty')
    # 真拖拽：藏经阁第一本 → 第 1 个招式槽
    pg.locator('.manual-card').first.drag_to(pg.locator('.slot-row[data-slot="0"]'))
    pg.wait_for_timeout(300)
    assert pg.locator('.slot-row[data-slot="0"].filled').count() == 1, '拖拽进招式槽失败'
    assert not pg.locator('.stage-intel button.primary').is_disabled()
    shot(pg, '02-prep-dragged')
    # 换成整套 8 槽（6 招式 + 内功 + 轻功）跑全章
    pg.evaluate(f"window.__wuxiaDebug.setRoutine({ROUTINE})"); pg.wait_for_timeout(300)
    # 类型限制：把内功拖到招式槽不应生效
    before = pg.evaluate("window.__wuxiaDebug.getRun().slots.join(',')")
    pg.locator('.slot-row[data-slot="6"]').drag_to(pg.locator('.slot-row[data-slot="1"]')); pg.wait_for_timeout(200)
    after = pg.evaluate("window.__wuxiaDebug.getRun().slots.join(',')")
    assert before == after, ('内功不能进招式槽', before, after)
    shot(pg, '03-prep-typed-8-slots')
    pg.locator('.stage-intel button.primary').click()
    play_stage(pg, 's1', fast=False, shots_on=True)
    drafts_until_map(pg)
    # —— 副本二 ——
    pg.wait_for_selector('.map-marker.arrived', timeout=8000); pg.wait_for_timeout(300)
    pg.get_by_role('button', name='前往').click(); pg.wait_for_selector('.prep-screen'); pg.wait_for_timeout(400)
    pg.evaluate(f"window.__wuxiaDebug.setRoutine({ROUTINE})"); pg.wait_for_timeout(200)
    pg.locator('.stage-intel button.primary').click()
    play_stage(pg, 's2', fast=True, shots_on=False)
    drafts_until_map(pg)
    # —— 客栈 ——
    pg.wait_for_selector('.map-marker.arrived', timeout=8000); pg.wait_for_timeout(300)
    pg.get_by_role('button', name='前往').click(); pg.wait_for_selector('.prep-screen.inn'); pg.wait_for_timeout(400); shot(pg, '20-inn')
    pg.get_by_text('离开客栈').click()
    # —— 副本三 ——
    pg.wait_for_selector('.map-marker.arrived', timeout=8000); pg.wait_for_timeout(300)
    pg.get_by_role('button', name='前往').click(); pg.wait_for_selector('.prep-screen'); pg.wait_for_timeout(400)
    pg.evaluate(f"window.__wuxiaDebug.setRoutine({ROUTINE})"); pg.wait_for_timeout(200)
    pg.locator('.stage-intel button.primary').click()
    play_stage(pg, 's3', fast=False, shots_on=False)
    pg.wait_for_selector('.victory-screen', timeout=15000); pg.wait_for_timeout(600); shot(pg, '30-victory')
    b.close()

print('PERF', json.dumps(perf_all, ensure_ascii=False))
print('errors', errors); print('external', ext)
assert not errors and not ext
print('OK')
