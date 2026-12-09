# Innovista Shule: Lab Ledgers served at /lab/ shares the Hub's one sign-in and leaves other apps' offline copies alone.
# Run from the repo root:  python3 tests/hub_test.py
#   needs: pip install playwright; playwright install chromium; and supabase-js 2.45.4's UMD file, found via
#   SUPABASE_JS (default: node_modules/@supabase/supabase-js/dist/umd/supabase.js, from `npm i @supabase/supabase-js@2.45.4`)
import json, os, sys, time, uuid, threading, tempfile, functools, http.server, urllib.parse as up
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SBJS = os.environ.get('SUPABASE_JS', os.path.join(ROOT, 'node_modules/@supabase/supabase-js/dist/umd/supabase.js'))
SUPA = 'https://fdfezzqqzdqoxbkweffo.supabase.co'
HK = 'sb-fdfezzqqzdqoxbkweffo-auth-token'
CALLS = []

def handler(route, req):
    u = up.urlparse(req.url); CALLS.append(req.method + ' ' + u.path)
    J = lambda o, st=200: route.fulfill(status=st, content_type='application/json', body=json.dumps(o), headers={'access-control-allow-origin': '*'})
    if req.method == 'OPTIONS': return route.fulfill(status=200, headers={'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
    if u.path == '/auth/v1/logout': return route.fulfill(status=204, headers={'access-control-allow-origin': '*'})
    if u.path.startswith('/auth/v1/token'): return J({'error_description': 'no password sign-in expected'}, 400)
    if u.path == '/auth/v1/user': return J({'id': 'u1', 'email': 'mwalimu@kinzudi.test'})
    return J([])                       # no school yet: the app shows its "create or join a school" screen

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = tempfile.mkdtemp(); os.symlink(ROOT, os.path.join(srv, 'lab')); os.symlink(ROOT, os.path.join(srv, 'own'))
httpd = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=srv))
threading.Thread(target=httpd.serve_forever, daemon=True).start()
BASE = 'http://127.0.0.1:%d' % httpd.server_address[1]

fails = 0; n = 0
def ok(c, m):
    global fails, n; n += 1
    if not c: fails += 1; print('HUB FAIL', m)

def hub_session():
    return {'access_token': 'acc-' + uuid.uuid4().hex, 'refresh_token': 'ref-' + uuid.uuid4().hex, 'token_type': 'bearer', 'expires_in': 3600, 'expires_at': int(time.time()) + 3600,
            'user': {'id': 'u1', 'email': 'mwalimu@kinzudi.test', 'aud': 'authenticated', 'role': 'authenticated', 'user_metadata': {'full_name': 'Reuben Maige Lyebu'}}}

with sync_playwright() as pw:
    b = pw.chromium.launch()
    def page(path, seed):
        c = b.new_context(); c.route(SUPA + '/**', handler)
        c.route('**/supabase-js@2.45.4/**', lambda r: r.fulfill(path=SBJS, content_type='application/javascript'))
        c.route('https://cdnjs.cloudflare.com/**', lambda r: r.fulfill(body='', content_type='application/javascript'))
        c.route('**fonts.g**', lambda r: r.abort())
        pg = c.new_page(); missing = []
        pg.on('response', lambda r: r.status == 404 and r.url.startswith(BASE) and 'missing.txt' not in r.url and missing.append(r.url))
        pg.goto(BASE + '/' + path + '/missing.txt')
        pg.evaluate('''async ([k, v]) => { localStorage.setItem(k, v); localStorage.setItem('subjectTeacherSystem_session_v1', '{}'); const c = await caches.open('sts-v3.3.0'); await c.put('/sts/index.html', new Response('sts')); }''', [HK, json.dumps(seed)])
        return pg, missing

    # 1. signed in on the Hub only: Lab Ledgers opens without its own sign-in, every file found under /lab/
    A, missing = page('lab', hub_session()); A.goto(BASE + '/lab/'); A.wait_for_timeout(2500)
    ok(not A.is_visible('#gPass'), 'Hub sign-in reused, no second sign-in')
    ok(A.get_attribute('#shule-home', 'href') == '/' and A.is_visible('#shule-home'), 'inside Innovista Shule: a button back to its home')

    ok(not any('/auth/v1/token' in c for c in CALLS), 'no password sign-in was needed')
    ok(missing == [], 'every app file is found under /lab/ (missing: %s)' % missing)
    # 2. its offline helper stays inside /lab/ and keeps other apps' offline copies
    # the app registers 'sw.js' only over https; register the same relative path here (the test server is http)
    scope = A.evaluate("async () => { await navigator.serviceWorker.register('sw.js'); return (await navigator.serviceWorker.ready).scope; }")
    ok(scope == BASE + '/lab/', 'offline helper limited to /lab/ (got %s)' % scope)
    A.wait_for_timeout(800); keys = A.evaluate('caches.keys()')
    ok('sts-v3.3.0' in keys and 'lab-ledgers-v2' in keys, 'STS offline copy kept next to Lab Ledgers (%s)' % keys)
    # 3. sign out on the Hub clears every app and returns to the Hub home
    A.click('#gOut'); A.wait_for_timeout(1500)   # the sign-out button on the create-or-join-a-school screen
    ok(A.url.rstrip('/') == BASE, 'sign-out returns to the Hub home (got %s)' % A.url)
    left = A.evaluate("k => [localStorage.getItem(k), localStorage.getItem('subjectTeacherSystem_session_v1')]", HK)
    ok(left == [None, None], 'sign-out clears the Hub and STS sign-ins')
    # 4. on its own address the app works as before
    B, missing = page('own', hub_session()); B.goto(BASE + '/own/'); B.wait_for_timeout(2500)
    ok(missing == [], 'own address: every file found')
    ok(B.query_selector('#shule-home') is None, 'own address: no Innovista Shule button')
    B.click('#gOut'); B.wait_for_timeout(1500)
    ok(B.url == BASE + '/own/' and B.is_visible('#gPass'), 'own address: sign-out stays in the app as before')
    b.close()
httpd.shutdown()
print(('%d OF %d HUB CHECKS FAILED' % (fails, n)) if fails else 'ALL %d HUB CHECKS PASSED' % n)
sys.exit(1 if fails else 0)
