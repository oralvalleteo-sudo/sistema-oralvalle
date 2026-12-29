const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync('crm/index.html','utf8');
const script=fs.readFileSync('crm/js/layout-tabs.js','utf8');
const groups=['overview','opportunities','followup','reports','marketing','base-leads'];
test('CRM retains six accessible tabs and versioned gray menu assets',()=>{
 const nav=html.match(/<nav aria-label="Áreas do CRM"[\s\S]*?<\/nav>/)[0];
 assert.deepEqual([...nav.matchAll(/data-crm-view="([^"]+)"/g)].map(m=>m[1]),groups);
 assert.equal((nav.match(/role="tab"/g)||[]).length,6);
 assert.equal((html.match(/data-crm-tabs-scroll="/g)||[]).length,2);
 assert.match(html,/css\/patient-style-tabs\.css\?v=512/);
 assert.match(html,/js\/layout-tabs\.js\?v=498/);
});
test('CRM tab scroll controls, restored selection, keyboard navigation and panel visibility',()=>{
 const events={};
 const arrows=[-1,1].map(n=>({dataset:{crmTabsScroll:String(n)},hidden:true,disabled:false,addEventListener(k,f){this[k]=f}}));
 const bar={clientWidth:350,querySelectorAll:()=>arrows};
 const strip={clientWidth:280,scrollWidth:650,scrollLeft:0,closest:()=>bar,getBoundingClientRect:()=>({left:0,right:280}),addEventListener(k,f){events[k]=f},scrollBy({left}){this.scrollLeft=Math.min(370,Math.max(0,this.scrollLeft+left));events.scroll()}};
 const tabs=groups.map((g,i)=>({dataset:{crmView:g},id:'crm-tab-'+g,attrs:{},closest:()=>strip,getBoundingClientRect(){return {left:i*110-strip.scrollLeft,right:(i+1)*110-strip.scrollLeft}},setAttribute(k,v){this.attrs[k]=v},getAttribute(k){return this.attrs[k]},addEventListener(k,f){this[k]=f},focus(){this.focused=true}}));
 const panel={children:groups.map(g=>({dataset:{crmSection:g}})),setAttribute(k,v){this[k]=v}};
 const filters={dataset:{crmSection:'opportunities'},hidden:true};
 const stageNotice={dataset:{crmSection:'opportunities'},hidden:true};
 panel.children.push(filters,stageNotice);
 const saved={};
 vm.runInNewContext(script,{document:{getElementById:()=>panel,querySelectorAll:()=>tabs},window:{dispatchEvent(){},addEventListener(){}},sessionStorage:{getItem:()=> 'followup',setItem(k,v){saved[k]=v}},CustomEvent:class{},MutationObserver:class{observe(){}},ResizeObserver:class{observe(){}}});
 assert.equal(tabs[2].attrs['aria-selected'],'true');
 assert.equal(panel.children[2].hidden,false);
 assert.equal(filters.hidden,true);
 assert.equal(stageNotice.hidden,true);
 assert.equal(panel.children.filter(x=>!x.hidden).length,1);
 assert.equal(arrows[1].hidden,false);
 const before=strip.scrollLeft;arrows[1].click();assert.ok(strip.scrollLeft>before);
 tabs[2].keydown({key:'End',preventDefault(){}});
 assert.equal(tabs[5].attrs['aria-selected'],'true');
 assert.equal(panel.children[5].hidden,false);
 assert.equal(panel.children.filter(x=>!x.hidden).length,1);
 assert.equal(saved['nexodent-crm-view'],'base-leads');
 tabs[5].keydown({key:'Home',preventDefault(){}});
 assert.equal(strip.scrollLeft,0);assert.equal(arrows[0].disabled,true);
 assert.equal(panel.children[0].hidden,false);
 for(const group of groups){
  tabs.find(tab=>tab.dataset.crmView===group).click();
  assert.equal(filters.hidden,group!=='opportunities');
  assert.equal(stageNotice.hidden,group!=='opportunities');
 }
});

test('opportunity filters are inside the tab panel and hidden before tab initialization',()=>{
 const panelStart=html.indexOf('id="crm-view-panel" role="tabpanel">');
 const barStart=html.indexOf('id="crm-opportunity-filters"');
 assert.ok(panelStart>=0&&barStart>panelStart);
 assert.match(html,/<div class="bar" id="crm-opportunity-filters" data-crm-section="opportunities" hidden>/);
 const bar=html.slice(barStart,html.indexOf('</div>',barStart));
 for(const id of ['clinic','search','refresh'])assert.ok(bar.includes('id="'+id+'"'));
 const filterScript=fs.readFileSync('crm/js/kanban-stage-filter-56.js','utf8');
 assert.match(filterScript,/notice\.dataset\.crmSection='opportunities';notice\.hidden=true/);
 assert.match(filterScript,/bar\.append\(label,clear\)/);
 assert.match(html,/js\/kanban-stage-filter-56\.js\?v=519/);
});
