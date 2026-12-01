import sys, re
from playwright.sync_api import sync_playwright
URL = 'file:///workspace/wuxia-web-demo/wuxia-demo.html'
errors, ext = [], []
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1366, 'height': 900})
    pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.on('request', lambda r: ext.append(r.url) if not r.url.startswith(('file:', 'data:', 'blob:')) else None)
    pg.goto(URL); pg.wait_for_timeout(500)
    seed = pg.locator('input').first
    seed.fill('20261201')
    pg.screenshot(path='shots/01-title.png', full_page=True)
    pg.get_by_text('踏入风陵渡').click(); pg.wait_for_timeout(300)
    pg.screenshot(path='shots/02-map.png', full_page=True)
    pg.get_by_role('button', name='前往').click(); pg.wait_for_timeout(300)
    pg.screenshot(path='shots/03-editor.png', full_page=True)
    # 尝试拖拽：把槽 1 拖到槽 3（HTML5 DnD）
    slots = pg.locator('.slot-card, .slot, [class*=slot]')
    print('slot-like elements:', slots.count())
    pg.get_by_text('开战').click(); pg.wait_for_timeout(200)
    for k in ['快']:
        btn = pg.get_by_role('button', name=k)
        if btn.count(): btn.first.click()
    pg.wait_for_timeout(2500)
    pg.screenshot(path='shots/04-battle-mid.png', full_page=True)
    pg.get_by_role('button', name='跳过战斗').click(); pg.wait_for_timeout(300)
    pg.screenshot(path='shots/05-battle-end.png', full_page=True)
    won = pg.get_by_text('胜利！继续领赏').count() > 0
    print('first battle won:', won)
    if won:
        pg.get_by_text('胜利！继续领赏').click(); pg.wait_for_timeout(300)
        pg.screenshot(path='shots/06-draft.png', full_page=True)
        pg.get_by_role('button', name='收入藏经阁').first.click(); pg.wait_for_timeout(300)
        pg.screenshot(path='shots/07-map-after.png', full_page=True)
    # 继续整章：每次跳过战斗、拿第一张卡
    for step in range(12):
        if pg.get_by_role('button', name='前往').count() == 0: break
        pg.get_by_role('button', name='前往').click(); pg.wait_for_timeout(150)
        if pg.get_by_text('离开客栈').count():
            pg.screenshot(path='shots/08-inn.png', full_page=True)
            pg.get_by_text('离开客栈').click(); continue
        pg.get_by_text('开战').click(); pg.wait_for_timeout(100)
        pg.get_by_role('button', name='跳过战斗').click(); pg.wait_for_timeout(150)
        if pg.get_by_text('胜利！继续领赏').count():
            pg.get_by_text('胜利！继续领赏').click(); pg.wait_for_timeout(150)
            pick = pg.get_by_role('button', name='收入藏经阁').first
            if pick.is_enabled(): pick.click()
            else: pg.get_by_text('跳过选卡').click()
            pg.wait_for_timeout(150)
        else:
            pg.screenshot(path='shots/09-defeat.png', full_page=True)
            print('defeated at step', step); break
    pg.screenshot(path='shots/10-final.png', full_page=True)
    print('final text:', pg.inner_text('body')[:300].replace('\n', ' | '))
    print('console/page errors:', errors)
    print('external requests:', ext)
    b.close()
