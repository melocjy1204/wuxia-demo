from playwright.sync_api import sync_playwright
import re
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1366, 'height': 900})
    pg.goto('file:///workspace/wuxia-web-demo/wuxia-demo.html')
    pg.locator('input').first.fill('20261201')
    pg.get_by_text('踏入风陵渡').click()
    for i in range(3):
        pg.get_by_role('button', name='前往').click(); pg.get_by_text('开战').click()
        pg.get_by_role('button', name='跳过战斗').click(); pg.get_by_text('胜利！继续领赏').click()
        if i < 2: pg.get_by_text('跳过选卡').click()
    names = lambda: [t.split('\n')[0] for t in pg.locator('.draft-card').all_inner_texts()]
    gold = lambda: pg.locator('text=/银两 \\d+/').first.inner_text()
    print('draft3:', names(), gold())
    pg.locator('.draft-card').nth(1).get_by_role('button', name=re.compile('锁定')).click()
    locked = names()[1]; print('locked', locked, gold())
    for k in range(2):
        btn = pg.get_by_role('button', name=re.compile('重抽未锁定'))
        print('reroll btn:', btn.inner_text()); btn.click()
        print(' ->', names(), gold())
    print('alert shown:', pg.get_by_text('敌军警觉').count() > 0)
    pg.screenshot(path='shots/06b-draft-lock-reroll.png', full_page=True)
    pg.get_by_text('跳过选卡').click()
    print('map alert:', pg.get_by_text('敌军警觉').count() > 0)
    b.close()
