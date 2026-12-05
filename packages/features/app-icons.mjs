#!/usr/bin/env node
// Site Kit build-only app icon contract. No browser code or network access.
import { readFile, writeFile, realpath, lstat } from 'node:fs/promises';
import { resolve, relative, dirname, isAbsolute, posix, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const own = (o, k) => Object.hasOwn(o, k);
const fail = message => { throw new Error(message); };
const pathPattern = /^(?:[A-Za-z0-9_-][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*$/;
const fields = ['entry', 'svg', 'touch', 'png192', 'png512', 'manifest'];
const sizes = { touch:180, png192:192, png512:512 };
const marker = '<!-- kinotch-app-icons -->';
const start = '<!-- kinotch-app-icons:start -->';
const end = '<!-- kinotch-app-icons:end -->';
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
function filePath(p) {
  if (typeof p !== 'string' || !pathPattern.test(p)) fail('Invalid relative asset path: ' + p);
  return p;
}
function href(from, to) {
  const path = posix.relative(posix.dirname(from), to);
  return path.startsWith('../') ? path : './' + path;
}
function checkedApp(a) {
  if (!object(a) || Object.keys(a).some(k => !fields.includes(k) && k !== 'createManifest')) fail('Invalid app configuration');
  for (const k of fields) filePath(a[k]);
  if (!a.entry.endsWith('.html') || !a.svg.endsWith('.svg') || !['.json','.webmanifest'].some(x=>a.manifest.endsWith(x)) || Object.keys(sizes).some(k=>!a[k].endsWith('.png'))) fail('Invalid app asset extensions');
  if (new Set(fields.map(k=>a[k])).size !== fields.length) fail('App paths must be distinct');
  if (own(a,'createManifest')) {
    const m = a.createManifest;
    if (!object(m) || Object.keys(m).some(k=>!['name','short_name','start_url','scope','display'].includes(k))) fail('Invalid new manifest');
    for (const k of ['name','short_name']) if(typeof m[k] !== 'string' || !m[k].trim()) fail('Missing manifest '+k);
    if (!['standalone','browser','minimal-ui','fullscreen'].includes(m.display)) fail('Explicit display required');
    // New manifests must identify exactly the configured entry; scope can be its
    // parent, not a different app or a broader origin. No arbitrary redirects.
    const entry = href(a.manifest,a.entry);
    // The manifest standard resolves explicit id against the origin, not the
    // manifest directory. Omit it for new relocatable sites; the stable start_url
    // becomes the identity, including the deployment subpath.
    const directory = posix.relative(posix.dirname(a.manifest),posix.dirname(a.entry));
    const scope = directory ? (directory.startsWith('../') ? directory : './'+directory) + '/' : './';
    if (m.start_url !== entry || m.scope !== scope) fail('New manifest identity/scope must match app entry');
  }
  return a;
}
// The deploy root is explicit: link previews are fetched outside the page's
// navigation context. Never guess the public origin from a build directory.
function checkedPublicBase(value) {
  let url;
  try { url = new URL(value); } catch { fail('Public base must be an absolute HTTPS directory URL'); }
  if (typeof value !== 'string' || url.protocol !== 'https:' || url.username || url.password ||
      /[?#]/.test(value) || url.href !== value || !url.pathname.endsWith('/') ||
      (url.pathname !== '/' && !pathPattern.test(url.pathname.slice(1,-1)))) fail('Public base must be an absolute HTTPS directory URL');
  return url;
}
export function shareImageUrl(a, publicBaseUrl) {
  checkedApp(a);
  return new URL(a.png512, checkedPublicBase(publicBaseUrl)).href;
}
export function validateConfig(config) {
  if (!object(config) || Object.keys(config).some(k=>!['apps','publicBaseUrl'].includes(k)) || !Array.isArray(config.apps) || !config.apps.length) fail('apps array required');
  checkedPublicBase(config.publicBaseUrl);
  const entries=new Set(), manifests=new Set(), assets=new Set();
  for (const a of config.apps.map(checkedApp)) {
    if(entries.has(a.entry)||manifests.has(a.manifest)||assets.has(a.entry)||assets.has(a.manifest)) fail('Conflicting app entry/manifest');
    for (const k of ['svg','touch','png192','png512']) if(entries.has(a[k])||manifests.has(a[k])||assets.has(a[k])) fail('Conflicting app icon assets');
    entries.add(a.entry); manifests.add(a.manifest); for (const k of ['svg','touch','png192','png512']) assets.add(a[k]);
  }
  return config.apps;
}
export function iconLinks(a, publicBaseUrl) {
  checkedApp(a);
  return [
    '<link rel="icon" type="image/svg+xml" href="'+href(a.entry,a.svg)+'">',
    '<link rel="apple-touch-icon" sizes="180x180" href="'+href(a.entry,a.touch)+'">',
    '<link rel="manifest" href="'+href(a.entry,a.manifest)+'">',
    '<meta property="og:image" content="'+shareImageUrl(a,publicBaseUrl)+'">',
  ];
}
export function manifestWithIcons(a, existing) {
  checkedApp(a);
  if (existing === undefined && !own(a,'createManifest')) fail('Existing manifest required: '+a.manifest);
  if (existing !== undefined && !object(existing)) fail('Invalid existing manifest');
  if (existing !== undefined && own(a,'createManifest')) {
    // Idempotence for new manifests; never silently change an existing identity.
    for (const [k,v] of Object.entries(a.createManifest)) if(existing[k]!==v) fail('Existing manifest conflicts with requested '+k);
  }
  const old = existing ?? a.createManifest;
  if (own(old,'icons') && !Array.isArray(old.icons)) fail('Invalid manifest icons');
  if (old.icons?.some(x=>!object(x))) fail('Invalid existing icon entry');
  // Preserve specialized maskable/monochrome variants without falsely
  // claiming that the ordinary square artwork satisfies those contracts.
  const retained = (old.icons ?? []).filter(x=>typeof x.purpose==='string' && /\b(maskable|monochrome)\b/.test(x.purpose)).map(x=>({...x,purpose:x.purpose.split(/\s+/).filter(p=>p==='maskable'||p==='monochrome').join(' ')}));
  const icons = [
    {src:href(a.manifest,a.svg),sizes:'any',type:'image/svg+xml',purpose:'any'},
    ...['png192','png512'].map(k=>({src:href(a.manifest,a[k]),sizes:`${sizes[k]}x${sizes[k]}`,type:'image/png',purpose:'any'})),
  ];
  return {...old,icons:[...icons,...retained]};
}
export function htmlWithIcons(a, html, publicBaseUrl) {
  checkedApp(a);
  const heads=[...html.matchAll(/<head\b[^>]*>[\s\S]*?<\/head\s*>/gi)];
  if(heads.length!==1) fail('Exactly one static head required: '+a.entry);
  const h=heads[0][0];
  const count=(s,part)=>s.split(part).length-1;
  let head=h;
  if(count(h,marker)===1 && !h.includes(start) && !h.includes(end)) head=h.replace(marker,start+'\n'+iconLinks(a,publicBaseUrl).join('\n')+'\n'+end);
  else if(count(h,start)===1 && count(h,end)===1 && h.indexOf(start)<h.indexOf(end) && !h.includes(marker)) head=h.slice(0,h.indexOf(start))+start+'\n'+iconLinks(a,publicBaseUrl).join('\n')+'\n'+end+h.slice(h.indexOf(end)+end.length);
  else fail('Explicit app icon marker/block required: '+a.entry);
  // Never rewrite or silently accept conflicting owner links outside the block.
  const outside=head.slice(0,head.indexOf(start))+head.slice(head.indexOf(end)+end.length);
  for(const tag of outside.replace(/<!--[\s\S]*?-->/g,'').matchAll(/<link\b[^>]*>/gi)) {
    const rel=tag[0].match(/\brel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    if(rel && (rel[1]??rel[2]??rel[3]).toLowerCase().split(/\s+/).some(x=>['icon','apple-touch-icon','apple-touch-icon-precomposed','manifest'].includes(x))) fail('Conflicting existing icon/manifest link: '+a.entry);
  }
  for (const tag of outside.replace(/<!--[\s\S]*?-->/g,'').matchAll(/<meta\b[^>]*>/gi)) {
    for (const attr of tag[0].matchAll(/\s(?:property|name)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
      if (/^og:image(?::|$)/i.test((attr[1]??attr[2]??attr[3]).trim())) fail('Conflicting existing share image metadata: '+a.entry);
    }
  }
  if (/<base\b/i.test(outside)) fail('Explicit base element requires host adapter: '+a.entry);
  return html.slice(0,heads[0].index)+head+html.slice(heads[0].index+h.length);
}
export function assertPngSize(bytes, size) {
  if (bytes.length<33 || bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a' || bytes.readUInt32BE(8)!==13 || bytes.toString('ascii',12,16)!=='IHDR' || bytes.readUInt32BE(16)!==size || bytes.readUInt32BE(20)!==size) fail(`PNG must have ${size}x${size} IHDR`);
}
async function contained(root,p,allowMissing=false) {
  filePath(p);
  const target=resolve(root,p); const rel=relative(root,target);
  if(!rel || rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel)) fail('Path escapes output: '+p);
  let here=root;
  for(const part of p.split('/')) {
    here=resolve(here,part);
    try {const stat=await lstat(here); if(stat.isSymbolicLink()) fail('Symlink refused: '+p);}
    catch(e){if(allowMissing && here===target && e.code==='ENOENT') return target; throw e;}
  }
  if(!(await lstat(target)).isFile()) fail('Not a file: '+p);
  return target;
}
export async function processAppIcons(directory,config,{verify=false}={}) {
  const root=await realpath(directory); const apps=validateConfig(config); const changes=[];
  for(const a of apps) {
    const svg=await readFile(await contained(root,a.svg),'utf8');
    if(!/^\s*(?:<\?xml[^?]*\?>\s*)?<svg\b/i.test(svg)||!/<\/svg>\s*$/i.test(svg)) fail('Invalid SVG document: '+a.svg);
    for(const [k,n] of Object.entries(sizes)) assertPngSize(await readFile(await contained(root,a[k])),n);
    const hp=await contained(root,a.entry); const html=await readFile(hp,'utf8');
    const mp=await contained(root,a.manifest,!verify && own(a,'createManifest'));
    let original; try{original=await readFile(mp,'utf8');}catch(e){if(e.code!=='ENOENT')throw e;}
    const manifest=manifestWithIcons(a,original===undefined?undefined:JSON.parse(original));
    const nextHtml=htmlWithIcons(a,html,config.publicBaseUrl), nextManifest=JSON.stringify(manifest,null,2)+'\n';
    if(verify) {if(nextHtml!==html||nextManifest!==original) fail('Icon metadata out of sync: '+a.entry);}
    else changes.push([hp,html,nextHtml],[mp,original,nextManifest]);
  }
  // Validate the full batch before writing. Only explicit static files change.
  if(!verify) for(const [path,old,next] of changes) if(old!==next) await writeFile(path,next);
  return apps.length;
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const [mode,root,configPath,...rest]=process.argv.slice(2);
  if(!['apply','verify'].includes(mode)||!root||!configPath||rest.length) fail('Usage: node app-icons.mjs apply|verify OUTPUT_ROOT CONFIG_JSON');
  console.log('APP ICONS',mode,await processAppIcons(root,JSON.parse(await readFile(configPath,'utf8')),{verify:mode==='verify'}));
}
