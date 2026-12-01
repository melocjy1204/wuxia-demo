"""关底研习（锁定 / 重抽 / 跳过 / 精英战利品队列）。python3 test/draft_ui.py"""
import re
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1280, 'height': 720})
    pg.goto('file:///workspace/wuxia-web-demo/wuxia-demo.html#debug')
    pg.locator('input').first.fill('20261201')
    pg.get_by_text('踏入风陵渡').click(); pg.wait_for_selector('.chapter-card'); pg.wait_for_timeout(300); pg.locator('.chapter-card').click()
    pg.wait_for_selector('.draft-screen'); pg.wait_for_timeout(500); pg.locator('.draft-card button.primary').first.click(); pg.wait_for_selector('.prep-screen')
    pg.evaluate("window.__wuxiaDebug.setRoutine(['tuna','luohan','jinzhong','kaishan','lianhuan'])")
    pg.evaluate("window.__wuxiaDebug.clearStage()")
    pg.wait_for_selector('.draft-screen'); pg.wait_for_timeout(600)
    names = lambda: [t.split('\n')[1] if t.split('\n')[0].strip() in '' else t.split('\n')[0] for t in pg.locator('.draft-card h3, .draft-card .dc-name').all_inner_texts()] or pg.locator('.draft-card').all_inner_texts()
    gold = lambda: pg.evaluate("window.__wuxiaDebug.getRun().gold")
    st = lambda: pg.evaluate("(() => { const r = window.__wuxiaDebug.getRun(); return [r.draftRewardKind, r.draftQueue, r.slotsCount]; })()")
    print('header:', pg.locator('.draft-title').inner_text(), st(), 'gold', gold())
    pg.locator('.draft-card').nth(1).get_by_role('button', name=re.compile('锁定')).click(); pg.wait_for_timeout(150)
    print('locked, gold', gold())
    for k in range(2):
        btn = pg.get_by_role('button', name=re.compile('重抽未锁定'))
        print('reroll btn:', btn.inner_text()); btn.click(); pg.wait_for_timeout(150); print(' -> gold', gold())
    pg.screenshot(path='shots/realtime/draft-lock-reroll.png')
    pg.get_by_text('跳过选卡').click(); pg.wait_for_timeout(900)
    print('second draft (boss #2):', st())
    assert st()[0] == 'boss'
    pg.get_by_text('跳过选卡').click(); pg.wait_for_timeout(900)
    print('third draft (elite loot):', st())
    assert st()[0] == 'elite'
    pg.get_by_text('跳过选卡').click(); pg.wait_for_timeout(1200)
    print('back on map:', pg.locator('.map-screen').count() == 1, 'alert:', pg.get_by_text('敌军警觉').count() > 0)
    b.close()
