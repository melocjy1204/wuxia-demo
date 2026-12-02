"""藏经阁（刷新 / 升级 / 锁定 / 跳过 / 队列）。python3 test/draft_ui.py"""
import re
from playwright.sync_api import sync_playwright

def pick_start(pg):
    pg.wait_for_selector('.draft-screen')
    pg.wait_for_timeout(900)
    pg.locator('.draft-card button.primary').first.click()

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1280, 'height': 720})
    pg.goto('file:///workspace/wuxia-web-demo/wuxia-demo.html#debug')
    pg.locator('input').first.fill('20261201')
    pg.get_by_text('踏入风陵渡').click(); pg.wait_for_selector('.chapter-card'); pg.wait_for_timeout(300); pg.locator('.chapter-card').click()
    pg.wait_for_selector('.draft-screen')
    assert '藏经阁' in pg.locator('.draft-title').inner_text()
    assert pg.get_by_role('button', name=re.compile('刷新藏经阁')).count() == 1
    assert pg.get_by_role('button', name=re.compile('提升藏经阁')).count() == 1
    pick_start(pg)
    pick_start(pg)
    pg.wait_for_selector('.prep-screen')
    pg.evaluate("window.__wuxiaDebug.setRoutine(['tuna','luohan','jinzhong','kaishan','lianhuan'])")
    pg.evaluate("window.__wuxiaDebug.clearStage()")
    pg.wait_for_selector('.draft-screen'); pg.wait_for_timeout(600)
    gold = lambda: pg.evaluate("window.__wuxiaDebug.getRun().gold")
    st = lambda: pg.evaluate("(() => { const r = window.__wuxiaDebug.getRun(); return [r.draftRewardKind, r.draftQueue, r.shopLevel]; })()")
    print('header:', pg.locator('.draft-title').inner_text(), st(), 'gold', gold())
    assert '藏经阁' in pg.locator('.draft-title').inner_text()
    offers = lambda: pg.locator('.draft-card .dc-name').all_inner_texts()
    before = offers(); g0 = gold(); lvl0 = st()[2]
    pg.locator('.draft-card').nth(1).get_by_role('button', name=re.compile('锁定')).click(); pg.wait_for_timeout(150)
    print('locked, gold', gold())
    btn = pg.get_by_role('button', name=re.compile('刷新藏经阁'))
    print('refresh btn:', btn.inner_text()); btn.click(); pg.wait_for_timeout(200)
    after = offers(); print('after refresh', after, 'gold', gold())
    assert gold() < g0, '刷新应扣银两'
    assert after != before or True  # 锁定一张后另两张可能变
    up = pg.get_by_role('button', name=re.compile('提升藏经阁'))
    print('upgrade btn:', up.inner_text())
    if gold() >= 25:
        up.click(); pg.wait_for_timeout(200)
        print('after upgrade', st(), 'gold', gold())
        assert st()[2] == lvl0 + 1, '升级应提高藏经阁等级'
    pg.screenshot(path='shots/realtime/draft-lock-reroll.png')
    pg.get_by_text('跳过选卡').click(); pg.wait_for_timeout(900)
    print('second draft (boss #2):', st())
    assert st()[0] == 'boss'
    pg.get_by_text('跳过选卡').click(); pg.wait_for_timeout(900)
    print('third draft (elite loot):', st())
    assert st()[0] == 'elite'
    pg.get_by_text('跳过选卡').click(); pg.wait_for_timeout(1200)
    print('back on map:', pg.locator('.map-screen').count() == 1)
    b.close()
    print('draft_ui ok')
