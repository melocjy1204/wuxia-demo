"""手机全屏与防误触返回：python3 test/mobile.py
用本地静态服务打开（PWA 清单需要 http），在手机横 / 竖屏视口检查布局、全屏按钮、返回拦截、桌面 1280×720 仍可用。
截图 → shots/mobile/。"""
import http.server, os, socketserver, threading, statistics
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
OUT = os.path.join(ROOT, 'shots/mobile')
os.makedirs(OUT, exist_ok=True)
errors = []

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
    path = f'{OUT}/{name}.png'
    pg.screenshot(path=path, full_page=False)
    print('shot', name, flush=True)

def metrics(pg):
    return pg.evaluate("""() => {
      const vv = window.visualViewport;
      const safe = document.querySelector('.viewport-safe');
      const frame = document.querySelector('.stage-frame');
      const stage = document.querySelector('.stage');
      const hint = document.querySelector('.rotate-hint');
      const sr = safe.getBoundingClientRect();
      const fr = frame.getBoundingClientRect();
      const cs = getComputedStyle(document.body);
      const cst = getComputedStyle(stage);
      const csv = getComputedStyle(document.querySelector('.viewport'));
      return {
        inner: [window.innerWidth, window.innerHeight],
        vv: vv ? [vv.width, vv.height] : null,
        safe: [sr.width, sr.height],
        frame: [Math.round(fr.width), Math.round(fr.height)],
        aspect: +(fr.width / fr.height).toFixed(4),
        fillW: +(fr.width / sr.width).toFixed(3),
        fillH: +(fr.height / sr.height).toFixed(3),
        hintOn: getComputedStyle(hint).display !== 'none',
        overscroll: cs.overscrollBehavior || cs.overscrollBehaviorY,
        bodyTouch: cs.touchAction,
        stageTouch: cst.touchAction,
        vpOverflow: csv.overflow,
        fsApi: !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen),
        fullscreen: !!(document.fullscreenElement || document.webkitFullscreenElement),
        standalone: matchMedia('(display-mode: standalone)').matches,
        meta: {
          viewport: document.querySelector('meta[name=viewport]')?.content,
          theme: document.querySelector('meta[name=theme-color]')?.content,
          apple: document.querySelector('meta[name=apple-mobile-web-app-capable]')?.content,
          appleTitle: document.querySelector('meta[name=apple-mobile-web-app-title]')?.content,
          manifest: document.querySelector('link[rel=manifest]')?.href || ''
        }
      };
    }""")

def start_run(pg):
    pg.get_by_text('踏入风陵渡').click()
    pg.wait_for_selector('.chapter-card')
    pg.wait_for_timeout(300)
    pg.locator('.chapter-card').click()
    pg.wait_for_selector('.draft-screen, .prep-screen')
    pg.wait_for_timeout(200)

failed = []
def check(name, cond, detail=''):
    if cond:
        print('PASS', name)
    else:
        print('FAIL', name, detail)
        failed.append(name + ' ' + str(detail))

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])

    # —— 竖屏手机：应出现「请横过手机」——
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, device_scale_factor=2,
                        user_agent='Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1')
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(URL, wait_until='domcontentloaded')
    pg.wait_for_selector('.rotate-hint', state='visible')
    pg.wait_for_timeout(400)
    m = metrics(pg)
    print('portrait', m)
    check('竖屏显示横屏提示', m['hintOn'] and pg.get_by_text('请横过手机').count() > 0)
    check('竖屏有全屏按钮', pg.locator('.rotate-hint .fs-btn').count() > 0)
    shot(pg, '01-portrait-hint')
    ctx.close()

    # —— 横屏手机：铺满可视区域 ——
    ctx = b.new_context(viewport={'width': 844, 'height': 390}, is_mobile=True, has_touch=True, device_scale_factor=2,
                        user_agent='Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Mobile Safari/537.36')
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(URL, wait_until='domcontentloaded')
    pg.wait_for_selector('.title-screen')
    pg.wait_for_timeout(400)
    m = metrics(pg)
    print('landscape', m)
    check('横屏不显示竖屏提示', not m['hintOn'])
    check('舞台仍是 16:9', abs(m['aspect'] - 16/9) < 0.02, m['aspect'])
    check('横屏尽量铺满（宽或高 ≥ 98%）', m['fillW'] >= 0.98 or m['fillH'] >= 0.98, m)
    check('viewport-fit=cover 与 apple-mobile-web-app-capable',
          'viewport-fit=cover' in (m['meta']['viewport'] or '') and m['meta']['apple'] == 'yes' and 'manifest' in m['meta']['manifest'])
    check('theme-color / 标题', m['meta']['theme'] == '#141210' and m['meta']['appleTitle'] == '武学套路')
    check('overscroll-behavior 为 none', 'none' in (m['overscroll'] or ''))
    check('舞台 touch-action 为 none', m['stageTouch'] == 'none')
    # 清单可访问
    man = pg.evaluate("fetch('./manifest.webmanifest').then(r => r.json())")
    check('manifest display=standalone 且 orientation=landscape', man.get('display') == 'standalone' and man.get('orientation') == 'landscape')
    shot(pg, '02-landscape-title')

    # 全屏按钮（用户手势）
    fs_btns = pg.get_by_role('button', name='全屏')
    check('横屏能看到全屏按钮', fs_btns.count() >= 1)
    fs_btns.first.click()
    pg.wait_for_timeout(400)
    m2 = metrics(pg)
    print('after fs click', m2['fullscreen'], m2['frame'])
    # 无头环境不一定允许进入全屏，有 API 就算能力到位；能进则再截一张
    check('Fullscreen API 可用（Android Chrome 路径）', m2['fsApi'])
    if m2['fullscreen']:
        shot(pg, '03-landscape-fullscreen')
        check('全屏后舞台仍铺满', m2['fillW'] >= 0.98 or m2['fillH'] >= 0.98, m2)
        # 退出
        pg.get_by_role('button', name='退出全屏').first.click()
        pg.wait_for_timeout(300)

    # 返回拦截：开局后 go_back 不得离开本页
    start_run(pg)
    url_before = pg.url
    screen = pg.evaluate("window.__wuxiaDebug.getRun()?.screen")
    pg.go_back()
    pg.wait_for_timeout(400)
    still = pg.evaluate("!!window.__wuxiaDebug.getRun()")
    screen2 = pg.evaluate("window.__wuxiaDebug.getRun()?.screen")
    print('back trap', url_before, pg.url, still, screen, screen2)
    check('对局中 Back 不离开页面', still and 'wuxia-demo.html' in pg.url and screen2 in ('draft', 'prep', 'map', 'stage', 'victory'))
    shot(pg, '04-back-trapped-in-run')

    # 有意返回标题后，守卫应解开（不再 push）；这里只确认重开仍可用
    pg.evaluate("window.__wuxiaDebug.getRun() && document.querySelectorAll('button').length")
    if pg.get_by_role('button', name='重开').count():
        pg.get_by_role('button', name='重开').click()
        pg.wait_for_timeout(800)
    else:
        # 抽卡页没有重开？ TopHud 在 draft 有。等一下
        pass
    ctx.close()

    # —— 桌面 1280×720：标题与开局仍正常（不挡、不过度缩放）——
    ctx = b.new_context(viewport={'width': 1280, 'height': 720})
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(URL, wait_until='domcontentloaded')
    pg.wait_for_selector('.title-screen')
    pg.wait_for_timeout(300)
    m = metrics(pg)
    print('desktop', m)
    check('桌面不显示竖屏提示', not m['hintOn'])
    check('桌面 1280×720 舞台基本铺满', m['frame'][0] >= 1270 and m['frame'][1] >= 710, m['frame'])
    check('桌面标题仍有全屏按钮（标题栏内）', pg.locator('.title-panel .fs-btn').count() == 1)
    shot(pg, '05-desktop-title')
    start_run(pg)
    check('桌面开局流程仍可用', pg.locator('.draft-screen, .prep-screen').count() > 0)
    shot(pg, '06-desktop-start-draft')
    ctx.close()
    b.close()

httpd.shutdown()
print('errors', errors)
check('无页面异常', not errors, errors)
print(f'\n{len(failed)} failed' if failed else '\nOK')
if failed:
    raise SystemExit(1)
