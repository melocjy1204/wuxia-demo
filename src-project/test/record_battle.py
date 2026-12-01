"""录制一场完整战斗（1280×720），输出 shots/landscape/battle.webm + battle.mp4"""
import time, subprocess, shutil, glob, os
from playwright.sync_api import sync_playwright
URL = 'file:///workspace/wuxia-web-demo/wuxia-demo.html#debug'
OUT = 'shots/landscape'
tmp = '/tmp/wuxia-rec'; shutil.rmtree(tmp, ignore_errors=True)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1280, 'height': 720}, record_video_dir=tmp, record_video_size={'width': 1280, 'height': 720})
    pg = ctx.new_page(); t0 = time.time()
    pg.goto(URL); pg.wait_for_timeout(1200)
    pg.locator('input').first.fill('20261201')
    pg.get_by_text('踏入风陵渡').click(); pg.wait_for_selector('.chapter-card')
    pg.wait_for_timeout(600); pg.locator('.chapter-card').click()
    pg.wait_for_selector('.map-screen'); pg.wait_for_timeout(600)
    pg.get_by_role('button', name='前往').click(); pg.wait_for_selector('.prep-screen'); pg.wait_for_timeout(500)
    pg.evaluate("window.__wuxiaDebug.setRoutine(['luohan','jinzhong','kaishan','lianhuan'])")
    pg.wait_for_timeout(800)
    start = time.time() - t0
    pg.get_by_text('开战').click()
    pg.wait_for_selector('.result-panel', timeout=90000); pg.wait_for_timeout(1500)
    pg.get_by_text('继续领赏').click(); pg.wait_for_selector('.draft-screen'); pg.wait_for_timeout(1200)
    end = time.time() - t0
    ctx.close(); b.close()
src = glob.glob(f'{tmp}/*.webm')[0]
shutil.copy(src, f'{OUT}/battle-full.webm')
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-ss', f'{max(0, start - 0.3):.2f}', '-to', f'{end:.2f}', '-i', src,
                '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-crf', '22', '-movflags', '+faststart', f'{OUT}/battle.mp4'], check=True)
os.remove(f'{OUT}/battle-full.webm')
print('recorded', start, end)
