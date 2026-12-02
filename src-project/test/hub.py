"""v0.6 营地：底部功能栏切页、套路页拖拽 / 点选上阵（鼠标 + 触摸）、背包分页、合成页、路线页。
python3 test/hub.py    截图 → shots/v06/"""
from playwright.sync_api import sync_playwright

URL = 'file:///workspace/wuxia-web-demo/wuxia-demo.html#debug'
SHOTS = '/workspace/wuxia-web-demo/shots/v06'
ok = 0


def check(name, cond, detail=''):
    global ok
    if not cond:
        raise AssertionError(f'FAIL {name} {detail}')
    ok += 1
    print('PASS', name, detail)


def start(pg):
    pg.goto(URL)
    pg.get_by_text('踏入风陵渡').click()
    pg.wait_for_selector('.chapter-card')
    pg.wait_for_timeout(400)
    pg.locator('.chapter-card').click()
    pg.wait_for_selector('.hub-screen')
    pg.wait_for_timeout(900)


def run(pg):
    return pg.evaluate('window.__wuxiaDebug.getRun()')


def slot_ids(pg):
    r = run(pg)
    lib = {m['uid']: m['id'] for m in r['library']}
    return [lib.get(u, '-') if u else '-' for u in r['slots']]


def center(loc):
    b = loc.bounding_box()
    return b['x'] + b['width'] / 2, b['y'] + b['height'] / 2


def mouse_drag(pg, src, dst, check_hover=None):
    x0, y0 = center(src)
    x1, y1 = center(dst)
    pg.mouse.move(x0, y0)
    pg.mouse.down()
    for i in range(1, 9):
        pg.mouse.move(x0 + (x1 - x0) * i / 8, y0 + (y1 - y0) * i / 8)
        pg.wait_for_timeout(16)
    hover = check_hover() if check_hover else None
    pg.mouse.up()
    pg.wait_for_timeout(150)
    return hover


def touch_drag(pg, cdp, src, dst, check_hover=None):
    x0, y0 = center(src)
    x1, y1 = center(dst)
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x0, 'y': y0}]})
    pg.wait_for_timeout(30)
    for i in range(1, 11):
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x0 + (x1 - x0) * i / 10, 'y': y0 + (y1 - y0) * i / 10}]})
        pg.wait_for_timeout(16)
    hover = check_hover() if check_hover else None
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    pg.wait_for_timeout(150)
    return hover


def tab(pg, name):
    pg.locator(f'.nav-btn[data-tab="{name}"]').click()
    pg.wait_for_timeout(200)


def pick_two_starts(pg, tap=False):
    for k in range(2):
        btn = pg.locator('.draft-card .pick-btn').first
        btn.tap() if tap else btn.click()
        pg.wait_for_timeout(350)
    check('开局两次选功后藏经阁清空', len(run(pg)['draftCards']) == 0 and len(run(pg)['library']) == 2)


with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])

    # ======================= 桌面 1280×720 · 鼠标 =======================
    pg = b.new_page(viewport={'width': 1280, 'height': 720})
    start(pg)
    check('开局落在营地「藏经阁」页', pg.locator('.nav-btn.active').get_attribute('data-tab') == 'shop' and pg.locator('.shop-page .draft-card').count() == 3)
    check('底部功能栏 5 个按钮', pg.locator('.hub-nav .nav-btn').count() == 5)
    check('藏经阁按钮有待领取角标', pg.locator('.nav-btn[data-tab="shop"] .nav-badge').inner_text() == '2')
    pg.wait_for_timeout(600)
    pg.screenshot(path=f'{SHOTS}/desktop-shop-start.png')
    pick_two_starts(pg)

    # 一页一功能：切换每个页面
    for name, cls in [('routine', '.routine-page'), ('shop', '.shop-page'), ('forge', '.forge-page'), ('route', '.route-page'), ('codex', '.codex-page')]:
        tab(pg, name)
        check(f'切到「{name}」页只显示该页', pg.locator(cls).count() == 1 and pg.locator('.hub-page > .page').count() == 1)
    pg.keyboard.press('1')
    pg.wait_for_timeout(150)
    check('快捷键 1 = 套路页', pg.locator('.routine-page').count() == 1)
    check('套路页不在背包里做合成（无合成按钮）', pg.locator('.routine-page button', has_text='合成').count() == 0)

    # --- 鼠标拖：背包 → 招式槽，拖动时槽高亮 ---
    cell = pg.locator('.bag-cell.filled').first
    first_id = run(pg)['library'][0]['id']
    hover = mouse_drag(pg, cell, pg.locator('.slot-cell[data-slot="0"]'),
                       lambda: (pg.locator('.slot-cell[data-slot="0"].drag-over').count(), pg.locator('.slot-cell.can-drop').count(), pg.locator('.held-ghost').count()))
    check('拖动中目标槽高亮 + 可放槽亮起 + 拖影', hover[0] == 1 and hover[1] >= 6 and hover[2] == 1, str(hover))
    check('鼠标拖到槽 1 = 上阵', slot_ids(pg)[0] == first_id, str(slot_ids(pg)))
    # --- 点选：点背包 → 点槽 ---
    second_id = [m['id'] for m in run(pg)['library'] if m['uid'] not in run(pg)['slots']][0]
    pg.locator('.bag-cell.filled').first.click()
    pg.wait_for_timeout(100)
    check('点一下 = 拿在手上（格子高亮）', pg.locator('.bag-cell.held').count() == 1 and pg.locator('.held-info.on').count() == 1)
    pg.locator('.slot-cell[data-slot="1"]').click()
    pg.wait_for_timeout(150)
    check('再点槽 2 = 放下', slot_ids(pg)[1] == second_id, str(slot_ids(pg)))
    pg.screenshot(path=f'{SHOTS}/desktop-routine.png')
    # --- 槽 → 背包 = 卸下（拖） ---
    mouse_drag(pg, pg.locator('.slot-cell[data-slot="1"]'), pg.locator('.bag-grid'))
    check('从槽拖回背包 = 卸下', slot_ids(pg)[1] == '-', str(slot_ids(pg)))
    # --- 槽 → 背包（点选） ---
    pg.locator('.slot-cell[data-slot="0"]').click()
    pg.locator('.bag-cell.empty').nth(3).click()
    pg.wait_for_timeout(150)
    check('点槽再点背包空格 = 卸下', slot_ids(pg)[0] == '-', str(slot_ids(pg)))
    # --- 槽内插入顺移 / 类型限制 ---
    pg.evaluate("window.__wuxiaDebug.setRoutine(['luohan','chansi','jinzhong','lianhuan','yijin'])")
    pg.wait_for_timeout(200)
    before = slot_ids(pg)
    mouse_drag(pg, pg.locator('.slot-cell[data-slot="0"]'), pg.locator('.slot-cell[data-slot="2"]'))
    after = slot_ids(pg)
    check('槽 1 拖到槽 3 = 插入顺移', after[:3] == [before[1], before[2], before[0]], str(after))
    b4 = slot_ids(pg)
    hover = mouse_drag(pg, pg.locator('.slot-cell[data-slot="6"]'), pg.locator('.slot-cell[data-slot="0"]'),
                       lambda: pg.locator('.slot-cell[data-slot="0"].drag-bad').count())
    check('内功拖到招式槽：红框提示且不生效', hover == 1 and slot_ids(pg) == b4)
    # 拖到空白处 = 放回原处
    mouse_drag(pg, pg.locator('.slot-cell[data-slot="0"]'), pg.locator('.page-head h2'))
    check('拖到空白处松手 = 放回原处', slot_ids(pg) == b4)

    # --- 背包分页（固定格子，不滚动） ---
    pg.evaluate('window.__wuxiaDebug.fillBag(24)')
    pg.wait_for_timeout(200)
    check('背包每页 16 格、共 2 页', pg.locator('.bag-cell').count() == 16 and pg.locator('.pager-num').inner_text() == '1/2')
    ov = pg.evaluate("(() => { const g = document.querySelector('.bag-grid'); return [g.scrollHeight, g.clientHeight, getComputedStyle(g).overflowY]; })()")
    check('背包网格不滚动（内容不溢出）', ov[0] <= ov[1] + 1, str(ov))
    pg.screenshot(path=f'{SHOTS}/desktop-routine-bag-page1.png')
    pg.locator('.pager-btn').nth(1).click()
    pg.wait_for_timeout(150)
    check('翻到第 2 页：8 本 + 8 空格', pg.locator('.bag-cell.filled').count() == 8 and pg.locator('.pager-num').inner_text() == '2/2')
    # 从第 2 页拖到槽
    pg.locator('.filter-btn', has_text='招式').click()
    pg.wait_for_timeout(100)
    check('筛选「招式」只显示招式', all(pg.locator('.bag-cell.filled .mf-type.slot-move').count() == pg.locator('.bag-cell.filled').count() for _ in [0]))
    pg.locator('.filter-btn', has_text='全部').click()

    # --- 合成页 ---
    tab(pg, 'forge')
    pg.evaluate('window.__wuxiaDebug.fillBag(24)')
    pg.wait_for_timeout(200)
    # dbg_1 与 dbg_19 同名同 Lv2
    a = pg.locator('.bag-cell[data-bag-uid="dbg_1"]')
    mouse_drag(pg, a, pg.locator('.forge-cell[data-forge="0"]'))
    pg.locator('.pager-btn').nth(1).click()
    pg.wait_for_timeout(100)
    pg.locator('.bag-cell[data-bag-uid="dbg_19"]').click()
    pg.locator('.forge-cell[data-forge="1"]').click()
    pg.wait_for_timeout(150)
    check('合成炉：拖一本 + 点一本放入两格', pg.locator('.forge-cell.result.ready').count() == 1)
    pg.screenshot(path=f'{SHOTS}/desktop-forge.png')
    lv_before = next(m for m in run(pg)['library'] if m['uid'] == 'dbg_1')['level']
    pg.locator('.forge-btns button', has_text='合成').click()
    pg.wait_for_timeout(150)
    lib = run(pg)['library']
    check('合成：两本合一、升一级', len(lib) == 23 and any(m['level'] == lv_before + 1 and m['id'] == 'yiyang' or m['level'] == lv_before + 1 for m in lib) and pg.locator('.forge-msg').inner_text().startswith('合成成功'))
    gold0 = run(pg)['gold']
    pg.locator('.pager-btn').nth(0).click()
    mouse_drag(pg, pg.locator('.bag-cell.filled').first, pg.locator('.forge-cell[data-forge="2"]'))
    pg.locator('.forge-group button', has_text='散功').click()
    pg.wait_for_timeout(150)
    check('散功台：散功得 5 银两', len(run(pg)['library']) == 22 and run(pg)['gold'] == gold0 + 5)

    # --- 藏经阁空置时 ---
    tab(pg, 'shop')
    check('藏经阁空置：显示空书架，刷新不可用', pg.locator('.shop-empty').count() == 1 and pg.locator('.side-btn', has_text='刷新').is_disabled())

    # --- 路线页 ---
    pg.evaluate("window.__wuxiaDebug.setRoutine(['tuna','chansi','youlong','kaishan','luohan','lianhuan','yijin','lingbo'])")
    tab(pg, 'route')
    check('路线：第 1 站 3 个可选副本、各带流派倾向', pg.locator('.route-card').count() == 3 and pg.locator('.route-card .rc-school').count() == 3)
    check('路线：左侧行程 4 站，终局固定', pg.locator('.rt-node').count() == 4 and pg.locator('.rt-node.final').count() == 1)
    txt = pg.locator('.route-page').inner_text()
    check('不预览关底首领（路线页无首领名 / 血量）', '金刀寨主' not in txt and '独眼虎' not in txt and '黑白双煞' not in txt)
    check('编排相关页都没有首领预览面板', pg.locator('.stage-intel').count() == 0)
    pg.screenshot(path=f'{SHOTS}/desktop-route.png')
    school = pg.locator('.route-card').nth(1).get_attribute('class')
    node_id = pg.locator('.route-card').nth(1).get_attribute('data-node')
    pg.locator('.route-card').nth(1).locator('.choose-btn').click()
    pg.wait_for_selector('.stage-screen', timeout=5000)
    r = run(pg)
    check('选择节点 → 进入副本，倾向随之改变', r['screen'] == 'stage' and r['routePick'][0] == node_id and r['school'] in school, f"{r['school']} / {school}")
    pg.wait_for_timeout(1200)
    pg.screenshot(path=f'{SHOTS}/desktop-stage.png')
    pg.evaluate('window.__wuxiaDebug.clearStage()')
    pg.wait_for_selector('.hub-screen')
    pg.wait_for_timeout(300)
    r = run(pg)
    check('副本告破 → 回营地，下一站已生成，奖励在藏经阁', r['screen'] == 'prep' and r['nodeIndex'] == 1 and len(r['route']) == 2 and len(r['draftCards']) == 3)
    tab(pg, 'shop')
    check('藏经阁显示当前流派倾向', pg.locator('.shop-bias .school-chip').first.inner_text().startswith(('少林', '华山', '武当')))
    pg.wait_for_timeout(900)
    pg.screenshot(path=f'{SHOTS}/desktop-shop-reward.png')
    tab(pg, 'route')
    check('有待领取研习时不能出发', pg.locator('.route-card .choose-btn').first.is_disabled() and pg.locator('.route-block').count() == 1)
    pg.screenshot(path=f'{SHOTS}/desktop-route-row2.png')
    tab(pg, 'codex')
    pg.screenshot(path=f'{SHOTS}/desktop-codex.png')
    pg.close()

    # ======================= 手机横屏 844×390 · 触摸 =======================
    ctx = b.new_context(viewport={'width': 844, 'height': 390}, has_touch=True, is_mobile=True, device_scale_factor=2)
    pg = ctx.new_page()
    cdp = ctx.new_cdp_session(pg)
    start(pg)
    pg.wait_for_timeout(600)
    pg.screenshot(path=f'{SHOTS}/mobile-shop-start.png')
    pick_two_starts(pg, tap=True)
    pg.locator('.nav-btn[data-tab="routine"]').tap()
    pg.wait_for_timeout(200)
    check('[手机] 点底栏切到套路页', pg.locator('.routine-page').count() == 1)
    box = pg.locator('.bag-cell').first.bounding_box()
    check('[手机] 背包格子足够大（≥ 40×40 CSS px）', box['width'] >= 40 and box['height'] >= 40, f"{box['width']:.0f}×{box['height']:.0f}")
    lib0 = run(pg)['library'][0]['id']
    hover = touch_drag(pg, cdp, pg.locator('.bag-cell.filled').first, pg.locator('.slot-cell[data-slot="0"]'),
                       lambda: pg.locator('.slot-cell[data-slot="0"].drag-over').count())
    check('[手机] 触摸按住即拖（无需长按）、槽高亮、放下上阵', hover == 1 and slot_ids(pg)[0] == lib0, str(slot_ids(pg)))
    lib1 = [m['id'] for m in run(pg)['library'] if m['uid'] not in run(pg)['slots']][0]
    pg.locator('.bag-cell.filled').first.tap()
    pg.wait_for_timeout(100)
    check('[手机] 轻点 = 拿在手上', pg.locator('.bag-cell.held').count() == 1)
    pg.locator('.slot-cell[data-slot="1"]').tap()
    pg.wait_for_timeout(150)
    check('[手机] 再点槽 = 放下', slot_ids(pg)[1] == lib1, str(slot_ids(pg)))
    pg.screenshot(path=f'{SHOTS}/mobile-routine.png')
    touch_drag(pg, cdp, pg.locator('.slot-cell[data-slot="1"]'), pg.locator('.bag-grid'))
    check('[手机] 触摸拖回背包 = 卸下', slot_ids(pg)[1] == '-', str(slot_ids(pg)))
    pg.evaluate('window.__wuxiaDebug.fillBag(24)')
    pg.wait_for_timeout(200)
    pg.locator('.pager-btn').nth(1).tap()
    pg.wait_for_timeout(150)
    check('[手机] 翻页按钮可点', pg.locator('.pager-num').inner_text() == '2/2')
    pg.screenshot(path=f'{SHOTS}/mobile-routine-bag-page2.png')
    pg.locator('.nav-btn[data-tab="forge"]').tap()
    pg.wait_for_timeout(200)
    touch_drag(pg, cdp, pg.locator('.bag-cell[data-bag-uid="dbg_3"]'), pg.locator('.forge-cell[data-forge="0"]'))
    pg.locator('.pager-btn').nth(1).tap()
    pg.wait_for_timeout(100)
    touch_drag(pg, cdp, pg.locator('.bag-cell[data-bag-uid="dbg_21"]'), pg.locator('.forge-cell[data-forge="1"]'))
    check('[手机] 触摸拖两本进合成炉', pg.locator('.forge-cell.result.ready').count() == 1)
    pg.screenshot(path=f'{SHOTS}/mobile-forge.png')
    pg.locator('.forge-btns button', has_text='合成').tap()
    pg.wait_for_timeout(150)
    check('[手机] 合成成功', len(run(pg)['library']) == 23)
    pg.locator('.nav-btn[data-tab="shop"]').tap()
    pg.wait_for_timeout(200)
    pg.screenshot(path=f'{SHOTS}/mobile-shop-empty.png')
    pg.evaluate("window.__wuxiaDebug.setRoutine(['tuna','chansi','youlong','kaishan','luohan','lianhuan','yijin','lingbo'])")
    pg.locator('.nav-btn[data-tab="route"]').tap()
    pg.wait_for_timeout(250)
    pg.screenshot(path=f'{SHOTS}/mobile-route.png')
    pg.locator('.route-card').first.locator('.choose-btn').tap()
    pg.wait_for_selector('.stage-screen', timeout=5000)
    check('[手机] 路线选择进入副本', run(pg)['screen'] == 'stage')
    pg.evaluate('window.__wuxiaDebug.clearStage()')
    pg.wait_for_selector('.hub-screen')
    pg.wait_for_timeout(400)
    pg.locator('.nav-btn[data-tab="shop"]').tap()
    pg.wait_for_timeout(1000)
    pg.screenshot(path=f'{SHOTS}/mobile-shop-reward.png')
    pg.locator('.nav-btn[data-tab="codex"]').tap()
    pg.wait_for_timeout(200)
    pg.screenshot(path=f'{SHOTS}/mobile-codex.png')
    ctx.close()
    b.close()
print(f'\nhub ok · {ok} checks')
