// Browser integration with a fully intercepted, synthetic backend.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const puppeteer = require(process.env.PUPPETEER_MODULE || "puppeteer");
const root = path.join(__dirname, "..");
const origin = "http://kunsang.test";
const fixture = { id:"prog-fixture", title:"Desarrollo Mental", title_en:"Mental Development", allow_self_enrollment:true, access_level:"PUBLIC", status:"PUBLISHED", enrollment_payment_mode:"UNCONFIGURED" };
function mock(role) {
  return `
  (() => {
    const session = () => sessionStorage.getItem("auth") ? {user:{id:"fixture",email:"fixture@example.invalid"}} : null;
    const rows = { programs:[${JSON.stringify(fixture)},{...(${JSON.stringify(fixture)}),id:"restricted",title:"Privado", access_level:"ENROLLED"}], events:[], enrollments:[], profiles:[{id:"fixture",role:"PRACTITIONER"}] };
    function from(table) {
      const q = { select(){return q;}, eq(){return q;}, in(){return q;}, order(){return q;}, maybeSingle(){return Promise.resolve({data:rows[table][0] || null});}, then(resolve){return Promise.resolve({data:rows[table] || []}).then(resolve);} };
      return q;
    }
    window.supabase = { createClient: () => ({ from, rpc: async (name,payload) => {
      if (name !== "request_program_enrollment") throw Error("Unexpected RPC: " + name);
      sessionStorage.setItem("requested",payload.p_program_id);
      if (sessionStorage.getItem("fail")) return {error:{code:"PGRST202"}};
      return {data:"PENDING"};
    }, auth: {
      getSession:async()=>({data:{session:session()}}),
      signInWithPassword:async()=>{sessionStorage.setItem("auth","yes");return {data:{user:session().user}};},
    } }) };
  })();`;
}
(async () => {
  const browser = await puppeteer.launch({headless:"new",...(process.env.CHROME_BIN ? {executablePath:process.env.CHROME_BIN} : {})});
  const exceptions=[];
  try {
    const page = await browser.newPage();
    page.on("pageerror", e=>exceptions.push(e.message));
    await page.setRequestInterception(true);
    page.on("request", request => {
      const url=new URL(request.url());
      if (url.origin !== origin) return url.hostname==="cdn.jsdelivr.net" && url.pathname.includes("@supabase")
        ? request.respond({contentType:"application/javascript",body:mock()}) : request.abort();
      const file=path.join(root,url.pathname.endsWith("/") ? url.pathname+"index.html" : url.pathname);
      if (!fs.existsSync(file)||!fs.statSync(file).isFile()) return request.respond({status:404});
      return request.respond({contentType:{".js":"application/javascript",".html":"text/html; charset=utf-8",".css":"text/css"}[path.extname(file)]||"application/octet-stream",body:fs.readFileSync(file)});
    });
    await page.goto(origin+"/classes.html?lang=es");
    const selector='button[data-enroll-program="prog-fixture"]';
    await page.waitForSelector(selector);
    assert.equal(await page.$('button[data-enroll-program="restricted"]'), null);
    await Promise.all([page.waitForNavigation(),page.click(selector)]);
    const next=new URL(page.url()).searchParams.get("next");
    assert.equal(next,"/programs/?enroll=prog-fixture&lang=es");
    await page.waitForSelector("[data-login-form]",{visible:true});
    await page.evaluate(()=>sessionStorage.setItem("fail","1"));
    await page.type("[data-login-form] input[name=email]","fixture@example.invalid");
    await page.type("[data-login-form] input[name=password]","fixture-only");
    await Promise.all([page.waitForNavigation(),page.click("[data-login-form] button")]);
    await page.waitForSelector('[data-program-request-status][data-status=error]',{visible:true});
    assert.equal(new URL(page.url()).searchParams.get("enroll"), null);
    assert.equal(await page.$eval(selector,e=>e.disabled),false);
    assert.equal(await page.evaluate(()=>sessionStorage.getItem("requested")),"prog-fixture");
    assert.match(await page.$eval("[data-program-catalog]",e=>e.innerText),/Desarrollo Mental|Mental Development/);
    await page.evaluate(()=>sessionStorage.removeItem("fail"));
    await page.click(selector);
    await page.waitForSelector('[data-program-request-status][data-status=success]',{visible:true});
    assert.equal(await page.$eval(selector,e=>e.disabled),true);
    assert.deepEqual(exceptions,[]);
    console.log("PASS: Classes CTA, public eligibility, guest/login return, handled missing RPC, retry and saved pending.");
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
