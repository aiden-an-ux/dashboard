#!/usr/bin/env python3
"""
dashboard.jsp 미리보기 서버 (Tomcat 없이 화면 확인용, 표준 라이브러리만 사용)

JSP의 include를 펼치고 지시자·주석을 지워 HTML로 내보냅니다.
실제 JSP 컴파일 검증은 아니므로, 운영 반영 전에는 사내 Tomcat에서 한 번 열어 확인하세요.

  python3 dev/jsp_preview.py                 # http://localhost:8080/dashboard.jsp
  python3 dev/jsp_preview.py --delay 300     # 파일마다 0.3초 늦게(느린 서버 흉내 → 로딩 표시 확인)
  python3 dev/jsp_preview.py --hide funnel_day.csv   # 필수 파일이 없을 때 오류 화면 확인
"""
import argparse, os, re, sys, time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def render_jsp(text):
    # <%@ include file="..." %>는 그 파일 내용으로 바꿉니다(Tomcat의 정적 include와 같게).
    text = re.sub(r'<%@\s*include\s+file="([^"]+)"\s*%>', lambda m: open(os.path.join(ROOT, m.group(1)), encoding='utf-8').read(), text)
    text = re.sub(r'<%--.*?--%>', '', text, flags=re.S)
    text = re.sub(r'<%@.*?%>', '', text, flags=re.S)
    text = text.replace('<%= DASH_BASE %>', '')
    text = re.sub(r'<%(?!=).*?%>', '', text, flags=re.S)
    return text.lstrip()

class H(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw): super().__init__(*a, directory=ROOT, **kw)
    def log_message(self, *a): pass
    def do_GET(self):
        path = self.path.split('?')[0]
        if ARGS.hide and path.endswith('/' + ARGS.hide):
            self.send_error(404); return
        if path.startswith('/data/') and ARGS.delay:
            time.sleep(ARGS.delay / 1000)
        if path in ('/', '/dashboard.jsp'):
            body = render_jsp(open(os.path.join(ROOT, 'dashboard.jsp'), encoding='utf-8').read()).encode('utf-8')
            self.send_response(200); self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(body))); self.end_headers(); self.wfile.write(body); return
        return super().do_GET()

if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=8080)
    ap.add_argument('--delay', type=int, default=0, help='data/ 파일마다 지연(ms)')
    ap.add_argument('--hide', default='', help='404로 만들 파일 이름')
    ARGS = ap.parse_args()
    print(f'http://localhost:{ARGS.port}/dashboard.jsp', file=sys.stderr)
    ThreadingHTTPServer(('', ARGS.port), H).serve_forever()
