"""Regression checks on synthetic material. No network, provider or PDF dependency."""
from pathlib import Path
from tempfile import TemporaryDirectory
import citation_audit
import integrity
import stat_report as stats


if __name__ == '__main__':
    examples = Path(__file__).resolve().parents[1]/'examples'
    docs = [examples/f'模拟稿-{name}.md' for name in 'AB']
    result=integrity.analyze(docs)
    s=result['summary']
    assert (s['readable'],s['checks'],s['t_flags'],s['overlaps'],s['duplicates'])==(2,2,1,1,1),s
    assert result['text']['findings'][0]['chars'] >= 100
    with TemporaryDirectory() as tmp:
        integrity.write(result,tmp)
        md=Path(tmp,'integrity.md').read_text(encoding='utf-8')
        assert '提取行 7' in md and '报告值为' not in md and str(examples) not in md
        try:
            integrity.write(result,tmp)
        except FileExistsError:
            pass
        else:
            raise AssertionError('不得覆盖已有报告')
    assert abs(stats.t_two_sided(2.10092204024,18)-.05)<1e-8
    assert stats.test_t('2.10',18,'=','.025')['compatible']==['单侧较小尾']
    assert stats.test_t('-2.10',18,'=','.975')['compatible']==['单侧较大尾']
    assert stats.test_t('2.10',18,'=','.050')['compatible']==['双侧']
    assert stats.test_t('2.1',18,'<','.001')['compatible']==[]
    assert stats.integer_mean(3,'1.15')['possible'] is False
    assert stats.integer_mean(3,'1.33')['possible'] is True
    assert stats.scan(['结果t（18）＝−2.10，p=.050。'])[0][0]['compatible']==['双侧']
    assert not stats.scan(['t(18)=2.10, p=1e-4'])[0]
    assert stats.scan(['t(0)=2.10, p=.050'])[0][0]['compatible'] is None
    refs=citation_audit.scan_pages(['10.0000/test and again 10.0000/test'])
    assert not refs['duplicate_references']
    print('PASS: overlaps, citation scope, rounding, both tails, t, integer means, file handling')
