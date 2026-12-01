"""编排页拖拽：拖到已占用槽位 = 插入（其后顺移），不是交换。python3 test/drag.py"""
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1280, 'height': 720})
    pg.goto('file:///workspace/wuxia-web-demo/wuxia-demo.html#debug')
    pg.get_by_text('踏入风陵渡').click(); pg.wait_for_selector('.chapter-card'); pg.wait_for_timeout(300); pg.locator('.chapter-card').click()
    pg.wait_for_selector('.draft-screen'); pg.wait_for_timeout(500); pg.locator('.draft-card button.primary').first.click(); pg.wait_for_selector('.prep-screen'); pg.wait_for_timeout(500)
    pg.evaluate("window.__wuxiaDebug.setRoutine(['luohan','chansi','jinzhong','lianhuan','yijin'])"); pg.wait_for_timeout(200)
    rows = pg.locator('.slot-row')
    names = lambda: [rows.nth(i).inner_text().split('\n')[1] if rows.nth(i).locator('.slot-name').count() else '-' for i in range(rows.count())]
    before = names(); print('before:', before)
    rows.nth(0).drag_to(rows.nth(2)); pg.wait_for_timeout(200)
    after = names(); print('after slot drag 1->3:', after)
    assert after[:3] == [before[1], before[2], before[0]], '应为插入顺移'
    pg.locator('.slot-row').nth(1).get_by_role('button', name='✕').click(); pg.wait_for_timeout(150)
    print('after unequip 2:', names())
    lib = pg.locator('.manual-card').filter(has_text='金钟罩')
    if lib.count():
        lib.first.drag_to(pg.locator('.slot-row').nth(0)); pg.wait_for_timeout(200)
        print('after lib drag 金钟罩(已装备→移动到1号位):', names())
    # 类型槽：内功拖到招式槽无效
    b4 = names(); pg.locator('.slot-row[data-slot="6"]').drag_to(pg.locator('.slot-row[data-slot="0"]')); pg.wait_for_timeout(200)
    assert names() == b4, '内功不应进招式槽'
    pg.screenshot(path='shots/realtime/prep-drag-insert.png')
    b.close()
