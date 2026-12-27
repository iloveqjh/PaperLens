"""Local launcher. No silent installs or changes to the global environment."""
from pathlib import Path
import sys,os,subprocess,datetime,getpass
BASE=Path(__file__).resolve().parent
VENV=Path(os.environ.get('LOCALAPPDATA') or Path.home()/'.local'/'share')/'PaperDataAudit'/'venv'
PY=VENV/('Scripts/python.exe' if os.name=='nt' else 'bin/python')
def execute(args):
    if args==['--setup']:
        if sys.version_info<(3,11):raise SystemExit('请使用 Python 3.11 或更高版本')
        if not PY.exists():subprocess.run([sys.executable,'-m','venv',str(VENV)],check=True)
        return subprocess.call([str(PY),'-m','pip','install','--disable-pip-version-check','--only-binary=:all:','-r',str(BASE.parent/'requirements.txt')])
    if not PY.exists():
        print('尚未安装独立环境，请运行 python scripts/start.py --setup，或在已有依赖的环境调用 scripts/audit.py')
        return 1
    if args[:1]==['--integrity']:return subprocess.call([str(PY),'-X','utf8','-B',str(BASE/'integrity.py'),*args[1:]])
    if args[:1]==['--pair']:return subprocess.call([str(PY),'-X','utf8','-B',str(BASE/'evidence.py'),*args[1:]])
    if args==['--self-test']:return subprocess.call([str(PY),'-X','utf8','-B',str(BASE/'selftest.py')])
    return subprocess.call([str(PY),'-X','utf8','-B',str(BASE/'audit.py'),*args])
def interactive():
    print('论文综合复核\n')
    if not PY.exists() and input('首次使用需安装本地独立 Python 依赖。输入 y 继续安装　').strip().lower()=='y':
        if execute(['--setup']):return 1
    mode=input('1  检索开放论文    2  本地材料    3  DOI 清单    4  重算已下载批次\n选择来源 [1]　').strip() or '1'
    if mode not in ('1','2','3','4'):return 1
    if mode=='1':
        args=['--limit',input('本批篇数 1–100 [5]　').strip() or '5']
        q=input('可填 Europe PMC 检索式，回车使用 Nature Communications 开放附件样本　').strip()
        if q:args+=['--query',q]
    else:args=[{'2':'--input','3':'--dois','4':'--reuse'}[mode],input('输入文件或目录路径　').strip().strip('"')]
    if not args[-1]:return 1
    provider=input('1  本机筛查    2  Codex CLI    3  兼容 Chat Completions    4  Responses\n选择复核方式 [1]　').strip() or '1'
    if provider not in '1234' or len(provider)!=1:return 1
    if provider!='1':
        args+=['--provider',{'2':'codex','3':'chat','4':'responses'}[provider]]
        print('将选取前 5 条优先候选发送给所选模型，仅发送标注、数据片段、部分图注和指标。')
        if input('视觉模型可额外接收前两组候选的整图和局部预览。附图输入 y，默认不附　').strip().lower()=='y':
            args+=['--with-images']
        if provider in ('3','4'):
            base=input('API 根地址，含版本前缀，例如 https://api.openai.com/v1　').strip()
            model=input('模型 ID　').strip()
            if not base or not model:return 1
            args+=['--base-url',base,'--model',model]
            if not os.getenv('PAPER_AUDIT_KEY'):
                os.environ['PAPER_AUDIT_KEY']=getpass.getpass('API Key 仅本次进程使用，本地无鉴权接口可留空　')
    dst=Path.cwd()/('audit-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S'))
    return execute(args+['--out',str(dst)])
if __name__=='__main__':
    sys.exit(execute(sys.argv[1:]) if len(sys.argv)>1 else interactive())
