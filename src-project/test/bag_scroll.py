"""背包紧凑格子 + 滚动，不与拖拽冲突。桌面 1280×720 与手机横屏 844×390。python3 test/bag_scroll.py"""
import os
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
OUT = os.path.join(ROOT, 'shots/v051')
os.makedirs(OUT, exist_ok=True)
HTML = 'file://' + os.path.join(ROOT, 'wuxia-demo.html#debug')

def pick_start(pg):
    pg.wait_for_selector('.draft-screen')
    pg.wait_for_timeout(900)
    pg.locator('.draft-card button.primary').first.click()

def enter_prep(pg, seed='bagscroll'):
    pg.locator('input').first.fill(seed)
    pg.get_by_text('踏入风陵渡').click()
    pg.wait_for_selector('.chapter-card')
    pg.wait_for_timeout(300)
    pg.locator('.chapter-card').click()
    pick_start(pg)
    pick_start(pg)
    pg.wait_for_selector('.prep-screen')
    pg.wait_for_timeout(500)
    pg.evaluate('window.__wuxiaDebug.fillBag(24)')
    pg.wait_for_timeout(200)

def metrics(pg):
    return pg.evaluate("""() => {
      const el = document.querySelector('.manual-grid');
      const cards = [...el.querySelectorAll('.manual-card')];
      const last = cards[cards.length - 1];
      const er = el.getBoundingClientRect();
      const lr = last.getBoundingClientRect();
      return {
        n: cards.length,
        sh: el.scrollHeight, ch: el.clientHeight,
        sw: el.scrollWidth, cw: el.clientWidth,
        top: el.scrollTop, left: el.scrollLeft,
        lastVisible: lr.bottom <= er.bottom + 1 && lr.top >= er.top - 1
          && lr.right <= er.right + 1 && lr.left >= er.left - 1
      };
    }""")

def slot_names(pg):
    rows = pg.locator('.slot-row')
    out = []
    for i in range(rows.count()):
        name = rows.nth(i).locator('.slot-name')
        out.append(name.inner_text().split()[1] if name.count() else '-')
    return out

def cdp_swipe(page, x1, y1, x2, y2, steps=12):
    session = page.context.new_cdp_session(page)
    session.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x1, 'y': y1, 'id': 1}]})
    page.wait_for_timeout(30)
    for i in range(1, steps + 1):
        x = x1 + (x2 - x1) * i / steps
        y = y1 + (y2 - y1) * i / steps
        session.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x, 'y': y, 'id': 1}]})
        page.wait_for_timeout(16)
    session.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    session.detach()

def pointer_hold_drag(page, start_sel, end_sel, hold_ms=200, steps=20):
    """派发 pointerType=touch 的指针事件：按住后再拖到目标（测背包拖拽钩子）。"""
    page.evaluate(
        """async ({ startSel, endSel, holdMs, steps }) => {
          const a = document.querySelector(startSel);
          const b = document.querySelector(endSel);
          const ar = a.getBoundingClientRect();
          const br = b.getBoundingClientRect();
          const x1 = ar.left + ar.width / 2, y1 = ar.top + ar.height / 2;
          const x2 = br.left + br.width / 2, y2 = br.top + br.height / 2;
          const fire = (target, type, x, y) => {
            target.dispatchEvent(new PointerEvent(type, {
              bubbles: true, cancelable: true, composed: true,
              pointerType: 'touch', pointerId: 7, isPrimary: true,
              clientX: x, clientY: y, buttons: type === 'pointerup' ? 0 : 1,
              view: window
            }));
          };
          fire(a, 'pointerdown', x1, y1);
          await new Promise((r) => setTimeout(r, holdMs));
          for (let i = 1; i <= steps; i++) {
            fire(window, 'pointermove', x1 + (x2 - x1) * i / steps, y1 + (y2 - y1) * i / steps);
          }
          fire(window, 'pointerup', x2, y2);
        }""",
        {'startSel': start_sel, 'endSel': end_sel, 'holdMs': hold_ms, 'steps': steps},
    )

def assert_scrollable(m, where):
    overflow = m['sh'] > m['ch'] + 2 or m['sw'] > m['cw'] + 2
    assert m['n'] >= 20, f'{where}: expected 20+ cards, got {m["n"]}'
    assert overflow, f'{where}: bag should overflow, {m}'
    assert not m['lastVisible'], f'{where}: last card should start off-screen, {m}'
    print(where, 'overflow ok', m)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])

    # ---- desktop ----
    pg = b.new_page(viewport={'width': 1280, 'height': 720})
    pg.goto(HTML)
    enter_prep(pg, 'bag-desk')
    m0 = metrics(pg)
    assert_scrollable(m0, 'desktop')
    pg.screenshot(path=os.path.join(OUT, 'prep-bag-desktop.png'))

    grid = pg.locator('.manual-grid')
    grid.hover()
    pg.mouse.wheel(0, 600)
    pg.wait_for_timeout(200)
    m1 = metrics(pg)
    assert m1['top'] > m0['top'] or m1['left'] > m0['left'], f'wheel should scroll, before={m0} after={m1}'
    print('desktop wheel scrolled', m0['top'], '->', m1['top'])
    pg.screenshot(path=os.path.join(OUT, 'prep-bag-desktop-scrolled.png'))

    last = pg.locator('.manual-card').last
    last.evaluate('el => el.scrollIntoView({block:"nearest", inline:"nearest"})')
    pg.wait_for_timeout(150)
    last_name = last.locator('.mname').inner_text().split()[-1]
    print('desktop last card', last_name, 'visible', metrics(pg)['lastVisible'])
    # 点开详情（鼠标无位移的 click）
    last.click()
    pg.wait_for_timeout(150)
    assert pg.locator('.bag-detail').count() == 1, 'click should open detail panel'
    pg.screenshot(path=os.path.join(OUT, 'prep-bag-detail.png'))
    pg.locator('.bag-detail-btns button', has_text='关闭').click()
    pg.wait_for_timeout(100)

    last.drag_to(pg.locator('.slot-row').nth(0))
    pg.wait_for_timeout(250)
    names = slot_names(pg)
    print('desktop after drag last -> slot0:', names)
    assert names[0] == last_name, f'last bag card should land in slot 1, got {names[0]} vs {last_name}'
    pg.close()

    # ---- phone landscape, touch ----
    mobile = b.new_page(viewport={'width': 844, 'height': 390}, is_mobile=True, has_touch=True)
    mobile.goto(HTML)
    enter_prep(mobile, 'bag-phone')
    m2 = metrics(mobile)
    assert_scrollable(m2, 'mobile')
    box = mobile.locator('.manual-grid').bounding_box()
    assert box, 'bag grid has a box'
    x = box['x'] + box['width'] * 0.5
    y1 = box['y'] + box['height'] * 0.75
    y2 = box['y'] + box['height'] * 0.2
    cdp_swipe(mobile, x, y1, x, y2)
    mobile.wait_for_timeout(250)
    m3 = metrics(mobile)
    assert m3['top'] > m2['top'] or m3['left'] > m2['left'], f'touch swipe should scroll, before={m2} after={m3}'
    print('mobile swipe scrolled', m2['top'], '->', m3['top'])
    mobile.screenshot(path=os.path.join(OUT, 'prep-bag-mobile.png'))

    last = mobile.locator('.manual-card').last
    last.evaluate('el => el.scrollIntoView({block:"nearest", inline:"nearest"})')
    mobile.wait_for_timeout(150)
    last_name = last.locator('.mname').inner_text().split()[-1]
    last_uid = last.get_attribute('data-bag-uid')
    pointer_hold_drag(mobile, f'.manual-card[data-bag-uid="{last_uid}"]', '.slot-row[data-slot="0"]')
    mobile.wait_for_timeout(300)
    names = slot_names(mobile)
    print('mobile after hold-drag last -> slot0:', names)
    assert names[0] == last_name, f'touch hold-drag should equip, got {names[0]} vs {last_name}'
    mobile.screenshot(path=os.path.join(OUT, 'prep-bag-mobile-equipped.png'))
    mobile.close()
    b.close()
    print('bag_scroll ok')
