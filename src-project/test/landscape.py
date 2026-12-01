"""横版 + 转场 + 战斗表演 的无头验证。用法：python3 test/landscape.py [W H]"""
import sys, time
from playwright.sync_api import sync_playwright

W, H = (int(sys.argv[1]), int(sys.argv[2])) if len(sys.argv) > 2 else (1280, 720)
TAG = f'{W}x{H}'
URL = 'file:///workspace/wuxia-web-demo/wuxia-demo.html#debug'
OUT = 'shots/landscape'
errors, ext = [], []

def shot(pg, name):
    pg.screenshot(path=f'{OUT}/{TAG}-{name}.png')
    print('shot', name)

def wait_sel(pg, sel, timeout=15000):
    pg.wait_for_selector(sel, timeout=timeout, state='attached')

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': W, 'height': H}, record_video_dir=f'{OUT}/video-{TAG}', record_video_size={'width': W, 'height': H})
    pg = ctx.new_page()
    pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.on('request', lambda r: ext.append(r.url) if not r.url.startswith(('file:', 'data:', 'blob:')) else None)
    pg.goto(URL); pg.wait_for_timeout(1600)
    pg.locator('input').first.fill('20261201')
    shot(pg, '01-title')
    pg.get_by_text('踏入风陵渡').click()
    pg.wait_for_timeout(180); shot(pg, '01b-ink-transition')
    wait_sel(pg, '.chapter-card'); pg.wait_for_timeout(1500); shot(pg, '02-chapter-card')
    pg.locator('.chapter-card').click()
    wait_sel(pg, '.map-screen'); pg.wait_for_timeout(800); shot(pg, '03-map')
    pg.get_by_role('button', name='前往').click()
    wait_sel(pg, '.prep-screen'); pg.wait_for_timeout(600)
    # 强制套路：罗汉拳 → 金钟罩 → 开山掌 = 第 1 回合触发「金刚伏魔」（山贼 30 血打不死，绝学能结算）
    pg.evaluate("window.__wuxiaDebug.setRoutine(['luohan','jinzhong','kaishan','lianhuan'])")
    pg.wait_for_timeout(300); shot(pg, '04-editor')
    pg.get_by_text('开战').click()
    wait_sel(pg, '.stage-banner.intro'); pg.wait_for_timeout(500); shot(pg, '05-battle-intro')
    wait_sel(pg, '.stage-banner.round'); pg.wait_for_timeout(250); shot(pg, '06-round-banner')
    wait_sel(pg, '.player.pose-strike'); pg.wait_for_timeout(120); shot(pg, '07-strike')
    wait_sel(pg, '.cutin'); pg.wait_for_timeout(500); shot(pg, '08-juexue-cutin')
    wait_sel(pg, '.big-word.fizzle', 20000); pg.wait_for_timeout(250); shot(pg, '09a-fizzle')
    wait_sel(pg, '.enemy.pose-windup, .enemy.pose-strike, .enemy.pose-dead', 20000); pg.wait_for_timeout(150); shot(pg, '09-enemy-or-end')
    wait_sel(pg, '.result-panel', 60000); pg.wait_for_timeout(600); shot(pg, '10-result')
    pg.get_by_text('继续领赏').click()
    wait_sel(pg, '.draft-screen'); pg.wait_for_timeout(300); shot(pg, '11-draft-slidein')
    pg.wait_for_timeout(700); shot(pg, '12-draft')
    pg.get_by_role('button', name='收入藏经阁').first.click()
    wait_sel(pg, '.map-marker.moving', 5000); pg.wait_for_timeout(400); shot(pg, '13-map-travel')
    wait_sel(pg, '.map-marker.arrived'); pg.wait_for_timeout(200); shot(pg, '14-map-arrived')

    # 第二场：正常套路，2x，截取敌方出手 & 断招（如有）
    pg.get_by_role('button', name='前往').click(); wait_sel(pg, '.prep-screen'); pg.wait_for_timeout(500)
    pg.get_by_text('开战').click(); wait_sel(pg, '.battle-screen')
    try:
        wait_sel(pg, '.enemy.pose-strike', 30000); shot(pg, '15-enemy-attack')
    except Exception as e:
        print('no enemy strike captured', e)
    pg.get_by_role('button', name='2x').click()
    pg.get_by_role('button', name='战报 ▸').click(); pg.wait_for_timeout(400); shot(pg, '16-log-collapsed')
    pg.get_by_role('button', name='跳过战斗 ⏭').click()
    wait_sel(pg, '.result-panel', 10000); pg.wait_for_timeout(500); shot(pg, '17-after-skip')

    # 整章快速打通（跳过战斗）验证无报错
    for step in range(14):
        if pg.locator('.victory-screen').count(): break
        if pg.get_by_text('继续领赏').count():
            pg.get_by_text('继续领赏').click(); wait_sel(pg, '.draft-screen'); pg.wait_for_timeout(500)
            pick = pg.get_by_role('button', name='收入藏经阁').first
            if pick.is_enabled(): pick.click()
            else: pg.get_by_text('跳过选卡').click()
            pg.wait_for_timeout(900)
            continue
        if pg.locator('.result-panel.defeat').count():
            shot(pg, '18-defeat'); print('defeat at', step); break
        if pg.locator('.map-screen').count():
            pg.wait_for_selector('.map-marker.arrived', timeout=5000)
            pg.get_by_role('button', name='前往').click(); pg.wait_for_timeout(900)
            if pg.locator('.prep-screen.inn').count():
                shot(pg, '19-inn'); pg.get_by_text('离开客栈').click(); pg.wait_for_timeout(900); continue
            pg.get_by_text('开战').click(); wait_sel(pg, '.battle-screen'); pg.wait_for_timeout(500)
            pg.get_by_role('button', name='跳过战斗 ⏭').click(); wait_sel(pg, '.result-panel', 10000); pg.wait_for_timeout(300)
    pg.wait_for_timeout(800)
    shot(pg, '20-final')
    if not pg.locator('.victory-screen').count():
        # 通关页布局检查（调试钩子直达）
        if pg.locator('.hud-bar').count():
            pg.evaluate("window.__wuxiaDebug.gotoVictory()"); pg.wait_for_timeout(1400); shot(pg, '21-victory-layout')
    print('final screen:', 'victory' if pg.locator('.victory-screen').count() else 'other')
    print('console/page errors:', errors)
    print('external requests:', ext)
    ctx.close(); b.close()
