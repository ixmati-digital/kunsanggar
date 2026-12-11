const assert=require("node:assert/strict"),fs=require("node:fs");
const {chromium}=require(process.env.PLAYWRIGHT_PACKAGE||"playwright");
(async()=>{
const browser=await chromium.launch({channel:"chrome",headless:true});
try{
const p=await browser.newPage({viewport:{width:390,height:844},acceptDownloads:true});
const fixture=[
 {user_id:"student1",full_name:"=CONTROL",present:null,revision:null},
 {user_id:"student2",full_name:"María Pérez",present:null,revision:null}
];
let payload;
await p.route("http://kg.test/**",async route=>{
 const url=new URL(route.request().url());
 if(url.pathname.startsWith("/assets/platform"))return route.fulfill({contentType:"application/javascript",body:""});
 const file="admin/asistencia/"+(url.pathname.split("/").pop()||"index.html");
 if(url.pathname==="/admin/asistencia/")return route.fulfill({path:file});
 if(url.pathname.endsWith("attendance.js")||url.pathname.endsWith("attendance.css"))return route.fulfill({path:file});
 return route.fulfill({status:404,body:""});
});
await p.route("https://cdn.jsdelivr.net/**",r=>r.fulfill({contentType:"application/javascript",body:""}));
await p.addInitScript(({fixture})=>{
 window.KunsangGar={
 guard:async()=>({profile:{role:"ADMIN"}}),
 client:{
 from(table){const q={select:()=>q,order:()=>q,or:()=>q,limit:async()=>({data:table==="events"?[{id:"ev1",title:"Clase del sábado",title_en:"Saturday class",starts_at:"2026-12-05T17:00:00Z"}]:[]})};return q;},
 async rpc(name,data){
 if(name==="kg_attendance_roster")return{data:fixture};
 if(name==="kg_attendance_save"){window.capture=data;return{data:"2026-12-11T11:30:00Z"};}
 return{data:[{full_name:"María Pérez",attended:3,sessions:4,qualifies:true}]};
 }
 }};
},{fixture});
await p.goto("http://kg.test/admin/asistencia/");
await p.locator("#event option").nth(1).waitFor({state:"attached"});
await p.locator("#event").selectOption("ev1");
await p.getByRole("button",{name:"Cargar lista",exact:true}).click();
await p.getByRole("combobox",{name:"Asistencia de María Pérez"}).waitFor();
await p.locator("#series").fill("Sabatinas");
await p.getByRole("button",{name:"Guardar asistencia"}).click();
await p.getByText("Escribe el ciclo y marca a todos los estudiantes antes de guardar.").waitFor();
await p.getByRole("button",{name:"Marcar todos presentes"}).click();
await p.getByRole("combobox",{name:"Asistencia de María Pérez"}).selectOption("no");
await p.getByRole("button",{name:"Guardar asistencia"}).click();
await p.getByText("Asistencia guardada.",{exact:false}).waitFor();
payload=await p.evaluate(()=>window.capture);
assert.deepEqual(payload.p_marks,[{user_id:"student1",present:true},{user_id:"student2",present:false}]);
const [download]=await Promise.all([p.waitForEvent("download"),p.locator("#export-class").click()]);
assert.match(fs.readFileSync(await download.path(),"utf8"),/"'=CONTROL"/);
await p.locator("#report-form button[type=submit]").click();
await p.getByText("75.00%",{exact:true}).waitFor();
assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
const noAdmin=await browser.newPage();
await noAdmin.route("http://kg.test/**",async r=>{
 const name=new URL(r.request().url()).pathname.split("/").pop()||"index.html";
 return ["index.html","attendance.js","attendance.css"].includes(name)?r.fulfill({path:"admin/asistencia/"+name}):r.fulfill({status:404});
});
await noAdmin.route("https://cdn.jsdelivr.net/**",r=>r.fulfill({body:""}));
await noAdmin.addInitScript(()=>window.KunsangGar={guard:async()=>({profile:{role:"PRACTITIONER"}})});
await noAdmin.goto("http://kg.test/admin/asistencia/");
await noAdmin.getByText("Esta sección es solo para administradores.").waitFor();
assert.equal(await noAdmin.locator("#report-form").count(),0);
console.log("Passed: mobile roster, explicit attendance, save payload, annual report, Excel CSV formula neutralization, non-admin blocked.");
}finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
