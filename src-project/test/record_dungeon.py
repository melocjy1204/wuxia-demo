"""录制约 40 秒副本演示：python3 test/record_dungeon.py → shots/dungeon/run.mp4
编排（显示副本情报）→ 卷轴行走/拾取 → 第一波实战 → 多敌人横扫（2x）→ 跳过精英 → 关底大门 → 首领登场 → 首领战片段。"""
import glob, os, subprocess, time
from playwright.sync_api import sync_playwright

OUT = 'shots/dungeon'; TMP = '/tmp/wuxia_rec'
os.makedirs(TMP, exist_ok=True)
for f in glob.glob(TMP + '/*.webm'): os.remove(f)
ROUTINE = "['tuna','luohan','jinzhong','kaishan','lianhuan']"
marks = {}
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1280, 'height': 720}, record_video_dir=TMP, record_video_size={'width': 1280, 'height': 720})
    pg = ctx.new_page(); t0 = time.time()
    pg.goto('file:///workspace/wuxia-web-demo/wuxia-demo.html#debug'); pg.wait_for_timeout(800)
    pg.locator('input').first.fill('20261201')
    pg.get_by_text('踏入风陵渡').click(); pg.wait_for_selector('.chapter-card'); pg.wait_for_timeout(300); pg.locator('.chapter-card').click()
    pg.wait_for_selector('.map-marker.arrived'); pg.get_by_role('button', name='前往').click(); pg.wait_for_selector('.prep-screen')
    pg.evaluate(f"window.__wuxiaDebug.setRoutine({ROUTINE})")
    marks['start'] = time.time() - t0
    pg.wait_for_timeout(2500)
    pg.get_by_text('进入副本').click()
    pg.wait_for_function("window.__wuxiaDebug.getRun().stage?.wave === 1", timeout=90000)   # 第一波 1x 全程
    pg.get_by_role('button', name='2x').click()
    pg.wait_for_function("window.__wuxiaDebug.getRun().stage?.wave === 2", timeout=90000)
    pg.wait_for_selector('.encounter', timeout=30000); pg.wait_for_timeout(1400)
    pg.get_by_role('button', name='跳过战斗 ⏭').click()
    pg.wait_for_selector('.world-hero.walking', timeout=20000)
    for btn in pg.get_by_role('button', name='1x').all():
        if btn.is_visible(): btn.click()
    pg.wait_for_selector('.boss-intro', timeout=30000)
    pg.wait_for_selector('.boss-bar', timeout=10000); pg.wait_for_timeout(5500)
    marks['end'] = time.time() - t0
    ctx.close(); b.close()
webm = sorted(glob.glob(TMP + '/*.webm'), key=os.path.getmtime)[-1]
ss = max(0, marks['start'] - 0.3); dur = marks['end'] - ss
print('marks', marks, 'clip', round(dur, 1), 's')
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-ss', f'{ss:.2f}', '-i', webm, '-t', f'{dur:.2f}', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '22', '-preset', 'medium', '-movflags', '+faststart', f'{OUT}/run.mp4'], check=True)
print('wrote', f'{OUT}/run.mp4')
