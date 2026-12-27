"""Offline regression tests. Loopback HTTP fixtures do not contact a model."""
import json,os,threading,tempfile,csv,zipfile
from pathlib import Path
from http.server import BaseHTTPRequestHandler,HTTPServer
from unittest.mock import patch
from openpyxl import Workbook
from PIL import Image
import numpy as np
from numeric import inspect_tables
from pictures import checks,preview
from models import review, validate
from collect import extract_tables,affiliations
from report import safe
import audit

def test(root):
    from check_examples import verify
    verify(root)
    d=root/'fixture';d.mkdir();before=[11,4,17,2,9,1,13,7,22,8,6,15]
    book=Workbook();s=book.active
    s.append(['A','B','C','D','calc','Time','E','tail'])
    for i,x in enumerate(before,2):
        s.append([x,x+0.3,x*5,x*2+1,f'=A{i}+0.3',i,x,x+0.55])
    book.save(d/'input.xlsx')
    hits=[];z=inspect_tables([d/'input.xlsx'],hits.append)
    assert z['formulas']==12 and not z['limits'],z
    assert {'重复','平移','比例','线性变换','公式引用','同尾'}<={x['kind'] for x in hits},hits
    assert any(x['detail'].get('intercept')=='3/10' for x in hits)
    assert any(x['detail'].get('last')=='=A13+0.3' for x in hits)
    with (d/'one.csv').open('w',encoding='utf8',newline='') as f:
        w=csv.writer(f);w.writerow(['<script>','Y','Z'])
        for i,n in enumerate(before):w.writerow([n,n+1 if i!=6 else '',n+2 if i!=8 else n+3])
    no=[];inspect_tables([d/'one.csv'],no.append)
    assert len(no)==1 and no[0]['kind']=='局部恒差' and no[0]['detail']['exceptions']==[9],no
    assert safe('=SUM(A1)')=="'=SUM(A1)"
    neg=[];(d/'broken.xlsx').write_bytes(b'invalid')
    assert inspect_tables([d/'broken.xlsx'],neg.append)['limits']
    rng=np.random.default_rng(18)
    for j in (1,2):
        Image.fromarray(rng.integers(0,256,(128,128,3),dtype=np.uint8)).save(d/f'{j}.png')
    (d/'3.png').write_bytes((d/'1.png').read_bytes())
    figures=[];checks(sorted(d.glob('*.png')),figures.append)
    assert len(figures)==1 and figures[0]['detail']['exact']
    with zipfile.ZipFile(root/'data.zip','w') as arc:arc.writestr('../trip.csv','1,2')
    p={'files':{},'errors':[],'skipped':[]}
    extract_tables(p,root,'data.zip',dict(sha256='a'*64,caption='',url=''))
    assert not (root.parent/'trip.csv').exists() and len(p['files'])==1
    assert not affiliations(dict(affiliation='Alpha; Labs'),'Alpha Labs')
    assert affiliations(dict(affiliation='Alpha Labs, Sample'),'alpha labs')
    answer=dict(id='E00001',explanation='模拟解释',missing='模拟材料',question='模拟问题')
    try:validate(dict(reviews=[answer]),['OTHER'])
    except ValueError:pass
    else:raise AssertionError('unknown id')
    class Mock(BaseHTTPRequestHandler):
        def log_message(self,*a):pass
        def do_POST(self):
            payload=json.loads(self.rfile.read(int(self.headers['content-length'])))
            assert 'authorization' not in self.headers
            assert payload['model']=='test'
            output=json.dumps(dict(reviews=[answer]))
            if self.path=='/v1/chat/completions':
                assert payload['messages'][1]['role']=='user'
                content=payload['messages'][1]['content']
                if isinstance(content,list):assert content[1]['image_url']['url'].startswith('data:image/png;base64,')
                r={'choices':[{'message':{'content':output}}]}
            elif self.path=='/v1/responses':
                assert not payload['store'] and payload['input']
                if isinstance(payload['input'],list):assert payload['input'][0]['content'][1]['image_url'].startswith('data:image/png;base64,')
                r={'output':[dict(type='message',content=[dict(type='output_text',text=output)])]}
            else:raise AssertionError(self.path)
            self.send_response(200);self.end_headers();self.wfile.write(json.dumps(r).encode())
    with HTTPServer(('127.0.0.1',0),Mock) as http,patch.dict(os.environ,{'PAPER_AUDIT_KEY':'','NO_PROXY':'127.0.0.1'}):
        t=threading.Thread(target=http.serve_forever,daemon=True);t.start()
        url='http://127.0.0.1:'+str(http.server_port)+'/v1'
        try:
            hits[0]['id']=answer['id']
            for provider in ['chat','responses']:
                assert review([hits[0]],provider,'test',url,root)[answer['id']]==answer
                sample=[('E00001 A',preview(d/'1.png',[0,0,40,40]))]
                assert review([hits[0]],provider,'test',url,root,sample)[answer['id']]==answer
        finally:http.shutdown();t.join()
    out=root/'result'
    with patch('sys.argv',['audit','--input',str(d),'--out',str(out)]):
        assert audit.main()==0
    assert all((out/f).is_file() for f in ['queue.csv','report.html','audit.json'])
    print('PASS: tables, formulas, negative controls, images, ZIP paths, affiliation, ID checks, loopback chat + responses, report')
if __name__=='__main__':
    with tempfile.TemporaryDirectory() as p:test(Path(p))
