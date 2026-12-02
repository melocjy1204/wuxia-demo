"""录制演示视频：营地藏经阁选功 → 套路页拖拽上阵 → 底栏切页 → 路线选副本 → 实时战斗 → 回营地领研习 → 选下一站。
python3 test/record_realtime.py → shots/v06/hub-run.mp4"""
import glob, os, shutil, subprocess
from playwright.sync_api import sync_playwright

OUT = 'shots/v06'
TMP = '/tmp/wuxia-rec'
shutil.rmtree(TMP, ignore_errors=True)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1280, 'height': 720}, record_video_dir=TMP, record_video_size={'width': 1280, 'height': 720})
    pg = ctx.new_page()
    pg.goto('file:///workspace/wuxia-web-demo/wuxia-demo.html#debug'); pg.wait_for_timeout(900)
    pg.locator('input').first.fill('20261201')
    pg.get_by_text('踏入风陵渡').click(); pg.wait_for_selector('.chapter-card'); pg.wait_for_timeout(1300); pg.locator('.chapter-card').click()
    nav = lambda tab: (pg.locator(f'.nav-btn[data-tab="{tab}"]').click(), pg.wait_for_timeout(900))
    pg.wait_for_selector('.shop-page .draft-card'); pg.wait_for_timeout(2200)
    pg.locator('.draft-card .pick-btn').nth(1).click(); pg.wait_for_timeout(1500)
    pg.locator('.draft-card .pick-btn').first.click(); pg.wait_for_timeout(1200)
    nav('routine')
    # 慢速鼠标拖拽：背包 → 槽（展示高亮）
    for k, slot in enumerate([0, 1]):
        cell = pg.locator('.bag-cell.filled').first.bounding_box(); dst = pg.locator(f'.slot-cell[data-slot="{slot}"]').bounding_box()
        x0, y0 = cell['x'] + cell['width'] / 2, cell['y'] + cell['height'] / 2; x1, y1 = dst['x'] + dst['width'] / 2, dst['y'] + dst['height'] / 2
        pg.mouse.move(x0, y0); pg.mouse.down()
        for i in range(1, 31): pg.mouse.move(x0 + (x1 - x0) * i / 30, y0 + (y1 - y0) * i / 30); pg.wait_for_timeout(25)
        pg.wait_for_timeout(400); pg.mouse.up(); pg.wait_for_timeout(900)
    pg.evaluate("window.__wuxiaDebug.setRoutine(['tuna','chansi','youlong','kaishan','luohan','lianhuan','yijin','lingbo'])")
    pg.wait_for_timeout(1500)
    nav('forge'); nav('route'); pg.wait_for_timeout(1500)
    pg.locator('.route-card .choose-btn').first.click()
    pg.wait_for_selector('.rt-stage')
    pg.wait_for_selector('.stage-banner.victory', timeout=90000)
    # 副本后回营地：藏经阁领研习（关底 ×2 + 精英战利品）
    pg.wait_for_selector('.hub-screen', timeout=10000); pg.wait_for_timeout(1500)
    while pg.evaluate("window.__wuxiaDebug.getRun().draftCards.length") > 0:
        pg.locator('.draft-card .pick-btn').first.click(); pg.wait_for_timeout(1100)
    nav('route'); pg.wait_for_timeout(1800)
    pg.evaluate("window.__wuxiaDebug.setRoutine(['tuna','chansi','youlong','kaishan','luohan','lianhuan','yijin','lingbo'])"); pg.wait_for_timeout(300)
    pg.locator('.route-card.kind-fight .choose-btn').first.click(); pg.wait_for_selector('.rt-stage'); pg.wait_for_timeout(5500)
    ctx.close(); b.close()
src = glob.glob(f'{TMP}/*.webm')[0]
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', src, '-ss', '0.6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'medium', '-crf', '22', '-r', '30', f'{OUT}/hub-run.mp4'], check=True)
print('saved', f'{OUT}/hub-run.mp4', os.path.getsize(f'{OUT}/hub-run.mp4'))
