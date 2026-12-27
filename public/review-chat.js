'use strict';

// The dock and workspace share one in-memory draft. Only openReview may start a task.
const ReviewChat = (() => {
  const presets = [
    ['grid', '复算表格', '复算表格里的合计、百分比及分母，列出原值、算式和可能的舍入差异。'],
    ['pic', '对照图像', '核对图注、组别和面板标识，检查是否有异常重复，并说明可排除的正常情形。'],
    ['sigma', '核对统计', '检查样本量、统计量和 P 值是否一致，注明方法假设及原文位置。']
  ];
  const accept = '.pdf,.txt,.md,.markdown,.xlsx,.xlsm,.csv,.tsv,.jpg,.jpeg,.png,.webp';
  let items = [], draft = '', last = null, reviewed = false, message = '';

  function reset() {
    items = []; draft = ''; last = null; reviewed = false; message = '';
  }

  function httpUrl(text) {
    try {
      const url = new URL(text);
      if (/^https?:$/.test(url.protocol) && !url.username && !url.password) return url;
    } catch (_) {}
    return null;
  }

  async function copyUrl(value) {
    const url = httpUrl(value);
    if (!url) { toast('这篇论文没有可复制的公开链接'); return false; }
    try {
      await navigator.clipboard.writeText(url.href);
    } catch (_) {
      const field = document.createElement('textarea'), prev = document.activeElement;
      field.className = 'rc-clipboard';
      field.readOnly = true;
      field.value = url.href;
      document.body.append(field);
      let ok = false;
      try {
        field.focus(); field.select(); field.setSelectionRange(0, field.value.length);
        ok = document.execCommand('copy');
      } catch (_) {}
      finally { field.remove(); prev?.focus({ preventScroll: true }); }
      if (!ok) { window.prompt('浏览器无法自动复制，请手动复制论文链接', url.href); return false; }
    }
    toast('已复制论文链接');
    return true;
  }

  function clean(value) {
    let v = String(value || '').trim().replace(/[.;，。；]+$/, '');
    if (v.endsWith(')') && v.split(')').length > v.split('(').length) v = v.slice(0, -1);
    return v;
  }

  function identifier(value) {
    const v = clean(value).replace(/^doi\s*[:：]\s*/i, '').replace(/^PMID\s*[:：]?\s*/i, 'PMID:');
    if (/^(?:W\d{3,14}|PMC\d{1,12}|PMID:\d{1,12})$/i.test(v)) return v.toUpperCase();
    if (/^10\.\d{4,9}\/[-._a-z0-9:;()+/]+$/i.test(v)) return v.toLowerCase();
    if (!/^https?:\/\//i.test(v)) return '';
    const u = httpUrl(v);
    if (!u) return '';
    const host = u.hostname.replace(/^www\./, '');
    let path;
    try { path = decodeURIComponent(u.pathname).replace(/^\/|\/$/g, ''); }
    catch (_) { return ''; }
    if (host === 'openalex.org' && /^(?:works\/)?W\d{3,14}$/i.test(path)) return path.split('/').pop().toUpperCase();
    if (host === 'pubmed.ncbi.nlm.nih.gov' && /^\d{1,12}$/.test(path)) return 'PMID:' + path;
    if (host === 'europepmc.org' && /^article\/med\/\d{1,12}$/i.test(path)) return 'PMID:' + path.split('/').pop();
    if (['ncbi.nlm.nih.gov','pmc.ncbi.nlm.nih.gov','europepmc.org'].includes(host)) return /\bPMC\d{1,12}\b/i.exec(path)?.[0].toUpperCase() || '';
    if (host === 'nature.com' && /^articles\/[-.a-z0-9_]+$/i.test(path)) return '10.1038/' + path.slice(9).replace(/\.pdf$/i, '').toLowerCase();
    const doi = /(?:^|\/)(10\.\d{4,9}\/[-._a-z0-9:;()+/]+)$/i.exec(path);
    return doi ? clean(doi[1]).toLowerCase() : '';
  }

  function paperEntry(paper) {
    const p = typeof paper === 'string' ? { ref: paper } : paper;
    const aliases = [p.ref, p.doi, p.pmc, p.pmid && 'PMID:' + String(p.pmid).replace(/^PMID:\s*/i,''), p.oaId, p.openalex, p.id, p.url]
      .map(identifier).filter(Boolean);
    const ref = aliases[0] || '', title = String(p.title || ref).trim();
    if (!title) throw Error('无法识别论文，请提供 DOI、论文编号或 PDF。');
    return { title, ref, aliases, paper: { ...p, ref, title } };
  }

  function fromText(text) {
    if (/\b(?:sk-[\w-]{12,}|Bearer\s+[\w.-]{12,})/i.test(text)) throw Error('请先移除密钥。个人 API Key 只能在复核设置中填写。');
    const entries = [];
    // Consume entire links so query strings and tracking parameters never enter the question.
    const tokens = /https?:\/\/[^\s<>"“”，。；！？、（）【】]+|(?:doi\s*[:：]\s*)?10\.\d{4,9}\/[-._a-z0-9:;()+/]+|\b(?:PMC\d{1,12}|PMID\s*[:：]?\s*\d{1,12}|W\d{3,14})\b/gi;
    const focus = text.replace(/[,;](?=(?:10\.|https?:|PMID:|PMC\d|W\d))/gi,' ')
      .replace(tokens, value => {
        const link = clean(value), id = identifier(link);
        const matches = p => p.url === link || (id && (p.ref === id || p.doi === id || p.pmc === id || 'PMID:'+p.pmid === id));
        const known = (/^https?:/i.test(link) && CNKI.byUrl(link)) ||
          S.listing?.items?.find(matches) || S.saved?.find(matches);
        const entry = paperEntry(known || id);
        entries.push(entry);
        return ' ';
      }).replace(/^[\s,，。；;、:：]+|[\s,，；;、:：]+$/g,'').replace(/[ \t]{2,}/g,' ').trim();
    return { entries, focus };
  }

  function merge(incoming) {
    const next = reviewed && incoming.length ? [] : items.slice();
    for (const row of incoming) {
      if (next.length && !!row.ref !== !!next[0].ref) throw Error('在线论文与本地文件或题录需分开复核。请先提交当前材料，或移除后重试。');
      if (next.length && !!row.file !== !!next[0].file) throw Error('请将文件与题录分开复核。点击「清空材料」后再添加。');
      if (next.some(it => row.ref ? it.aliases.some(id => row.aliases.includes(id))
        : row.file ? it.path === row.path && it.file?.size === row.file.size && it.file.lastModified === row.file.lastModified
        : it.paper && it.title === row.title && it.paper.year === row.paper.year)) continue;
      next.push(row);
    }
    if (next.length > (next[0]?.ref ? 50 : 100)) throw Error('请分批添加，每次最多 50 篇在线论文或 100 个文件。');
    if (next.reduce((sum,it) => sum + (it.file?.size || 0),0) > 25*1024*1024) throw Error('文件合计超过 25 MB，请分批添加。');
    items = next;
    if (incoming.length) reviewed = false;
    message = '';
  }

  function show(focus = false) {
    setPage('chat');
    if (focus) document.getElementById('reviewChatInput')?.focus({preventScroll:true});
  }

  function warn(error) {
    message = error.message;
    show(true);
  }

  async function open(paper) {
    if (S.busy) return false;
    try {
      if (paper) merge((Array.isArray(paper) ? paper : [paper]).map(paperEntry));
      show(true);
      return true;
    } catch (error) { warn(error); return false; }
  }

  function attach(list) {
    if (S.busy || !list?.length) return;
    try {
      const files = Array.from(list, item => {
        const file = item.file || item, name = file.name, path = item.path || file.webkitRelativePath || name;
        return { file, name, path, title: name };
      });
      if (previewCount(files).other) throw Error('请选择 PDF、文本、Excel、CSV 或图片。文件夹最多支持两层。');
      merge(files);
      show(true);
    } catch (error) { warn(error); }
  }

  function localFile(item, i) {
    if (item.file) return { file:item.file, name:item.name, path:item.path };
    const p = item.paper, authors = Array.isArray(p.authors) ? p.authors.join('、') : p.authors;
    const text = CNKI.toText({ ...p, authors });
    const name = '仅题录-' + (i+1) + '.txt';
    return { file:new File([text],name,{type:'text/plain;charset=utf-8'}), name, path:name };
  }

  function send() {
    if (S.busy || S.dialog) return;
    try {
      const {entries, focus} = fromText(draft);
      if ([...focus].length > 500) throw Error('复核问题最多 500 字，请缩短后重试。');
      merge(entries);
      draft = focus;
      if (!items.length) throw Error('请粘贴论文链接或 DOI，也可以从广场选择论文，或上传文件。');
      const online = !!items[0].ref;
      const files = online ? null : items.map(localFile);
      const n = online ? items.length : previewCount(files).count;
      const label = items.length === 1 ? (items[0].paper && !online ? '仅题录 · ' : '') + items[0].title
        : online ? '已选 ' + n + ' 篇论文' : items.length + ' 份材料，按 ' + n + ' 组复核';
      show();
      openReview({
        n, label, fromChat:true, metadataOnly:items.some(i => i.paper && !i.ref),
        ...(focus ? { reviewFocus:focus } : {}),
        ...(online ? {refs:items.map(i => i.ref), context:items.map(i => i.paper)} : {local:true, files})
      });
    } catch (error) { warn(error); }
  }

  function completed(result) {
    last = {
      id:S.reportId, question:S.pending?.reviewFocus || draft || '全面复核',
      label:S.pending?.label || items[0]?.title || '论文复核',
      summary:result.aiSummary || result.summary || '共发现 ' + (result.hits || 0) + ' 条待核实线索。',
      error:!!result.aiError
    };
    draft = ''; reviewed = true; message = '';
  }

  function controls(compact) {
    const metadata = items[0]?.paper && !items[0].ref;
    const hint = metadata ? '粘贴更多题录链接，或直接发送' : items.length ? '想核对什么？也可以直接发送' : compact ? '粘贴论文链接或 DOI' : '粘贴论文链接或 DOI，可一次添加多篇。想优先核对哪些数据？';
    const attach = `<input id="reviewChatFile" type="file" accept="${accept}" multiple hidden>
      <button class="rc-round" data-rc="attach" aria-label="添加文件" title="添加 PDF、表格或图片">${icon('paperclip',19)}</button>`;
    const submit = `<button class="rc-round rc-send" data-rc="send" aria-label="发送并确认复核方式" title="发送 · Enter">${icon('up',20,2.2)}</button>`;
    const input = `<textarea id="reviewChatInput" rows="${compact ? 1 : 2}" maxlength="12000" spellcheck="false" autocomplete="off" aria-label="论文链接和复核问题" placeholder="${hint}">${esc(draft)}</textarea>`;
    if (compact) return `<div class="rc-compose rc-bar">
      <button class="rc-portal" data-rc="open" title="打开 AI 数据分析">${icon('star',18)}<span>AI 分析</span>${items.length ? `<b>${items.length}</b>` : ''}</button>
      ${input}${attach}${submit}</div>`;
    return `<div class="rc-compose rc-box">${input}
      <div class="rc-tools">${attach}
        ${metadata ? '<span class="rc-shortcut">仅规则</span>' : `<button data-action="open-settings" class="rc-mode" title="选择复核方式">${icon('cog',15)} ${esc(modes[S.mode])}</button>`}
        <span class="flex-spacer"></span>
        <span class="rc-shortcut">Shift + Enter 换行</span>${submit}
      </div>
    </div>`;
  }

  function dock() {
    return `<aside class="rc-dock" aria-label="快速复核">${controls(true)}</aside>`;
  }

  function material(item, index) {
    const p = item.paper;
    const info = p ? [p.journal,p.year,item.ref || '仅题录'].filter(Boolean).join(' · ') : (item.file.size / 1024 / 1024).toFixed(2) + ' MB';
    return `<li>${icon(item.file ? 'paperclip' : 'doc',19)}
      <div><strong>${esc(item.title)}</strong><small>${esc(info)}</small></div>
      <button class="rc-round" data-rc="remove" data-index="${index}" aria-label="移除 ${esc(item.title)}" title="移除">${icon('x',17)}</button>
    </li>`;
  }

  function recent() {
    if (!last) return '';
    return `<div class="rc-recent">
      <div class="rc-question"><small>${esc(last.label)}</small>${esc(last.question)}</div>
      <div class="rc-answer">${mark(26)}<div>
        ${last.error ? '<strong>AI 未完成，以下为规则结果</strong>' : ''}<p>${esc(last.summary)}</p>
        ${S.report && S.reportId === last.id ? `<button class="rc-link" data-action="current-report">查看报告 ${icon('right',15)}</button>` : ''}
      </div></div>
    </div>`;
  }

  function page() {
    const count = items.length, metadata = items.some(i => i.paper && !i.ref);
    const home = !count && !last;
    const status = message || (metadata ? '仅复核题录和已有摘要，使用规则检查，不消耗 AI 额度。要核对正文图表，请新建对话并上传 PDF。' :
      (reviewed ? '再次发送会对以上材料发起新复核。' : ''));
    return `<main class="page-scroll rc-page">
      <div class="rc-wrap">
        <div class="rc-heading">
          <button class="rc-link" data-action="plaza">${icon('back',16)} 论文广场</button>
          ${!home || draft ? `<button class="rc-link" data-rc="new">${icon('new',16)} 新对话</button>` : ''}
        </div>
        <section class="rc-work" aria-label="AI 数据分析">
          ${home ? `<div class="rc-intro">${mark(43)}<h1>想核对哪篇论文？</h1></div>` : recent()}
          ${count ? `<header class="rc-material-head"><strong>${items[0].ref ? '在线论文' : metadata ? '题录' : '本地文件'} · ${count}</strong>
            <button data-rc="clear" class="rc-link">清空材料</button></header>
            <ul class="rc-materials">${items.map(material).join('')}</ul>` : ''}
          ${status ? `<div class="rc-notice" role="${message ? 'alert' : 'status'}">${esc(status)}</div>` : ''}
          ${controls(false)}
          <div class="rc-presets">${metadata ? '' : presets.map(([ico,label],i)=>`<button data-rc="preset" data-index="${i}">${icon(ico,15)} ${label}</button>`).join('')}
          ${!count && message && draft.trim() && draft.length <= 260 && !/(https?:|sk-|bearer)/i.test(draft) ? `<button data-rc="search">${icon('search',15)} 去广场搜题名</button>` : ''}
          </div>
          ${metadata ? '' : `<p class="rc-foot">${S.mode === 'rules' ? '自定义问题需在发送后选择 AI 复核。' : '发送后可确认复核方式与用量。'}</p>`}
        </section>
      </div>
    </main>`;
  }

  document.addEventListener('input', e => {
    if (e.target.id === 'reviewChatInput') draft = e.target.value;
  });
  document.addEventListener('keydown', e => {
    if (e.target.id !== 'reviewChatInput' || e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    if (!e.repeat) send();
  });
  document.addEventListener('change', e => {
    if (e.target.id !== 'reviewChatFile') return;
    const list = Array.from(e.target.files);
    e.target.value = '';
    attach(list);
  });
  document.addEventListener('drop', e => {
    if (!e.target.closest?.('.rc-compose') || !e.dataTransfer?.files?.length) return;
    e.preventDefault(); e.stopPropagation();
    if (!S.dialog) attach(e.dataTransfer.files);
  });
  document.addEventListener('click', e => {
    const btn = e.target.closest?.('[data-rc]');
    if (!btn || S.busy || S.dialog) return;
    const index = Number(btn.dataset.index);
    switch (btn.dataset.rc) {
      case 'open': return open();
      case 'send': return send();
      case 'attach': return document.getElementById('reviewChatFile').click();
      case 'new': reset(); break;
      case 'clear': items = []; reviewed = false; break;
      case 'remove': items.splice(index,1); reviewed = false; break;
      case 'preset':
        if (!draft.includes(presets[index][2])) draft = [draft.trim(),presets[index][2]].filter(Boolean).join('\n');
        break;
      case 'search': {
        const query = draft.trim();
        draft = ''; message = '';
        return doSearch('start',{query});
      }
      default: return;
    }
    message = '';
    show(true);
  });

  return { dock, page, open, copyUrl, attach, completed, reset };
})();
