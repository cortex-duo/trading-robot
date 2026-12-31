import sys, json
from playwright.sync_api import sync_playwright
url = sys.argv[1]; out = sys.argv[2]
JS_OVER = "() => ({w: document.documentElement.scrollWidth, v: innerWidth, small: [...document.querySelectorAll('input')].filter(i => i.offsetParent && parseFloat(getComputedStyle(i).fontSize) < 16).length})"
with sync_playwright() as p:
    errs = []
    b = p.chromium.launch(); c = b.new_context(viewport={'width': 1360, 'height': 900}); pg = c.new_page()
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None); pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(url); pg.wait_for_selector('.setup'); pg.wait_for_selector('.rec .vs', timeout=90000); pg.wait_for_timeout(6000)
    pg.screenshot(path=out + '/1-setup.png', full_page=True)
    pg.click('[data-v=ETH]'); pg.wait_for_selector('.rec .vs', timeout=90000); print('ETH record:', pg.inner_text('.side .vs').replace('\n', ' | '))
    pg.click('[data-v=BTC]'); pg.fill('#budget', '5'); pg.click('[data-act=save]'); pg.wait_for_timeout(800); print('bad budget toast:', pg.inner_text('#toast'))
    pg.fill('#budget', '250'); pg.fill('#maxLoss', '20'); pg.click('[data-act=save]'); pg.wait_for_selector('.status'); pg.click('[data-act=start]'); pg.wait_for_selector('.status.running'); pg.wait_for_timeout(7000)
    pg.screenshot(path=out + '/2-running.png', full_page=True); print('status:', pg.inner_text('.status').replace('\n', ' | ')[:420]); print('log:', pg.inner_text('.log').replace('\n', ' | ')[:200])
    for w in (340, 390, 720, 1280):
        pg.set_viewport_size({'width': w, 'height': 800}); pg.wait_for_timeout(250); print(w, pg.evaluate(JS_OVER))
    pg.set_viewport_size({'width': 1360, 'height': 900}); pg.click('[data-act=lang]'); pg.wait_for_timeout(400); print('EN:', pg.inner_text('.pill'), '|', pg.inner_text('.plain').replace('\n', ' ')); pg.click('[data-act=lang]')
    pg.reload(); pg.wait_for_selector('.status.running'); print('after reload: running')
    pg.click('[data-act=stop]'); pg.wait_for_selector('.status.stopped'); print('stopped ok'); pg.click('[data-act=start]'); pg.wait_for_selector('.status.running')
    print('chromium errors:', errs); b.close()
    errs = []; b = p.webkit.launch(); c = b.new_context(**p.devices['iPhone 13']); c.add_cookies([]); pg = c.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(url); pg.wait_for_selector('.status'); pg.wait_for_selector('.rec .vs', timeout=90000); pg.wait_for_timeout(1500); pg.screenshot(path=out + '/3-iphone.png', full_page=True)
    print('iphone', pg.evaluate(JS_OVER)); pg.click('[data-act=stop]'); pg.wait_for_selector('.status.stopped'); pg.click('[data-act=edit]'); pg.wait_for_selector('.setup'); print('iphone setup', pg.evaluate(JS_OVER)); pg.screenshot(path=out + '/4-iphone-setup.png', full_page=True)
    pg.click('[data-act=noedit]'); pg.click('[data-act=start]'); pg.wait_for_selector('.status.running'); print('webkit errors:', errs); b.close()
