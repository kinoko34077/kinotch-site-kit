import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateConfig, shareImageUrl, iconLinks, manifestWithIcons, htmlWithIcons, assertPngSize, processAppIcons } from '../app-icons.mjs';
const app=(prefix='',entry='index.html')=>({entry:prefix+entry,svg:prefix+'icon.svg',touch:prefix+'apple-touch-icon.png',png192:prefix+'icon-192.png',png512:prefix+'icon-512.png',manifest:prefix+'manifest.webmanifest',createManifest:{name:'App',short_name:'App',start_url:'./'+entry,scope:'./',display:'standalone'}});
const publicBaseUrl='https://example.com/project/';
const config=(...apps)=>({publicBaseUrl,apps});
const html='<!doctype html><html><head><title>Owner</title><!-- kinotch-app-icons --><link rel="stylesheet" href="./style.css"></head><body>Owner</body></html>';
function header(n) { const b=Buffer.alloc(33);Buffer.from('89504e470d0a1a0a','hex').copy(b);b.writeUInt32BE(13,8);b.write('IHDR',12);b.writeUInt32BE(n,16);b.writeUInt32BE(n,20);return b; }
async function fixture(t,a=app()) {const root=await mkdtemp(join(tmpdir(),'app-icon-'));t.after(()=>rm(root,{recursive:true,force:true}));await mkdir(join(root,'nested'),{recursive:true});await writeFile(join(root,a.entry),html);await writeFile(join(root,a.svg),'<svg xmlns="http://www.w3.org/2000/svg"></svg>');for(const [k,n] of Object.entries({touch:180,png192:192,png512:512}))await writeFile(join(root,a[k]),header(n));return root;}
test('relative declarations and stable distinct app identity',()=>{const a=app('nested/');assert.deepEqual(iconLinks(a,publicBaseUrl),['<link rel="icon" type="image/svg+xml" href="./icon.svg">','<link rel="apple-touch-icon" sizes="180x180" href="./apple-touch-icon.png">','<link rel="manifest" href="./manifest.webmanifest">','<meta property="og:image" content="https://example.com/project/nested/icon-512.png">']);assert.equal(manifestWithIcons(a).start_url,'./index.html');assert.equal(manifestWithIcons(a).id,undefined);assert.equal(manifestWithIcons(a).icons.length,3);assert.equal(validateConfig(config(app(),a)).length,2);assert.throws(()=>validateConfig(config(app(),app())),/Conflicting/);});
test('existing manifest retains owner state and specialized icons',()=>{const a=app();delete a.createManifest;const old={name:'Owner',id:'/site/custom',start_url:'./?mode=x',scope:'./',display:'minimal-ui',shortcuts:[{name:'x'}],icons:[{src:'mask.png',purpose:'maskable'},{src:'old.png',sizes:'192x192'}]};const m=manifestWithIcons(a,old);assert.deepEqual({...m,icons:old.icons},old);assert.deepEqual(m.icons.at(-1),old.icons[0]);assert.equal(m.icons.length,4);assert.throws(()=>manifestWithIcons(a),/Existing manifest required/);});
test('reject path escape, new identity mismatch and conflicting links',()=>{assert.throws(()=>iconLinks({...app(),svg:'../other.svg'},publicBaseUrl),/Invalid relative/);assert.throws(()=>manifestWithIcons({...app(),createManifest:{...app().createManifest,start_url:'./other.html'}}),/identity/);assert.throws(()=>htmlWithIcons(app(),html.replace('<title>','<link rel="apple-touch-icon" href="old.png"><title>'),publicBaseUrl),/Conflicting/);assert.throws(()=>htmlWithIcons(app(),html.replace('<title>','<base href="/other/"><title>'),publicBaseUrl),/base element/);assert.throws(()=>manifestWithIcons(app(),{...app().createManifest,start_url:'./other.html'}),/conflicts/);assert.throws(()=>assertPngSize(header(192),180),/180x180/);});
test('apply and verify are idempotent and preserve non-icon content',async t=>{const a=app();const root=await fixture(t,a);await processAppIcons(root,config(a));const h=await readFile(join(root,a.entry),'utf8');assert.match(h,/<title>Owner<\/title>/);assert.match(h,/<body>Owner<\/body>/);assert.equal((await processAppIcons(root,config(a),{verify:true})),1);await processAppIcons(root,config(a));assert.equal(await readFile(join(root,a.entry),'utf8'),h);await writeFile(join(root,a.touch),header(512));await assert.rejects(processAppIcons(root,config(a),{verify:true}),/180x180/);});
test('missing/symlink assets fail without partial metadata writes',async t=>{const a=app(),root=await fixture(t,a);await rm(join(root,a.touch));await symlink(join(root,a.png192),join(root,a.touch));await assert.rejects(processAppIcons(root,config(a)),/Symlink refused/);assert.equal(await readFile(join(root,a.entry),'utf8'),html);});


test('share image requires explicit safe HTTPS deployment directory and reuses the app 512 PNG',()=>{
  const a=app('nested/'), b=app('other/');
  assert.equal(shareImageUrl(a,publicBaseUrl),'https://example.com/project/nested/icon-512.png');
  assert.equal(shareImageUrl(b,publicBaseUrl),'https://example.com/project/other/icon-512.png');
  assert.equal(shareImageUrl(app(),'https://example.com/'),'https://example.com/icon-512.png');
  for(const value of [undefined,'/project/','http://example.com/','https://example.com/project','https://user:pass@example.com/','https://example.com/project/?x=1','https://example.com/#','https://example.com/a/../b/','https://example.com/%2f/','https://example.com//']) {
    assert.throws(()=>validateConfig({publicBaseUrl:value,apps:[a]}),/absolute HTTPS directory/);
  }
  assert.throws(()=>validateConfig({apps:[a]}),/absolute HTTPS directory/);
});
test('share metadata is a single managed tag; owner metadata is retained and conflicts rejected',()=>{
  const a=app();
  const owner=html.replace('<title>','<meta property="og:title" content="Owner"><title>');
  const out=htmlWithIcons(a,owner,publicBaseUrl);
  assert.match(out,/<meta property="og:title" content="Owner">/);
  assert.equal(out.split('<meta property="og:image"').length,2);
  assert.equal(htmlWithIcons(a,out,publicBaseUrl),out);
  for (const tag of [
    '<meta property="og:image" content="other.png">',
    "<meta content='other.png' PROPERTY='OG:IMAGE:URL'>",
    '<meta name=og:image:width content=100>'
  ]) assert.throws(()=>htmlWithIcons(a,owner.replace('<title>',tag+'<title>'),publicBaseUrl),/Conflicting existing share image/);
});
test('verification refuses missing or stale share metadata without modifying it',async t=>{
  const a=app(),root=await fixture(t,a);
  await processAppIcons(root,config(a));
  const h=await readFile(join(root,a.entry),'utf8');
  const missing=h.replace('<meta property="og:image" content="https://example.com/project/icon-512.png">','');
  await writeFile(join(root,a.entry),missing);
  await assert.rejects(processAppIcons(root,config(a),{verify:true}),/out of sync/);
  assert.equal(await readFile(join(root,a.entry),'utf8'),missing);
  await processAppIcons(root,config(a));
  assert.equal(await readFile(join(root,a.entry),'utf8'),h);
  const changed={...config(a),publicBaseUrl:'https://example.com/elsewhere/'};
  await assert.rejects(processAppIcons(root,changed,{verify:true}),/out of sync/);
});
