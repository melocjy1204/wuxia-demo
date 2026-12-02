"""v0.5 截图：两次开局三选一、藏经阁刷新/升级、编排页上套路下背包、手机横屏。python3 test/v05_shots.py"""
import http.server, os, socketserver, threading
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
OUT = os.path.join(ROOT, 'shots/v05')
os.makedirs(OUT, exist_ok=True)

class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)
    def log_message(self, *a):
        pass

httpd = socketserver.TCPServer(('127.0.0.1', 0), Handler)
httpd.allow_reuse_address = True
port = httpd.server_address[1]
threading.Thread(target=httpd.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{port}/wuxia-demo.html#debug'
print('serve', URL)

def shot(pg, name):
    path = os.path.join(OUT, name)
    pg.screenshot(path=path, full_page=False)
    print('shot', name, flush=True)

def enter_run(pg, seed='20261202'):
    pg.locator('input').first.fill(seed)
    pg.get_by_text('踏入风陵渡').click()
    pg.wait_for_selector('.chapter-card')
    pg.wait_for_timeout(300)
    pg.locator('.chapter-card').click()
    pg.wait_for_selector('.draft-screen')
    pg.wait_for_timeout(900)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])

    pg = b.new_page(viewport={'width': 1280, 'height': 720})
    pg.goto(URL)
    enter_run(pg)
    shot(pg, 'start-draft-1.png')
    pg.locator('.draft-card button.primary').first.click()
    pg.get_by_text('第 2 / 2').wait_for(timeout=10000)
    pg.wait_for_timeout(500)
    shot(pg, 'start-draft-2.png')
    pg.locator('.draft-card button.primary').first.click()
    pg.wait_for_selector('.prep-screen')
    pg.wait_for_timeout(900)
    pg.evaluate("window.__wuxiaDebug.setRoutine(['luohan','chansi','jinzhong','lianhuan','yijin','lingbo'])")
    pg.wait_for_timeout(200)
    shot(pg, 'prep-layout.png')

    pg.evaluate("window.__wuxiaDebug.clearStage()")
    pg.wait_for_selector('.draft-screen')
    pg.wait_for_timeout(900)
    shot(pg, 'shop-refresh-upgrade.png')
    pg.close()

    mobile = b.new_page(viewport={'width': 844, 'height': 390}, is_mobile=True, has_touch=True)
    mobile.goto(URL)
    enter_run(mobile, '20261202m')
    mobile.locator('.draft-card button.primary').first.click()
    mobile.wait_for_timeout(350)
    mobile.locator('.draft-card button.primary').first.click()
    mobile.wait_for_selector('.prep-screen')
    mobile.wait_for_timeout(400)
    mobile.evaluate("window.__wuxiaDebug.setRoutine(['luohan','chansi','lianhuan','yijin'])")
    mobile.wait_for_timeout(200)
    shot(mobile, 'prep-mobile-landscape.png')
    mobile.close()
    b.close()

httpd.shutdown()
print('done')
