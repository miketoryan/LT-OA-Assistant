// ==UserScript==
// @name         LT OA 手机助手 · PDF 开发版
// @namespace    oa-local-probe-pdf-dev
// @version      0.7.5
// @description  从列表实际打开函数保留完整详情参数；允许已验证的空isSubmitDirect标志，继续只读及PDF正文测试
// @match        http://oa.gykghb.com/*
// @match        https://oa.gykghb.com/*
// @updateURL    https://raw.githubusercontent.com/miketoryan/LT-OA-Assistant/main/oa-assistant-pdf-dev.user.js
// @downloadURL  https://raw.githubusercontent.com/miketoryan/LT-OA-Assistant/main/oa-assistant-pdf-dev.user.js
// @run-at       document-idle
// @grant        none
// @unwrap
// ==/UserScript==

(() => {
  'use strict';
  const allowed = new Set(['http://oa.gykghb.com:88', 'https://oa.gykghb.com:88', 'https://oa.gykghb.com']);
  if (!allowed.has(location.origin) || window.top !== window.self) return;
  // OA legacy pages may replace window.Map. All script dictionaries are local,
  // keyed by strings (or null for malformed XML IDs), never by page globals.
  class LocalMap {
    constructor(entries = []) {
      this.data = Object.create(null);
      this.order = [];
      for (const [key, value] of entries) this.set(key, value);
    }
    key(k) {
      if (typeof k !== 'string' && k !== null) throw new TypeError('Unexpected local dictionary key');
      return k === null ? 'null:' : 'str:' + k;
    }
    has(k) { return Object.prototype.hasOwnProperty.call(this.data, this.key(k)); }
    get(k) { return this.data[this.key(k)]; }
    set(k, v) {
      const key = this.key(k);
      if (!Object.prototype.hasOwnProperty.call(this.data, key)) this.order.push(k);
      this.data[key] = v;
      return this;
    }
    get size() { return this.order.length; }
    keys() { return this.order.slice(); }
    values() { return this.order.map(k => this.get(k)); }
  }
  const id = 'oa-mobile-readonly-probe-pdf-dev';
  const norm = s => String(s || '').replace(/\s+/g, '');
  const invoice = s => /[开開][具俱]发票申请单/.test(norm(s)) && norm(s).includes('费用类');
  const skip = 'script,style,noscript,template,#' + id;
  function pageText(source) {
    if (!source) return '';
    const d = source.nodeType === 9 ? source : source.ownerDocument;
    const root = source.nodeType === 9 ? (source.body || source.documentElement) : source;
    const parts = [];
    if (!d || !root) return '';
    const walk = d.createTreeWalker(root, 4);
    while (walk.nextNode()) {
      const n = walk.currentNode;
      if (!n.parentElement?.closest(skip)) parts.push(n.nodeValue || '');
    }
    return parts.join(' ');
  }
  'use strict';

// Interpret only bounded literal/parameter concatenations. Never execute OA code.
function createDownloadResolver(env) {
  function tokens(source) {
    if(source.length>24000)throw Error('函数过长');
    const out=[];
    for(let i=0;i<source.length;) {
      const start=i,c=source[i];
      if(/\s/.test(c)){i++;continue;}
      if(source.slice(i,i+2)==='//'){i=source.indexOf('\n',i);if(i<0)break;continue;}
      if(source.slice(i,i+2)==='/*'){const end=source.indexOf('*/',i+2);if(end<0)throw Error('注释未闭合');i=end+2;continue;}
      if(c==='"'||c==="'") {
        i++;let value='',closed=false;
        while(i<source.length) {
          const ch=source[i++];if(ch===c){closed=true;break;}
          if(ch==='\\') {
            const e=source[i++],simple={n:'\n',r:'\r',t:'\t',b:'\b',f:'\f',v:'\v'};
            if(e==='u'||e==='x') {const count=e==='u'?4:2,hex=source.slice(i,i+count);if(!new RegExp('^[0-9a-fA-F]{'+count+'}$').test(hex))throw Error('字符串转义不支持');value+=String.fromCharCode(parseInt(hex,16));i+=count;}
            else if(e==='\n')continue;
            else if(e==='\r'){if(source[i]==='\n')i++;}
            else value+=simple[e]??e;
          } else value+=ch;
        }
        if(!closed)throw Error('字符串未闭合');out.push({kind:'literal',value,start,end:i});continue;
      }
      if(c==='`')throw Error('模板字符串需要另行确认');
      const word=/^[A-Za-z_$][\w$]*/.exec(source.slice(i));
      if(word){i+=word[0].length;out.push({kind:'id',value:word[0],start,end:i});continue;}
      const number=/^\d+/.exec(source.slice(i));
      if(number){i+=number[0].length;const value=Number(number[0]);if(!Number.isSafeInteger(value))throw Error('数字参数超过安全整数范围');out.push({kind:'literal',value,start,end:i});continue;}
      const op=/^(===|!==|=>|==|!=|\+\+|--|\+=|-=|\*=|\/=|&&|\|\||<=|>=)/.exec(source.slice(i));
      const value=op?op[0]:c;i+=value.length;out.push({kind:'punct',value,start,end:i});
      if(out.length>5000)throw Error('函数符号数量过多');
    }
    return out;
  }
  function expression(ts,start,scope,depth=0) {
    if(depth>12)throw Error('表达式层级过深');
    let p=start;
    function term() {
      const t=ts[p++];if(!t)throw Error('表达式不完整');
      if(t.kind==='literal')return t.value;
      if(t.value==='('){const r=expression(ts,p,scope,depth+1);p=r.end;if(ts[p++]?.value!==')')throw Error('括号不完整');return r.value;}
      if(t.kind==='id') {
        if(['encodeURIComponent','encodeURI','String','Number'].includes(t.value)&&ts[p]?.value==='(') {
          p++;const r=expression(ts,p,scope,depth+1);p=r.end;if(ts[p++]?.value!==')')throw Error('转换函数参数不支持');
          if(t.value==='encodeURIComponent')return encodeURIComponent(String(r.value));
          if(t.value==='encodeURI')return encodeURI(String(r.value));
          if(t.value==='String')return String(r.value);
          const n=Number(r.value);if(!Number.isSafeInteger(n))throw Error('数字转换无法确认');return n;
        }
        if(!scope.has(t.value))throw Error('未能静态确认变量「'+t.value+'」');
        return scope.get(t.value);
      }
      throw Error('仅支持文字、数字和已确认参数');
    }
    let value=term();
    while(ts[p]?.value==='+') {
      p++;const next=term();
      value=typeof value==='number'&&typeof next==='number'?value+next:String(value)+String(next);
      if(typeof value==='number'&&!Number.isSafeInteger(value))throw Error('数值运算超出范围');
      if(String(value).length>8192)throw Error('地址过长');
    }
    return {value,end:p};
  }
  const boundary=t=>!t||[';',')',',',']','}'].includes(t.value);
  function calls(source) {
    const ts=tokens(source),found=[];
    for(let i=0;i<ts.length;i++) {
      if(ts[i].kind!=='id'||ts[i].value!=='downloads'||ts[i+1]?.value!=='(')continue;
      let p=i+2;const args=[];
      while(ts[p]&&ts[p].value!==')') {
        const r=expression(ts,p,new LocalMap());args.push(r.value);p=r.end;
        if(ts[p]?.value===','){p++;continue;}
        if(ts[p]?.value!==')')throw Error('下载调用使用动态参数');
      }
      if(ts[p]?.value!==')'||args.length>12)throw Error('下载参数不完整或过多');
      const receiver=[];
      for(let j=i-1;j>=1&&ts[j].value==='.';j-=2) {
        const r=ts[j-1];if(r.kind!=='id'||!['window','parent','top'].includes(r.value))throw Error('下载函数接收者不支持');receiver.unshift(r.value);
      }
      found.push({args,receiver});
    }
    return found;
  }
  function functionSource(w,receiver) {
    let current=w;
    for(const part of receiver) {if(part==='parent')current=current.parent;else if(part==='top')current=current.top;}
    // JavaScript globals do not implicitly inherit another frame's globals.
    const descriptor=Object.getOwnPropertyDescriptor(current,'downloads');
    if(!descriptor||typeof descriptor.value!=='function')throw Error('无法只读取得downloads函数定义');
    return Function.prototype.toString.call(descriptor.value);
  }
  function derive(source,args,base,id) {
    const ts=tokens(source);let p=0;
    if(ts[p]?.value!=='function')throw Error('下载函数形式暂不支持');p++;
    if(ts[p]?.kind==='id')p++;
    if(ts[p++]?.value!=='(')throw Error('函数形参无法识别');
    const params=[];
    while(ts[p]&&ts[p].value!==')') {
      if(ts[p].kind!=='id')throw Error('仅支持简单函数形参');params.push(ts[p++].value);
      if(ts[p]?.value===','){p++;continue;}
      if(ts[p]?.value!==')')throw Error('函数形参形式暂不支持');
    }
    p++;if(ts[p++]?.value!=='{')throw Error('函数体无法识别');
    const body=ts.slice(p,-1);
    const paths=body.filter(t=>t.kind==='literal'&&typeof t.value==='string'&&/FileDownload|\.(?:xlsx|pdf)(?:\?|$)/i.test(t.value)).map(t=>{
      try{const u=new URL(t.value,base);return u.pathname+'（参数：'+[...u.searchParams.keys()].join(',')+'）';}catch{return '(动态下载路径)';}
    });
    const info=['downloads形参：'+params.join(', '),'实参类型：'+args.map(a=>typeof a).join(', '),...paths.map(v=>'函数内路径：'+v)];
    const fail=reason=>({urls:[],info:[...info,'解析限制：'+reason]});
    if(body.some(t=>t.value==='function'||t.value==='=>'))return fail('函数包含回调或嵌套函数，未执行站点代码');
    const writes=new LocalMap();
    for(let i=0;i<body.length;i++)if(body[i].kind==='id'&&(['=','+=','-=','*=','/=','++','--'].includes(body[i+1]?.value)||['++','--'].includes(body[i-1]?.value)))writes.set(body[i].value,(writes.get(body[i].value)||0)+1);
    if(params.some(name=>writes.has(name)))return fail('函数修改了输入参数，无法按原参数推导');
    const scope=new LocalMap();params.forEach((name,i)=>{if(i<args.length)scope.set(name,args[i]);});
    // Resolve single-write local aliases. Never read arbitrary page variables.
    for(let pass=0;pass<3;pass++) {
      for(let i=0;i<body.length-3;i++) {
        if(!['var','let','const'].includes(body[i].value)||body[i+1].kind!=='id'||body[i+2].value!=='=')continue;
        const name=body[i+1].value;if(writes.get(name)!==1||params.includes(name))continue;
        try{const r=expression(body,i+3,scope);if(boundary(body[r.end]))scope.set(name,r.value);}catch{}
      }
    }
    const targets=new LocalMap(),errors=[];
    for(let i=0;i<body.length;i++) {
      const t=body[i];
      if(t.kind!=='literal'||typeof t.value!=='string'||!/^https?:\/\/|^\//.test(t.value)||!/FileDownload|\.(?:xlsx|pdf)(?:\?|$)/i.test(t.value))continue;
      try {
        const r=expression(body,i,scope);if(!boundary(body[r.end]))throw Error('地址表达式包含未支持的运算');
        const target=env.fileURL(String(r.value),base,id);if(target)targets.set(target.key,target.url);else errors.push('生成地址未通过同站点下载校验');
      } catch(e){errors.push(e.message);}
    }
    if(errors.length)return fail([...new Set(errors)].join('；'));
    return {urls:[...targets.values()],info:[...info,targets.size?'已从实际函数及附件参数推导下载地址':'函数内未发现可确认的下载地址']};
  }
  function resolve(handler,w,base,id) {
    const urls=new LocalMap(),info=[];let unresolved=false;
    try {
      for(const call of calls(handler)) {
        const source=functionSource(w,call.receiver),result=derive(source,call.args,base,id);
        for(const url of result.urls){const target=env.fileURL(url,base,id);if(target)urls.set(target.key,target.url);}
        info.push(...result.info);if(!result.urls.length)unresolved=true;
      }
    }catch(e){unresolved=true;info.push('下载函数只读解析：'+e.message);}
    return {urls:unresolved?[]:[...urls.values()],diagnostics:[...new Set(info)].slice(0,12)};
  }
  return {tokens,expression,calls,derive,resolve};
}

'use strict';

function createAuditCore(pdfRules) {
  const compact = s => String(s || '').replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, '').toLowerCase();
  const normalized = s => String(s || '').replace(/[\s:：()（）\[\]【】]/g, '').toLowerCase();
  const groups = [
    ['实收服务费金额','实收服务费','实际收取服务费','已收服务费'],
    ['本次开票金额','开票含税金额'], ['服务费','服务费金额'], ['应收服务费金额','应收服务费']
  ];
  function money(s) {
    s = String(s ?? '').trim().replace(/[ \u00a0¥￥,，元]/g, '');
    if (!/^-?\d{1,12}(?:\.\d{1,4})?$/.test(s)) return null;
    const negative = s.startsWith('-');
    const [whole, fraction = ''] = s.replace(/^-/, '').split('.');
    let cents = BigInt(whole) * 100n + BigInt(fraction.slice(0,2).padEnd(2,'0'));
    const remainder = Number(fraction.slice(2).padEnd(2,'0'));
    if (remainder > 50 || (remainder === 50 && cents % 2n !== 0n)) cents++;
    return negative ? -cents : cents;
  }
  function display(cents) {
    const sign = cents < 0n ? '-' : '';
    if (cents < 0n) cents = -cents;
    return sign + String(cents / 100n) + '.' + String(cents % 100n).padStart(2,'0');
  }
  function rank(s) { return groups.findIndex(g => g.some(v => normalized(v) === normalized(s))); }
  const sum = values => values.reduce((a,b) => a+b, 0n);
  function receivedSum(rows, head, col, candidates) {
    if (candidates.length < 2 || candidates.length > 200 || col < 1) return null;
    if (candidates.some((c,i) => c.total || c.row !== head+1+i || c.amount <= 0n)) return null;
    for (const c of candidates) {
      const left = rows[c.row].slice(0,col).join(' ');
      if (!/[\u4e00-\u9fffA-Za-z]/.test(left) || /合计|总计/.test(left)) return null;
    }
    for (let i = candidates[candidates.length-1].row+1; i < rows.length; i++) {
      const row = rows[i] || [];
      if (rank(row[col]) >= 0) break;
      if (money(row[col]) !== null || row.slice(0,col).some(v => /合计|总计/.test(v))) return null;
      const left = row.slice(0,col).map(v => String(v || '').trim()).join(' ').trim();
      if (left && !/^(注|备注|说明|制表人|审核人|单位|注意)[：:]?/.test(left)) return null;
    }
    return sum(candidates.map(c => c.amount));
  }
  function analyzeTables(tables) {
    const found = [];
    let headerSeen = false, receivedSeen = false, incomplete = false;
    const fail = reason => ({ok:false, reason});
    tables.forEach((table, ti) => {
      const rows = table.rows || [];
      if (rows.length < 2) return;
      rows.forEach((row, ri) => row.forEach((cell, col) => {
        const priority = rank(cell);
        if (priority < 0) return;
        headerSeen = true;
        if (priority === 0) receivedSeen = true;
        const candidates = [];
        for (let i=ri+1; i<Math.min(rows.length,ri+252); i++) {
          const next = rows[i] || [];
          if (rank(next[col]) >= 0) break;
          const amount = money(next[col]);
          if (amount === null) continue;
          candidates.push({row:i, amount,
            total:/合计|总计/.test(next.slice(0,Math.min(2,col,next.length)).join(''))});
        }
        if (!candidates.length) { if (priority===0) incomplete=true; return; }
        const totals = candidates.filter(c => c.total);
        let chosen, note, kind;
        if (totals.length === 1) {
          chosen = totals[0]; note = '合计行'; kind = 'total';
          if (priority === 0) {
            const details = candidates.filter(c => !c.total);
            if (details.length) {
              if (details.length !== chosen.row-ri-1 || details.some((c,i) => c.row!==ri+1+i)) {
                incomplete=true; return;
              }
              const computed = details.length === 1 ? details[0].amount : receivedSum(rows.slice(0,chosen.row),ri,col,details);
              if (computed === null || computed !== chosen.amount) { incomplete=true; return; }
              note += '，已核对'+details.length+'笔明细';
            }
          }
        } else if (!totals.length && candidates.length === 1) {
          chosen=candidates[0]; note='唯一明细行'; kind='detail';
        } else if (!totals.length && candidates.length >= 2 && (priority===0 || priority===2)) {
          const amount=receivedSum(rows,ri,col,candidates);
          if (amount === null) { if(priority===0)incomplete=true; return; }
          chosen={...candidates[0],amount}; kind='sum';
          note=candidates.length+'笔完整'+(priority===0?'实收服务费':'服务费')+'明细求和（无合计）';
        } else { if (priority===0) incomplete=true; return; }
        const formulaEvidence = (table.formulas || []).some(pos => pos.col === col && pos.row > ri && pos.row <= candidates[candidates.length-1].row);
        found.push({priority, amount:chosen.amount, table:ti, sheet:table.name || String(ti+1), head:ri, row:chosen.row,
          end:kind==='sum'?candidates[candidates.length-1].row:chosen.row, kind, col, note, formulaEvidence});
      }));
    });
    if (receivedSeen && incomplete) return fail('实收服务费列存在缺失、断行或合计冲突，不能确认完整金额');
    // Compare only corresponding values in one table/header block. Never
    // compare a multi-row sum with a single line or an unrelated worksheet.
    let gapPairs=0, formulaGap=false;
    for(const received of found.filter(v=>v.priority===0)) {
      for(const billed of found.filter(v=>v.priority===2||v.priority===3)) {
        if(received.table!==billed.table || received.head!==billed.head ||
            received.kind!==billed.kind || received.row!==billed.row || received.end!==billed.end)continue;
        if(received.formulaEvidence||billed.formulaEvidence){formulaGap=true;continue;}
        gapPairs++;
        const difference=received.amount>=billed.amount?received.amount-billed.amount:billed.amount-received.amount;
        if(difference>=100n)return {ok:false,code:'FEE_GAP',reason:'应收服务费/服务费与实收服务费差额大于等于1元，转人工核验；'+
          '工作表「'+received.sheet+'」，'+(billed.priority===3?'应收服务费':'服务费')+'='+display(billed.amount)+
          '，实收服务费='+display(received.amount)+'，绝对差额='+display(difference)+'元'};
      }
    }
    if(formulaGap)return {ok:false,code:'FEE_GAP_UNCERTAIN',reason:'服务费差额依据包含Excel公式保存值，需复核后才能确认差额'};
    if (!found.length) return fail(headerSeen ? '发现金额表头，但金额无法唯一确定' : '未找到电脑端规则认可的服务费或开票金额列');
    const best=Math.min(...found.map(v=>v.priority));
    if (receivedSeen && best!==0) return fail('存在实收服务费表头但读取失败，不能改用其他列');
    const accepted=found.filter(v=>v.priority===best);
    if (new Set(accepted.map(v=>String(v.amount))).size!==1) return fail('同等级金额列或工作表给出不同金额');
    if (best===3) return fail('只有应收服务费，无法确定本次应开票金额');
    const winner=accepted[0];
    if (winner.amount<=0n) return fail('Excel金额小于等于0');
    // Cached formula values alone cannot establish a fresh calculation.
    if (accepted.some(v=>v.formulaEvidence)) return fail('金额依据包含Excel公式保存值，需在线预览复核，不能直接据此通过');
    return {ok:true,cents:winner.amount,amount:display(winner.amount),
      gapEvidence:gapPairs?'已核对'+gapPairs+'组同表对应金额，绝对差额均小于1元':'未找到可可靠配对的应收/服务费与实收金额，未完成差额比较',
      source:'工作表「'+winner.sheet+'」，表头行'+(winner.head+1)+'，第'+(winner.col+1)+'列，'+winner.note};
  }
  function keyword(payer) {
    let stem=compact(payer);
    for (const suffix of [...pdfRules.ORG].sort((a,b)=>b.length-a.length)) {
      if(stem.endsWith(compact(suffix))) { stem=stem.slice(0,-compact(suffix).length); break; }
    }
    for(let i=0;i<2;i++) {
      const hits=pdfRules.REGION.map(compact).filter(p=>stem.startsWith(p)&&stem.length-p.length>=2).sort((a,b)=>b.length-a.length);
      if(!hits.length) break; stem=stem.slice(hits[0].length);
    }
    for(let i=0;i<3;i++) {
      const hits=pdfRules.INDUSTRY.map(compact).filter(p=>stem.endsWith(p)&&stem.length-p.length>=2).sort((a,b)=>b.length-a.length);
      if(!hits.length) break; stem=stem.slice(0,-hits[0].length);
    }
    return stem.length<2 || pdfRules.GENERIC.includes(stem) || /^\d+$/.test(stem) ? '' : stem;
  }
  function matchPdf(payer,names) {
    const key=keyword(payer), fail=reason=>({ok:false,reason,keyword:key});
    if(!key) return fail('付款方无法提取具有区分度的企业名称');
    const matches=k=>names.filter(n=>k && compact(n.replace(/\.pdf\s*$/i,'')).includes(k));
    if(matches(key).length) return {ok:true,keyword:key,names:matches(key),reason:'合同文件名包含付款方特征名「'+key+'」'};
    const spans=[];
    for(const region of [...new Set(pdfRules.REGION.map(compact))].sort((a,b)=>b.length-a.length)) {
      for(let p=key.indexOf(region);p>=0;p=key.indexOf(region,p+region.length)) spans.push({start:p,end:p+region.length,region});
    }
    for(const s of spans) {
      if(spans.some(o=>o.start<=s.start&&s.end<=o.end&&(o.start!==s.start||o.end!==s.end))) continue;
      const before=key.slice(0,s.start),after=key.slice(s.end),short=before+after;
      if(before.length<2||after.length<2||!/^\p{Script=Han}+$/u.test(before)||!/^\p{Script=Han}+$/u.test(after)||pdfRules.GENERIC.includes(short)) continue;
      if(matches(short).length) return {ok:true,keyword:short,names:matches(short),reason:'仅省略内部行政区域词「'+s.region+'」，连续匹配「'+short+'」'};
    }
    return fail('PDF文件名未包含付款方特征名「'+key+'」，正文/OCR尚需复核');
  }

  function crc32(bytes) {
    let crc=0xffffffff;
    for(const b of bytes) { crc^=b; for(let k=0;k<8;k++) crc=(crc>>>1)^((crc&1)?0xedb88320:0); }
    return (crc^0xffffffff)>>>0;
  }
  async function readLimited(stream,limit) {
    const reader=stream.getReader(), chunks=[]; let count=0;
    try {
      for(;;) { const {done,value}=await reader.read(); if(done) break; count+=value.byteLength;
        if(count>limit) { await reader.cancel(); throw Error('附件解压或读取超过限制'); } chunks.push(value); }
    } finally { reader.releaseLock(); }
    const bytes=new Uint8Array(count);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length;} return bytes;
  }
  async function openZip(input) {
    const bytes=input instanceof Uint8Array?input:new Uint8Array(input);
    if(bytes.length<22||bytes.length>5*1024*1024) throw Error('Excel大小无效或超过5MB');
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const u16=p=>view.getUint16(p,true),u32=p=>view.getUint32(p,true);
    let end=-1;
    for(let p=bytes.length-22;p>=Math.max(0,bytes.length-65557);p--)
      if(u32(p)===0x06054b50&&p+22+u16(p+20)===bytes.length){end=p;break;}
    if(end<0) throw Error('不是可读取的XLSX文件（可能返回了登录页）');
    const count=u16(end+10),size=u32(end+12),offset=u32(end+16);
    if(u16(end+4)||u16(end+6)||u16(end+8)!==count||count===65535||count>2000||offset+size>end) throw Error('不支持此ZIP结构');
    const decoder=new TextDecoder('utf-8',{fatal:true}),files=new LocalMap();let p=offset,total=0;
    for(let i=0;i<count;i++) {
      if(p+46>offset+size||u32(p)!==0x02014b50) throw Error('ZIP目录损坏');
      const flags=u16(p+8),method=u16(p+10),crc=u32(p+16),packed=u32(p+20),length=u32(p+24),nl=u16(p+28),el=u16(p+30),cl=u16(p+32),local=u32(p+42);
      if(p+46+nl+el+cl>offset+size||flags&1||![0,8].includes(method)) throw Error('附件加密或压缩格式不支持');
      const name=decoder.decode(bytes.subarray(p+46,p+46+nl));
      if(!name||name.includes('\\')||name.includes('\0')||name.startsWith('/')||name.split('/').includes('..')||files.has(name)) throw Error('ZIP文件路径异常');
      total+=length;
      if(length>10*1024*1024||total>25*1024*1024||local+30>offset||u32(local)!==0x04034b50||u16(local+8)!==method) throw Error('Excel内部文件大小或结构异常');
      const start=local+30+u16(local+26)+u16(local+28);
      if(start+packed>offset||decoder.decode(bytes.subarray(local+30,local+30+u16(local+26)))!==name) throw Error('ZIP文件头不一致');
      files.set(name,{method,crc,length,start,packed});p+=46+nl+el+cl;
    }
    if(p!==offset+size) throw Error('ZIP目录长度不一致');
    return {names:[...files.keys()],async text(name) {
      const f=files.get(name);if(!f) throw Error('Excel缺少内部文件：'+name);
      const compressed=bytes.subarray(f.start,f.start+f.packed);
      let raw;
      if(f.method===0) raw=compressed;
      else {
        let ds;try{ds=new DecompressionStream('deflate-raw');}catch{throw Error('当前浏览器不支持XLSX解压，需使用在线预览');}
        raw=await readLimited(new Blob([compressed]).stream().pipeThrough(ds),Math.min(f.length,10*1024*1024));
      }
      if(raw.length!==f.length||crc32(raw)!==f.crc) throw Error('Excel内部文件校验失败');
      const xml=decoder.decode(raw);
      if(/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error('Excel内部XML包含不支持的声明');
      return xml;
    }};
  }
  const elements=(node,name)=>[...node.getElementsByTagNameNS('*',name)];
  function xmlDocument(text) {
    const doc=new DOMParser().parseFromString(text,'application/xml');
    if(doc.getElementsByTagName('parsererror').length) throw Error('Excel XML无法解析');
    return doc;
  }
  function expandedNumber(s) {
    if(!/[eE]/.test(s)) return s;
    const m=/^(-?)(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(s);
    if(!m||Math.abs(Number(m[4]))>20) return '';
    const digits=m[2]+(m[3]||''),point=m[2].length+Number(m[4]);
    return m[1]+(point<=0?'0.'+'0'.repeat(-point)+digits:point>=digits.length?digits+'0'.repeat(point-digits.length):digits.slice(0,point)+'.'+digits.slice(point));
  }
  async function readXlsx(input,parse=xmlDocument) {
    const zip=await openZip(input),workbook=parse(await zip.text('xl/workbook.xml'));
    const rels=parse(await zip.text('xl/_rels/workbook.xml.rels'));
    const relationships=new LocalMap(elements(rels,'Relationship').map(e=>[e.getAttribute('Id'),e]));
    let shared=[];
    if(zip.names.includes('xl/sharedStrings.xml')) {
      const doc=parse(await zip.text('xl/sharedStrings.xml'));
      const si=elements(doc,'si');if(si.length>100000) throw Error('Excel共享字符串过多');
      shared=si.map(e=>elements(e,'t').map(t=>t.textContent).join(''));
    }
    const sheets=elements(workbook,'sheet').filter(e=>!['hidden','veryHidden'].includes(e.getAttribute('state')));
    if(!sheets.length||sheets.length>20) throw Error('可见工作表数量不支持');
    const tables=[];
    for(const sheet of sheets) {
      const id=sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id')||sheet.getAttribute('r:id');
      const rel=relationships.get(id);
      if(!rel) throw Error('工作表关系缺失');
      if(!/\/worksheet$/.test(rel.getAttribute('Type'))) continue;
      if(rel.getAttribute('TargetMode')==='External') throw Error('不读取外部工作表');
      const target=new URL(rel.getAttribute('Target'),'https://xlsx.invalid/xl/');
      if(target.origin!=='https://xlsx.invalid'||target.search||target.hash) throw Error('工作表路径异常');
      const doc=parse(await zip.text(target.pathname.slice(1))),rows=[],formulas=[];
      const rowNodes=elements(doc,'row');if(rowNodes.length>10000) throw Error('工作表超过10000行');
      const occupied=new Set();
      for(const row of rowNodes) {
        const ri=Number(row.getAttribute('r'))-1;
        if(!Number.isInteger(ri)||ri<0||ri>=10000) throw Error('Excel行号异常');
        while(rows.length<=ri) rows.push([]);
        for(const cell of elements(row,'c')) {
          const pos=/^([A-Z]{1,3})(\d+)$/.exec(cell.getAttribute('r'));
          if(!pos||Number(pos[2])!==ri+1) throw Error('Excel单元格坐标异常');
          let col=0;for(const ch of pos[1]) col=col*26+ch.charCodeAt(0)-64;col--;
          if(col>=256||occupied.has(ri+':'+col)) throw Error('Excel列范围或重复单元格异常');
          occupied.add(ri+':'+col);while(rows[ri].length<=col) rows[ri].push('');
          const type=cell.getAttribute('t'),value=elements(cell,'v')[0]?.textContent || '';
          let text='';
          if(type==='s') {if(!/^\d+$/.test(value)||Number(value)>=shared.length) throw Error('Excel共享文本索引异常');text=shared[Number(value)];}
          else if(type==='inlineStr') text=elements(cell,'t').map(e=>e.textContent).join('');
          else if(!type||type==='n') text=expandedNumber(value);
          else if(type==='str') text=value;
          if(elements(cell,'f').length) formulas.push({row:ri,col});
          rows[ri][col]=text;
        }
      }
      tables.push({name:sheet.getAttribute('name'),rows,formulas});
    }
    return tables;
  }
  return {money,display,rank,analyzeTables,keyword,matchPdf,openZip,readXlsx,readLimited,expandedNumber};
}

const AuditCore=createAuditCore({"ORG": ["股份有限公司", "有限责任公司", "集团有限公司", "有限公司", "股份公司", "有限合伙企业", "有限合伙", "公司"], "REGION": ["湖北省武汉市", "湖北省武汉", "武汉市", "武汉", "湖北省", "湖北", "重庆市", "重庆", "北京市", "北京", "上海市", "上海", "广东省", "广州", "深圳市", "深圳", "江苏省", "南京市", "南京", "浙江省", "杭州市", "杭州", "四川省", "成都市", "成都", "湖南省", "长沙市", "长沙", "江西省", "上饶市", "上饶", "河南省", "河南"], "INDUSTRY": ["医疗器械科技发展", "医药科技发展", "医疗科技发展", "生物科技发展", "医疗器械科技", "医疗器械", "医用耗材", "医药科技", "医疗科技", "生物科技", "医药集团", "医疗设备", "医药", "医疗", "器械", "信息技术", "科技发展", "科技", "商贸", "贸易", "工贸", "科贸", "药业", "服务", "发展"], "GENERIC": ["湖北", "医疗", "医药", "北京", "协议", "合同", "上海", "耗材", "重庆", "管理", "经营", "股份", "发展", "服务", "贸易", "费用", "集团", "公司", "科贸", "开票", "商贸", "spd", "武汉", "中国", "科技", "医院", "有限", "器械", "工贸"]});
'use strict';

function createAttachmentAudit(env) {
  const {allowed,norm,pageText,AuditCore}=env;
  const cleanPayer=s=>String(s||'').replace(/\s+[x×]\s*(?:\/|$)[\s\S]*$/,'')
    .replace(/\s*\/\s*[0-9A-Z]{15,20}[\s\S]*$/,'').trim();
  function fileName(text) {
    text=String(text||'').trim();
    if(text.length>240||/[\r\n<>]/.test(text)) return '';
    const match=/^(.+?\.(pdf|xlsx?|xlsm))(?:\s+\d+(?:\.\d+)?\s*[KMG]B?)?$/i.exec(text);
    return match ? match[1].split(/[\\/]/).pop().trim() : '';
  }
  function readIds(d) {
    const ids=new Set();
    try {for(const [k,v] of new URL(d.location.href).searchParams)
      if(/^(request[_-]?id|req[_-]?id)$/i.test(k)&&/^\d{1,18}$/.test(v)) ids.add(v.replace(/^0+(?=\d)/,''));}catch{}
    for(const e of d.querySelectorAll('input'))
      if(/^(request[_-]?id|req[_-]?id)$/i.test(e.name||e.id||'')&&/^\d{1,18}$/.test(e.value||'')) ids.add(e.value.replace(/^0+(?=\d)/,''));
    return ids;
  }
  function documents(startWindow,includeInherited=false) {
    const docs=[],seen=new Set();
    function walk(w,depth,parentTrusted=false) {
      let d;try{
        d=w.document;
        if(!d?.documentElement)return;
        const inherited=includeInherited&&parentTrusted&&/^about:(blank|srcdoc)(?:[?#]|$)/i.test(d.location.href);
        if(!allowed.has(d.location.origin)&&!inherited)return;
      }catch{return;}
      if(seen.has(d)||depth>12||seen.size>=60)return;
      seen.add(d);docs.push({w,d});
      const children=new Set();
      for(const f of d.querySelectorAll('iframe,frame'))try{if(f.contentWindow)children.add(f.contentWindow);}catch{}
      try{for(let i=0;i<w.frames.length;i++)children.add(w.frames[i]);}catch{}
      for(const child of children)walk(child,depth+1,true);
    }
    walk(startWindow||env.rootWindow||window,0);return docs;
  }
  // OA may replace native JSON, as it does Map. Encode snapshots without
  // any page JSON object; length prefixes keep different field tuples distinct.
  function snapshotKey(parts) {
    function encode(v) {
      if(Array.isArray(v))return 'a'+v.length+':'+v.map(encode).join('');
      const t=String(v);
      return 's'+t.length+':'+t;
    }
    return encode(parts);
  }
  function labelText(e) {
    return norm(pageText(e)).replace(/[＊*：:]/g,'').replace(/(?:[（(]必填[）)])$/,'');
  }
  function hiddenField(e) {
    try {
      for(let p=e;p;p=p.parentElement) {
        if(p.hidden||p.getAttribute('aria-hidden')==='true')return true;
        const css=p.ownerDocument.defaultView.getComputedStyle(p);
        if(css.display==='none'||css.visibility==='hidden'||css.visibility==='collapse')return true;
      }
    }catch{}
    return false;
  }
  const fieldSelector='td,th,label,span,div,p';
  const payerAliases=['付款方名称','付款单位名称','购买方名称','付款方','付款单位','购买方','购方名称','购方','付款人名称','付款人'];
  function fieldCells(d,aliases) {
    const all=[...d.querySelectorAll(fieldSelector)].filter(e=>!e.closest('#oa-mobile-readonly-probe-pdf-dev'));
    const nodes=all.filter(e=>!hiddenField(e));
    const exact=e=>aliases.includes(labelText(e));
    const partial=e=>{const t=labelText(e);return t.length<=40&&aliases.some(a=>a.length>=4&&t.includes(a));};
    function find(match) {
      return [...new Set(nodes.filter(e=>match(e)&&
        ![...e.querySelectorAll(fieldSelector)].some(c=>!hiddenField(c)&&match(c)))
        .map(e=>e.closest('td,th')||e))];
    }
    const strict=find(exact);
    const cells=strict.length?strict:find(partial);
    const values=[...new Set(cells.map(cell=>controls(cell).length?cell:cell.nextElementSibling)
      .filter(e=>e&&!hiddenField(e)))];
    const hiddenCount=all.filter(e=>hiddenField(e)&&exact(e)).length;
    return {values,mode:strict.length?'精确标签':'兼容标签',count:cells.length,hiddenCount};
  }
  function labelCell(d,aliases) {
    const f=fieldCells(d,aliases);
    if(f.count!==1||f.values.length!==1)throw Error('字段「'+aliases[0]+'」未唯一定位（'+f.mode+' '+f.count+' 个；可见内容区 '+f.values.length+' 个）');
    return f.values[0];
  }
  function selectBusinessForm(primary) {
    const hasFields=d=>[
      payerAliases,['开具发票金额','开票金额','发票金额'],['账单附件及合同','账单附件和合同']
    ].every(aliases=>{const f=fieldCells(d,aliases);return f.count>0&&f.values.length>0;});
    // Preserve the previously successful mobile bodyiframe path first.
    if(hasFields(primary.d))return {...primary,mode:'原bodyiframe'};
    const candidates=documents(primary.w,true).filter(({w,d})=>{
      if(w===primary.w||d.readyState!=='complete')return false;
      let current=w;
      for(let depth=0;depth<12&&current!==primary.w;depth++){
        let frame;try{frame=current.frameElement;}catch{return false;}
        if(!frame||!frame.isConnected||hiddenField(frame)||![...frame.getClientRects()].some(r=>r.width>0&&r.height>0))return false;
        current=current.parent;
      }
      return current===primary.w&&hasFields(d);
    });
    if(candidates.length>1)throw Error('原bodyiframe内部存在多个可见业务表单，禁止自动选择');
    return candidates.length?{...candidates[0],mode:'原bodyiframe内唯一可见业务表单'}:{...primary,mode:'原bodyiframe（业务字段尚未出现）'};
  }
  function payerField(d) {
    const aliases=payerAliases;
    const f=fieldCells(d,aliases);
    const values=f.values.map(cell=>{
      const text=cleanPayer(pageText(cell));
      if(text&&!aliases.includes(labelText(cell)))return text;
      const inputs=[...new Set(controls(cell).map(e=>cleanPayer(e.value)).filter(Boolean))];
      return inputs.length===1?inputs[0]:'';
    });
    // Identical duplicate exact labels are acceptable only when every visible
    // candidate supplies the same nonempty payer. Never guess among conflicts.
    if(f.count&&f.values.length===f.count&&values.length&&
        values.every(v=>v&&v.length<=200)&&new Set(values).size===1&&
        (f.count===1||f.mode==='精确标签'))return values[0];
    throw Error('字段「付款方名称」未唯一定位（'+f.mode+' '+f.count+' 个；可见内容区 '+f.values.length+' 个；不同非空值 '+new Set(values.filter(Boolean)).size+' 个；隐藏精确标签节点 '+f.hiddenCount+' 个）');
  }
  function controls(e) {return [...e.querySelectorAll('input,textarea,select')].filter(x=>
    !['hidden','password','file','button','submit','reset','checkbox','radio'].includes(x.type));}
  function readInvoiceProject(d) {
    try {
      const labels=[...d.querySelectorAll('td,th')].filter(e=>!hiddenField(e)&&labelText(e)==='开票项目');
      if(labels.length!==1)throw Error('开票项目标签未唯一定位');
      const cells=[];
      for(let cell=labels[0].nextElementSibling;cell;cell=cell.nextElementSibling)
        if(/^(TD|TH)$/.test(cell.tagName)&&!hiddenField(cell))cells.push(cell);
      while(cells.length>2) {
        const last=cells[cells.length-1];
        if(last.innerText.trim()||last.querySelector('input:not([type="hidden"]),select,textarea,[contenteditable="true"]'))break;
        cells.pop();
      }
      if(cells.length!==2)throw Error('开票项目行的分类和项目名称无法唯一定位');
      const selects=[...cells[0].querySelectorAll('select')].filter(e=>!hiddenField(e));
      if(selects.length!==1)throw Error('开票项目分类下拉框无法唯一读取');
      const options=[...selects[0].options].filter(e=>e.selected);
      if(options.length!==1)throw Error('开票项目分类没有唯一选中项');
      if(controls(cells[1]).some(e=>!hiddenField(e)))throw Error('开票项目名称包含未支持的可编辑控件，需人工核实');
      const category=options[0].textContent.trim(),name=cells[1].innerText.trim();
      if(!category||!name)throw Error('开票项目分类或名称为空，无法可靠读取');
      const ok=category==='生产生活服务'&&name==='*信息技术服务*spd管理服务';
      return {ok,status:ok?'通过':'待退回',category,name,
        reason:ok?'分类及项目名称与电脑端规则一致':'修改开票项目'};
    }catch(e){return {ok:false,status:'待核实',category:'',name:'',reason:e.message||'开票项目无法可靠读取'};}
  }
  function formDiagnostics(d) {
    const fields=[...d.querySelectorAll(fieldSelector)].filter(e=>!e.closest('#oa-mobile-readonly-probe-pdf-dev'));
    const labels=[];
    // Only output short field labels matching a fixed vocabulary; never dump
    // arbitrary form contents, email addresses, IDs, or hidden control values.
    const hints=['付款方名称','付款单位名称','购买方名称','付款方','付款单位','购买方','购方名称','购方','付款人名称','付款人','客户名称','单位名称','开票单位','发票抬头','开具发票金额','开票金额','发票金额','开票项目','账单附件及合同','账单附件和合同'];
    for(const word of hints) {
      const exact=fields.filter(e=>labelText(e)===word);
      if(exact.length)labels.push(word+'（可见'+exact.filter(e=>!hiddenField(e)).length+'／隐藏'+exact.filter(hiddenField).length+'）');
    }
    const text=norm(pageText(d));
    const clues=hints.filter(w=>text.includes(w));
    return '表单诊断：页面文字长度 '+text.length+'；可编辑控件 '+controls(d).length+'；标签 '+(labels.join('、')||'未发现已知标签')+'；页面关键词 '+(clues.join('、')||'无');
  }
  // Failure-only metadata from the existing mobile batch path. Do not dump
  // body text, field values, query values, URLs with IDs, or attachment names.
  function batchDiagnostics(primary) {
    const root=env.rootWindow||window,lines=[];
    const route=d=>{
      let p='';try{p=d.location.pathname;}catch{return '不可读';}
      try{if(/^about:(blank|srcdoc)(?:[?#]|$)/i.test(d.location.href))return d.location.href.split(/[?#]/)[0]+'（继承父页来源）';}catch{}
      return /^\/[A-Za-z0-9_./-]{0,180}$/.test(p)?p:'非标准路径已省略';
    };
    const fold=s=>String(s||'').normalize('NFKC').replace(/[\s\u200b-\u200d\ufeff]/g,'');
    const vocabulary=['付款方名称','购买方名称','开具发票金额','开票金额','账单附件及合同','开票项目'];
    const states=['登录','无权','权限','加载中','超时','错误','访问失败','会话失效','验证码'];
    let rootIds=new Set();try{rootIds=readIds(root.document);}catch{}
    let sandbox='未发现外层sandbox';
    try{const f=root.frameElement;if(f?.hasAttribute('sandbox'))sandbox='外层sandbox='+f.getAttribute('sandbox')+'；表单提交'+(f.sandbox.contains('allow-forms')?'允许':'禁用');}catch{}
    lines.push('手机批量加载诊断（沿用原打开路径；仅结构信息）',sandbox);
    const docs=documents(undefined,true);
    lines.push('可读取页面数：'+docs.length+'；以下最多列出12页');
    for(const {w,d} of docs.slice(0,12)) {
      try {
        let visible=true,current=w;
        for(let depth=0;depth<12;depth++){
          const frame=current.frameElement;
          if(!frame)break;
          if(!frame.isConnected||hiddenField(frame)){visible=false;break;}
          if(current===root)break;
          current=current.parent;
        }
        const text=pageText(d),rendered=String(d.body?.innerText||''),raw=String(d.body?.textContent||'');
        const words=vocabulary.filter(word=>fold(rendered).includes(word));
        const status=states.filter(word=>fold(rendered).includes(word));
        const ids=readIds(d);
        const binding=!ids.size?'未显示':rootIds.size===1&&[...ids].every(id=>rootIds.has(id))?'与详情一致':'需核对（缺少唯一父页ID或存在冲突）';
        let unreadable=0;
        const frames=[...d.querySelectorAll('iframe,frame')];
        for(const frame of frames)try{if(!frame.contentWindow?.document?.documentElement)unreadable++;}catch{unreadable++;}
        const forms=[...d.querySelectorAll('form')].slice(0,3).map(form=>{
          let action='';try{const u=new URL(form.getAttribute('action')||d.location.href,d.location.href);action=route({location:u});}catch{action='无法读取';}
          return String(form.getAttribute('method')||'get').toUpperCase()+' '+action;
        });
        lines.push('页面 '+(w===root?'详情根页':w.name==='bodyiframe'?'bodyiframe':'子框架')+(d===primary?'（原定位目标）':'')+
          '：'+route(d)+'；状态='+d.readyState+'；'+(visible?'可见':'隐藏')+'；ID='+binding,
          '文字长度 TreeWalker='+text.length+' / innerText='+rendered.length+' / textContent='+raw.length+
          '；零宽字符='+((text.match(/[\u200b-\u200d\ufeff]/g)||[]).length),
          '结构：表格='+d.querySelectorAll('table').length+'；单元格='+d.querySelectorAll('td,th').length+
          '；内嵌页='+frames.length+'；不可读内嵌页='+unreadable+'；表单='+d.forms.length+'；画布='+d.querySelectorAll('canvas').length,
          '可见业务关键词：'+(words.join('、')||'无')+'；状态提示词：'+(status.join('、')||'无'),
          formDiagnostics(d));
        if(forms.length)lines.push('表单入口（不含参数和值）：'+forms.join('；'));
      }catch{lines.push('某页面在诊断期间变化，未继续读取');}
    }
    return lines.join('\n');
  }
  function inventory(cell) {
    const files=new LocalMap();
    for(const node of cell.querySelectorAll('a,[title],[data-filename]')) {
      const name=[node.getAttribute('data-filename'),node.getAttribute('title'),pageText(node)].map(fileName).find(Boolean);
      if(!name)continue;
      if(!files.has(name))files.set(name,{name,nodes:[],cell});
      files.get(name).nodes.push(node);
    }
    return [...files.values()];
  }
  function fileURL(raw,base,id,kind='xlsx') {
    if(!raw||/^\s*(javascript|data|blob):/i.test(raw))return null;
    let u;try{u=new URL(String(raw).replace(/&amp;/g,'&').replace(/\\\//g,'/'),base);}catch{return null;}
    if(!allowed.has(u.origin)||u.origin!==new URL(base).origin||u.username||u.password)return null;
    const keys=[...u.searchParams.keys()];
    if(keys.some(k=>/delete|remove|save|submit|approve|reject|execute|sql|method|action|operation|^op$|^cmd$/i.test(k)))return null;
    const rid=[...u.searchParams].filter(([k])=>/^(request[_-]?id|req[_-]?id)$/i.test(k));
    if(rid.some(([,v])=>v!==id))return null;
    const download=/^\/weaver\/weaver\.file\.FileDownload$/i.test(u.pathname);
    const ids=[...u.searchParams].filter(([k])=>/^fileid$/i.test(k)).map(([,v])=>v);
    if(download && (ids.length!==1||!/^\d{1,18}$/.test(ids[0])||/^0+$/.test(ids[0])))return null;
    if(!download&&!(kind==='pdf'?/\.pdf$/i:/\.xlsx$/i).test(u.pathname))return null;
    u.hash='';return {url:u.href,key:download?u.pathname.toLowerCase()+':'+ids[0]:u.href};
  }
  function downloadSource(file,files,id,baseOverride='') {
    const kind=/\.pdf$/i.test(file.name)?'pdf':'xlsx';
    const typedURL=(raw,base,rid)=>fileURL(raw,base,rid,kind);
    const resolver=env.makeDownloadResolver ? env.makeDownloadResolver({fileURL:typedURL}) : null;
    const nodes=new Set(),observed=[],urls=new LocalMap(),base=baseOverride||file.cell.ownerDocument.location.href;
    for(const n of file.nodes) {
      nodes.add(n);
      const owner=n.closest('a,[onclick]');if(owner&&file.cell.contains(owner))nodes.add(owner);
      let p=n.parentElement;
      for(let i=0;i<4&&p&&file.cell.contains(p);i++,p=p.parentElement) {
        const text=pageText(p);
        if(files.some(f=>f!==file&&text.includes(f.name)))break;
        nodes.add(p);for(const child of [...p.querySelectorAll('a,[onclick],[data-url],[data-href]')].slice(0,100))nodes.add(child);
      }
    }
    for(const node of nodes) {
      for(const attribute of ['href','data-url','data-href','onclick']) {
        const raw=node.getAttribute(attribute)||'';if(!raw)continue;
        const strings=[raw,...[...raw.matchAll(/(['"])((?:https?:\/\/|\/)[^'"\r\n]+)\1/g)].map(m=>m[2])];
        for(const s of strings) {
          const target=typedURL(s,base,id);if(target)urls.set(target.key,target.url);
          if(/^(https?:\/\/|\/)/.test(s))try{const u=new URL(s,base);observed.push(u.pathname+'（参数：'+[...u.searchParams.keys()].slice(0,12).join(',')+'）');}catch{}
        }
        if(attribute==='onclick'||/^javascript:/i.test(raw)) {
          const functions=[...raw.matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g)].map(m=>m[1]);
          if(functions.length)observed.push('站点函数：'+[...new Set(functions)].join(', '));
          if(resolver && /\bdownloads\s*\(/.test(raw)) {
            const resolved=resolver.resolve(raw,node.ownerDocument.defaultView,base,id);
            for(const url of resolved.urls) {const target=typedURL(url,base,id);if(target)urls.set(target.key,target.url);}
            observed.push(...resolved.diagnostics);
          }
        }
      }
    }
    return {urls:[...urls.values()],diagnostics:[...new Set(observed)].slice(0,20)};
  }
  function snapshot() {
    const forms=documents().filter(({w,d})=>w.name==='bodyiframe'&&/\/workflow\/request\/ManageRequestNoFormIframe\.jsp$/i.test(d.location.pathname));
    if(forms.length!==1)throw Error('未找到唯一的本条发票bodyiframe，请在发票详情页运行');
    const primary=forms[0],selected=selectBusinessForm(primary),{d,w}=selected;
    const ids=readIds(primary.d),root=env.rootWindow||window;
    for(const id of readIds(root.document))ids.add(id);
    let branch=w;
    for(let depth=0;depth<12&&branch!==primary.w;depth++){
      for(const id of readIds(branch.document))ids.add(id);
      branch=branch.parent;
    }
    if(branch!==primary.w)throw Error('业务表单已离开本条bodyiframe，结果无效');
    if(ids.size!==1)throw Error('详情单据ID未唯一确定或与外层页面不一致');
    const id=[...ids][0];
    const origin=primary.d.location.origin;
    const inherited=/^about:(blank|srcdoc)(?:[?#]|$)/i.test(d.location.href);
    const baseURL=inherited?d.baseURI:d.location.href;
    if(new URL(baseURL).origin!==origin)throw Error('业务表单附件基地址与本条OA来源不一致');
    const payer=payerField(d);
    if(!payer||payer.length>200)throw Error('付款方名称为空或无法可靠分离');
    const amountCell=labelCell(d,['开具发票金额','开票金额','发票金额']),inputs=controls(amountCell);
    const raw=inputs.length?inputs.map(e=>e.value||''):[pageText(amountCell)];
    if(raw.some(s=>!s.trim()))throw Error('开票金额存在空值');
    const parsed=raw.map(AuditCore.money);
    if(parsed.some(v=>v===null)||new Set(parsed.map(String)).size!==1||parsed[0]<=0n)throw Error('开票金额无法唯一确认或不是正数');
    const amount=parsed[0],cell=labelCell(d,['账单附件及合同','账单附件和合同']),files=inventory(cell);
    const pdfs=files.filter(f=>/\.pdf$/i.test(f.name)),excels=files.filter(f=>/\.(xlsx?|xlsm)$/i.test(f.name));
    if(!pdfs.length)throw Error('附件区未识别到PDF合同');
    if(excels.length!==1)throw Error('附件区需要唯一的Excel明细（当前'+excels.length+'个）');
    const excel=excels[0],source=downloadSource(excel,files,id,inherited?baseURL:'');
    const pdfSources=pdfs.map(f=>({name:f.name,...downloadSource(f,files,id,inherited?baseURL:'')}));
    const project=readInvoiceProject(d);
    const key=snapshotKey([id,payer,String(amount),selected.mode,[project.status,project.category,project.name,project.reason],files.map(f=>f.name).sort(),source.urls.slice().sort(),
      pdfSources.map(f=>[f.name,f.urls.slice().sort()]).sort((a,b)=>a[0].localeCompare(b[0]))]);
    return {id,payer,amount,project,origin,baseURL,formMode:selected.mode,pdfs:pdfs.map(f=>f.name),pdfSources,excel:excel.name,source,key,d,w};
  }
  const getSnapshot=env.getSnapshot||snapshot;
  // Development-only: force even a correctly named contract through PDF text.
  const FORCE_PDF_BODY=true;
  const PDF_BASE='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/';
  function bodyEvidence(payer,pages) {
    const normalize=v=>String(v||'').normalize('NFKC').replace(/[ \t\u00a0\u200b-\u200d\ufeff]/g,'');
    const name=normalize(payer).replace(/[\r\n]/g,'');
    if(name.length<4||name.length>200)return {ok:false,reason:'付款方全称无法可靠确认'};
    const escape=v=>v.replace(/[.*+?^$\u007b\u007d()|[\]\\]/g,'\\$&');
    const role='(?:甲方|乙方|丙方|委托方|受托方|采购方|供应方|服务方|购买方|销售方|委托人|受托人)';
    const pattern=new RegExp('(?:^|[\\n；;。])('+role+')(?:\\([^\\n()]{1,30}\\))?[:：]\\s*'+escape(name)+'(?=$|[\\n；;。,(（]|(?:统一社会信用代码|地址|法定代表人|联系人|电话)[:：])','m');
    const all=pages.map(p=>normalize(p.text));
    const contract=all.some(t=>/合同|协议/.test(t));
    let chars=0,mentioned=false;
    for(let i=0;i<pages.length;i++){
      const t=all[i];chars+=t.replace(/\s/g,'').length;
      if(t.replace(/\s/g,'').includes(name))mentioned=true;
      const m=t.match(pattern);
      if(contract&&m)return {ok:true,reason:'第'+pages[i].page+'页合同主体「'+m[1]+'」与付款方全称一致',chars};
    }
    return {ok:false,reason:chars<40?'可提取正文过少，疑似扫描件，需OCR复核':mentioned?'正文出现付款方全称，但未可靠绑定合同主体标签':'已检查页面未确认付款方合同主体',chars};
  }
  async function extractPdfInRealm(data,onProgress) {
    const deadline=Date.now()+40000;
    let task=null;
    async function within(p,label){
      const remaining=deadline-Date.now();
      if(remaining<=0)throw Error('PDF正文识别超时：'+label);
      let timer;
      try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('PDF正文识别超时：'+label)),remaining);})]);}
      finally{clearTimeout(timer);}
    }
    try{
      onProgress('正在初始化本地PDF解析库（固定版本4.10.38）…');
      const lib=await within(import(PDF_BASE+'legacy/build/pdf.min.mjs'),'解析库加载');
      if(lib.version!=='4.10.38')throw Error('PDF解析库版本异常');
      lib.GlobalWorkerOptions.workerSrc=PDF_BASE+'legacy/build/pdf.worker.min.mjs';
      task=lib.getDocument({data, isEvalSupported:false, enableXfa:false, disableFontFace:true, useSystemFonts:false,
        isOffscreenCanvasSupported:false,isImageDecoderSupported:false,stopAtErrors:true,
        cMapUrl:PDF_BASE+'cmaps/',cMapPacked:true,standardFontDataUrl:PDF_BASE+'standard_fonts/'});
      const pdf=await within(task.promise,'打开PDF');
      const n=pdf.numPages;
      if(!Number.isSafeInteger(n)||n<1||n>500)throw Error('PDF页数异常或超过500页限制');
      const order=n<=20?Array.from({length:n},(_,i)=>i+1):[...Array.from({length:10},(_,i)=>i+1),...Array.from({length:10},(_,i)=>n-9+i)];
      const pages=[];
      for(const p of order){
        onProgress('正在提取PDF第'+p+'/'+n+'页正文…');
        const page=await within(pdf.getPage(p),'读取第'+p+'页');
        try{
          const content=await within(page.getTextContent(),'提取第'+p+'页');
          let text='';
          for(const item of content.items){
            if(typeof item.str==='string')text+=item.str+(item.hasEOL?'\n':' ');
            if(text.length>200000)throw Error('单页PDF文字超过限制');
          }
          pages.push({page:p,text});
        }finally{try{page.cleanup();}catch{}}
      }
      return {pages,total:n};
    }finally{if(task)try{const cleanup=task.destroy();if(cleanup&&typeof cleanup.catch==='function')cleanup.catch(()=>{});}catch{}}
  }
  // Run the library in a fresh opaque-origin realm: do not replace OA's Map
  // or JSON and do not grant the parser access to OA's DOM or session cookies.
  function isolatedPdfBootstrap(parentOrigin,parse) {
    let initialized=false;
    function receive(event){
      if(initialized||event.source!==parent||event.origin!==parentOrigin||
          event.data?.type!=='oa-pdf-init-v1'||event.ports.length!==1)return;
      initialized=true;
      window.removeEventListener('message',receive);
      const port=event.ports[0];
      try{
        const m=new Map();
        m.set('probe',17);
        if(m.get('probe')!==17||typeof JSON.stringify!=='function')throw Error('独立环境原生对象检查失败');
      }catch(e){port.postMessage({type:'error',message:e.message||'原生对象检查失败'});port.close();return;}
      let started=false;
      port.onmessage=async message=>{
        if(started||message.data?.type!=='parse')return;
        started=true;
        try{
          const bytes=message.data.bytes;
          if(!(bytes instanceof Uint8Array)||bytes.length<5||bytes.length>40*1024*1024)throw Error('PDF缓冲区无效');
          const result=await parse(bytes,text=>port.postMessage({type:'progress',text}));
          port.postMessage({type:'result',result});
        }catch(e){port.postMessage({type:'error',message:String(e.message||e.name||'正文解析失败').slice(0,500)});}
        finally{port.close();}
      };
      port.postMessage({type:'ready'});
    }
    window.addEventListener('message',receive);
    parent.postMessage({type:'oa-pdf-frame-ready-v1'},parentOrigin);
  }
  async function extractPdf(data,onProgress) {
    if(typeof MessageChannel!=='function')throw Error('浏览器不支持独立解析所需的MessageChannel');
    const frame=document.createElement('iframe');
    frame.setAttribute('sandbox','allow-scripts');
    frame.setAttribute('referrerpolicy','no-referrer');
    frame.setAttribute('aria-hidden','true');
    frame.style.cssText='position:fixed;left:0;top:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none;';
    if(!('srcdoc' in frame))throw Error('浏览器不支持独立PDF解析页面');
    const origin=location.origin;
    if(!allowed.has(origin))throw Error('当前页面不在允许的OA站点');
    const js='const PDF_BASE='+ "'"+PDF_BASE+"';\n"+'('+isolatedPdfBootstrap.toString()+')('+"'"+origin+"',"+extractPdfInRealm.toString()+');';
    if(/<\/script/i.test(js))throw Error('独立解析脚本内容异常');
    const csp="default-src 'none'; script-src 'unsafe-inline' https://cdn.jsdelivr.net blob:; worker-src blob:; connect-src https://cdn.jsdelivr.net; font-src https://cdn.jsdelivr.net data:; img-src data: blob:; base-uri 'none'; form-action 'none'";
    frame.srcdoc='<!doctype html><html><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="'+csp+'"></head><body><script>'+js+'</'+'script></body></html>';
    let timer=null,channel=null,settled=false,init=false,sent=false,stage='等待独立解析页面启动';
    return new Promise((resolve,reject)=>{
      function finish(error,result){
        if(settled)return;settled=true;
        clearTimeout(timer);
        window.removeEventListener('message',onReady);
        if(channel){try{channel.port1.close();}catch{}try{channel.port2.close();}catch{}}
        try{frame.remove();}catch{}
        if(error)reject(error);else resolve(result);
      }
      function onReady(event){
        if(settled||init||event.source!==frame.contentWindow||event.origin!=='null'||
          event.data?.type!=='oa-pdf-frame-ready-v1')return;
        init=true;stage='检查独立解析环境';
        try{
          channel=new MessageChannel();
          channel.port1.onmessage=event=>{
            if(settled)return;
            const m=event.data;
            if(m?.type==='ready'&&!sent){
              sent=true;stage='独立环境已启动，等待PDF解析';
              try{
                onProgress('PDF独立环境原生Map/JSON检查通过，开始解析…');
                const bytes=data.byteOffset===0&&data.byteLength===data.buffer.byteLength?data:data.slice();
                channel.port1.postMessage({type:'parse',bytes},[bytes.buffer]);
              }catch(e){finish(Error('PDF数据传递失败：'+e.message));}
            }else if(m?.type==='progress'&&sent&&typeof m.text==='string'){
              stage=m.text.slice(0,160);onProgress(stage);
            }else if(m?.type==='error'){
              finish(Error('独立PDF解析：'+String(m.message||'未知错误').slice(0,500)));
            }else if(m?.type==='result'&&sent){
              const result=m.result;
              if(!result||!Array.isArray(result.pages)||result.pages.length<1||result.pages.length>20||
                !Number.isSafeInteger(result.total)||result.total<result.pages.length||result.total>500||
                result.pages.some(p=>!p||!Number.isSafeInteger(p.page)||p.page<1||p.page>result.total||typeof p.text!=='string'||p.text.length>200000))
                return finish(Error('独立解析返回内容不符合预期'));
              finish(null,result);
            }
          };
          channel.port1.onmessageerror=()=>finish(Error('独立解析消息无法读取'));
          frame.contentWindow.postMessage({type:'oa-pdf-init-v1'},'*',[channel.port2]);
        }catch(e){finish(Error('独立解析通信初始化失败：'+e.message));}
      }
      window.addEventListener('message',onReady);
      timer=setTimeout(()=>finish(Error('独立PDF解析超时：'+stage+'（可能受到浏览器或页面安全策略限制）')),55000);
      try{
        onProgress('正在启动独立PDF解析环境…');
        document.body.append(frame);
      }catch(e){finish(Error('独立解析页面无法启动：'+e.message));}
    });
  }
  async function readPdfAttempt(u,onProgress,fetcher,timeoutMs,partial=null) {
    const limit=40*1024*1024,controller=new AbortController();
    let chunks=partial?partial.chunks.slice():[],received=partial?partial.received:0;
    let total=partial?partial.total:null,etag=partial?partial.etag:'',range=false,encoded=false;
    let stage='等待OA响应头',http='',mime='',timer,idleTimer,reader=null,expired=false,timeoutReason='',rejectDeadline;
    let network=false,validated=false,declared=null;
    const summary=()=>stage+'；累计接收 '+received+' 字节'+(total!==null?'／文件总长 '+total+' 字节':'')+
      (http?'；HTTP '+http:'')+(mime?'；类型 '+mime:'')+'；Range支持 '+(range?'是':'未确认')+'；强ETag '+(etag?'有':'无');
    function expire(reason){
      if(expired)return;expired=true;timeoutReason=reason;
      rejectDeadline(Error(reason));try{controller.abort();}catch{}
    }
    function checkActive(){if(expired)throw Error(timeoutReason||'PDF下载超时');}
    function resetIdle(){
      clearTimeout(idleTimer);
      idleTimer=setTimeout(()=>expire(stage==='等待OA响应头'?'等待OA响应头超时（45秒）':'PDF传输停滞（45秒无新数据）'),45000);
    }
    const work=async()=>{
      const options={method:'GET',credentials:'same-origin',redirect:'error',cache:'no-store',signal:controller.signal};
      if(partial)options.headers={'Range':'bytes='+received+'-','If-Range':partial.etag};
      network=true;
      const response=await fetcher(u,options);network=false;checkActive();
      http=String(response.status);
      const h=k=>response.headers.get(k);
      mime=(h('Content-Type')||'').split(';')[0].trim().slice(0,80);
      const currentTag=(h('ETag')||'').trim();
      const strong=/^"[^"\r\n]+"$/.test(currentTag)?currentTag:'';
      encoded=!!h('Content-Encoding')&&!/^identity$/i.test(h('Content-Encoding'));
      range=/\bbytes\b/i.test(h('Accept-Ranges')||'');
      const rawLength=h('Content-Length');
      if(rawLength!==null&&/^\d+$/.test(rawLength))declared=Number(rawLength);
      if(!response.ok)throw Error('PDF下载返回HTTP '+http);
      if(/^(text\/html|application\/(?:json|xml)|text\/xml)$/i.test(mime))throw Error('响应为网页或接口数据，并非PDF附件');
      if(partial&&response.status===206){
        const m=/^bytes (\d+)-(\d+)\/(\d+)$/i.exec(h('Content-Range')||'');
        if(encoded||!strong||strong!==partial.etag||!m||Number(m[1])!==received||
            Number(m[2])!==partial.total-1||Number(m[3])!==partial.total||
            (declared!==null&&declared!==partial.total-received))
          throw Error('续传响应的文件标识、范围或长度不一致，拒绝拼接');
        range=true;total=partial.total;etag=strong;
      }else if(response.status===200){
        // A server may ignore Range or the validator may have changed.
        // Treat 200 as a complete new file, never append it to old bytes.
        if(partial)onProgress('服务器返回完整文件而非206，丢弃原片段，重新读取完整文件。');
        chunks=[];received=0;partial=null;etag=strong;
        total=encoded?null:declared;
      }else throw Error('不支持的PDF响应状态 '+http);
      if(total!==null&&(!Number.isSafeInteger(total)||total<5||total>limit))throw Error('PDF文件长度异常或超过40MiB限制');
      stage='接收PDF响应体';validated=true;resetIdle();
      onProgress('PDF响应头已收到：'+summary());
      if(response.body&&typeof response.body.getReader==='function'){
        let last=received,prefix=[];
        if(received>0)prefix=[37,80,68,70,45];
        reader=response.body.getReader();
        for(;;){
          network=true;
          const {done,value}=await reader.read();
          network=false;checkActive();
          if(done)break;
          if(!(value instanceof Uint8Array))throw Error('PDF响应体不是字节流');
          if(!value.byteLength)continue;
          if(received+value.byteLength>limit||(total!==null&&received+value.byteLength>total))
            throw Error('PDF超过40MiB限制或声明长度');
          if(prefix.length<5){
            for(let j=0;j<value.length&&prefix.length<5;j++)prefix.push(value[j]);
            if(prefix.length===5&&String.fromCharCode(...prefix)!=='%PDF-')throw Error('下载内容并非有效PDF文件');
          }
          received+=value.byteLength;chunks.push(value);resetIdle();
          if(received-last>=262144){last=received;onProgress('PDF接收进度：'+summary());}
        }
      }else{
        if(partial||total===null)throw Error('非流式浏览器无法安全续传或限制未知长度文件');
        clearTimeout(idleTimer);network=true;
        const data=new Uint8Array(await response.arrayBuffer());
        network=false;checkActive();
        received=data.length;chunks=[data];
      }
      stage='检查PDF完整性';
      if(total!==null&&received!==total)throw Error('PDF实际长度与声明总长不一致');
      if(received<5||received>limit)throw Error('PDF文件长度异常');
      const data=new Uint8Array(received);
      let offset=0;for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.byteLength;}
      if(String.fromCharCode(...data.slice(0,5))!=='%PDF-')throw Error('下载内容并非有效PDF文件');
      const tail=String.fromCharCode(...data.slice(Math.max(0,data.length-2048)));
      if(!/%%EOF[\x00\t\n\f\r ]*$/.test(tail))throw Error('PDF末尾完整性标记缺失，拒绝解析不完整文件');
      chunks.length=0;
      return {data,info:summary()};
    };
    let succeeded=false;
    try{
      const deadline=new Promise((_,reject)=>{
        rejectDeadline=reject;timer=setTimeout(()=>expire('PDF下载总时限超时'),timeoutMs);resetIdle();
      });
      const result=await Promise.race([work(),deadline]);succeeded=true;return result;
    }catch(e){
      const transient=expired||network||e.name==='AbortError';
      const resumable=transient&&validated&&range&&!encoded&&!!etag&&Number.isSafeInteger(total)&&received>=5&&received<total;
      const err=Error((timeoutReason||e.message||'PDF下载失败')+'（'+summary()+'）');
      err.pdfTransient=transient;
      err.pdfPartial=resumable?{chunks,received,total,etag}:null;
      throw err;
    }finally{
      clearTimeout(timer);clearTimeout(idleTimer);
      if(!succeeded)try{controller.abort();}catch{}
      if(reader){
        if(!succeeded)try{const canceled=reader.cancel();if(canceled&&typeof canceled.catch==='function')canceled.catch(()=>{});}catch{}
        try{reader.releaseLock();}catch{}
      }
    }
  }
  async function readPdfAttachment(u,onProgress,fetcher,checkIdentity) {
    const attempts=[];let partial=null;
    for(let i=0;i<2;i++){
      checkIdentity();
      onProgress('PDF下载尝试 '+(i+1)+'/2（'+(partial?'从 '+partial.received+' 字节续传':'完整下载')+'；180秒总时限）…');
      try{
        const result=await readPdfAttempt(u,onProgress,fetcher,180000,partial);
        return {...result,attempts};
      }catch(e){
        attempts.push('第'+(i+1)+'次：'+e.message);
        if(!e.pdfTransient||i===1)throw Error(attempts.join('；'));
        partial=e.pdfPartial||null;
        onProgress(attempts.join('；')+'\n'+(partial?'服务器支持Range且提供强文件标识，尝试一次安全续传。':'无法安全续传，丢弃原片段，尝试一次完整重新下载。'));
      }
    }
    throw Error('PDF下载未完成');
  }
  async function inspectBoundPdfPreview(snap,checkIdentity,onProgress){
    const origin=snap.origin||snap.d.location.origin;
    const cell=labelCell(snap.d,['账单附件及合同','账单附件和合同']);
    const pdfFiles=inventory(cell).filter(f=>/\.pdf$/i.test(f.name));
    if(pdfFiles.length!==1)throw Error('需要唯一PDF附件才能绑定预览');
    const file=pdfFiles[0],anchors=[...new Set(file.nodes.map(n=>n.closest('a')).filter(a=>a&&cell.contains(a)))];
    const links=anchors.filter(a=>/\bopenDocExt\s*\(/.test((a.getAttribute('onclick')||'')+' '+(a.getAttribute('href')||''))&&!/\bdownloads\s*\(/.test((a.getAttribute('onclick')||'')+' '+(a.getAttribute('href')||'')));
    if(links.length!==1)throw Error('PDF在线预览入口未唯一确认；不执行下载替代');
    const frame=document.createElement('iframe');frame.name='oa_bound_pdf_preview_'+Date.now();frame.sandbox='allow-scripts allow-same-origin';frame.style.cssText='position:fixed;left:8px;top:8px;width:70vw;height:70vh;z-index:2147483645;background:white;pointer-events:none';
    document.body.append(frame);
    const captured=new Set(),restores=[];let openerSet=false,loadEvents=0;frame.addEventListener('load',()=>{loadEvents++;});
    function accept(raw,base){
      if(typeof raw!=='string'||/^(javascript|data|blob):/i.test(raw.trim()))return '';
      let u;try{u=new URL(raw,base);}catch{return '';}
      if(u.origin!==origin||u.username||u.password||!/\.jsp$/i.test(u.pathname)||/FileDownload|VerifyLogin|Delete|Save|Submit|Operation/i.test(u.pathname))return '';
      if([...u.searchParams.keys()].some(k=>/delete|save|submit|approve|reject|execute|action|method|operation|^op$|^cmd$/i.test(k)))return '';
      if([...u.searchParams].some(([k,v])=>/^(requestid|reqid)$/i.test(k)&&v!==snap.id))return '';
      return u.href;
    }
    try{
      checkIdentity();
      const windows=new Set(documents().map(x=>x.w)),inheritedWindows=new Set();let w=snap.w;
      for(let i=0;i<12&&w;i++){windows.add(w);try{if(/^about:(blank|srcdoc)(?:[?#]|$)/i.test(w.location.href))inheritedWindows.add(w);}catch{}if(w===w.parent)break;w=w.parent;}
      try{
        for(const w of windows){try{if(w.location.origin!==origin&&!inheritedWindows.has(w))continue;const old=w.open;const wrapped=function(url,target){const safe=accept(url,w.location.origin===origin?w.location.href:snap.baseURL);if(safe)captured.add(safe);try{frame.contentWindow.opener=w;openerSet=frame.contentWindow.opener===w;if(typeof target==='string'&&/^[a-zA-Z_][a-zA-Z0-9_]{0,80}$/.test(target)&&!target.startsWith('_'))frame.contentWindow.name=target;}catch{}return frame.contentWindow;};w.open=wrapped;if(w.open===wrapped)restores.push(()=>{if(w.open===wrapped)w.open=old;});}catch{}}
        if(!restores.length)throw Error('浏览器不允许捕获本次附件预览打开地址');
        links[0].click();
      }finally{for(const restore of restores.reverse())try{restore();}catch{}}
      if(captured.size!==1)throw Error('附件打开未返回唯一同站点预览地址；不猜测预览接口');
      frame.src=[...captured][0];
      const deadline=Date.now()+45000;let lastCanvas=null,lastSize='',stable=0,lastDiagnostic='';
      function diagnosis(){
        const list=documents(frame.contentWindow),rows=[];
        for(const {d} of list.slice(0,15)){
          const base=d.location.pathname.split('/').pop()||'根页面';
          const route=/^[A-Za-z_][A-Za-z_0-9.-]{0,60}$/.test(base)?base:'路径已省略';
          const text=norm(pageText(d)),keywords=['登录','无权','权限','不存在','已删除','错误','加载失败'].filter(k=>text.includes(k));
          rows.push(route+'：状态 '+d.readyState+'；框架 '+d.querySelectorAll('iframe,frame').length+'；首页容器 '+d.querySelectorAll('[data-page-number="1"],#pageContainer1').length+'；画布 '+d.querySelectorAll('canvas').length+'；提示词 '+(keywords.join('/')||'无'));
        }
        let rootState='可读取';try{void frame.contentWindow.document.documentElement;}catch{rootState='不可读取（浏览器限制或跨域）';}
        return '预览诊断：根页'+rootState+'；加载事件 '+loadEvents+'；opener适配 '+(openerSet?'已设置':'未设置')+'；可读页面 '+list.length+'\n'+rows.join('\n');
      }
      while(Date.now()<deadline){
        checkIdentity();
        const candidates=[];
        for(const {d} of documents(frame.contentWindow))for(const page of d.querySelectorAll('[data-page-number="1"],#pageContainer1'))for(const c of page.querySelectorAll('canvas'))if(c.width>100&&c.height>100&&!candidates.includes(c))candidates.push(c);
        if(candidates.length>1)throw Error('本条PDF预览存在多个首页画布，拒绝选择');
        if(candidates.length===1){const c=candidates[0],size=c.width+'x'+c.height;let rendered=false;try{const page=c.closest('[data-page-number],#pageContainer1');rendered=page?.getAttribute('data-loaded')==='true'||!page?.querySelector('.loadingIcon,.loading');}catch{}
          if(c===lastCanvas&&size===lastSize&&rendered)stable++;else stable=0;lastCanvas=c;lastSize=size;
          if(stable>=3){
            const text=c.closest('[data-page-number],#pageContainer1')?.querySelector('.textLayer,.text-layer')?.textContent||'';
            if(ocrNameMatch(text,snap.payer)){checkIdentity();return {ok:true,reason:'已绑定本条附件预览，首页文字层付款方全称逐字匹配'};}
            const result=await previewOcrTest(onProgress,snap.payer,{canvas:c,raw:true});checkIdentity();return result;
          }
        }
        lastDiagnostic=diagnosis();onProgress('等待本条PDF预览首页渲染…\n'+lastDiagnostic);await new Promise(resolve=>setTimeout(resolve,600));
      }
      throw Error('45秒内未取得本条预览的唯一首页画布\n'+diagnosis());
    }finally{frame.remove();}
  }
  async function bodyAudit(snap,onProgress) {
    const check=()=>{if(getSnapshot().key!==snap.key)throw Error('预览核验期间单据或附件发生变化');};
    try{return await inspectBoundPdfPreview(snap,check,onProgress);}catch(e){return {ok:false,reason:e.message||e.name};}
  }
  async function audit(onProgress=()=>{}) {
    let snap,decision='待核实';
    const lines=['OA 附件核验 v0.7.5（PDF开发版·只读）','说明栏邮箱：不核验'];
    try {
      snap=getSnapshot();
      lines.push('单据ID：'+snap.id,'付款方：'+snap.payer,'OA开票金额：'+AuditCore.display(snap.amount)+' 元',
        'PDF：'+snap.pdfs.join(' / '),'Excel：'+snap.excel);
      if(snap.formMode)lines.push('业务表单来源：'+snap.formMode);
      const project=snap.project;
      if(!project)throw Error('开票项目尚未读取，需人工核实');
      lines.push('开票项目分类：'+(project.category||'未确认'),'开票项目名称：'+(project.name||'未确认'),
        '开票项目核验：'+project.status+'；'+project.reason);
      if(!project.ok) {
        if(project.status==='待退回') {
          decision='待退回';
          throw Error('待退回：修改开票项目（只读记录，未填写意见、未执行退回）');
        }
        throw Error('开票项目无法核实：'+project.reason);
      }
      const pdf=AuditCore.matchPdf(snap.payer,snap.pdfs);
      lines.push('实际文件名核验：'+(pdf.ok?'匹配；':'不匹配；')+pdf.reason);
      if(FORCE_PDF_BODY)lines.push('开发测试：强制按文件名不匹配处理，必须执行本条PDF预览首页核验；不修改实际附件。');
      let body=null;
      if(!/\.xlsx$/i.test(snap.excel))throw Error('当前直接读取仅支持.xlsx，其他格式需在线预览核验');
      if(snap.source.urls.length!==1) {
        lines.push('Excel下载地址：'+(snap.source.urls.length?'存在多个不同文件地址，不能自动选择':'未找到可唯一绑定此附件的直接下载地址'),
          ...snap.source.diagnostics.map(s=>'附件入口线索：'+s));
        throw Error('需要继续识别此附件的下载或在线预览入口');
      }
      lines.push('正在读取本条Excel，附件内容仅在当前手机内处理…');onProgress(lines.join('\n'));
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);
      let data;
      try {
        const response=await (env.fetch||fetch)(snap.source.urls[0],{method:'GET',credentials:'same-origin',redirect:'error',cache:'no-store',signal:controller.signal});
        if(!response.ok)throw Error('Excel下载返回HTTP '+response.status);
        if(response.headers.get('Content-Length')&&Number(response.headers.get('Content-Length'))>5*1024*1024)throw Error('Excel超过5MB读取限制');
        if(response.body)data=await AuditCore.readLimited(response.body,5*1024*1024);
        else {data=new Uint8Array(await response.arrayBuffer());if(data.length>5*1024*1024)throw Error('Excel超过读取限制');}
      } finally {clearTimeout(timer);}
      if(getSnapshot().key!==snap.key)throw Error('读取期间单据、金额或附件发生变化，结果作废');
      const tables=await AuditCore.readXlsx(data,env.parseXml);
      const result=AuditCore.analyzeTables(tables);
      if(getSnapshot().key!==snap.key)throw Error('核验期间详情页面发生变化，结果作废');
      lines.pop();
      lines.push('已读取可见工作表：'+tables.length);
      if(!result.ok)throw Error((result.code==='FEE_GAP'?'Excel差额核验：':'Excel金额无法确认：')+result.reason);
      lines.push('Excel金额：'+result.amount+' 元','金额来源：'+result.source,
        '服务费差额核验：'+result.gapEvidence,
        '金额核对：'+(result.cents===snap.amount?'一致':'不一致'));
      if(result.cents!==snap.amount)throw Error('OA金额与Excel金额不一致');
      if(FORCE_PDF_BODY||!pdf.ok){
        try{body=await bodyAudit(snap,t=>onProgress(lines.join('\n')+'\n'+t));}
        catch(e){body={ok:false,reason:e.name==='AbortError'?'PDF下载超时':(e.message||'PDF正文识别异常')};}
        lines.push('PDF正文核验：'+(body.ok?'通过；':'待核实；')+body.reason);
        if(!body.ok)throw Error('PDF兜底核验未通过或未完成，不能判为通过；具体原因见上方报告');
      }
      if(getSnapshot().key!==snap.key)throw Error('核验结束时单据或材料发生变化');
      lines.push('核验结果：本次开票项目、'+(body?'PDF正文':'合同文件名')+'与Excel金额检查通过。','审批状态：未填写意见、未提交审批。');
      return {ok:true,decision:'通过',report:lines.join('\n')};
    } catch(e) {
      // A project-based return recommendation is valid only for the snapshot
      // that was read. A changed request/project always needs a fresh check.
      if(decision==='待退回'&&snap)try{
        if(getSnapshot().key!==snap.key){decision='待核实';e=Error('核验期间单据、材料或开票项目发生变化，原待退回结果作废');}
      }catch{decision='待核实';e=Error('核验结束时无法复核单据及开票项目，原待退回结果作废');}
      lines.push('核验结果：未通过或未完成；'+(e.name==='AbortError'?'附件读取超时':e.message),
        '审批状态：未填写意见、未提交审批。');
      return {ok:false,decision,report:lines.join('\n')};
    }
  }
  return {cleanPayer,fileName,fileURL,downloadSource,snapshot,audit,formDiagnostics,readInvoiceProject,batchDiagnostics};
}

const AttachmentAudit=createAttachmentAudit({allowed,norm,pageText,AuditCore,makeDownloadResolver:createDownloadResolver});

  function requestIds(e) {
    const ids = new Set();
    for (const n of [e, ...e.querySelectorAll('*')]) {
      for (const name of ['data-requestid', 'data-reqid']) {
        const v = n.getAttribute(name) || '';
        if (/^\d{1,18}$/.test(v)) ids.add(v.replace(/^0+(?=\d)/, ''));
      }
      for (const name of ['href', 'onclick']) {
        const v = n.getAttribute(name) || '';
        const re = /\b(?:request[_-]?id|req[_-]?id)\b\s*(?:[=:]|%3d)\s*[\s\\"'`]*(\d{1,18})(?!\d)/gi;
        for (const m of v.matchAll(re)) ids.add(m[1].replace(/^0+(?=\d)/, ''));
      }
    }
    return [...ids];
  }
  // Batch mode: prefer actual list links; fall back to the observed detail route with the verified row ID.
  // Do not execute inline OA code or submit forms.
  const Batch = (() => {
    const listPath=/^\/workflow\/search\/WFSearchResult\.jsp$/i;
    const detailPath=/^\/workflow\/request\/ManageRequestNoForm\.jsp$/i;
    const formPath=/^\/workflow\/request\/ManageRequestNoFormIframe\.jsp$/i;
    const clean=s=>String(s||'').replace(/\s+/g,' ').trim();
    const delay=ms=>new Promise(r=>setTimeout(r,ms));
    function docs(root) {
      const result=[],seen=new Set();
      function walk(w,depth) {
        try {
          const d=w.document;
          if(!d?.documentElement||seen.has(d)||d.location.origin!==location.origin||depth>12||seen.size>=60)return;
          seen.add(d);result.push({w,d});
          for(let i=0;i<w.frames.length;i++)walk(w.frames[i],depth+1);
        } catch {}
      }
      walk(root,0);return result;
    }
    function validateURL(raw,base,rid) {
      if(!raw||!rid)return null;
      let u;try{u=new URL(raw.replace(/&amp;/g,'&'),base);}catch{return null;}
      if(u.origin!==location.origin||u.username||u.password||!detailPath.test(u.pathname)||u.hash)return null;
      const ids=[...u.searchParams].filter(([k])=>/^(request[_-]?id|req[_-]?id)$/i.test(k));
      if(ids.length!==1||!/^\d{1,18}$/.test(ids[0][1])||ids[0][1].replace(/^0+(?=\d)/,'')!==rid)return null;
      if([...u.searchParams].some(([k,v])=>/^isSubmitDirect$/i.test(k)?v!=='':/approve|reject|delete|remove|submit|save|execute|sql|^cmd$|^action$|^operation$|^method$|^op$/i.test(k)))return null;
      return u.href;
    }
    const lexer=createDownloadResolver({fileURL:()=>null});
    // Read the real list opener without executing it. Only literal arguments,
    // parameters and unconditional string/number assignments are interpreted.
    function workflowURLs(handler,w,base,rid) {
      const urls=new Set(),diagnostics=[];
      const scopeMap=()=>new LocalMap([['true',true],['false',false],['null',null]]);
      try {
        const ts=lexer.tokens(handler);
        for(let call=0;call<ts.length;call++) {
          if(ts[call].value!=='openFullWindowHaveBarForWFList'||ts[call+1]?.value!=='(')continue;
          let owner=w;
          const receiver=[];
          for(let j=call-1;j>=1&&ts[j].value==='.';j-=2){
            const part=ts[j-1].value;
            if(!['window','parent','top'].includes(part))throw Error('列表打开函数接收者无法确认');
            receiver.unshift(part);
          }
          for(const part of receiver){if(part==='parent')owner=owner.parent;else if(part==='top')owner=owner.top;}
          let p=call+2;const args=[];
          while(ts[p]&&ts[p].value!==')') {
            const r=lexer.expression(ts,p,scopeMap());args.push(r.value);p=r.end;
            if(ts[p]?.value===',')p++;else if(ts[p]?.value!==')')throw Error('列表打开参数不是可确认的常量');
          }
          if(ts[p]?.value!==')'||args.length>16)throw Error('列表打开参数数量或括号异常');
          const descriptor=Object.getOwnPropertyDescriptor(owner,'openFullWindowHaveBarForWFList');
          if(typeof descriptor?.value!=='function')throw Error('无法只读取实际列表打开函数定义');
          const body=lexer.tokens(Function.prototype.toString.call(descriptor.value));
          p=0;if(body[p++]?.value!=='function')throw Error('列表函数形式暂不支持');
          if(body[p]?.kind==='id')p++;
          if(body[p++]?.value!=='(')throw Error('列表函数形参无法识别');
          const params=[];
          while(body[p]&&body[p].value!==')') {
            if(body[p].kind!=='id')throw Error('列表函数使用了未支持的形参');
            params.push(body[p++].value);
            if(body[p]?.value===',')p++;else if(body[p]?.value!==')')throw Error('列表函数形参不完整');
          }
          p++;if(body[p++]?.value!=='{'||body[body.length-1]?.value!=='}')throw Error('列表函数体无法识别');
          const code=body.slice(p,-1),scope=scopeMap(),unknown=new Set(),depths=[];
          params.forEach((name,i)=>{if(i<args.length)scope.set(name,args[i]);else unknown.add(name);});
          let depth=0,paren=0;
          // Conditional/local callback writes are never treated as known values.
          for(let i=0;i<code.length;i++){
            const t=code[i];depths[i]={depth,paren};
            if(['for','while','do','switch','try','with','eval'].includes(t.value))throw Error('列表函数含未支持的动态控制流程');
            if(t.value==='if'){
              let q=i+1,level=0;
              if(code[q]?.value!=='(')throw Error('列表函数条件无法识别');
              do{if(code[q]?.value==='(')level++;if(code[q]?.value===')')level--;q++;}while(q<code.length&&level);
              if(code[q]?.value!=='{')for(let j=q;j<code.length&&code[j].value!==';';j++){
                if(code[j].kind==='id'&&code[j-1]?.value!=='.'&&['=','+=','-=','*=','/=','++','--'].includes(code[j+1]?.value))unknown.add(code[j].value);
              }
            }
            if(t.value==='else'&&!['{','if'].includes(code[i+1]?.value))for(let j=i+1;j<code.length&&code[j].value!==';';j++){
              if(code[j].kind==='id'&&code[j-1]?.value!=='.'&&['=','+=','-=','*=','/=','++','--'].includes(code[j+1]?.value))unknown.add(code[j].value);
            }
            if(t.kind==='id'&&code[i-1]?.value!=='.'&&['=','+=','-=','*=','/=','++','--'].includes(code[i+1]?.value)&&(depth>0||paren>0))unknown.add(t.value);
            if(t.kind==='id'&&code[i-1]?.value!=='.'&&['-=','*=','/=','++','--'].includes(code[i+1]?.value))unknown.add(t.value);
            if(t.kind==='id'&&['++','--'].includes(code[i-1]?.value))unknown.add(t.value);
            if(t.value==='{')depth++;if(t.value==='}')depth--;
            if(t.value==='(')paren++;if(t.value===')')paren--;
          }
          const known={has:name=>scope.has(name)&&!unknown.has(name),get:name=>scope.get(name)};
          const boundary=t=>!t||[';',',',')','}',']'].includes(t.value);
          for(let i=0;i<code.length;i++){
            const t=code[i],op=code[i+1]?.value;
            if(t.kind==='id'&&code[i-1]?.value!=='.'&&depths[i].depth===0&&depths[i].paren===0&&['=','+='].includes(op)){
              try{
                const r=lexer.expression(code,i+2,known);
                if(!boundary(code[r.end]))throw Error('表达式不完整');
                if(unknown.has(t.value))continue;
                let value=r.value;
                if(op==='+='){
                  if(!known.has(t.value))throw Error('追加参数的原值不明确');
                  const prior=known.get(t.value);value=typeof prior==='number'&&typeof value==='number'?prior+value:String(prior)+String(value);
                }
                if(String(value).length>8192)throw Error('列表地址过长');
                scope.set(t.value,value);
              }catch{unknown.add(t.value);}
            }
            if(t.kind!=='id'||!['openFullWindowHaveBar','openFullWindow','open'].includes(t.value)||code[i+1]?.value!=='(')continue;
            if(code[i-1]?.value==='.'&&!['window','parent','top'].includes(code[i-2]?.value))continue;
            try{
              const r=lexer.expression(code,i+2,known);
              if(![',',')'].includes(code[r.end]?.value)||typeof r.value!=='string')continue;
              const url=validateURL(r.value,base,rid);if(url)urls.add(url);
            }catch{}
          }
          diagnostics.push(urls.size?'已静态读取实际列表打开函数的完整地址':'实际列表函数未能静态推导唯一完整入口');
        }
      }catch(e){urls.clear();diagnostics.push('列表函数解析限制：'+e.message);}
      return {urls:[...urls],diagnostics:[...new Set(diagnostics)]};
    }
    function titleURLs(node,base,rid) {
      const urls=new Set();
      const accept=value=>{if(typeof value==='string'){const url=validateURL(value,base,rid);if(url)urls.add(url);}};
      for(const attr of ['href','onclick','data-url','data-href','url','_url']) {
        const raw=node.getAttribute(attr)||'';
        accept(raw);
        if(!raw||raw.length>24000)continue;
        try {
          const ts=lexer.tokens(raw);
          for(let i=0;i<ts.length;i++) {
            if(ts[i].kind!=='literal'||typeof ts[i].value!=='string'||!/ManageRequestNoForm\.jsp/i.test(ts[i].value))continue;
            try {
              const arg=lexer.expression(ts,i,new LocalMap());
              if(!ts[arg.end]||[',',')',';','}'].includes(ts[arg.end].value))accept(arg.value);
            }catch{}
          }
        }catch{}
      }
      return [...urls];
    }
    function resolveEntry(row,base,rid) {
      if(!rid)return {url:'',mode:'',reason:'待办ID未唯一识别'};
      const nodes=[row,...row.querySelectorAll('a,[onclick],[data-url],[data-href],[url],[_url]')];
      const urls=[...new Set(nodes.flatMap(n=>titleURLs(n,base,rid)))];
      const opener=nodes.some(n=>['href','onclick'].some(a=>/\bopenFullWindowHaveBarForWFList\s*\(/.test(n.getAttribute(a)||'')));
      if(urls.length===1)return {url:urls[0],mode:'列表原始详情链接',reason:''};
      if(urls.length>1)return {url:'',mode:'',reason:'发现多个不同详情链接，禁止自动选择（'+urls.length+'个）'};
      if(opener) {
        const nativeURLs=new Set(),diagnostics=[];
        for(const node of nodes)for(const attr of ['href','onclick']){
          const handler=node.getAttribute(attr)||'';
          if(!/\bopenFullWindowHaveBarForWFList\s*\(/.test(handler))continue;
          const result=workflowURLs(handler,node.ownerDocument.defaultView,base,rid);
          result.urls.forEach(url=>nativeURLs.add(url));diagnostics.push(...result.diagnostics);
        }
        if(nativeURLs.size===1)return {url:[...nativeURLs][0],mode:'列表原始打开函数（保留完整参数）',reason:''};
        if(nativeURLs.size>1)return {url:'',mode:'',reason:'实际列表函数给出多个不同详情入口，禁止自动选择'};
        const u=new URL('/workflow/request/ManageRequestNoForm.jsp',base);
        u.searchParams.set('requestid',rid);
        const url=validateURL(u.href,base,rid);
        if(url)return {url,mode:'已知详情路径＋待办ID（需进入后确认）',reason:[...new Set(diagnostics)].join('；')};
      }
      return {url:'',mode:'',reason:'未识别到可验证的详情链接或已知OA标题打开函数（候选节点'+nodes.length+'个）'};
    }
    function scan() {
      const lists=docs(window).filter(({d})=>listPath.test(d.location.pathname));
      const visible=lists.filter(({w,d})=>{try {let a=w;while(a!==window){const f=a.frameElement;if(!f||!f.getClientRects().length||a.parent.getComputedStyle(f).visibility==='hidden')return false;a=a.parent;}return !!d.body;}catch{return false;}});
      if(visible.length!==1)throw Error('未找到唯一可见待办结果页，请先在OA打开费用类发票待办列表。当前可见结果页：'+visible.length);
      const {d}=visible[0];
      const rows=[...d.querySelectorAll('tr,[role="row"]')].filter(e=>{
        const t=norm(pageText(e));return !e.closest(skip)&&e.getClientRects().length&&t.length<1400&&invoice(t)&&
          ![...e.querySelectorAll('tr,[role="row"]')].some(c=>invoice(pageText(c)));
      });
      const items=rows.map((row,i)=>{
        const ids=requestIds(row),rid=ids.length===1?ids[0]:'',title=clean(pageText(row)).slice(0,500);
        const dates=[...new Set(pageText(row).match(/\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(?::\d{2})?/g)||[])];
        return {index:i+1,rid,title,time:dates.length===1?dates[0]:'',...resolveEntry(row,d.location.href,rid)};
      });
      const counts=new LocalMap();for(const x of items)if(x.rid)counts.set(x.rid,(counts.get(x.rid)||0)+1);
      for(const x of items)if(counts.get(x.rid)>1){x.url='';x.mode='';x.reason='当前列表存在重复单据ID，未自动打开';}
      return items;
    }
    function identity(d) {
      const ids=new Set();
      for(const [k,v] of new URL(d.location.href).searchParams)if(/^(request[_-]?id|req[_-]?id)$/i.test(k)&&/^\d{1,18}$/.test(v))ids.add(v.replace(/^0+(?=\d)/,''));
      for(const e of d.querySelectorAll('input'))if(/^(request[_-]?id|req[_-]?id)$/i.test(e.name||e.id||'')&&/^\d{1,18}$/.test(e.value||''))ids.add(e.value.replace(/^0+(?=\d)/,''));
      return ids;
    }
    async function ready(popup,item,stopped) {
      const end=Date.now()+24000;let last='尚未加载详情',since=0,prior=null;
      while(Date.now()<end&&!stopped()) {
        if(popup.closed)throw Error('详情窗口已关闭');
        try {
          const d=popup.document;
          if(d.location.origin===location.origin&&detailPath.test(d.location.pathname)&&d.readyState==='complete') {
            const forms=docs(popup).filter(({w,d})=>w.name==='bodyiframe'&&formPath.test(d.location.pathname)&&d.readyState==='complete');
            if(forms.length===1) {
              const form=forms[0].d,ids=new Set([...identity(d),...identity(form)]);
              if(ids.size!==1||!ids.has(item.rid)) {last='详情ID未与待办一致';since=0;prior=null;}
              else {
                if(prior!==form){prior=form;since=Date.now();}
                const checker=createAttachmentAudit({allowed,norm,pageText,AuditCore,rootWindow:popup,makeDownloadResolver:createDownloadResolver});
                try {
                  const snap=checker.snapshot();
                  if(snap.id!==item.rid)throw Object.assign(Error('详情ID不一致'),{confirmed:true});
                  return {checker,snap,form};
                }catch(e){
                  if(e.confirmed)throw e;
                  last=e.message;
                  if(Date.now()-since>12000){
                    const stillIds=new Set([...identity(d),...identity(form)]);
                    if(popup.document!==d||forms[0].w.document!==form||stillIds.size!==1||!stillIds.has(item.rid))
                      throw Object.assign(Error('表单读取期间详情ID或页面发生变化'),{confirmed:true});
                    let diagnostic='';
                    try{diagnostic='\n'+checker.formDiagnostics(form)+'\n'+checker.batchDiagnostics(form);}catch{}
                    throw Object.assign(Error(last+diagnostic),{confirmed:true,formAuditStarted:true});
                  }
                }
              }
            } else last='未找到唯一已加载的bodyiframe';
          }else if(d.location.origin===location.origin){last='实际页面路径：'+d.location.pathname+'；尚未进入预期详情页';}
        }catch(e){if(e.confirmed)throw e;last=e.name==='SecurityError'?'浏览器或服务器不允许读取此详情内嵌页':(e.message||last);}
        await delay(350);
      }
      throw Error(stopped()?'用户停止':last+'（等待超时）');
    }
    function report(items,results,started,complete,reason='') {
      const passed=results.filter(r=>r.status==='通过').length;
      const manual=results.filter(r=>r.status==='待核实').length;
      const pendingReturn=results.filter(r=>r.status==='待退回（只读）').length;
      const missing=items.length-results.length+results.filter(r=>r.status==='未核验').length;
      return ['OA 批量核验 v0.7.5（PDF开发版·只读）','开始时间：'+started,'范围：启动时当前已加载的待办结果页（未自动翻页）',
        '发现：'+items.length+'；通过：'+passed+'；待核实：'+manual+'；待退回（只读）：'+pendingReturn+'；未核验：'+missing,
        '本页流程：'+(complete?'已结束':'未完成')+(reason?'；'+reason:''),'不填写审批意见，不提交审批；开发测试强制PDF正文识别，不核验邮箱；PDF兜底使用本条预览首页文字层／本地OCR。',
        ...results.flatMap(r=>['','['+r.index+'/'+items.length+'] '+r.status+' | ID：'+(r.rid||'未知')+' | '+(r.time||'时间未确认'),r.title,r.detail]),
        ...items.slice(results.length).map(r=>'['+r.index+'/'+items.length+'] 未核验 | ID：'+(r.rid||'未知')+' | '+r.title)].join('\n');
    }
    function csv(items,results) {
      const quote=value=>{let v=String(value??'');if(/^[\s]*[=+@-]/.test(v))v="'"+v;return '"'+v.replace(/"/g,'""')+'"';};
      const rows=[['序号','单据ID','创建时间','待办标题','核验状态','核验明细']];
      for(const item of items){const r=results[item.index-1];rows.push([item.index,item.rid,item.time,item.title,r?.status||'未核验',r?.detail||item.reason||'批次中断']);}
      return '\ufeff'+rows.map(row=>row.map(quote).join(',')).join('\r\n');
    }
    function makeFrame(url) {
      const frame=document.createElement('iframe');
      frame.name='oa_pdf_dev_batch_frame_'+Date.now();
      frame.title='OA 当前正在核验的发票详情';
      // Do not allow form submission, popups, downloads or top-level navigation.
      // Honor server framing restrictions; never remove or work around them.
      frame.setAttribute('sandbox','allow-scripts allow-same-origin');
      frame.setAttribute('aria-label','OA 正在核验的详情（仅查看）');
      frame.style.cssText='position:fixed;left:8px;top:8px;width:70vw;height:76vh;max-width:920px;z-index:2147483646;background:white;border:2px solid #4870a0;pointer-events:none';
      frame.src=url;
      document.body.append(frame);
      return frame;
    }
    async function run(items,stopped,progress,openFrame=makeFrame) {
      const started=new Date().toLocaleString(),results=[];let reason='';
      progress(report(items,results,started,false));
      for(const item of items) {
        if(stopped()){reason='用户停止';break;}
        let frame=null,status='未核验',detail=item.reason||'未找到可验证的详情链接';
        try {
          if(item.url) {
            const url=validateURL(item.url,location.href,item.rid);
            if(!url)throw Error('详情链接未通过同站点及单据ID验证');
            progress(report(items,results,started,false)+'\n\n正在页面内加载第 '+item.index+'/'+items.length+' 条发票详情…');
            frame=openFrame(url);
            const root=frame.contentWindow;
            if(!root)throw Error('当前浏览器不提供内嵌页对象');
            const {checker,snap}=await ready(root,item,stopped);
            const result=await checker.audit(t=>progress(report(items,results,started,false)+'\n\n正在检查 '+item.index+'/'+items.length+'\n'+t));
            if(stopped())throw Error('用户停止，当前核验不计入通过');
            if(checker.snapshot().key!==snap.key)throw Error('单据身份或材料发生变化');
            status=result.ok?'通过':result.decision==='待退回'?'待退回（只读）':'待核实';
            detail='详情已打开；单据ID已确认；已执行附件核验。\n'+result.report;
          }
        }catch(e){
          status=e.formAuditStarted&&!stopped()?'待核实':'未核验';
          detail=(status==='待核实'?'详情已打开；单据ID已确认；已启动表单核验，但必需字段读取失败，附件核验未完成。\n':'')+
            (e.name==='SecurityError'?'浏览器拒绝读取详情内嵌页；':'')+(e.message||e.name||'未知异常');
        }
        finally{if(frame)try{frame.remove();}catch{}}
        if(item.reason&&item.url)detail='入口诊断：'+item.reason+'\n'+detail;
        if(item.mode)detail='打开方式：页面内嵌；'+item.mode+'\n'+detail;
        results.push({...item,status,detail});progress(report(items,results,started,false));
      }
      const complete=results.length===items.length&&!stopped();
      if(!complete&&!reason)reason=stopped()?'用户停止':'批次中断';
      return {text:report(items,results,started,complete,reason),csv:csv(items,results)};
    }
    return {scan,run,ready,validateURL,titleURLs,resolveEntry,report,csv,workflowURLs};
  })();

  function inspect() {
    const seen = new Set(), result = [], detail = [], blocked = [], frames = [];
    let limited = false;
    function visit(w, depth) {
      let d;
      try { d = w.document; if (!d?.documentElement) throw Error(); }
      catch { blocked.push('不可读内嵌页'); return; }
      if (seen.has(d)) return;
      if (depth > 12 || seen.size >= 60) { limited = true; return; }
      seen.add(d);
      let path = '(路径未知)';
      try { path = d.location.pathname; } catch {}
      const cells = [...d.querySelectorAll('td')].filter(e => !e.closest(skip));
      if (/\/workflow\/search\/WFSearchResult\.jsp$/i.test(path)) {
        const hits = [...d.querySelectorAll('tr,[role="row"]')].filter(e => {
          const t = norm(pageText(e));
          return !e.closest(skip) && t.length < 1400 && invoice(t) &&
            ![...e.querySelectorAll('tr,[role="row"]')].some(c => invoice(pageText(c)));
        });
        result.push('结果页：' + path + '；发票候选行 ' + hits.length);
        hits.forEach((row, i) => {
          const ids = requestIds(row);
          const columns = [...row.children].filter(e => /^(TD|TH)$/.test(e.tagName));
          const dates = [...new Set(pageText(row).match(/\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(?::\d{2})?/g) || [])];
          const handlers = [...new Set([row, ...row.querySelectorAll('[onclick],a')].flatMap(e => {
            const v = e.getAttribute('onclick') || e.getAttribute('href') || '';
            return [...v.matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g)].map(m => m[1]);
          }))];
          result.push('候选 ' + (i + 1) + ' requestid：' +
            (ids.length === 1 ? ids[0] : '未唯一确定（' + ids.length + '个）'));
          result.push('列内容：' + columns.map((c, j) => (j + 1) + '=' +
            pageText(c).replace(/\s+/g, ' ').trim().slice(0, 140)).join(' | '));
          result.push('行内时间线索：' + (dates.join(' / ') || '未识别'));
          result.push('点击函数名：' + (handlers.join(', ') || '未识别'));
        });
      }
      const specs = [
        {label:'付款方名称', aliases:['付款方名称','付款单位名称','购买方名称']},
        {label:'开票金额', aliases:['开具发票金额','开票金额','发票金额']},
        {label:'账单附件及合同', aliases:['账单附件及合同','账单附件和合同']}
      ];
      const labelMatch = (value, spec) => {
        const t = norm(value).replace(/[＊*：:]/g, '');
        return t.length <= 60 && spec.aliases.some(a => t.includes(a));
      };
      const nodes = [...d.querySelectorAll('td,th,label,span')].filter(e => !e.closest(skip));
      const found = specs.map(spec => {
        const matches = nodes.filter(e => labelMatch(pageText(e), spec) &&
          ![...e.querySelectorAll('td,th,label,span')].some(c => labelMatch(pageText(c), spec)));
        return {...spec, cells:[...new Set(matches.map(e => e.closest('td,th') || e))]};
      });
      const text = norm(pageText(d));
      const clues = specs.filter(f => f.aliases.some(a => text.includes(a))).map(f => f.label);
      const ids = new Set();
      try {
        for (const [key, value] of new URL(d.location.href).searchParams) {
          if (/^(request[_-]?id|req[_-]?id)$/i.test(key) && /^\d{1,18}$/.test(value)) ids.add(value);
        }
      } catch {}
      for (const e of d.querySelectorAll('input')) {
        if (/^(request[_-]?id|req[_-]?id)$/i.test(e.name || e.id || '') && /^\d{1,18}$/.test(e.value || '')) ids.add(e.value);
      }
      let frameName = '';
      try { frameName = w.name || ''; } catch {}
      const inputCount = [...d.querySelectorAll('input,textarea,select')].filter(e => !e.closest(skip)).length;
      frames.push('[' + (frames.length + 1) + '] ' + path +
        (frameName ? ' name=' + frameName.slice(0,60) : '') +
        '；控件 ' + inputCount + '；字段线索：' + (clues.join(' / ') || '无') +
        (ids.size ? '；requestid=' + [...ids].join('/') : ''));
      const strongFields = found.slice(0,3).filter(f => f.cells.length > 0);
      if (strongFields.length) {
        const blockerIndex = detail.length;
        const blockers = [];
        detail.push('字段候选页：' + path + '；requestid：' +
          (ids.size === 1 ? [...ids][0] : '未在本页唯一确定'));
        detail.push('匹配到 ' + strongFields.length + '/3 个主要字段；仅作定位线索。');
        for (const f of found) {
          if (!f.cells.length) { detail.push(f.label + '：未找到标签'); blockers.push(f.label + '未找到'); continue; }
          if (f.cells.length !== 1) blockers.push(f.label + '未唯一定位');
          detail.push(f.label + '：标签位置 ' + f.cells.length + ' 个');
          for (const cell of f.cells.slice(0,3)) {
            const controls = e => e ? [...e.querySelectorAll('input,textarea,select')].filter(x =>
              !['password','hidden','file','button','submit','reset','checkbox','radio'].includes(x.type)) : [];
            const value = controls(cell).length ? cell : cell.nextElementSibling;
            if (!value) { detail.push('  未找到相邻字段区域'); blockers.push(f.label + '值未定位'); continue; }
            const fields = controls(value);
            const values = fields.map(e => e.tagName === 'SELECT'
              ? [...e.selectedOptions].map(o => o.textContent).join(', ') : e.value || '');
            const visible = pageText(value).replace(/\s+/g,' ').trim();
            const summary = [...new Set([visible,...values].filter(v => v.trim()))].join(' | ');
            if (f.label === '开票金额' && !summary.trim()) blockers.push('开票金额为空');
            detail.push('  当前内容：' + (summary.slice(0,650) || '空（当前DOM）'));
            if (fields.length) detail.push('  控件：' + fields.map(e => (e.name || e.id || '(无标识)') + ':' + (e.type || e.tagName)).join(' / '));
            if (f.label === '账单附件及合同') {
              const names = [...new Set([...value.querySelectorAll('a,[title]')].map(e =>
                (e.getAttribute('title') || pageText(e)).trim()).filter(t => /\.(pdf|xlsx?)(?![a-z0-9.])/i.test(t)))];
              if (!names.some(n => /\.pdf(?![a-z0-9.])/i.test(n))) blockers.push('未识别到PDF合同文件名');
              if (!names.some(n => /\.xlsx?(?![a-z0-9.])/i.test(n))) blockers.push('未识别到Excel明细文件名');
              detail.push('  附件文件名线索：' + (names.join(' / ').slice(0,800) || '未识别到；不等于确认无附件'));
            }
          }
        }
        detail.splice(blockerIndex + 1, 0, '材料状态：未完成审批核验',
          blockers.length ? '当前缺项或未确认项：' + [...new Set(blockers)].join('；')
            : '字段已读取，附件内容和金额一致性仍待核验。');
        detail.push('未核验PDF正文、Excel金额或审批条件；未提交审批。');
      }
      const children = new Set();
      for (const f of d.querySelectorAll('iframe,frame')) {
        try { if (f.contentWindow) children.add(f.contentWindow); } catch {}
      }
      try { for (let i = 0; i < w.frames.length; i++) children.add(w.frames[i]); } catch {}
      for (const child of children) visit(child, depth + 1);
    }
    visit(window, 0);
    return ['OA 发票定位 v0.7.5（PDF开发版·只读）',
      '读取页面：' + seen.size + '；不可读取：' + blocked.length,
      '待办总数以OA界面为准；分类入口不计入单据行。',
      ...(result.length ? result : ['未读取到待办结果页；不能判断单据数量。']),
      ...(detail.length ? detail : ['未识别到主要字段，不能据此判断表单为空。']),
      '内嵌页诊断：', ...frames,
      ...(limited ? ['已达到遍历上限，报告不完整。'] : []),
      '以上仅是当前已加载页面的线索；未翻页、未点击、未填写、未提交。'
    ].join('\n');
  }
  // Read metadata only: no page text, URLs, identifiers or pixels leave the device.
  function previewDiagnostics(root) {
    const lines=['OA PDF预览诊断 v0.7.5（只读）'],seen=new Set();let blocked=0;
    function visit(w,depth) {
      if(depth>12||seen.size>=60)return;
      let d;try {d=w.document;if(!d||!d.documentElement)throw Error();void d.location.href;}catch{blocked++;return;}
      if(seen.has(d))return;seen.add(d);
      const pages=[...d.querySelectorAll('[data-page-number="1"],#pageContainer1')];
      const regions=pages.length?pages:[d];
      let layers=0,chars=0,canvases=0,rendered=0,readable=0,images=0;
      const visited=new Set();
      for(const region of regions) {
        for(const layer of region.querySelectorAll('.textLayer,.text-layer')) {
          if(visited.has(layer))continue;visited.add(layer);layers++;
          chars+=(layer.textContent||'').trim().length;
        }
        for(const c of region.querySelectorAll('canvas')) {
          if(visited.has(c))continue;visited.add(c);canvases++;
          if(c.width>0&&c.height>0){rendered++;try{const ctx=c.getContext('2d');if(ctx){ctx.getImageData(0,0,1,1);readable++;}}catch{}}
        }
        for(const image of region.querySelectorAll('img')) {
          if(visited.has(image))continue;visited.add(image);
          if(image.complete&&image.naturalWidth>0&&image.naturalHeight>0)images++;
        }
      }
      lines.push('页面 '+seen.size+'：'+(pages.length?'已定位首页容器':'未定位首页容器（统计整页）')+'；文字层 '+layers+'；文字字符 '+chars+'；画布 '+canvases+'；有尺寸 '+rendered+'；像素可读 '+readable+'；已加载图片 '+images);
      const children=new Set();
      for(const f of d.querySelectorAll('iframe,frame'))try{if(f.contentWindow)children.add(f.contentWindow);}catch{}
      try{for(let i=0;i<w.frames.length;i++)children.add(w.frames[i]);}catch{}
      for(const c of children)visit(c,depth+1);
    }
    visit(root,0);
    return lines.concat(['可读取页面：'+seen.size+'；无法读取页面：'+blocked,
      '仅统计结构与一个画布像素的读取权限，不读取或上传合同正文、图片、账号、Cookie；未提交审批。']).join('\n');
  }
  function ocrNameMatch(text,payer){
    const compact=s=>String(s||'').normalize('NFKC').replace(/\s|[\u200b-\u200d\ufeff]/g,'');
    const p=compact(payer);return p.length>=4&&p.length<=200&&compact(text).includes(p);
  }
  function ocrSha256(bytes){
    const K=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
    const h=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19],n=bytes.length;
    const data=new Uint8Array(Math.ceil((n+9)/64)*64);data.set(bytes);data[n]=128;
    const view=new DataView(data.buffer);view.setUint32(data.length-8,Math.floor(n/0x20000000));view.setUint32(data.length-4,(n*8)>>>0);
    const r=(x,n)=>(x>>>n)|(x<<(32-n)),w=new Uint32Array(64);
    for(let off=0;off<data.length;off+=64){
      for(let i=0;i<16;i++)w[i]=view.getUint32(off+i*4);
      for(let i=16;i<64;i++){const a=w[i-15],b=w[i-2];w[i]=w[i-16]+(r(a,7)^r(a,18)^(a>>>3))+w[i-7]+(r(b,17)^r(b,19)^(b>>>10));}
      let [a,b,c,d,e,f,g,z]=h;
      for(let i=0;i<64;i++){const t=(z+(r(e,6)^r(e,11)^r(e,25))+((e&f)^(~e&g))+K[i]+w[i])|0;const u=((r(a,2)^r(a,13)^r(a,22))+((a&b)^(a&c)^(b&c)))|0;z=g;g=f;f=e;e=(d+t)|0;d=c;c=b;b=a;a=(t+u)|0;}
      [a,b,c,d,e,f,g,z].forEach((v,i)=>h[i]=(h[i]+v)|0);
    }
    return h.map(x=>(x>>>0).toString(16).padStart(8,'0')).join('');
  }
  async function loadOcrAsset(url,hash,limit){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),90000);
    try{const r=await fetch(url,{credentials:'omit',redirect:'error',signal:controller.signal});if(!r.ok)throw Error('OCR资源HTTP '+r.status);
      const data=await AuditCore.readLimited(r.body,limit);if(ocrSha256(data)!==hash)throw Error('OCR资源校验失败，拒绝执行');return data;
    }finally{clearTimeout(timer);}
  }
  function ocrSandboxBootstrap(){
    let init=false;
    window.addEventListener('message',event=>{
      if(init||event.source!==parent||event.data?.type!=='oa-ocr-init'||event.ports.length!==1)return;
      init=true;const port=event.ports[0];let started=false;
      const progress=text=>port.postMessage({type:'progress',text});
      const fail=text=>port.postMessage({type:'error',message:String(text).slice(0,300)});
      window.addEventListener('error',()=>fail('独立OCR页面发生脚本错误'));
      window.addEventListener('unhandledrejection',()=>fail('独立OCR页面出现未处理的异步错误'));
      document.addEventListener('securitypolicyviolation',e=>fail('OCR安全策略阻止：'+e.effectiveDirective));
      const NativeWorker=window.Worker;
      if(typeof NativeWorker==='function')window.Worker=class extends NativeWorker {
        constructor(...args){super(...args);this.addEventListener('error',()=>fail('OCR Worker启动或执行失败'));this.addEventListener('messageerror',()=>fail('OCR Worker消息无法解析'));}
      };

      port.onmessage=async event=>{
        if(started||event.data?.type!=='run')return;started=true;
        let worker;const urls=[];
        const blob=(data,type)=>{const u=URL.createObjectURL(new Blob([data],{type}));urls.push(u);return u;};
        try{
          const m=event.data;progress('独立环境收到首页图像，加载OCR接口');
          const script=document.createElement('script');script.src=blob(m.api,'application/javascript');
          await new Promise((resolve,reject)=>{script.onload=resolve;script.onerror=()=>reject(Error('OCR接口加载失败'));document.body.append(script);});
          // Tesseract.js 6.0.1 correctly loads object language data under .code,
          // but its initialize handler erroneously uses .data as the language name.
          // Patch only this exact fragment of the hash-verified Worker.
          const workerText=new TextDecoder().decode(m.worker);
          const faulty='.map((function(t){return"string"==typeof t?t:t.data})).join("+")';
          if(workerText.split(faulty).length!==2)throw Error('OCR Worker语言适配片段不唯一，拒绝执行');
          const fixedWorker=workerText.replace(faulty,faulty.replace('t.data','t.code'));
          const workerUrl=blob(new Blob([m.core,'\n;',fixedWorker],{type:'application/javascript'}),'application/javascript');
          progress('OCR接口就绪，初始化Worker与中文模型');
          worker=await Tesseract.createWorker([{code:'chi_sim',data:new Uint8Array(m.model)}],1,{workerPath:workerUrl,workerBlobURL:false,cacheMethod:'none',errorHandler:e=>fail('OCR引擎错误：'+String(e?.message||e).slice(0,180)),logger:x=>port.postMessage({type:'progress',text:String(x.status||'')+' '+Math.round((x.progress||0)*100)+'%'})});
          progress('中文模型初始化完成，设置识别参数');
          await worker.setParameters({tessedit_pageseg_mode:'6'});
          progress('开始识别首页');
          const result=await worker.recognize(new Blob([m.image],{type:'image/png'}));
          const text=result.data.text||'';
          port.postMessage({type:'result',text:text.slice(0,100000),confidence:Number(result.data.confidence)||0});
        }catch(e){port.postMessage({type:'error',message:String(e.message||e.name).slice(0,300)});}
        finally{if(worker)try{await worker.terminate();}catch{}for(const u of urls)URL.revokeObjectURL(u);port.close();}
      };
      port.postMessage({type:'ready'});
    });
    parent.postMessage({type:'oa-ocr-ready'},'*');
  }
  async function previewOcrTest(onProgress,expectedPayer,options={}){
    // Manual test only. The expected name is explicitly supplied, never inferred from a filename.
    const payer=String(expectedPayer||'').trim();
    if(!payer)throw Error('请先填写面板中的付款方全称');
    const candidates=[],seen=new Set();
    function walk(w,depth){if(depth>12||seen.size>=60)return;let d;try{d=w.document;if(!d?.documentElement)return;}catch{return;}if(seen.has(d))return;seen.add(d);
      for(const page of d.querySelectorAll('[data-page-number="1"],#pageContainer1'))for(const c of page.querySelectorAll('canvas'))if(c.width>100&&c.height>100&&!candidates.includes(c))candidates.push(c);
      for(const f of d.querySelectorAll('iframe,frame'))try{walk(f.contentWindow,depth+1);}catch{}
    }if(options.canvas)candidates.push(options.canvas);else walk(window,0);
    if(candidates.length!==1)throw Error('需唯一的预览首页画布，当前 '+candidates.length+' 个；请在PDF预览页面运行');
    const original=candidates[0],w=original.width,h=original.height;
    if(w*h>24000000)throw Error('首页画布超过2400万像素限制');
    const scale=Math.min(1,2200/w,3000/h,Math.sqrt(6000000/(w*h)));
    const c=document.createElement('canvas');c.width=Math.round(w*scale);c.height=Math.round(h*scale);
    const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(original,0,0,c.width,c.height);
    const image=await new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('无法取得首页图像')),'image/png'));
    c.width=c.height=1;if(image.size>12*1024*1024)throw Error('首页图像超过12MiB');
    onProgress('正在加载并校验本地OCR依赖（不发送合同图像）…');
    const base='https://cdn.jsdelivr.net/';
    const specs=[['npm/tesseract.js@6.0.1/dist/tesseract.min.js','10fff78484067759c43028a02a72d76d0b90eb17302bb23b58a9ec5410bc928b',100000],['npm/tesseract.js@6.0.1/dist/worker.min.js','38645599043239c0eb6db08a6504a92dcdc292200535f3e9339cd77c4443b842',200000],['npm/tesseract.js-core@6.0.0/tesseract-core-lstm.wasm.js','775a35df6f2ae100e02609443e6bd5cafcd07983dd6175454ca4a432a7730687',6000000],['gh/naptha/tessdata@gh-pages/4.0.0_best_int/chi_sim.traineddata.gz','b8a23f10c7de500891eb458a8adc9cc58ab7f242f08b7d149f5e9aea4ad5db7c',4000000]];
    const assets=[];for(let i=0;i<specs.length;i++){onProgress('加载并校验OCR资源 '+(i+1)+'/4…');assets.push(await loadOcrAsset(base+specs[i][0],specs[i][1],specs[i][2]));}
    const frame=document.createElement('iframe');frame.sandbox='allow-scripts';frame.style.cssText='position:fixed;left:0;top:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
    const policy="default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; worker-src blob:; connect-src blob:; img-src blob: data:; form-action 'none'; base-uri 'none'";
    frame.srcdoc='<meta http-equiv="Content-Security-Policy" content="'+policy+'"><body><script>('+ocrSandboxBootstrap.toString()+')();<'+ '/script>';
    return new Promise((resolve,reject)=>{
      const channel=new MessageChannel();let sent=false,settled=false,stage='等待隔离页面启动',stageTimer;
      const history=[];
      const setStage=(text,ms)=>{stage=text;history.push(text);if(history.length>12)history.shift();onProgress('手机本地OCR：'+stage);clearTimeout(stageTimer);stageTimer=setTimeout(()=>done(Error('阶段超时：'+stage+'；运行阶段：'+history.join(' → '))),ms);};
      const done=(err,result)=>{if(settled)return;settled=true;clearTimeout(stageTimer);clearTimeout(timer);window.removeEventListener('message',ready);channel.port1.close();channel.port2.close();frame.remove();err?reject(err):resolve(result);};
      const timer=setTimeout(()=>done(Error('首页OCR总时限150秒；最后阶段：'+stage+'；运行阶段：'+history.join(' → '))),150000);
      function ready(e){if(e.source!==frame.contentWindow||e.origin!=='null'||e.data?.type!=='oa-ocr-ready'||sent)return;sent=true;setStage('隔离页面已启动，建立通信',10000);frame.contentWindow.postMessage({type:'oa-ocr-init'},'*',[channel.port2]);}
      channel.port1.onmessage=async e=>{if(settled)return;const m=e.data;if(m?.type==='ready'){setStage('通信已建立，传递首页和校验后的依赖',15000);try{const imageBytes=await image.arrayBuffer();channel.port1.postMessage({type:'run',api:assets[0],worker:assets[1],core:assets[2],model:assets[3],image:imageBytes});}catch(e){done(e);}}
        else if(m?.type==='progress')setStage(String(m.text).slice(0,100),/recognizing|开始识别/.test(String(m.text))?90000:45000);
        else if(m?.type==='error')done(Error('本地OCR：'+m.message));
        else if(m?.type==='result'){if(typeof m.text!=='string'||m.text.length>100000)return done(Error('OCR返回内容异常'));const match=ocrNameMatch(m.text,payer);if(options.raw)return done(null,{ok:match,reason:'本条PDF预览首页本地OCR：字符 '+m.text.length+'；全称逐字匹配 '+(match?'匹配':'未确认')+'；平均置信度 '+Math.round(m.confidence||0)});done(null,'OA 首页OCR测试 v0.7.5（只读）\n识别字符数：'+m.text.length+'；引擎平均置信度：'+Math.round(m.confidence||0)+'\n付款方全称逐字匹配：'+(match?'匹配':'未确认')+'\n本次为手动首页识别测试，未唯一绑定单据及附件，不计入批量通过；未审批。\n图像和识别文本未上传，报告不包含合同正文。');}};
      window.addEventListener('message',ready);setStage('等待隔离页面启动',15000);document.body.append(frame);
    });
  }

  async function copyReport(output, status) {
    let selected = false;
    const select = () => {
      output.style.display = 'block';
      try { output.focus({preventScroll:true}); } catch { try { output.focus(); } catch {} }
      try {
        output.select();
        output.setSelectionRange(0, output.value.length);
        selected = true;
      } catch {}
    };
    select();
    // OA uses HTTP, where the modern Clipboard API may be unavailable.
    try {
      if (document.execCommand('copy')) {
        status.textContent = '已复制，可以回聊天粘贴。';
        return true;
      }
    } catch {}
    try {
      if (window.isSecureContext && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(output.value);
        status.textContent = '已复制，可以回聊天粘贴。';
        return true;
      }
    } catch {}
    select();
    status.textContent = selected
      ? '自动复制未获允许。已全选，请长按文本框并点“复制”。'
      : '自动复制未获允许。请在文本框中选择文字后复制。';
    return false;
  }
  function mount() {
    if (!document.body) return;
    document.getElementById(id)?.remove();
    const panel = document.createElement('aside');
    panel.id = id;
    panel.style.cssText = 'position:fixed;right:10px;bottom:12px;z-index:2147483647;width:330px;max-width:90vw;padding:10px;color:#172535;background:white;border:2px solid #4870a0;border-radius:10px;font:16px system-ui';
    const check = document.createElement('button'), toggle = document.createElement('button');
    const copy = document.createElement('button');
    const audit = document.createElement('button');
    const preview = document.createElement('button'); preview.textContent='PDF预览诊断';
    const ocr=document.createElement('button');ocr.textContent='首页OCR测试';
    const payerLabel=document.createElement('label');payerLabel.textContent='OCR测试付款方全称：';
    const payerInput=document.createElement('input');payerInput.type='text';payerInput.placeholder='请按OA详情填写完整公司名称';payerInput.setAttribute('aria-label','OCR测试付款方全称');payerInput.style.cssText='box-sizing:border-box;width:100%;font:16px system-ui;padding:8px;margin:4px 0';payerLabel.append(payerInput);
    const batch = document.createElement('button'), stop = document.createElement('button');
    batch.textContent = '批量核验待办'; stop.textContent = '停止'; stop.disabled = true;
    let stopRequested=false,lastCSV='';
    const exportCSV=document.createElement('button');exportCSV.textContent='导出CSV';exportCSV.disabled=true;
    audit.textContent = '核验附件';
    const status = document.createElement('div');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    status.style.cssText = 'font:14px system-ui;margin-top:6px';
    copy.textContent = '复制结果';
    for (const button of [check, audit, batch, stop, copy, toggle, exportCSV, preview, ocr]) {
      button.type = 'button';
      button.style.cssText = 'font:16px system-ui;min-height:40px;margin:3px;padding:5px 8px;touch-action:manipulation';
    }
    check.textContent = 'OA 发票定位 v0.7.5 PDF测试';
    toggle.textContent = '展开结果';
    const output = document.createElement('textarea');
    output.readOnly = true;
    output.setAttribute('aria-label', 'OA 只读检查报告');
    output.style.cssText = 'display:none;box-sizing:border-box;width:100%;height:230px;margin-top:8px;font:16px monospace;white-space:pre-wrap;user-select:text;-webkit-user-select:text';
    check.addEventListener('click', () => {
      try { output.value = inspect(); } catch (e) { output.value = '检查异常：' + e.name; }
      output.style.display = 'block'; toggle.textContent = '收起结果';
      status.textContent = '结果已生成，点“复制结果”。';
    });
    ocr.addEventListener('click',async()=>{
      ocr.disabled=true;output.style.display='block';toggle.textContent='收起结果';
      try{output.value=await previewOcrTest(t=>{output.value=t;},payerInput.value);status.textContent='OCR测试结束，点复制结果。';}
      catch(e){output.value='首页OCR测试未完成：'+(e.message||e.name)+'\n未提交审批；未计入批量通过。';status.textContent='测试未完成，请复制结果。';}
      finally{ocr.disabled=false;}
    });
    preview.addEventListener('click', () => {
      try { output.value=previewDiagnostics(window); } catch(e) { output.value='预览诊断失败：'+e.name; }
      output.style.display='block';toggle.textContent='收起结果';status.textContent='诊断完成，请点复制结果。';
    });
    toggle.addEventListener('click', () => {
      const hide = output.style.display !== 'none';
      output.style.display = hide ? 'none' : 'block';
      toggle.textContent = hide ? '展开结果' : '收起结果';
    });
    copy.addEventListener('click', () => {
      if (!output.value) {
        try { output.value = inspect(); } catch (e) { output.value = '检查异常：' + e.name; }
      }
      toggle.textContent = '收起结果';
      void copyReport(output, status);
    });
    audit.addEventListener('click', async () => {
      for (const b of [check,audit,batch,copy]) b.disabled = true;
      output.style.display = 'block'; toggle.textContent = '收起结果';
      status.textContent = '正在核验附件（不提交审批）…';
      try {
        const result = await AttachmentAudit.audit(text => { output.value = text; });
        output.value = result.report;
        status.textContent = result.ok ? '本次核验已完成，请复制结果。' : '本次未通过或未完成，请复制结果。';
      } catch (e) {
        output.value = '附件核验异常：' + e.name + '；未提交审批。';
        status.textContent = '核验中止，请复制结果。';
      } finally {
        for (const b of [check,audit,batch,copy]) b.disabled = false;
      }
    });
    exportCSV.addEventListener('click',()=>{if(!lastCSV)return;const url=URL.createObjectURL(new Blob([lastCSV],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='OA核验报告_'+new Date().toISOString().replace(/[:.]/g,'-')+'.csv';a.style.display='none';panel.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);});
    stop.addEventListener('click',()=>{stopRequested=true;status.textContent='正在停止；保留已完成结果。';});
    batch.addEventListener('click',async()=>{
      let items;lastCSV='';exportCSV.disabled=true;
      output.style.display='block';toggle.textContent='收起结果';
      try {items=Batch.scan();}catch(e){output.value=e.message;status.textContent='未启动批量核验。';return;}
      if(!items.length){output.value='当前已加载待办结果页未识别到费用类发票；未翻页，不能确认全部待办为空。';return;}
      stopRequested=false;stop.disabled=false;
      for(const b of [check,audit,batch,copy])b.disabled=true;
      status.textContent='页面内嵌批量核验中（不提交审批）…';
      try {
        const result=await Batch.run(items,()=>stopRequested,t=>{output.value=t;});
        output.value=result.text;lastCSV=result.csv;exportCSV.disabled=false;
        status.textContent='批量任务结束，请复制报告，查看未核验及待核实项。';
      }catch(e){output.value+='\n批量核验中止：'+e.message;status.textContent='核验中止，请复制结果。';}
      finally{stop.disabled=true;for(const b of [check,audit,batch,copy])b.disabled=false;}
    });
    panel.append(batch, stop, audit, check, preview, ocr, copy, exportCSV, toggle, payerLabel, status, output);
    document.body.append(panel);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, {once:true});
  else mount();
})();
