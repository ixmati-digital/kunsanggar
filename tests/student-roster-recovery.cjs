const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium}=require(process.env.PLAYWRIGHT_PACKAGE||'playwright');
(async()=>{
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
const go=async(path,mode)=>{
const p=await browser.newPage({viewport:{width:390,height:844},acceptDownloads:true});
await p.route(/^https?:\/\//,r=>{
 let url=new URL(r.request().url());
 if(url.hostname!=='kg.test') return r.fulfill({body:''});
 let path=url.pathname;
 if(path==='/')return r.fulfill({body:'test'});
 if(path.endsWith('/'))path+='index.html';
 const file='.'+path;
 if(fs.existsSync(file)&&!path.includes('platform-config')&&!path.includes('site.js'))return r.fulfill({path:file});
 return r.fulfill({body:''});
});
await p.addInitScript(mode=>{
 window.spy={update:0,reset:0,filters:[]};
 const date='2026-12-12T18:00:00Z';
 let session={access_token:'signed-recovery',user:{id:'me',email:'admin@example.test'}};
 const query=(type)=>{
  let f={};
  const data=()=>{
   if(type==='events')return [{id:'event1',title:'Clase del sábado',starts_at:date},{id:'event2',title:'Otra clase',starts_at:date}];
   if(type==='profiles')return {role:mode==='student'?'PRACTITIONER':'ADMIN',full_name:'Prueba'};
   if(type==='class_registrations')return [];
   if(type==='admin_class_registrations_with_waiver_details')return f.event_id==='event1'?[{user_id:'a',status:f.status||'PENDING',created_at:date}]:[];
   if(type==='admin_student_directory')return [{student_id:'a',full_name:'=FÓRMULA',email:'alumno@example.test'}];
   return[];
  };
  const q={select:()=>q,eq:(k,v)=>(f[k]=v,q),in:(k,v)=>(f[k]=v,q),order:()=>q,maybeSingle:async()=>({data:data()}),range:async()=>(window.spy.filters.push({type,...f}),{data:data()}),then:fn=>Promise.resolve({data:data()}).then(fn)};
  return q;
 };
 window.KUNSANG_GAR_CONFIG={supabaseUrl:'fake',supabaseAnonKey:'fake'};
 window.supabase={createClient:()=>({from:query,rpc:query,auth:{
   getSession:async()=>({data:{session}}),
   onAuthStateChange:fn=>{if(mode==='valid')setTimeout(()=>fn('PASSWORD_RECOVERY',session),100);},
   updateUser:async()=>{window.spy.update++;return{}},
   resetPasswordForEmail:async(e,o)=>{window.spy.reset++;window.spy.to=o.redirectTo;return{}},
   signOut:async()=>{session=null;}
 }})};
},mode);
await p.goto('http://kg.test'+path);return p;
};
let p=await go('/account/?view=student','admin');
await p.getByText('Vista de estudiante.',{exact:false}).waitFor();
assert.match(p.url(),/view=student/);
assert.equal(await p.getByText('admin@example.test',{exact:true}).isVisible(),false);
p=await go('/account/?reset=1','admin');
await p.getByText('Este enlace ya no es válido.',{exact:false}).waitFor();
assert.equal(await p.locator('[data-password-reset-complete]').isVisible(),false);
await p.locator('#account-reset-email').fill('synthetic@example.test');
await p.getByRole('button',{name:'Enviar enlace para restablecer'}).click();
assert.match(await p.evaluate(()=>window.spy.to),/\/account\/\?reset=1$/);
assert.equal(await p.evaluate(()=>window.spy.update),0);
p=await go('/account/?reset=1#access_token=signed-recovery&type=recovery','invalid');
await p.getByText('Este enlace ya no es válido.',{exact:false}).waitFor();
assert.equal(await p.evaluate(()=>window.spy.update),0);
p=await go('/account/?reset=1#access_token=signed-recovery&type=recovery','valid');
await p.locator('#account-new-password').fill('not-a-real-credential');
await p.getByRole('button',{name:'Guardar nueva contraseña'}).click();
await p.getByText('Contraseña actualizada.',{exact:false}).first().waitFor();
assert.equal(await p.evaluate(()=>window.spy.update),1);
p=await go('/admin/listado-inscritos/','admin');
await p.locator('select[name=class]').selectOption('event1');
const [d]=await Promise.all([p.waitForEvent('download'),p.getByRole('button',{name:'Descargar CSV para Excel'}).click()]);
let csv=fs.readFileSync(await d.path(),'utf-8');
assert.ok(csv.startsWith('\ufeff'));
assert.match(csv,/"'=FÓRMULA","alumno@example.test","Clase del sábado","Aprobada"/);
assert.doesNotMatch(csv,/Otra clase/);
assert.ok((await p.evaluate(()=>window.spy.filters)).some(x=>x.type==='admin_class_registrations_with_waiver_details'&&x.event_id==='event1'&&x.status==='APPROVED'));
p=await go('/admin/listado-inscritos/','student');
await p.waitForURL('**/admin/login/**');
assert.equal(await p.locator('#registration-export').count(),0);
console.log('Passed: student preview, recovery token gating, request redirect, admin-only roster scoped by class and status, Excel output.');
}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
