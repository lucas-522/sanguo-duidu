"use strict";
const $ = id => document.getElementById(id);
const {books,cases} = JSON.parse($('data').textContent);
const names = Object.keys(books[0].people);
const fmt = n => n.toLocaleString('zh-CN');
const escapeText = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const sum = list => list.reduce((a,b)=>a+b,0);
let D, chapters, N, owners, unit, chapter=0, bookIndex=0;
let merged=true, selected='', view=cases.length?'walk':'home', showTokens=true;
let topic=0, sortBook=0;
function loadBook(index){
  bookIndex=index;
  D=books[index]; chapters=D.chapters; N=chapters.length; unit=D.unit;
  owners=new Map(names.flatMap(n=>D.people[n].map(w=>[w,n])));
  $('chapterSelect').innerHTML=chapters.map((ch,i)=>'<option value="'+i+'">第 '+(i+1)+' '+unit+'　'+escapeText(ch.title)+'</option>').join('');
  $('prev').textContent='上一'+unit;
  $('next').textContent='下一'+unit;
  chapter=0;
}
function hits(book,n){ return (merged?book.total:book.forms)[n]||0 }
function rate(book,n){ return book.chars?hits(book,n)*10000/book.chars:0 }
function count(n,ch){ return ch?((merged?ch.counts:ch.forms)[n]||0):hits(D,n) }
function ranked(ch){return names.filter(n=>count(n,ch)>0).sort((a,b)=>count(b,ch)-count(a,ch))}
function sequence(n){return chapters.map(c=>count(n,c))}
function highlight(id, flag){
  $(id).classList.toggle('active',flag);
  $(id).setAttribute('aria-pressed',flag);
}
function update(){
  const list=ranked(), both=['story','compare','walk'].includes(view);
  const stats=both?['<b>120</b> 回','<b>65</b> 卷','<b>'+names.length+'</b> 人词表','<b>'+cases.length+'</b> 组对读']:
    ['<b>'+N+'</b> '+unit,'<b>'+fmt(D.chars)+'</b> 汉字','<b>'+list.length+'</b> 人检出','<b>'+fmt(sum(list.map(n=>count(n))))+'</b> 次提及'];
  $('stats').innerHTML=stats.map(item=>'<span>'+item+'</span>').join('<i></i>');
  $('note').textContent=view==='story'?'选段按整理本摘录，省略处用省略号标出。下划线是阅读提示，可点开查看分词。':
    (both?'每万字按各书正文汉字数折算。0 表示没有命中当前词表。':'《'+D.title+'》 · 用 jieba 切词，只统计整词命中的称谓。');
  $('help').hidden=view!=='story';
  $('books').hidden=both||books.length===1;
  $('mode').hidden=$('download').hidden=view==='story';
  highlight('novel',bookIndex===0);highlight('history',bookIndex===1);
  highlight('all',merged);highlight('bare',!merged);
  for(const tab of document.querySelectorAll('nav button')){
    const on=tab.dataset.view===view;
    tab.hidden=books.length===1&&['story','compare','walk'].includes(tab.dataset.view);
    tab.classList.toggle('active',on);
    tab.setAttribute('aria-pressed',on);
    $(tab.dataset.view).hidden=!on;
  }
  document.body.classList.toggle('walking',view==='walk');
  $('walkTools').hidden=view!=='walk';
  if(view==='walk'){
    $('mode').hidden=$('download').hidden=true;
    $('note').textContent='按 ← → 逐步演示，按 1–5 可跳到对应步骤。例句分词和整章数据取自本次 Python 运行。';
    tutorial.refresh();
  }else tutorial.pause();
  if(view==='story') story();
  if(view==='compare') compare();
  if(view==='home'){ranking(); detail()}
  if(view==='read') readChapter();
  if(view==='cloud') drawCloud();
}
function story(){
  const c=cases[topic];
  $('topics').innerHTML=cases.map((ex,i)=>'<button data-topic="'+i+'" class="'+(i===topic?'active':'')+'"><span>0'+(i+1)+'</span>'+escapeText(ex.label)+'</button>').join('');
  $('topics').querySelectorAll('button').forEach(b=>b.onclick=()=>{topic=+b.dataset.topic;story()});
  $('question').textContent=c.question;
  $('seeStats').textContent='比较'+c.person+'的提及次数 →';
  $('seeStats').onclick=()=>{selected=c.person;merged=true;$('look').value='';view='compare';update();reveal('compareList')};
  $('quotes').innerHTML=c.sources.map((src,i)=>{
    const book=books[i],ch=book.chapters[src.number-1];
    let text=src.quotes.map(escapeText).join('……');
    for(const word of src.marks) text=text.replaceAll(escapeText(word),'<mark>'+escapeText(word)+'</mark>');
    return '<article><h3>'+book.title+'　·　第 '+src.number+' '+book.unit+'</h3><small>'+escapeText(ch.title)+'</small><p>'+text+'</p><button class="plainlink" data-side="'+i+'">看上下文和分词 ↗</button></article>';
  }).join('');
  $('remark').textContent=c.note;
  $('quotes').querySelectorAll('button').forEach(b=>b.onclick=()=>context(+b.dataset.side));
}
function tokenLine(words,match,known){
  return '<div class="tokens">'+words.map(w=>'<span class="token '+(match(w)?'focus':known(w)?'other':'')+'">'+escapeText(w)+'</span>').join('')+'</div>';
}
function context(i){
  const src=cases[topic].sources[i], book=books[i], ch=book.chapters[src.number-1];
  const text=ch.lines.join('').replaceAll(' ','');
  let pos=0, first, last, html='';
  for(const part of src.quotes){
    const start=text.indexOf(part,pos);
    if(first===undefined){first=start;pos=Math.max(0,first-83)}
    html+=escapeText(text.slice(pos,start))+'<b>'+escapeText(part)+'</b>';
    pos=start+part.length;
  }
  last=pos;
  $('contextTitle').textContent=book.title+' · 第 '+src.number+' '+book.unit;
  $('contextLocation').textContent=ch.title;
  $('extract').innerHTML=(first>83?'……':'')+html+escapeText(text.slice(last,last+83))+(last+83<text.length?'……':'');
  const vocabulary=new Set(Object.values(book.people).flat()), skip=new Set(ch.excluded);
  const words=[];
  let cursor=0;
  for(const word of ch.lines.join(' ').split(' ')){
    if(cursor<last && cursor+word.length>first) words.push(word);
    cursor+=word.length;
  }
  $('cutArea').innerHTML='<small>选段分词　红色计入人物，浅绿表示本卷排除的称谓。</small>'+tokenLine(words,w=>vocabulary.has(w)&&!skip.has(w),w=>skip.has(w));
  $('context').showModal();$('context').scrollTop=0;
}
function reveal(id){
  const panel=$(id), chosen=panel.querySelector('.chosen');
  if(!chosen)return;
  panel.scrollTop+=chosen.getBoundingClientRect().top-panel.getBoundingClientRect().top-42;
}
function compare(){
  const query=$('look').value.trim();
  const sorted=names.filter(n=>books.some(b=>b.people[n].some(w=>w.includes(query))))
    .sort((x,y)=>hits(books[sortBook],y)-hits(books[sortBook],x));
  highlight('sort0',!sortBook);highlight('sort1',!!sortBook);
  $('compareList').innerHTML=sorted.map(n=>'<button class="dual '+(n===selected?'chosen':'')+'" data-name="'+n+'"><b>'+n+'</b>'+
    books.map(b=>'<span>'+rate(b,n).toFixed(2)+'</span>').join('')+'</button>').join('')||'<p class="empty">没有找到这个名字。</p>';
  $('compareList').querySelectorAll('button').forEach(btn=>btn.onclick=()=>{
    selected=btn.dataset.name;compare();
    if(innerWidth<781) $('contrast').scrollIntoView({behavior:'smooth',block:'nearest'});
  });
  const n=selected, max=Math.max(...books.map(b=>rate(b,n)))||1;
  $('contrast').innerHTML='<h2>'+n+'</h2><p class="muted">两条横线用同一比例，较长的一条表示每万字提及得更多。</p>'+
    books.map((b,i)=>{
      const words=b.people[n].filter(w=>b.forms[w]&&(merged||w===n)).sort((a,c)=>b.forms[c]-b.forms[a]);
      return '<div class="compareBlock"><div class="row"><h3>'+b.title+'</h3><div class="metric">'+rate(b,n).toFixed(2)+'<small>次 / 万字</small></div></div>'+
        '<div class="track"><i style="width:'+100*rate(b,n)/max+'%"></i></div>'+
        '<div class="aliases">'+(words.map(w=>'<span>'+w+'<em>'+fmt(b.forms[w])+'</em></span>').join('')||'<small>当前统计方式下没有命中。</small>')+'</div>'+
        '<div class="row"><small>'+fmt(hits(b,n))+' 次 ÷ '+fmt(b.chars)+' 字 × 10,000</small><button class="plainlink" data-go="'+i+'">看逐'+b.unit+'分布 →</button></div></div>';
    }).join('')+'<p class="hint">“操”“亮”等单字未计入。两书使用简称的习惯不同，换算字数也消除不了这个误差。</p>';
  $('contrast').querySelectorAll('button').forEach(btn=>btn.onclick=()=>{
    loadBook(+btn.dataset.go);view='home';$('search').value='';update();reveal('rank');
    if(innerWidth<781) $('detail').scrollIntoView({block:'nearest'});
  });
}
function ranking(){
  const list=ranked(), term=$('search').value.trim();
  const shown=list.filter(n=>D.people[n].some(w=>w.includes(term)));
  const scroll=$('rank').scrollTop;
  $('rank').innerHTML=shown.map(n=>
    '<button class="rankrow '+(n===selected?'chosen':'')+'" data-name="'+n+'"><span>'+
    String(list.indexOf(n)+1).padStart(2,'0')+'</span><b>'+n+'</b><span class="track"><i style="width:'+
    100*count(n)/count(list[0])+'%"></i></span><span class="num">'+fmt(count(n))+'</span></button>'
  ).join('') || '<p class="empty">当前条件下没有匹配的人物。</p>';
  $('rank').scrollTop=scroll;
  $('rankhint').textContent='共 '+shown.length+' 人 · 点击姓名看详情，滚动查看更多';
  $('rank').querySelectorAll('button').forEach(btn=>btn.onclick=()=>{
    selected=btn.dataset.name;
    ranking();detail();
    if(innerWidth<781) $('detail').scrollIntoView({behavior:'smooth',block:'nearest'});
  });
}
function detail(){
  const n=selected, total=count(n), bare=D.forms[n]||0;
  if(!n){$('detail').innerHTML='<p class="empty">未匹配到人物。请核对原文与人物表。</p>';return}
  const series=sequence(n), peak=Math.max(...series), idx=series.indexOf(peak);
  const words=D.people[n].filter(w=>D.forms[w]).sort((a,b)=>D.forms[b]-D.forms[a]);
  const diff=(D.total[n]||0)-bare;
  const info=merged?'其中正名 '+fmt(bare)+' 次，其他称谓 '+fmt(diff)+' 次。':'合并称谓后共 '+fmt(D.total[n]||0)+' 次，增加 '+fmt(diff)+' 次。';
  $('detail').innerHTML='<div class="row"><h2 class="personTitle">'+n+'<small>涉及 '+series.filter(x=>x>0).length+' '+unit+'</small></h2><div class="metric">'+fmt(total)+'<small>次提及</small></div></div>'+
    '<p class="muted detailnote">'+info+'</p><div class="blocktitle"><b>称谓构成</b><small>全部称谓 · 次</small></div><div class="aliases">'+
    words.map(w=>'<span>'+w+'<em>'+fmt(D.forms[w])+'</em></span>').join('')+'</div><hr class="rules">'+
    '<div class="blocktitle"><b>逐'+unit+'分布</b><small>横轴为'+unit+'序，点击柱形查看原文</small></div><div id="chart"></div>'+
    (peak?'<button class="peaklink" id="jump"><strong>峰值 '+peak+' 次</strong><span>第 '+(idx+1)+' '+unit+'　'+escapeText(chapters[idx].title)+'</span><b>细读 →</b></button>':'<p class="hint">当前方式没有匹配记录，可切换统计方式或书目。</p>');
  if(peak) $('jump').onclick=()=>goRead(idx);
  drawBars(series,peak);
}
function drawBars(series,peak){
  const step=Math.max(1,Math.ceil(peak/4)), max=step*4;
  const ticks=[0,1,2,3,4].map(i=>'<div class="tick" style="bottom:'+i*25+'%"><span>'+step*i+'</span></div>').join('');
  const interval=N<=8?1:Math.ceil(N/(innerWidth<550?4:6));
  let labels='';
  for(let i=1;i<=N;i++) if(i===1||i===N||(i%interval===0&&N-i>=interval*.6))
    labels+='<span class="xtext" style="left:'+100*(i-.5)/N+'%">'+i+'</span>';
  $('chart').innerHTML='<div class="axis">'+ticks+labels+'<div class="bars">'+series.map((v,i)=>
    '<div data-i="'+i+'" class="bar '+(v&&v===peak?'peak':'')+'"><i style="height:'+100*v/max+'%"></i></div>'
  ).join('')+'</div></div><div class="peek" hidden></div>';
  const peek=$('chart').querySelector('.peek');
  $('chart').querySelectorAll('.bar').forEach(el=>{
    const i=Number(el.dataset.i);
    el.onpointerenter=()=>{
      peek.textContent='第 '+(i+1)+' '+unit+'　'+series[i]+' 次';
      peek.hidden=false;
      peek.style.left=Math.max(0,Math.min(el.offsetLeft-55,$('chart').clientWidth-peek.offsetWidth))+'px';
    };
    el.onpointerleave=()=>peek.hidden=true;
    el.onclick=()=>goRead(i);
  });
}
function goRead(i){chapter=i;view='read';update()}
function readChapter(){
  const ch=chapters[chapter], list=ranked(ch);
  $('chapterSelect').value=chapter;
  $('prev').disabled=chapter===0;
  $('next').disabled=chapter===N-1;
  $('picks').innerHTML=list.map(n=>'<button class="person '+(n===selected?'chosen':'')+'" data-name="'+n+'">'+n+'<small>'+count(n,ch)+'</small></button>').join('')||'<p class="muted">本'+unit+'未匹配到词表中的人物。</p>';
  $('picks').querySelectorAll('button').forEach(b=>b.onclick=()=>{selected=b.dataset.name;readChapter()});
  const known=w=>owners.has(w)&&!ch.excluded.includes(w);
  const match=w=>known(w)&&(merged?owners.get(w)===selected:w===selected);
  const lines=ch.lines.map(s=>s.split(' ')).filter(words=>words.some(match));
  highlight('raw',!showTokens);highlight('tokens',showTokens);
  $('sentenceTitle').innerHTML='<b>'+(selected||'未选择人物')+'　'+count(selected,ch)+' 次</b>　<small>'+lines.length+' 条原文</small>';
  $('reader').innerHTML=lines.map(words=>{
    const text=words.map(w=>match(w)?'<mark>'+escapeText(w)+'</mark>':escapeText(w)).join('');
    const tokens=tokenLine(words,match,known);
    return '<article><p>'+text+'</p>'+(showTokens?tokens:'')+'</article>';
  }).join('')||'<p class="empty">本'+unit+'没有该人物在此统计方式下的记录，可以点选上方人物或选择其他段落。</p>';
  $('reader').scrollTop=0;
}
function drawCloud(){
  // 从中心沿螺线放置文字，用矩形相交检测防止重叠。
  const narrow=innerWidth<650, W=narrow?510:1120, H=narrow?680:440;
  const list=ranked(), boxes=[], palette=['#a93d29','#143f39','#447267','#955833','#1f554d','#647967'];
  let body='';
  list.forEach((n,k)=>{
    let size=(narrow?15:18)+(narrow?62:79)*Math.sqrt(count(n)/count(list[0]));
    for(;size>10;size-=2){
      const w=n.length*size+10,h=size*1.13+4;
      for(let i=0;i<4500;i++){
        const theta=i*.16, r=theta*.62, x=W/2+r*Math.cos(theta)*W/H, y=H/2+r*Math.sin(theta);
        if(x-w/2<0||x+w/2>W||y-h/2<0||y+h/2>H) continue;
        if(boxes.some(b=>2*Math.abs(b.x-x)<b.w+w&&2*Math.abs(b.y-y)<b.h+h)) continue;
        boxes.push({x,y,w,h});
        body+='<text x="'+x.toFixed(1)+'" y="'+(y+size*.348).toFixed(1)+'" font-size="'+size.toFixed(1)+'" fill="'+palette[k%palette.length]+'" data-name="'+n+'"><title>'+n+' '+count(n)+' 次</title>'+n+'</text>';
        return;
      }
    }
  });
  $('cloudBox').innerHTML=body?'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+W+' '+H+'" text-anchor="middle" font-family="Songti SC,SimSun,serif" font-weight="bold"><rect width="100%" height="100%" fill="#fffef9"/>'+body+'</svg>':'<p>当前没有可展示的人物。</p>';
  $('svgout').disabled=!body;
  $('cloudBox').querySelectorAll('text').forEach(el=>el.onclick=()=>{
    selected=el.dataset.name;view='home';$('search').value='';update();
    $('rank').querySelector('.chosen')?.scrollIntoView({block:'nearest'});
  });
}
function download(text,filename,mime){
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:mime}));
  a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),1500);
}
$('download').onclick=()=>{
  let rows,filename;
  if(view==='compare'){
    rows=[['人物',...books.flatMap(b=>[b.title+'次数',b.title+'每万字'])]];
    for(const n of names)rows.push([n,...books.flatMap(b=>[hits(b,n),rate(b,n).toFixed(2)])]);
    filename='两书对照';
  }else{
    rows=[['人物','提及次数','涉及'+unit+'数',...chapters.map((_,i)=>'第'+(i+1)+unit)]];
    for(const n of ranked()){
      const values=sequence(n);
      rows.push([n,count(n),values.filter(x=>x>0).length,...values]);
    }
    filename=D.title;
  }
  download('\ufeff'+rows.map(a=>a.join(',')).join('\r\n'),filename+'-'+(merged?'合并称谓':'只看正名')+'.csv','text/csv;charset=utf-8');
};
$('svgout').onclick=()=>download($('cloudBox').innerHTML,D.title+'-词云.svg','image/svg+xml;charset=utf-8');
$('about').onclick=$('help').onclick=()=>$('guide').showModal();
$('principle').hidden=books.length===1;
$('source').innerHTML=books.length===2?'《三国演义》取自<a href="https://www.gutenberg.org/ebooks/23950" target="_blank" rel="noopener">古腾堡计划 23950</a>。陈寿《三国志》取自<a href="https://zh.wikisource.org/wiki/三國志_(維基文庫點校本)" target="_blank" rel="noopener">维基文库点校本及其贡献者</a>，按页面标记去掉小字注文，保留评语，转为简体。整理后的史书文本按 <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a> 共享。':'本次数据来自自行导入的文本。';
$('search').oninput=()=>{ranking();$('rank').scrollTop=0};
$('search').onkeydown=e=>{if(e.key==='Enter') $('rank').querySelector('button')?.click()};
$('look').oninput=()=>{compare();$('compareList').scrollTop=0};
$('look').onkeydown=e=>{if(e.key==='Enter')$('compareList').querySelector('button')?.click()};
for(const i of [0,1]){
  $('sort'+i).onclick=()=>{sortBook=i;compare();$('compareList').scrollTop=0};
  $(i?'history':'novel').onclick=()=>{
    if(i===bookIndex)return;
    loadBook(i);$('search').value='';
    if(view==='read') chapter=peakChapter();
    update(); if(view==='home')reveal('rank');
  }
}
function peakChapter(){
  const series=sequence(selected);return series.indexOf(Math.max(...series))
}
$('chapterSelect').onchange=e=>goRead(+e.target.value);
$('prev').onclick=()=>goRead(chapter-1);
$('next').onclick=()=>goRead(chapter+1);
$('raw').onclick=()=>{showTokens=false;readChapter()};
$('tokens').onclick=()=>{showTokens=true;readChapter()};
$('all').onclick=()=>{merged=true;update()};
$('bare').onclick=()=>{merged=false;update()};
for(const tab of document.querySelectorAll('nav button')) tab.onclick=()=>{
  if(tab.dataset.view==='read'&&view!=='read'&&selected) chapter=peakChapter();
  view=tab.dataset.view;
  $('look').value=$('search').value='';
  update();
  if(view==='home'||view==='compare')reveal(view==='home'?'rank':'compareList');
};
const tutorial=(()=>{
'use strict';

function traceTokens(tokens, lookup, blocked = []) {
  const hasOwn = Object.prototype.hasOwnProperty;

  function isPlainObject(value) {
    if (typeof value !== 'object' || value === null) {
      return false;
    }
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
  }

  function assertNonEmptyStringArray(arr, name) {
    if (!Array.isArray(arr)) {
      throw new TypeError(`${name} must be an array of non-empty strings`);
    }
    for (let i = 0; i < arr.length; i += 1) {
      if (!hasOwn.call(arr, i) || typeof arr[i] !== 'string' || arr[i].length === 0) {
        throw new TypeError(`${name}[${i}] must be a non-empty string`);
      }
    }
  }

  function snapshotFromMap(map) {
    const copy = {};
    for (const [key, count] of map.entries()) {
      Object.defineProperty(copy, key, {
        value: count,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return copy;
  }

  assertNonEmptyStringArray(tokens, 'tokens');

  if (!isPlainObject(lookup)) {
    throw new TypeError('lookup must be a plain object');
  }

  const lookupMap = new Map();
  const lookupKeys = Object.getOwnPropertyNames(lookup);
  for (let i = 0; i < lookupKeys.length; i += 1) {
    const key = lookupKeys[i];
    const category = lookup[key];
    if (typeof category !== 'string' || category.length === 0) {
      throw new TypeError(`lookup[${JSON.stringify(key)}] must be a non-empty string`);
    }
    lookupMap.set(key, category);
  }

  assertNonEmptyStringArray(blocked, 'blocked');

  if (tokens.length === 0) {
    return [];
  }

  const blockedSet = new Set(blocked);
  const runningTotals = new Map();
  const runningForms = new Map();
  const result = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const word = tokens[i];
    let status;
    let category;

    if (blockedSet.has(word)) {
      status = 'blocked';
      category = null;
    } else if (!lookupMap.has(word)) {
      status = 'skip';
      category = null;
    } else {
      status = 'hit';
      category = lookupMap.get(word);
      runningTotals.set(category, (runningTotals.get(category) || 0) + 1);
      runningForms.set(word, (runningForms.get(word) || 0) + 1);
    }

    result.push({
      word,
      status,
      category,
      totals: snapshotFromMap(runningTotals),
      forms: snapshotFromMap(runningForms),
    });
  }

  return result;
}

if (typeof module === 'object' && module !== null && typeof module.exports === 'object') {
  module.exports = { traceTokens };
}

// 代码摘自同目录 analyze.py，行号对应课堂版本。例句只从实际分词结果中截取。
const source = {"37": "for line in path.read_text(encoding='utf-8-sig').splitlines():", "38": "words = line.partition('#')[0].split()", "41": "for word in words:", "44": "owner[word] = words[0]", "45": "people[words[0]] = words", "23": "WEI, SHU = range(1, 31), range(31, 46)", "117": "excluded = [w for w, volumes in LIMITS.items() if history and i not in volumes]", "118": "local = {w: n for w, n in owner.items() if w not in excluded}", "119": "row = analyze_chapter(title, body, cutter, local)", "76": "for word in (BASE / 'data' / 'split_words.txt').read_text(encoding='utf-8').split():", "77": "cutter.del_word(word)", "78": "for word in owner:", "79": "cutter.add_word(word, freq=100000, tag='nr')", "80": "for word in PROTECTED:", "81": "cutter.add_word(word, freq=1000000)", "90": "words = [w for w in cutter.lcut(sentence, HMM=False) if w.strip()]", "86": "counts, forms = Counter(), Counter()", "94": "for word in words:", "95": "if word in owner:", "96": "counts[owner[word]] += 1", "97": "forms[word] += 1", "98": "return dict(title=title, counts=counts, forms=forms, lines=sentences,", "99": "chars=len(re.findall(r'[\\u3400-\\u9fff]', body)))", "120": "row['excluded'] = excluded", "125": "results.append(row)", "126": "total.update(row['counts'])", "127": "forms.update(row['forms'])", "128": "for name, aliases in people.items():", "129": "assert total[name] == sum(forms[w] for w in aliases)", "24": "LIMITS = {", "25": "'太祖': WEI, '太祖武皇帝': WEI, '武皇帝': WEI,", "26": "'先主': SHU, '后主': SHU, '孔明': SHU, '益德': SHU,", "27": "'忠武侯': [35], '大桥': [54], '小桥': [54],", "28": "}", "82": "return cutter"};
const examples = [
  [0,36,'伏龙正是诸葛孔明。','诸葛亮','伏龙','三国演义'],
  [1,11,'胡昭，字孔明','诸葛亮','孔明','三国志 · 魏书'],
  [1,35,'诸葛亮字孔明','诸葛亮','孔明','三国志 · 蜀书'],
  [1,1,'嵩生太祖。','曹操','太祖','三国志 · 魏书']
];
function extract(lines,quote){
  for(const line of lines){
    if(!line.replaceAll(' ','').includes(quote))continue;
    const ws=line.split(' ');
    for(let start=0;start<ws.length;start++){
      let str='';
      for(let j=start;j<ws.length&&str.length<quote.length;j++){
        str+=ws[j];
        if(str===quote)return ws.slice(start,j+1);
      }
    }
  }
  return [];
}
function dataset(item){
  const [b,number,quote,person,focus,source]=item;
  const book=books[b],chapter=book.chapters[number-1],words=extract(chapter.lines,quote);
  const lookup=Object.fromEntries(Object.entries(book.people).flatMap(([n,words])=>words.map(w=>[w,n])));
  const steps=traceTokens(words,lookup,chapter.excluded);
  const before=sum(book.chapters.slice(0,number-1).map(c=>c.counts[person]||0));
  const aliases=book.people[person]||[];
  return {book,b,number,quote,person,focus,source,chapter,words,steps,before,aliases};
}
const demos=books.length===2?examples.map(dataset):[];
let choice=0, pos=0, timer=null;
const labels=['建词表','切分句子','逐词计数','返回本章','全书汇总'];
const E=escapeText;
function prettify(line){
  const keywords=/('[^']*'|\b(?:for|if|in|return|and|not|False|dict|Counter|range|analyze_chapter|lcut|add_word|update|split|items|strip|len|findall)\b)/g;
  return E(line).replace(keywords,w=>{
    const style=w[0]==="'"?'str':/^(for|if|in|return|and|not|False)$/.test(w)?'kw':'func';
    return '<span class="'+style+'">'+w+'</span>';
  });
}
function code(title,rows,active){
  $('routine').textContent=title;
  $('snippet').innerHTML=rows.map(r=>{
    const [number,indent=0]=typeof r==='number'?[r]:r;
    if(!number)return '<div class="gapcode" aria-hidden="true"><i>⋮</i></div>';
    return '<div data-line="'+number+'" class="'+(active.includes(number)?'lit':'')+'"><i>'+number+'</i><code>'+
      ' '.repeat(indent)+prettify(source[number])+'</code></div>';
  }).join('');
}
function pair(key,val){return '<div class="pair"><span>'+key+'</span>'+val+'</div>'}
function big(n){return '<b class="numVal">'+fmt(n)+'</b>'}
function small(text){return '<span class="legend">'+text+'</span>'}
function chips(words,counts={},active=[]){
  return '<div class="aliases2">'+words.map(w=>'<span class="'+(active.includes(w)?'changed':'')+'">'+E(w)+
    (counts[w]?'<b>'+fmt(counts[w])+'</b>':'')+'</span>').join('')+'</div>';
}
function map(a,b){return '<div class="mapLine"><b>'+E(a)+'</b><span>→</span><b>'+E(b)+'</b></div>'}
function math(pairs){
  return '<div class="mathrow">'+pairs.map(([label,num],i)=>(i===1?'+':i===2?'=':'')+'<div><span>'+label+'</span><strong>'+fmt(num)+'</strong></div>').join('')+'</div>';
}
function pause(){
  if(timer)clearTimeout(timer);
  timer=null;$('play').textContent='自动播放';
}
function positions(){
  const n=demos[choice].words.length;
  return [0,1,2,n+2,n+3];
}
function jump(n){
  pause();
  pos=Math.min(positions()[4],Math.max(0,n));
  refresh();
}
function comparePerson(){
  pause();
  selected=demos[choice].person;merged=true;sortBook=demos[choice].b;
  $('look').value='';view='compare';update();reveal('compareList');window.scrollTo(0,0);
}
function refresh(){
  if(!demos.length)return;
  const {book,b,number,quote,person,focus,source,chapter,words,steps,before,aliases}=demos[choice];
  const at=positions(),page=at.filter(n=>pos>=n).length-1;
  const u=book.unit,ref='第 '+number+' '+u,now=pos-2;
  const entry=steps[now],current=chapter.counts[person]||0,overall=book.total[person]||0;
  const used=aliases.filter(w=>chapter.forms[w]).sort((x,y)=>chapter.forms[y]-chapter.forms[x]);
  const included=words.filter(w=>aliases.includes(w)&&!chapter.excluded.includes(w));
  $('rail').innerHTML=labels.map((title,i)=>'<button data-phase="'+i+'" class="'+(page===i?'selected':'')+
    '" aria-pressed="'+(page===i)+'"><b>0'+(i+1)+'</b>'+title+'</button>').join('');
  $('ref').textContent=source+'　/　'+ref+'　·　选句';
  $('phrase').textContent=quote;
  $('wordStrip').innerHTML=page===0?'<span class="uncut">'+(b?'史书词表　·　按卷筛选':'演义词表　·　按称谓查人')+'</span>':
    words.map((w,i)=>'<button data-word="'+i+'" aria-label="查看第 '+(i+1)+' 个词 '+E(w)+'" class="'+
      (i===now&&page===2?'current':i<now&&steps[i].status==='hit'?'used':'')+'">'+E(w)+'</button>').join('');
  let right='',head='',tail='';
  if(page===0&&!b){
    code('read_names()', [38,0,41,0,[44,4],45],[44,45]);
    right='<h3>同一个人，几种叫法</h3>'+small('people["'+person+'"]　·　词表原顺序')+
      chips(aliases,{},included)+small('owner　·　把对应关系反过来存')+
      map(focus,person);
    head='先认名字';tail='每行第一个词是正名。碰到“伏龙”或“诸葛孔明”，查 <code>owner</code> 都能找到诸葛亮。';
  }else if(page===0){
    code('build() · 按卷筛选', [23,0,117,118,119],[117,118]);
    const blocked=chapter.excluded.includes(focus);
    right='<h3>这卷能用哪个称谓？</h3>'+small('史书词表　·　'+person)+chips(aliases,{},[focus])+
      '<div class="hitline"><code>LIMITS["'+focus+'"]</code><b>'+(focus==='太祖'?'WEI':'SHU')+'</b></div>'+
      map(focus,blocked?'本卷排除':person)+small((focus==='太祖'?'魏书 第 1–30 卷':'蜀书 第 31–45 卷')+'　·　当前在第 '+number+' 卷');
    head='按卷筛选';tail=blocked?'卷十一里的“孔明”是胡昭的字。程序先从本卷的 <code>local</code> 词表去掉“孔明”。':
      '把本卷筛好的 <code>local</code> 传给计数函数。函数里接收它的参数叫作 <code>owner</code>。';
  }else if(page===1){
    code('tokenizer()  /  analyze_chapter()', [78,[79,4],80,[81,4],0,90],[90]);
    right='<h3>jieba 切出了 '+words.length+' 个词和标点</h3>'+small('words　·　按原文顺序排列')+
      '<div class="hitline"><code>['+words.map(w=>'"'+E(w)+'"').join(', ')+']</code></div>'+
      '<div class="pairs">'+pair('这一句的汉字数',big((quote.match(/[\u3400-\u9fff]/g)||[]).length))+pair('第一个取出的词','<b class="val">'+E(words[0])+'</b>')+'</div>';
    head='先分词';tail=['“诸葛孔明”被切成完整的词。接下来只查一次，不会再把里面的“孔明”算一遍。',
    '“孔明”已经被切出来了。接下来查本卷的词表，才能决定这一处计不计入。',
    '这里“诸葛亮”和“孔明”分别成词，它们都可以在《蜀书》的词表里查到。',
    '在《武帝纪》中，“太祖”是一个完整的词。分词之后，再按本卷的规则查它指谁。'][choice];
  }else if(page===2){
    const hit=entry.status==='hit',blocked=entry.status==='blocked',w=entry.word,count=entry.totals[person]||0;
    code('analyze_chapter()', [86,0,94,[95,4],[96,8],[97,8]],hit?[96,97]:[95]);
    right='<div class="hitline"><code>word</code><b>“'+E(w)+'”</b>　'+(hit?'查到 '+E(entry.category):blocked?'本卷排除':'跳过')+'</div>'+
    '<div class="pairs">'+pair('<code>counts</code>　'+person+' · 本句',big(count))+
    pair('<code>forms</code>　原词明细',small('本句累计'))+'</div>'+
    (Object.keys(entry.forms).length?chips(Object.keys(entry.forms),entry.forms,hit?[w]:[]):small('尚未命中任何称谓'))+
    small('第 '+(now+1)+' / '+words.length+' 个词　·　点上方词块可直接查看该步');
    head=hit?'命中，加一':blocked?'同名，跳过':'未命中';
    if(blocked)tail='胡昭也字孔明。卷十一在《魏书》，本卷的 <code>owner</code> 没有“孔明”，两个计数器都不变。';
    else if(hit&&count>1)tail='同一个人又被提到一次。<code>counts</code> 里'+person+'累加到 '+count+'，<code>forms</code> 里两种叫法各记一次。';
    else if(hit)tail='查 <code>owner["'+E(w)+'"]</code> 得到“'+person+'”。人物记一次，原词“'+E(w)+'”也记一次。';
    else tail='“'+E(w)+'”没在本卷可用的人物词表中，两个计数器都保持原值。';
    if(now===words.length-1&&!blocked)tail+=' 这句共提及'+person+' '+count+' 次。';
  }else if(page===3){
    code('analyze_chapter() → build()', [98,[99,7],0,119,120],[98,119]);
    const here=steps[steps.length-1].totals[person]||0;
    right='<h3>row　·　'+ref+' 的完整结果</h3>'+small('以下仅列出与'+person+'有关的计数')+
      '<div class="pairs">'+pair('<code>row["counts"]</code>　'+person,big(current))+
      pair('<code>row["forms"]</code>',small('本'+u+'称谓明细'))+'</div>'+
      (used.length?chips(used,chapter.forms,included):small('本'+u+'没有命中'+person+'的称谓'))+
      small('另存标题、'+fmt(chapter.chars)+' 个汉字、'+fmt(chapter.lines.length)+' 条分词结果及排除词表');
    head='从一句到整'+u;tail='选句贡献 '+here+' 次，其余正文贡献 '+(current-here)+' 次。<code>row</code> 是函数返回的字典，保存整'+u+'的分析结果。';
  }else{
    code('build()', [125,126,127,0,128,[129,4]],[126,127]);
    right='<h3>total　·　'+person+'的累计次数</h3>'+
      math([[number===1?'初始值':'前 '+(number-1)+' '+u,before],['本'+u,current],['累计',before+current]])+
      small('全书 '+book.chapters.length+' '+u+'都处理完以后')+
      '<button id="compareNow" class="storygo"><span>《'+book.title+'》　<strong>'+fmt(overall)+'</strong> 次</span><span>对照两书 →</span></button>';
    head='逐'+u+'累加';tail='<code>total.update</code> 累加各人物的次数，<code>forms.update</code> 分别累加各个称谓。全书“'+focus+'”计入 '+person+' '+fmt(book.forms[focus]||0)+' 次。';
  }
  $('watch').innerHTML=right;
  $('explain').innerHTML='<b>'+head+'</b>'+tail;
  if($('compareNow'))$('compareNow').onclick=comparePerson;
  $('where').textContent=(pos+1)+' / '+(at[4]+1);
  $('backstep').disabled=pos===0;
  $('forward').textContent=page===4?'对照两书 →':page===2&&now<words.length-1?'下一个词 →':'下一步 →';
  $('play').disabled=page===4;
  if(page===4)pause();
}
function advance(){if(pos<positions()[4])jump(pos+1);else comparePerson()}
function tick(){
  if(pos>=positions()[4]){pause();return}
  $('play').textContent='暂停';
  timer=setTimeout(()=>{pos++;refresh();tick()},pos>=2&&pos<positions()[3]?3200:5200);
}
$('play').onclick=()=>{if(timer)pause();else tick()};
$('rail').onclick=e=>{const btn=e.target.closest('[data-phase]');if(btn)jump(positions()[Number(btn.dataset.phase)])};
$('wordStrip').onclick=e=>{const btn=e.target.closest('[data-word]');if(btn)jump(2+Number(btn.dataset.word))};
$('restart').onclick=()=>jump(0);
$('backstep').onclick=()=>jump(pos-1);
$('forward').onclick=advance;
$('demoSelect').onchange=e=>{
  choice=e.target.selectedIndex;
  const d=demos[choice];
  jump(choice?2+Math.max(0,d.words.indexOf(d.focus)):0);
  e.target.blur();
};
$('expandDemo').onclick=async()=>{
  try{
    if(document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  }catch{ $('expandDemo').textContent='请用浏览器全屏' }
};
document.addEventListener('fullscreenchange',()=>{$('expandDemo').textContent=document.fullscreenElement?'退出全屏':'全屏'});
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
document.addEventListener('keydown',e=>{
  if(view!=='walk'||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||document.querySelector('dialog[open]')||e.target.matches('select,input,textarea'))return;
  if(e.key==='ArrowRight'||e.key==='PageDown')advance();
  else if(e.key==='ArrowLeft'||e.key==='PageUp')jump(pos-1);
  else if(e.key==='Home')jump(0);
  else if(/^[1-5]$/.test(e.key))jump(positions()[Number(e.key)-1]);
  else return;
  e.preventDefault();
});
return {refresh,pause};

})();
loadBook(0);
selected=ranked()[0]||'';
update();
