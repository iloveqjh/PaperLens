'use strict';
const schools=require('../data/schools.json');
const countries=require('../data/countries.json');
const pinyin=require('../data/pinyin.json');
const schoolsById=new Map(schools.map(i=>[i.id,i]));
const countriesById=new Map(countries.map(i=>[i.id,i]));
const campusesPath=require('node:path').join(__dirname,'..','data','campuses.json');
const campuses=require('node:fs').existsSync(campusesPath)?require(campusesPath):[];
for(const school of campuses){
  if(/^\d{10}$/.test(school.id)&&require('node:fs').existsSync(require('node:path').join(__dirname,'..','public','campus',school.id+'.png'))){
    school.logo='/campus/'+school.id+'.png';
  }
}
const china=['CN','HK','MO','TW'];
const schoolGroups=new Map(campuses.map(c=>[c.id,c.flags]));
const byInstitution=new Map(),bySchoolName=new Map();
function indexUnique(map,key,school){
  if(key)map.set(key,map.has(key)&&map.get(key)!==school?null:school);
}
for(const school of schools){
  if(!china.includes(school.cc))continue;
  // Some directory entries share an OpenAlex ID or English name. Never choose one by row order.
  indexUnique(byInstitution,school.oid,school);
  for(const name of [school.name,school.en])if(name)indexUnique(bySchoolName,name.toLowerCase(),school);
}
function groupInstitutions(group){
  const list=campuses.filter(c=>c.flags.includes(group)).map(c=>schoolsById.get(c.id));
  const members=list.filter(c=>c?.oid&&byInstitution.get(c.oid)===c);
  return {members,missing:list.length-members.length};
}
const today=()=>new Date(Date.now()+28800000).toISOString().slice(0,10);
const simplify=s=>String(s??'').normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').replace(/[^\p{L}\p{N}]/gu,'');
const clean=(s,n=150)=>String(s??'').replace(/<[^>]*>/g,' ').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,n);
const stripMail=s=>clean(s,800).replace(/(?:electronic address|e-?mail|contact)\s*[:：]?\s*[\w.%+-]+@[\w.-]+|[\w.%+-]+@[\w.-]+/ig,'').replace(/\s+[.,]\s*$/,'').trim().slice(0,430);
const codeOf=s=>String(s||'').split('/').pop();
const orcid=s=>/^(?:https?:\/\/orcid\.org\/)?(\d{4}-\d{4}-\d{4}-\d{3}[\dX])$/i.exec((s||'').trim())?.[1].toUpperCase()||'';
const zh=s=>/\p{Script=Han}/u.test(s);
const compact=a=>[...new Set(a.filter(Boolean))];
// OpenAlex /fields and /work-types. Keep primary_topic.field separate from affiliation departments.
const fields=new Map([
  ['17','计算机科学'],['22','工程学'],['27','医学'],['33','社会科学'],['26','数学'],['31','物理与天文学'],
  ['16','化学'],['25','材料科学'],['21','能源'],['23','环境科学'],['19','地球与行星科学'],
  ['11','农业与生物科学'],['13','生物化学、遗传学与分子生物学'],['24','免疫学与微生物学'],
  ['28','神经科学'],['32','心理学'],['12','艺术与人文'],['20','经济学、计量经济学与金融'],
  ['14','商业、管理与会计'],['18','决策科学'],['15','化学工程'],['30','药理学、毒理学与药剂学'],
  ['29','护理学'],['35','口腔医学'],['34','兽医学'],['36','卫生专业']
]);
const kinds=new Map([
  ['article','研究论文'],['review','综述'],['preprint','预印本'],['conference-paper','会议论文'],
  ['dissertation','学位论文'],['book','图书'],['book-chapter','图书章节'],['report','研究报告'],
  ['conference-abstract','会议摘要'],['data-paper','数据论文'],['dataset','数据集'],
  ['software-paper','软件论文'],['software','软件'],['study-registration','研究注册'],
  ['editorial','社论'],['letter','读者来信'],['peer-review','同行评议'],['book-review','书评'],
  ['erratum','勘误'],['retraction','撤稿声明'],['reference-entry','工具书条目'],['standard','标准'],
  ['supplementary-materials','补充材料'],['paratext','出版附文'],['other','其他']
]);
function classification(fieldId,kindId){
  return {fieldId:fields.has(fieldId)?fieldId:'',field:fields.get(fieldId)||'学科未标注',
    kindId:kinds.has(kindId)?kindId:'',kind:kinds.get(kindId)||'类型未标注'};
}
const journals={
  'Nature':'0028-0836','Science':'0036-8075','Cell':'0092-8674','Nature Communications':'2041-1723',
  'Science Advances':'2375-2548','Scientific Reports':'2045-2322','PLOS ONE':'1932-6203',
  'The Lancet':'0140-6736','The New England Journal of Medicine':'0028-4793','JAMA':'0098-7484',
  'BMJ':'0959-8138','PNAS':'0027-8424','Advanced Materials':'0935-9648','IEEE Access':'2169-3536',
  'JACS':'0002-7863','Nature Medicine':'1078-8956','Nature Biotechnology':'1087-0156','Nature Genetics':'1061-4036',
  'Nature Energy':'2058-7546','The Astrophysical Journal':'0004-637X','Physical Review Letters':'0031-9007',
  'PLOS Biology':'1545-7885','eLife':'2050-084X','IEEE Transactions on Pattern Analysis and Machine Intelligence':'0162-8828'
};
const departments={
  '计算机科学与技术':['Computer Science','Computer Engineering'],'计算机':['Computer Science','Computing','Computer Engineering'],
  '人工智能':['Artificial Intelligence'],'软件工程':['Software Engineering','Software'],'软件':['Software'],
  '网络空间安全':['Cybersecurity','Cyberspace Security'],'电子信息':['Electronic','Information Engineering'],
  '电子科学与技术':['Electronics','Electronic Science'],'信息工程':['Information Engineering'],'自动化':['Automation','Control Science'],
  '数学':['Mathematics','Mathematical Sciences'],'统计':['Statistics'],'信息科学':['Information Science'],'通信工程':['Communication Engineering'],
  '物理':['Physics'],'化学':['Chemistry'],'化工':['Chemical Engineering'],'化学化工':['Chemistry','Chemical Engineering'],
  '材料':['Materials Science','Materials Engineering'],'材料科学与工程':['Materials Science','Materials Engineering'],
  '生命科学':['Life Science','Biological Sciences'],'生物科学':['Biological Sciences','Biology'],'生物':['Biology','Biological Sciences'],
  '生物医学工程':['Biomedical Engineering'],'生物技术':['Biotechnology'],'环境':['Environment','Environmental Science'],
  '能源':['Energy'],'机械工程':['Mechanical Engineering'],'机械':['Mechanical'],'土木工程':['Civil Engineering'],
  '建筑':['Architecture'],'电气工程':['Electrical Engineering'],'电气':['Electrical'],'地球科学':['Earth Sciences'],
  '经济':['Economics'],'经管':['Economics','Management'],'经济管理':['Economics','Management'],'管理':['Management'],
  '工商管理':['Business Administration','Business'],'商':['Business'],'法':['School of Law','Faculty of Law'],'金融':['Finance'],
  '教育':['Education'],'心理':['Psychology'],'新闻传播':['Journalism','Communication'],'人文':['Humanities'],
  '医':['Medicine','Medical'],'医学':['Medicine','Medical'],'基础医':['Basic Medical Sciences','Basic Medicine'],
  '临床医':['Clinical Medicine'],'临床医学':['Clinical Medicine'],'医科':['Medical'],'护理':['Nursing'],'公共卫生':['Public Health'],
  '口腔医':['Stomatology','Dentistry'],'口腔医学':['Stomatology','Dentistry'],'药':['Pharmacy','Pharmaceutical Sciences'],
  '药学':['Pharmacy','Pharmaceutical Sciences'],'中医药':['Chinese Medicine'],'农':['Agriculture','Agricultural Sciences'],
  '附属第一医院':['First Affiliated Hospital'],'第一附属医院':['First Affiliated Hospital'],'附属第二医院':['Second Affiliated Hospital'],
  '第二附属医院':['Second Affiliated Hospital'],'肿瘤':['Oncology','Cancer'],'心内科':['Cardiology'],'神经内科':['Neurology'],
  '放射科':['Radiology'],'外科':['Surgery'],'内科':['Internal Medicine'],'眼科':['Ophthalmology'],'儿科':['Pediatrics'],
  '设计':['Design'],'外国语':['Foreign Languages'],'数据科学':['Data Science'],'地理科学':['Geography'],'食品科学':['Food Science']
};
const topics={
  人工智能:'artificial intelligence',计算机视觉:'computer vision',自然语言处理:'natural language processing',大语言模型:'large language models',
  大模型:'large language models',机器学习:'machine learning',深度学习:'deep learning',强化学习:'reinforcement learning',神经网络:'neural networks',
  自动驾驶:'autonomous driving',数据科学:'data science',机器人:'robotics',气候变化:'climate change',锂电池:'lithium batteries',锂离子电池:'lithium ion batteries',
  钙钛矿:'perovskite',太阳能电池:'solar cells',纳米材料:'nanomaterials',材料:'materials',催化:'catalysis',量子计算:'quantum computing',
  细胞:'cell',肿瘤:'cancer',癌症:'cancer',乳腺癌:'breast cancer',肺癌:'lung cancer',糖尿病:'diabetes',蛋白质:'protein',基因:'gene',
  免疫:'immunity',医学影像:'medical imaging',阿尔茨海默病:'Alzheimer disease',教育:'education',图像重复:'image duplication',论文撤稿:'retraction',
  经济学:'economics',金融:'finance',化学:'chemistry',物理:'physics',生物:'biology',医学:'medicine',心理学:'psychology',可重复性:'reproducibility'
};
function authorTerms(raw) {
  const user=clean(raw,80);
  const oid=orcid(user);
  if (!user||oid) return {orcid:oid,names:[],user};
  if(/^\d{4}-|orcid\.org/i.test(user)) throw Error('请填写完整 ORCID，例如 0000-0002-1825-0097。');
  if(/^[\p{Script=Han}·]{2,6}$/u.test(user)){
    const chars=[...user.replaceAll('·','')];
    const double=/^(欧阳|司马|上官|诸葛|夏侯|东方|皇甫|尉迟|司徒|令狐|公孙|慕容|长孙|宇文)/.test(user);
    const surname=chars.splice(0,double?2:1);
    const last=({'曾':'zeng','单':'shan','区':'ou','解':'xie','仇':'qiu','查':'zha','乐':'yue','朴':'piao','尉迟':'yuchi','翟':'zhai','覃':'qin','缪':'miao','沈':'shen','任':'ren'}[surname.join('')]||surname.map(n=>pinyin[n]||n).join(''));
    const given=chars.map(n=>pinyin[n]||n);
    const first=given.join('');
    return {user,orcid:'',names:compact([first+' '+last,last+' '+first,given.length>1?given.join('-')+' '+last:'',user])};
  }
  const words=user.replaceAll(',',' ').split(/\s+/).filter(Boolean);
  const names=compact([words.join(' '),words.length===2?words.reverse().join(' '):'']);
  return {user,orcid:'',names};
}
function authorMatches(a,filter){
  if(!filter.user)return true;
  if(filter.orcid)return orcid(a.orcid)===filter.orcid;
  const allowed=filter.names.map(simplify);
  return [a.name,a.raw,a.full].some(n=>n && allowed.includes(simplify(n)));
}
function validDate(s){
  return /^(?:1[0-9]{3}|20[0-9]{2}|2100)-[0-9]{2}-[0-9]{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
}
function date(s){
  if(s&&!validDate(s))throw Error('请填写有效的年、月、日。');
  return s;
}
function parse(body={}){
  const input=(k,n=100)=>{
    const v=body[k]??'';
    if(typeof v!=='string'||v.length>n||/[\u0000-\u001f]/.test(v))throw Error('有一项筛选内容过长或格式不正确。');
    return v.trim();
  };
  const from=date(input('from')), end=date(input('to')), now=today();
  if(from>now)throw Error('起始日期不能晚于北京时间今天。');
  if(end&&from>end)throw Error('起始日期不能晚于结束日期。');
  const to=end&&end<now?end:now;
  const field=input('field'),kind=input('kind');
  if(field&&!fields.has(field))throw Error('请从目录重新选择学科。');
  if(kind&&!kinds.has(kind))throw Error('请从目录重新选择文献类型。');
  const school=schoolsById.get(input('schoolId')), country=countriesById.get(input('country').toUpperCase());
  if((input('schoolId')&&!school)||(input('country')&&!country))throw Error('请从目录重新选择学校或国家与地区。');
  if(school&&country&&school.cc!==country.id&&!(country.id==='CN'&&['TW','HK','MO'].includes(school.cc)))throw Error('学校与国家或地区不符，请重新选择。');
  const campusGroup=input('campusGroup'),campusOnly=body.browse===true||!!campusGroup;
  if(campusGroup&&!['985','211','双一流'].includes(campusGroup))throw Error('请重新选择高校类别。');
  if(campusOnly&&country&&!china.includes(country.id))throw Error('高校广场只收录中国高校的论文。请清除国家筛选或使用高级检索。');
  if(campusGroup&&!campuses.length)throw Error('高校分类目录暂不可用，请稍后重试。');
  if(campusGroup&&school&&!schoolGroups.get(school.id)?.includes(campusGroup))throw Error('所选学校不在该高校分类目录中，请更换学校或清除分类。');
  if(campusOnly&&school?.oid&&byInstitution.get(school.oid)!==school)throw Error('该校的公开机构编号对应多所学校，暂时无法准确筛选。');
  const org=school?'':input('organization',140),dept=input('department');
  const d=dept.replace(/(?:研究院|学院|学部|系)$/,'');
  const terms=dept?(departments[dept]||departments[d]||[dept]):[];
  const orgs=compact(school?[school.en,school.name]:[org]);
  const author=authorTerms(input('author',80));
  const journal=input('journal',160);
  const known=Object.keys(journals).find(j=>simplify(j)===simplify(journal));
  const issn=known?journals[known]:/^\d{4}-\d{3}[\dX]$/i.test(journal)?journal.toUpperCase():'';
  const topic=input('query',260);
  const query=topic.split(/\s+/).map(w=>topics[w]||w).join(' ');
  const via=input('via')||'auto',sort=input('sort')||'new';
  const page=body.page||1,cursor=input('cursor',1500)||'*';
  if (!Number.isInteger(page)||page<1||page>100||!['openalex','epmc','auto'].includes(via)||!['new','cited','relevance'].includes(sort))throw Error('请重新检索。');
  return {school,country,org,dept,terms,orgs,author,journal,issn,query,topic,from,to,field,kind,via,sort,page,cursor,campusGroup,campusOnly,oa:body.oa===true,browse:body.browse===true,
    hints:compact([school?(school.en||school.name):org,terms.join(' / '),author.names[0]||author.orcid,query!==topic?query:'',journal,from||end?(from||'不限')+' 至 '+to:'',country?.name])};
}
function hasWord(text,t) {
  if(zh(t))return simplify(text).includes(simplify(t));
  const norm=s=>clean(s,700).normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').replace(/[^a-z0-9]+/g,' ').trim();
  return (' '+norm(text)+' ').includes(' '+norm(t)+' ');
}
function affiliationSchools(aff,a,f){
  const ids=aff.ids||[];
  // When no structured ID exists, require a whole institution name, never a substring or an acronym.
  const namedSchools=text=>text.split(/[,，;；]/).map(part=>bySchoolName.get(part.trim().toLowerCase())).filter(Boolean);
  const candidates=ids.length?ids.map(id=>byInstitution.get(id)):
    namedSchools(String(aff.name||''));
  // Some feeds concatenate several universities into a single affiliation string.
  const sections=f?.terms.length&&candidates.filter(Boolean).length>1?
    String(aff.name||'').split(/[;；]/).filter(text=>f.terms.some(t=>hasWord(text,t))).map(namedSchools):null;
  return candidates.filter(s=>{
    if(!s||(f?.school&&s.id!==f.school.id))return false;
    if(sections&&!sections.some(list=>list.length===1&&list[0]===s))return false;
    if(f?.campusGroup&&!schoolGroups.get(s.id)?.includes(f.campusGroup))return false;
    if(f?.country&&f.country.id!=='CN'&&s.cc!==f.country.id)return false;
    const code=a.institutions?.find(i=>i.id===s.oid)?.cc;
    if(code&&code!==s.cc)return false;
    if(!ids.length&&a.institutions?.length&&!a.institutions.some(i=>i.id===s.oid))return false;
    const countries=aff.countries?.length?aff.countries:a.countries;
    return !countries?.length||countries.includes(s.cc);
  });
}
// Only count an affiliation attached to the matching author; department and school must share a record.
function match(rows,f){
  const restricted=f&&(f.orgs.length||f.country||f.author.user||f.terms.length||f.campusOnly);
  const schoolsFound=new Map();
  let selected;
  for (const a of rows) {
    if(f&&!authorMatches(a,f.author))continue;
    const country=f?.country?.id;
    const affs=a.affiliations?.length?a.affiliations:[{name:''}];
    for(const aff of affs){
      const raw=restricted?stripMail(aff.name):'';
      if(country&&!f.campusOnly){
        const codes=country==='CN'?['CN','HK','MO','TW']:[country];
        const words=({CN:['China','Hong Kong','Macao','Macau','Taiwan'],US:['United States','USA','U.S.A.'],GB:['United Kingdom','UK','England','Scotland','Wales'],KR:['Korea','South Korea'],MO:['Macau','Macao'],TW:['Taiwan'],HK:['Hong Kong']})[country]||[f.country.en];
        const ids=aff.countries?.length?aff.countries:a.countries||[];
        if(ids.length?!codes.some(cc=>ids.includes(cc)):(!words.some(w=>hasWord(raw,w)) && !(f.school && f.orgs.some(o=>hasWord(raw,o)))))continue;
      }
      if(f?.orgs.length&&!(f.campusOnly&&f.school)){
        const oid=f.school?.oid;
        const idHit=!!(oid && aff.ids?.includes(oid));
        if(!idHit && !f.orgs.some(n=>hasWord(raw,n)))continue;
        if(oid && aff.ids?.length&&!idHit)continue;
      }
      if(f?.terms.length&&!f.terms.some(t=>hasWord(raw,t)))continue;
      const hits=affiliationSchools(aff,a,f);
      if(f?.campusOnly&&!hits.length)continue;
      for(const {id,name} of hits)schoolsFound.set(id,{id,name});
      if(restricted&&!selected)selected={label:compact([a.name,raw]).join(' · '),name:a.name,orcid:orcid(a.orcid)};
    }
  }
  if(restricted&&!selected)return null;
  const found=[...schoolsFound.values()];
  return {...selected,campuses:found,campusId:found[0]?.id||'',campusName:found[0]?.name||''};
}
function directory(){
  const entries=map=>Array.from(map,([id,name])=>({id,name}));
  return {schools,countries,campuses,journals:Object.keys(journals),departments:Object.keys(departments),
    fields:entries(fields),kinds:entries(kinds),asOf:'2026-06-17'};
}
module.exports={parse,match,authorTerms,authorMatches,clean,stripMail,codeOf,today,validDate,compact,orcid,simplify,classification,directory,groupInstitutions};
