import test from 'node:test';
import assert from 'node:assert/strict';
import { createActionRegistry, normalizeShortcut } from '../actions.mjs';
import { createPageRegistry } from '../pages.mjs';

class FakeEvents {
  listeners = new Set();
  addEventListener(type, fn) { if (type === 'keydown') this.listeners.add(fn); }
  removeEventListener(type, fn) { if (type === 'keydown') this.listeners.delete(fn); }
  press(key, options = {}) {
    let prevented = false;
    const event = {
      type: 'keydown', key, ctrlKey: false, altKey: true, shiftKey: true, metaKey: false,
      defaultPrevented: false, isComposing: false, repeat: false, target: {tagName:'DIV'},
      preventDefault() { prevented = true; }, ...options
    };
    for (const listener of this.listeners) listener(event);
    return prevented;
  }
}
const descriptors = (run = () => {}) => [
  { id:'nav:help', title:'ヘルプ', scope:'global', defaultShortcut:'Alt+Shift+H', run },
  { id:'nav:about', title:'概要', scope:'page', defaultShortcut:'Alt+Shift+A', run }
];
test('normalizes user shortcuts and refuses browser-reserved or unsafe combinations', () => {
  assert.equal(normalizeShortcut('shift+alt+h'), 'Alt+Shift+H');
  assert.equal(normalizeShortcut('Ctrl+Shift+Alt+k'), 'Ctrl+Alt+Shift+K');
  for(const bad of ['H','Shift+H','Ctrl+R','Meta+L','Alt+Enter','Alt+Shift+Escape','Alt+Alt+K','Ctrl+Q']) {
    assert.throws(()=>normalizeShortcut(bad), TypeError, bad);
  }
});

test('action registry handles keyboard or pointer, scoped route, safe editing and disposal', () => {
  const target = new FakeEvents(); const fired = [];
  const registry = createActionRegistry({target,actions:descriptors(({id,trigger})=>fired.push([id,trigger]))});
  assert.equal(target.listeners.size,1);
  assert.equal(target.press('h'),true);
  assert.equal(target.press('a'),false); // not in active scope
  registry.setScopes(['page']);
  assert.equal(target.press('a'),true);
  assert.deepEqual(fired,[['nav:help','keyboard'],['nav:about','keyboard']]);
  assert.equal(registry.invoke('nav:help'),true);
  assert.equal(registry.invoke('nav:about'),true);
  assert.equal(target.press('h',{target:{tagName:'INPUT'}}),false);
  assert.equal(target.press('h',{target:{tagName:'TEXTAREA'}}),false);
  assert.equal(target.press('h',{target:{tagName:'DIV',isContentEditable:true}}),false);
  assert.equal(target.press('h',{isComposing:true}),false);
  assert.equal(target.press('h',{key:'Process'}),false);
  assert.equal(target.press('h',{repeat:true}),false);
  assert.equal(target.press('h',{composedPath:()=>[{getAttribute:x=>x==='role'?'textbox':null}]}),false);
  registry.dispose(); registry.dispose();
  assert.equal(target.listeners.size,0);
  assert.equal(target.press('h'),false);
  assert.throws(()=>registry.bind('nav:help','Alt+Shift+U'),/disposed/);
});

test('rebind / unbind / reset and conflict never corrupt current binding', () => {
  const t = new FakeEvents();const reg = createActionRegistry({target:t,actions:descriptors()});
  assert.equal(reg.get('nav:help'),'Alt+Shift+H');
  assert.throws(()=>reg.bind('nav:about','Alt+Shift+H'), /conflict/);
  assert.equal(reg.get('nav:about'),'Alt+Shift+A');
  assert.equal(reg.bind('nav:about','Alt+Shift+N'),'Alt+Shift+N');
  assert.equal(reg.unbind('nav:about'),null);
  assert.equal(reg.get('nav:about'),null);
  reg.reset('nav:about');
  assert.equal(reg.get('nav:about'),'Alt+Shift+A');
  reg.resetAll();
  assert.equal(reg.get('nav:help'),'Alt+Shift+H');
  assert.throws(()=>reg.get('missing'),RangeError);
  reg.dispose();
});

test('global/page shortcut collisions rejected; distinct scoped actions can share keys', () => {
  const target = new FakeEvents();
  assert.throws(()=>createActionRegistry({target,actions:[
    {id:'a',title:'A',defaultShortcut:'Alt+Shift+H',run(){}},
    {id:'b',title:'B',scope:'page',defaultShortcut:'Alt+Shift+H',run(){}}
  ]}),/conflict/);
  assert.equal(target.listeners.size,0);
  const r=createActionRegistry({target,actions:[
    {id:'a',title:'A',scope:'page',defaultShortcut:'Alt+Shift+H',run(){}},
    {id:'b',title:'B',scope:'dialog',defaultShortcut:'Alt+Shift+H',run(){}}
  ]});
  assert.equal(r.list().length,2);
  r.dispose();
});

test('persistence is explicitly opt-in, survives reload and degrades when storage fails', () => {
  const backing=new Map();
  const storage={getItem:key=>backing.get(key)??null,setItem:(key,val)=>backing.set(key,val)};
  const target=new FakeEvents();let changed=0;
  const one=createActionRegistry({target,actions:descriptors(),storage,storageKey:'site-test',onChange:()=>changed++});
  one.bind('nav:help','Alt+Shift+N');one.dispose();
  const two=createActionRegistry({target,actions:descriptors(),storage,storageKey:'site-test',onChange:()=>changed++});
  assert.equal(two.get('nav:help'),'Alt+Shift+N');
  assert.equal(two.storageStatus,'loaded');
  assert.equal(changed, 1); // Initial restore is silent; host reads list() after mount.
  two.dispose();
  const failing={getItem(){throw Error('private browsing');},setItem(){throw Error('quota');}};
  const third=createActionRegistry({target,actions:descriptors(),storage:failing});
  third.bind('nav:help','Alt+Shift+U');
  assert.equal(third.storageStatus,'unavailable');
  assert.equal(third.get('nav:help'),'Alt+Shift+U');
  third.dispose();
});

test('pages are disabled by default and only enabled authored content appears in links', () => {
  const p=createPageRegistry([
    {id:'help',kind:'help',title:'ヘルプ',enabled:true,content:'操作方法を説明します。'},
    {id:'privacy',kind:'privacy',title:'プライバシー',enabled:true},
    {id:'terms',kind:'terms',title:'利用規約',enabled:false,content:'Site owner draft'},
    {id:'about',kind:'about',title:'概要',content:'Not opted in'}
  ]);
  assert.deepEqual(p.links().map(x=>x.id),['help']);
  assert.equal(p.visible('privacy'),false);
  assert.equal(p.get('privacy').requiresReview,true);
  assert.throws(()=>p.renderText('privacy'),/not supplied/);
  assert.equal(p.renderText('help').text,'操作方法を説明します。');
});

test('legal page requires authored text and exposes review warning; default missing kind rejected', () => {
  const p=createPageRegistry([{id:'privacy',kind:'privacy',title:'プライバシー',enabled:true,reviewed:true,content:'Site owner reviewed text'}]);
  assert.equal(p.links().length,1);
  assert.match(p.renderText('privacy').legalNotice,/verify legal/);
  assert.equal(createPageRegistry([{id:'privacy',kind:'privacy',title:'P',enabled:true,content:'Draft only'}]).links().length,0);
  assert.equal(createPageRegistry([{id:'privacy',kind:'privacy',title:'P',enabled:true,reviewed:true,content:'Reviewed'}]).links().length,1);
  for(const list of [
    [{id:'bad',kind:'privacy',title:'P',enabled:true,content:13}],
    [{id:'bad',kind:'payment',title:'P',enabled:true,content:'wrong'}],
    [{id:'help',kind:'help',title:'P',enabled:'true',content:'invalid'}],
    [{id:'help',kind:'help',title:'P',enabled:true,content:'OK'}, {id:'help',kind:'help',title:'P',enabled:true,content:'dup'}],
    [{id:'help',kind:'help',title:'P',enabled:true,content:'x',script:'unsafe'}]
  ]) assert.throws(()=>createPageRegistry(list),TypeError);
});

test('shared scoped shortcut executes first eligible registration, including editable fallback', () => {
  const target = new FakeEvents(), fired = [];
  const actions = [
    {id:'global',title:'Global',defaultShortcut:'Alt+Shift+G'},
    {id:'first',title:'First',scope:'page',defaultShortcut:'Alt+Shift+H'},
    {id:'second',title:'Second',scope:'dialog',defaultShortcut:'Alt+Shift+H',allowInEditable:true},
    {id:'third',title:'Third',scope:'panel',defaultShortcut:'Alt+Shift+H',allowInEditable:true}
  ].map(a=>({...a,run:c=>fired.push(c)}));
  const r=createActionRegistry({target,actions});
  assert.equal(target.press('h'),false);
  r.setScopes(['panel','dialog','page']);
  assert.equal(target.press('h'),true);
  assert.deepEqual(fired.pop(),{id:'first',shortcut:'Alt+Shift+H',trigger:'keyboard'});
  assert.equal(target.press('h',{target:{tagName:'INPUT'}}),true);
  assert.equal(fired.pop().id,'second');
  r.setScopes(['panel']);
  assert.equal(target.press('h'),true);
  assert.equal(fired.pop().id,'third');
  assert.equal(target.press('g'),true);
  assert.equal(fired.pop().id,'global');
  assert.throws(()=>r.bind('global','Alt+Shift+H'),/conflict/);
  assert.throws(()=>r.bind('first','Alt+Shift+G'),/conflict/);
  r.setScopes(['page','dialog','panel']);
  r.unbind('first');
  assert.equal(target.press('h'),true);
  assert.equal(fired.pop().id,'second');
  r.reset('first');
  assert.equal(target.press('h'),true);
  assert.equal(fired.pop().id,'first');
  r.dispose();
});
test('restored legal final handoff and resetAll retain the dispatch ordering', () => {
  const target=new FakeEvents(), fired=[];
  const storage={getItem:()=>JSON.stringify({version:1,bindings:{global:'Alt+Shift+H',first:'Alt+Shift+J',second:'Alt+Shift+J'}}),setItem(){}};
  const actions=[
    {id:'global',title:'Global',defaultShortcut:'Alt+Shift+G'},
    {id:'first',title:'First',scope:'page',defaultShortcut:'Alt+Shift+H'},
    {id:'second',title:'Second',scope:'dialog',defaultShortcut:'Alt+Shift+H'}
  ].map(a=>({...a,run:c=>fired.push(c.id)}));
  const r=createActionRegistry({target,actions,storage});
  r.setScopes(['dialog','page']);
  assert.equal(r.get('global'),'Alt+Shift+H');
  assert.equal(target.press('j'),true);
  assert.equal(fired.pop(),'first');
  assert.equal(target.press('h'),true);
  assert.equal(fired.pop(),'global');
  r.resetAll();
  assert.equal(target.press('j'),false);
  assert.equal(target.press('h'),true);
  assert.equal(fired.pop(),'first');
  r.dispose();
});

test('persisted valid swap restores both bindings instead of reverting to defaults', () => {
  const backing=new Map();
  const storage={getItem:k=>backing.get(k)??null,setItem:(k,v)=>backing.set(k,v)};
  const first=createActionRegistry({target:new FakeEvents(),actions:descriptors(),storage});
  first.unbind('nav:help');
  first.bind('nav:about','Alt+Shift+H');
  first.bind('nav:help','Alt+Shift+A');
  first.dispose();
  const target=new FakeEvents(), fired=[];
  const second=createActionRegistry({target,actions:descriptors(({id})=>fired.push(id)),storage});
  assert.equal(second.get('nav:help'),'Alt+Shift+A');
  assert.equal(second.get('nav:about'),'Alt+Shift+H');
  assert.equal(second.storageStatus,'loaded');
  second.setScopes(['page']);
  assert.equal(target.press('a'),true);
  assert.equal(target.press('h'),true);
  assert.deepEqual(fired,['nav:help','nav:about']);
  second.dispose();
});

test('valid persisted three-way cycle restores independent of default registration order', () => {
  let writes=0;
  const storage={getItem:()=>JSON.stringify({version:1,bindings:{a:'Alt+Shift+B',b:'Alt+Shift+C',c:'Alt+Shift+A'}}),setItem(){writes++;throw Error('restore must not write');}};
  const actions=['c','a','b'].map(id=>({id,title:id,defaultShortcut:'Alt+Shift+'+id.toUpperCase(),run(){}}));
  let publishes=0;
  const reg=createActionRegistry({target:new FakeEvents(),actions,storage,onChange:()=>publishes++});
  assert.equal(reg.get('a'),'Alt+Shift+B');
  assert.equal(reg.get('b'),'Alt+Shift+C');
  assert.equal(reg.get('c'),'Alt+Shift+A');
  assert.equal(reg.storageStatus,'loaded');
  assert.equal(publishes,0);
  assert.equal(writes,0);
  reg.dispose();
});

test('actual conflicting saved snapshot preserves the existing safe per-action fallback', () => {
  const target=new FakeEvents(), fired=[];
  let writes=0;
  const storage={getItem:()=>JSON.stringify({version:1,bindings:{global:'Alt+Shift+H',first:'Alt+Shift+H',second:'Alt+Shift+J'}}),setItem(){writes++;throw Error('restore must not write');}};
  const actions=[
    {id:'global',title:'Global',defaultShortcut:'Alt+Shift+G'},
    {id:'first',title:'First',scope:'page',defaultShortcut:'Alt+Shift+H'},
    {id:'second',title:'Second',scope:'dialog',defaultShortcut:'Alt+Shift+H'}
  ].map(a=>({...a,run:c=>fired.push(c.id)}));
  const reg=createActionRegistry({target,actions,storage});
  assert.equal(writes,0);
  assert.equal(reg.get('global'),'Alt+Shift+G');
  assert.equal(reg.get('first'),'Alt+Shift+H');
  assert.equal(reg.get('second'),'Alt+Shift+J');
  reg.setScopes(['page','dialog']);
  assert.equal(target.press('h'),true);
  assert.equal(fired.pop(),'first');
  assert.equal(target.press('j'),true);
  assert.equal(fired.pop(),'second');
  assert.equal(target.press('g'),true);
  assert.equal(fired.pop(),'global');
  assert.equal(reg.storageStatus,'loaded');
  reg.dispose();
});

test('unknown saved version leaves defaults and preserves loaded storage status without writes', () => {
  let writes=0;
  const storage={getItem:()=>JSON.stringify({version:9,bindings:{'nav:help':'Alt+Shift+N'}}),setItem(){writes++;}};
  const reg=createActionRegistry({target:new FakeEvents(),actions:descriptors(),storage});
  assert.equal(reg.get('nav:help'),'Alt+Shift+H');
  assert.equal(reg.storageStatus,'loaded');
  assert.equal(writes,0);
  reg.dispose();
});
