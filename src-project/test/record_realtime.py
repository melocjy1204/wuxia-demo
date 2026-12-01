"""录制演示视频（约 45s）：开局三选一 → 编排页拖拽进类型槽 → 开战 → 跑图 → 无缝接战 → 继续跑 → 下一波 → 关底横幅 → 告破。
python3 test/record_realtime.py → shots/realtime/run.mp4"""
import glob, os, shutil, subprocess
from playwright.sync_api import sync_playwright

OUT = 'shots/realtime'
TMP = '/tmp/wuxia-rec'
shutil.rmtree(TMP, ignore_errors=True)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1280, 'height': 720}, record_video_dir=TMP, record_video_size={'width': 1280, 'height': 720})
    pg = ctx.new_page()
    pg.goto('file:///workspace/wuxia-web-demo/wuxia-demo.html#debug'); pg.wait_for_timeout(900)
    pg.locator('input').first.fill('20261201')
    pg.get_by_text('踏入风陵渡').click(); pg.wait_for_selector('.chapter-card'); pg.wait_for_timeout(1300); pg.locator('.chapter-card').click()
    pg.wait_for_selector('.draft-screen'); pg.wait_for_timeout(2200)
    pg.locator('.draft-card button.primary').nth(1).click()
    pg.wait_for_selector('.prep-screen'); pg.wait_for_timeout(1500)
    pg.locator('.manual-card').first.drag_to(pg.locator('.slot-row[data-slot="0"]')); pg.wait_for_timeout(1200)
    pg.evaluate("window.__wuxiaDebug.setRoutine(['tuna','chansi','youlong','kaishan','luohan','lianhuan','yijin','lingbo'])")
    pg.wait_for_timeout(2600)
    pg.locator('.stage-intel button.primary').click()
    pg.wait_for_selector('.rt-stage')
    pg.wait_for_selector('.stage-banner.victory', timeout=90000)
    # 副本后才研习（关底 ×2 + 精英战利品）
    for _ in range(4):
        pg.wait_for_selector('.draft-screen, .map-screen', timeout=10000); pg.wait_for_timeout(1100)
        if pg.locator('.map-screen').count(): break
        pg.locator('.draft-card button.primary').first.click()
    pg.wait_for_selector('.map-marker.arrived', timeout=8000); pg.wait_for_timeout(400)
    pg.get_by_role('button', name='前往').click(); pg.wait_for_selector('.prep-screen'); pg.wait_for_timeout(500)
    pg.evaluate("window.__wuxiaDebug.setRoutine(['tuna','chansi','youlong','kaishan','luohan','lianhuan','yijin','lingbo'])"); pg.wait_for_timeout(500)
    pg.locator('.stage-intel button.primary').click(); pg.wait_for_selector('.rt-stage'); pg.wait_for_timeout(5500)
    ctx.close(); b.close()
src = glob.glob(f'{TMP}/*.webm')[0]
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', src, '-ss', '0.6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'medium', '-crf', '22', '-r', '30', f'{OUT}/run.mp4'], check=True)
print('saved', f'{OUT}/run.mp4', os.path.getsize(f'{OUT}/run.mp4'))
