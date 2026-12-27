"""Offline smoke test for the desktop worker. No account or external model required."""
import json
import os
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from bridge import catalog, SKILL

MARKER = "fixture-credential-" + os.urandom(8).hex()


class Mock(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        data = json.loads(self.rfile.read(int(self.headers['content-length'])))
        assert self.headers['Authorization'] == 'Bearer ' + MARKER
        if data['model'] == 'fail':
            self.send_error(401, 'unavailable')
            return
        if self.path == '/v1/chat/completions':
            content = data['messages'][1]['content']
            q = content if isinstance(content,str) else content[0]['text']
        elif self.path == '/v1/responses':
            assert not data['store']
            content = data['input']
            q = content if isinstance(content,str) else content[0]['content'][0]['text']
        else:
            raise AssertionError(self.path)
        assert MARKER not in q and 'Users\\' not in q
        reviews = [dict(id=hit['id'], explanation='测试解释', missing='测试说明', question='测试问题') for hit in json.loads(q)]
        text = json.dumps(dict(reviews=reviews))
        if isinstance(content, list):
            assert 'data:image/png' in json.dumps(content)
            self.server.with_images += 1
        if self.path.endswith('responses'):
            response = {'output':[dict(type='message',content=[dict(type='output_text', text=text)])]}
        else:
            response = {'choices':[{'message':{'content':text}}]}
        self.server.calls += 1
        self.send_response(200)
        self.end_headers()
        self.wfile.write(json.dumps(response).encode())


def run(root, tag, **options):
    out = root/tag
    options['out'] = str(out)
    proc = subprocess.run([sys.executable,'-B','-X','utf8',str(HERE/'bridge.py')],
                          input=json.dumps(options).encode('utf8'), capture_output=True, timeout=75,
                          env=dict(os.environ,NO_PROXY='127.0.0.1',no_proxy='127.0.0.1'))
    assert MARKER.encode() not in proc.stdout + proc.stderr
    events = [json.loads(line[1:]) for line in proc.stdout.decode().splitlines() if line.startswith('@')]
    assert proc.returncode == 0 and events[-1]['percent']==100, (events, proc.stderr)
    if options['source']=='test':
        assert not out.exists()
        return
    for filename in ['audit.json','result.json','report.html','queue.csv']:
        body = (out/filename).read_bytes()
        assert MARKER.encode() not in body and root.name.encode() not in body
    return json.loads((out/'result.json').read_bytes())


def check(root, server):
    assert catalog.identifiers('https://www.nature.com/articles/s41586-026-12345-x?utm=ignored\n'
                               'https://www.science.org/doi/10.1126/science.example') == [
                                   '10.1038/s41586-026-12345-x', '10.1126/science.example']
    assert catalog.identifiers('https://pmc.ncbi.nlm.nih.gov/articles/PMC12345/') == ['PMC12345']
    assert catalog.journal_name(dict(journalInfo=dict(journal=dict(title='Nature',issn='0000-0000')))) != 'Nature'
    assert catalog.journal_name(dict(journalInfo=dict(journal=dict(issn='0036-8075')))) == 'Science'
    base = 'http://127.0.0.1:' + str(server.server_port) + '/v1'
    opts = dict(provider='chat', base=base, key=MARKER, model='fixture')
    d = run(root,'demo',source='demo',**opts)
    assert (d['papers'],d['values'],d['pairs'],d['priority']) == (1,24,1,2)
    assert d['findings'][0]['sample'] == {'from':'A9','to':'B9','value':'2.54','expected':'0.54',
                                          'actual':'0.55','difference':'+0.01'}
    assert len(d['findings'][1]['images']) == 2 and all((root/'demo'/p).exists() for p in d['findings'][1]['images'])
    assert server.calls == 0
    folder = root/'demo'/'sources'/'demo'
    paths = [str(p) for p in folder.iterdir()]
    run(root,'conn',source='test',**opts)
    for provider in ['chat','responses']:
        opts['provider'] = provider
        res = run(root,provider,source='local',paths=paths,images=True,**opts)
        assert all('测试问题' in h['review'] for h in res['findings'])
    opts['model'] = 'fail'
    failed = run(root,'failed',source='local',paths=paths,**opts)
    assert failed['priority'] == 2 and '401' in failed['model'] and '401' not in failed['warning']
    broken = root/'不完整材料'
    broken.mkdir()
    sparse = broken/'行号.csv'
    sparse.write_text('1\n\n2\n3\n4\n5\n6\n',encoding='utf8')
    bad = broken/'broken.jpg'
    bad.write_bytes(b'not an image')
    uncovered = run(root,'sparse',source='local',paths=[str(sparse),str(bad)],**opts)
    assert uncovered['priority']==0 and '未调用模型' in uncovered['model'] and uncovered['warning']
    examples = SKILL/'examples'
    docs = [str(examples/f'模拟稿-{i}.md') for i in 'AB']
    res = run(root,'texts',source='local',paths=docs,**opts)
    assert (res['priority'],res['hits']) == (2,3), res
    assert {h['kind'] for h in res['findings']} == {'文字重合','统计报告','引文条目'}
    assert '未送往模型' in res['model']
    for file in ('integrity.json', 'integrity.md'):
        raw=(root/'texts'/file).read_bytes()
        assert MARKER.encode() not in raw and str(examples).encode() not in raw
    assert server.calls == 3 and server.with_images == 2


if __name__ == '__main__':
    with tempfile.TemporaryDirectory(prefix='PaperLens 单机自测 ') as tmp, HTTPServer(('127.0.0.1',0),Mock) as http:
        http.calls = http.with_images = 0
        thread = threading.Thread(target=http.serve_forever, daemon=True)
        thread.start()
        try:
            check(Path(tmp), http)
        finally:
            http.shutdown()
            thread.join()
    print('PASS: journal identity, DOI/links, demo, local inputs, coverage, chat/responses, preview images, model failure, local-only text, t tests and DOI')
