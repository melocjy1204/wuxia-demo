"""编排页拖拽：指针事件（鼠标/触摸），背包↔槽、槽内插入顺移。python3 test/drag.py"""
from playwright.sync_api import sync_playwright

def pick_start(pg):
    pg.wait_for_selector('.draft-screen')
    pg.wait_for_timeout(900)
    pg.locator('.draft-card button.primary').first.click()

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1280, 'height': 720})
    pg.goto('file:///workspace/wuxia-web-demo/wuxia-demo.html#debug')
    pg.get_by_text('踏入风陵渡').click(); pg.wait_for_selector('.chapter-card'); pg.wait_for_timeout(300); pg.locator('.chapter-card').click()
    pick_start(pg)
    pick_start(pg)
    pg.wait_for_selector('.prep-screen'); pg.wait_for_timeout(500)
    assert pg.locator('button', has_text='上阵').count() == 0, '不应再有点击上阵'
    assert pg.locator('.prep-routine').count() == 1 and pg.locator('.prep-bag').count() == 1
    pg.evaluate("window.__wuxiaDebug.setRoutine(['luohan','chansi','jinzhong','lianhuan','yijin'])"); pg.wait_for_timeout(200)
    rows = pg.locator('.slot-row')
    names = lambda: [rows.nth(i).locator('.slot-name').inner_text().split()[1] if rows.nth(i).locator('.slot-name').count() else '-' for i in range(rows.count())]
    before = names(); print('before:', before)
    rows.nth(0).drag_to(rows.nth(2)); pg.wait_for_timeout(200)
    after = names(); print('after slot drag 1->3:', after)
    assert after[:3] == [before[1], before[2], before[0]], '应为插入顺移'
    # 卸下：把第 2 槽拖回背包
    rows.nth(1).drag_to(pg.locator('.prep-bag')); pg.wait_for_timeout(200)
    print('after unequip 2 via bag drop:', names())
    assert names()[1] == '-', '拖回背包应卸下'
    lib = pg.locator('.manual-card').filter(has_text='金钟罩')
    if lib.count():
        lib.first.drag_to(pg.locator('.slot-row').nth(0)); pg.wait_for_timeout(200)
        print('after bag drag 金钟罩到 1 号位:', names())
    b4 = names(); pg.locator('.slot-row[data-slot="6"]').drag_to(pg.locator('.slot-row[data-slot="0"]')); pg.wait_for_timeout(200)
    assert names() == b4, '内功不应进招式槽'
    pg.screenshot(path='shots/realtime/prep-drag-insert.png')
    b.close()
    print('drag ok')
