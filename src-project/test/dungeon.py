"""副本（横版卷轴）整章无头验证：python3 test/dungeon.py
走完 3 个副本 + 客栈：卷轴行走、拾取、多敌人波次、精英、关底首领登场/阶段转换、关底后研习、通关。
截图 → shots/dungeon/，并检查控制台无报错、无外部请求。"""
import sys
from playwright.sync_api import sync_playwright

URL = 'file:///workspace/wuxia-web-demo/wuxia-demo.html#debug'
OUT = 'shots/dungeon'
ROUTINE = "['tuna','luohan','jinzhong','kaishan','lianhuan']"  # 金刚伏魔 + 横扫
errors, ext, log = [], [], []

def shot(pg, name):
    pg.screenshot(path=f'{OUT}/{name}.png'); log.append(name); print('shot', name, flush=True)

def run_js(pg, js):
    return pg.evaluate(js)

def state(pg):
    return run_js(pg, "(() => { const r = window.__wuxiaDebug.getRun(); return r && { screen: r.screen, node: r.nodeIndex, hp: r.hp, gold: r.gold, wave: r.stage && r.stage.wave, qi: r.stage && r.stage.qi, taken: r.stage && r.stage.taken, slots: r.slotsCount, queue: r.draftQueue, kind: r.draftRewardKind, combos: r.discoveredCombos }; })()")

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1280, 'height': 720})
    pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.on('request', lambda r: ext.append(r.url) if not r.url.startswith(('file:', 'data:', 'blob:')) else None)
    pg.goto(URL); pg.wait_for_timeout(1000)
    pg.locator('input').first.fill('20261201')
    pg.get_by_text('踏入风陵渡').click(); pg.wait_for_selector('.chapter-card'); pg.wait_for_timeout(400); pg.locator('.chapter-card').click()
    pg.wait_for_selector('.map-screen'); pg.wait_for_selector('.map-marker.arrived'); pg.wait_for_timeout(300); shot(pg, '01-map')

    # —— 副本一：慢速完整走一遍，截关键帧 ——
    pg.get_by_role('button', name='前往').click(); pg.wait_for_selector('.prep-screen'); pg.wait_for_timeout(400)
    run_js(pg, f"window.__wuxiaDebug.setRoutine({ROUTINE})"); pg.wait_for_timeout(300)
    shot(pg, '02-prep-stage-intel')
    pg.get_by_text('进入副本').click(); pg.wait_for_selector('.stage-banner.stage-title'); pg.wait_for_timeout(700); shot(pg, '03-stage-title')
    pg.wait_for_selector('.world-hero.walking'); pg.wait_for_timeout(700); shot(pg, '04-walking-parallax')
    pg.wait_for_selector('.toast', timeout=10000); pg.wait_for_timeout(150); shot(pg, '05-pickup-toast')
    pg.wait_for_selector('.alert-mark', timeout=15000); pg.wait_for_timeout(200); shot(pg, '06-encounter-alert')
    pg.wait_for_selector('.encounter'); pg.wait_for_selector('.player.pose-strike', timeout=15000); pg.wait_for_timeout(100); shot(pg, '07-wave1-strike')
    pg.wait_for_selector('.cutin', timeout=20000); pg.wait_for_timeout(500); shot(pg, '08-juexue-cutin')
    s0 = state(pg)
    pg.wait_for_selector('.toast.reward', timeout=60000); pg.wait_for_timeout(250); shot(pg, '09-wave-clear-reward')
    s1 = state(pg); print('after wave1', s1)
    assert s1['wave'] == 1 and s1['screen'] == 'stage', s1
    # 第二波：两名山贼（多敌人 + 连环腿横扫）
    pg.wait_for_selector('.fighter.enemy.compact', timeout=20000)
    pg.get_by_role('button', name='2x').click()
    pg.wait_for_selector('.strike-fx.style-leg', timeout=30000); pg.wait_for_timeout(250); shot(pg, '10-multi-enemy-aoe')
    try:
        pg.wait_for_selector('.fighter.enemy.compact.pose-windup, .fighter.enemy.compact.pose-strike', timeout=4000); pg.wait_for_timeout(100); shot(pg, '11-enemy-attack')
    except Exception:
        print('wave2 ended before enemy attack (fine)')
    # 精英：跳过战斗
    pg.wait_for_function("window.__wuxiaDebug.getRun().stage?.wave === 2", timeout=40000)
    pg.wait_for_selector('.stage-banner.intro', timeout=40000); pg.wait_for_timeout(400); shot(pg, '12-elite-intro')
    pg.get_by_role('button', name='跳过战斗 ⏭').click()
    pg.wait_for_selector('.toast.reward', timeout=20000); pg.wait_for_timeout(200); shot(pg, '13-elite-loot-toast')
    s2 = state(pg); print('after elite', s2)
    assert s2['screen'] == 'stage', '精英后不应中途抽卡'
    pg.wait_for_selector('.boss-gate.open', timeout=20000); pg.wait_for_timeout(500); shot(pg, '14-boss-gate')
    pg.wait_for_selector('.boss-intro'); pg.wait_for_timeout(1500); shot(pg, '15-boss-intro')
    pg.wait_for_selector('.boss-bar', timeout=10000); pg.wait_for_timeout(1500); shot(pg, '16-boss-fight')
    try:
        pg.wait_for_selector('.stage-banner.phase', timeout=60000); pg.wait_for_timeout(500); shot(pg, '17-boss-phase')
    except Exception as e:
        print('phase banner not captured', e)
    pg.wait_for_selector('.draft-screen', timeout=90000); pg.wait_for_timeout(900); shot(pg, '18-draft-boss')
    s3 = state(pg); print('draft', s3)
    assert s3['kind'] == 'boss' and s3['queue'] == ['elite'] and s3['slots'] == 6, s3
    pg.get_by_role('button', name='收入藏经阁').first.click(); pg.wait_for_timeout(900)
    pg.wait_for_selector('.draft-screen'); pg.wait_for_timeout(700); shot(pg, '19-draft-elite-loot')
    assert state(pg)['kind'] == 'elite'
    pg.get_by_text('跳过选卡').click()
    pg.wait_for_selector('.map-marker.moving', timeout=5000); pg.wait_for_timeout(400); shot(pg, '20-map-travel')
    pg.wait_for_selector('.map-marker.arrived')

    # —— 其余：快速打通（编排页重设套路，战斗一律跳过，捕捉双煞阶段和终 boss 登场）——
    caught = set()
    import time
    t_end = time.time() + 300
    while time.time() < t_end:
        st = state(pg)
        if pg.locator('.victory-screen').count(): break
        if pg.locator('.result-panel.defeat').count():
            shot(pg, '90-defeat'); print('DEFEAT', st); break
        if pg.locator('.draft-screen').count() and pg.get_by_role('button', name='跳过选卡').is_enabled():
            pg.get_by_text('跳过选卡').click(); pg.wait_for_timeout(900); continue
        if pg.locator('.map-screen').count():
            pg.wait_for_selector('.map-marker.arrived'); pg.get_by_role('button', name='前往').click(); pg.wait_for_timeout(900); continue
        if pg.locator('.prep-screen.inn').count():
            if 'inn' not in caught: shot(pg, '21-inn'); caught.add('inn')
            pg.get_by_text('离开客栈').click(); pg.wait_for_timeout(900); continue
        if pg.locator('.prep-screen').count():
            run_js(pg, f"window.__wuxiaDebug.setRoutine({ROUTINE})"); pg.wait_for_timeout(200)
            if st['node'] == 3 and 'prep3' not in caught: shot(pg, '22-prep-jindao-intel'); caught.add('prep3')
            pg.get_by_text('进入副本').click(); pg.wait_for_timeout(900); continue
        if pg.locator('.boss-intro').count() and st['node'] == 3 and 'bi3' not in caught:
            pg.wait_for_timeout(1400); shot(pg, '23-final-boss-intro'); caught.add('bi3'); continue
        if pg.locator('.boss-bar-one + .boss-bar-one').count() and 'duo' not in caught:
            pg.wait_for_timeout(2500); shot(pg, '24-twins-boss'); caught.add('duo')
        if pg.locator('.encounter').count():
            if st['node'] == 3 and pg.locator('.boss-bar').count() and 'fb' not in caught:
                pg.get_by_role('button', name='2x').click()
                try:
                    pg.wait_for_selector('.stage-banner.phase', timeout=90000); pg.wait_for_timeout(400); shot(pg, '25-final-boss-phase')
                except Exception as e: print('no final phase', e)
                caught.add('fb'); continue
            btn = pg.get_by_role('button', name='跳过战斗 ⏭')
            if btn.count() and btn.is_enabled():
                btn.click()
            pg.wait_for_timeout(1500); continue
        pg.wait_for_timeout(500)
    pg.wait_for_timeout(1200)
    shot(pg, '26-final')
    fin = state(pg); print('final', fin)
    print('VICTORY' if pg.locator('.victory-screen').count() else 'NOT VICTORY')
    # —— 败北路径：只带吐纳诀（零伤害）进副本 → 第一波阵亡 → 返回标题 ——
    pg.close(); pg = b.new_page(viewport={'width': 1280, 'height': 720})
    pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(URL); pg.wait_for_timeout(800)
    pg.get_by_text('踏入风陵渡').click(); pg.wait_for_selector('.chapter-card'); pg.wait_for_timeout(300); pg.locator('.chapter-card').click()
    pg.wait_for_selector('.map-marker.arrived'); pg.get_by_role('button', name='前往').click(); pg.wait_for_selector('.prep-screen')
    run_js(pg, "window.__wuxiaDebug.setRoutine(['tuna'])"); pg.wait_for_timeout(200)
    pg.get_by_text('进入副本').click(); pg.wait_for_selector('.encounter', timeout=30000); pg.wait_for_timeout(1500)
    pg.get_by_role('button', name='跳过战斗 ⏭').click()
    pg.wait_for_selector('.result-panel.defeat', timeout=20000); pg.wait_for_timeout(600); shot(pg, '27-defeat')
    pg.get_by_text('返回标题').click(); pg.wait_for_timeout(1200)
    defeat_ok = pg.get_by_text('踏入风陵渡').count() > 0
    print('defeat -> title:', defeat_ok)
    print('console/page errors:', errors)
    print('external requests:', ext)
    b.close()
    sys.exit(0 if (not errors and fin['screen'] == 'victory' and defeat_ok) else 1)
