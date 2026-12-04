"""로컬 정적 서버를 함께 띄우고 테스트 스크립트를 실행한다.

샌드박스에서는 백그라운드로 띄운 http.server 가 셸이 끝나면 같이 죽는다.
이 래퍼는 같은 파이썬 프로세스 안에서 서버 스레드를 돌리므로 한 번에 검증할 수 있다.

    LD_LIBRARY_PATH=/workspace/.libs python3 test/serve_and_run.py test/site_test.py
    PORT=8124 python3 test/serve_and_run.py test/new_features_test.py http://127.0.0.1:8124/ test/shots
"""
import functools
import http.server
import os
import runpy
import socketserver
import sys
import threading

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = int(os.environ.get("PORT", "8123"))
os.chdir(ROOT)

target = sys.argv[1]
args = sys.argv[2:]
if not args:
    args = [f"http://127.0.0.1:{PORT}/"]

handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)


class Quiet(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


httpd = Quiet(("127.0.0.1", PORT), handler)
threading.Thread(target=httpd.serve_forever, daemon=True).start()

sys.argv = [target] + args
try:
    runpy.run_path(target, run_name="__main__")
finally:
    httpd.shutdown()
