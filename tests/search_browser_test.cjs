/* Uses only a random memory_test_* database and temporary attachment directory. */
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const {spawn,spawnSync} = require('node:child_process');
const {mkdtempSync,rmSync} = require('node:fs');
const {tmpdir} = require('node:os');
const path = require('node:path');
const net = require('node:net');
const assert = require('node:assert/strict');
const sleep = ms => new Promise(r=>setTimeout(r,ms));
(async()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'memory-search-'));
 const mongo=new URL(process.env.TEST_MONGO_URI);mongo.pathname='/memory_test_search_browser_'+require('node:crypto').randomBytes(10).toString('hex');
 const socket=net.createServer();await new Promise(r=>socket.listen(0,'127.0.0.1',r));const port=socket.address().port;await new Promise(r=>socket.close(r));
 const env={...process.env,HOST:'127.0.0.1',PORT:String(port),DATA_DIR:dir,MONGO_URI:mongo.toString()};
 const server=spawn('python3',['server.py'],{cwd:path.resolve(__dirname,'..'),env,stdio:'ignore'});
 const base='http://127.0.0.1:'+port;let browser;
 try {
  let ready=false;
  for(let i=0;i<60;i++){try{ready=(await fetch(base+'/health')).ok;}catch{}if(ready)break;await sleep(100);}assert(ready);
  const api=async(url,body)=>{const r=await fetch(base+url,{method:body?'POST':'GET',headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});assert(r.ok);return r.json();};
  await api('/api/entries',{content:'上海 MongoDB a.*'});
  await api('/api/entries',{type:'todo',items:['客户拜访','检查备份']});
  await api('/api/entries',{content:'北京会议'});
  browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{})});
  const page=await browser.newPage({viewport:{width:1100,height:850}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base);await page.waitForFunction(()=>document.querySelectorAll('#history article').length===3);
  const search=page.locator('#memory-search');
  assert(await search.isHidden());
  const composerTop=await page.locator('.composer').evaluate(node=>node.getBoundingClientRect().top);
  await page.locator('#open-search').click();
  assert(await search.isVisible());assert(await search.evaluate(node=>node===document.activeElement));
  assert.equal(await page.locator('#open-search').getAttribute('aria-expanded'),'true');
  assert.equal(await page.locator('.composer').evaluate(node=>node.getBoundingClientRect().top),composerTop);
  await page.locator('#composer-label').click();assert(await search.isVisible());
  await search.evaluate(node=>node.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true})));
  await search.press('Escape');assert(await search.isVisible());
  await search.evaluate(node=>node.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true})));
  await search.fill('上海 mongodb');await page.waitForFunction(()=>document.querySelector('#entry-count').textContent==='1 条匹配');
  assert.match(await page.locator('#history').innerText(),/上海 MongoDB/);assert(await page.locator('#clear-button').isHidden());
  assert.deepEqual(await page.locator('#history .search-highlight').allTextContents(),['上海','MongoDB']);
  assert.equal(await search.evaluate(node=>getComputedStyle(node).fontSize),'14px');
  await search.fill('a.*');await page.waitForFunction(()=>document.querySelector('#history .search-highlight')?.textContent==='a.*');
  assert.deepEqual(await page.locator('#history .search-highlight').allTextContents(),['a.*']);
  await search.fill('.*不存在');await page.getByText('没有找到匹配的记忆',{exact:true}).waitFor();
  await page.locator('#clear-search').click();await page.waitForFunction(()=>document.querySelectorAll('#history article').length===3);assert(await page.locator('#clear-button').isVisible());
  // A delayed old search response must not replace a newer query's results.
  let release, entered;const held=new Promise(r=>release=r);const intercepted=new Promise(r=>entered=r);
  await page.route('**/api/entries?q=*',async route=>{if(new URL(route.request().url()).searchParams.get('q')==='上海'){const response=await route.fetch();entered();await held;await route.fulfill({response});}else await route.continue();});
  await search.fill('上海');await intercepted;await search.fill('北京');await page.waitForFunction(()=>document.querySelector('#entry-count').textContent==='1 条匹配' && document.querySelector('#history').textContent.includes('北京会议'));
  release();await sleep(200);assert.match(await page.locator('#history').innerText(),/北京会议/);assert(!/上海 MongoDB/.test(await page.locator('#history').innerText()));
  await page.unroute('**/api/entries?q=*');
  let releaseCancelled, enteredCancelled;
  const cancelledHeld=new Promise(r=>releaseCancelled=r), cancelledEntered=new Promise(r=>enteredCancelled=r);
  await page.route('**/api/entries?q=*',async route=>{const response=await route.fetch();enteredCancelled();await cancelledHeld;await route.fulfill({response});});
  await search.fill('上海');await cancelledEntered;await page.locator('#cancel-search').click();
  await page.waitForFunction(()=>document.querySelectorAll('#history article').length===3);
  releaseCancelled();await sleep(200);
  assert(await search.isHidden());assert.equal(await page.locator('#history article').count(),3);
  await page.unroute('**/api/entries?q=*');await page.locator('#open-search').click();
  await search.fill('备份');await page.waitForFunction(()=>document.querySelector('#entry-count').textContent==='1 条匹配' && document.querySelectorAll('#history .todo-item').length===2);
  assert.deepEqual(await page.locator('#history .todo-item .search-highlight').allTextContents(),['备份']);
  // Editing the matched item removes it from results while preserving the query.
  await page.getByText('检查备份',{exact:true}).click();const input=page.locator('.todo-item-text[contenteditable]');await input.fill('检查完成');await input.press('Control+Enter');
  await page.getByText('没有找到匹配的记忆',{exact:true}).waitFor();assert.equal(await search.inputValue(),'备份');
  await search.press('Escape');await page.waitForFunction(()=>document.querySelectorAll('#history article').length===3);
  assert(await search.isHidden());assert(await page.locator('#open-search').evaluate(node=>node===document.activeElement));
  await page.locator('#open-search').click();assert.equal(await search.inputValue(),'');
  const mobile=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});const phone=await mobile.newPage();await phone.goto(base);await phone.locator('#open-search').click();await phone.locator('#memory-search').fill('客户');await phone.waitForFunction(()=>document.querySelector('#entry-count').textContent==='1 条匹配');
  assert(await phone.locator('#clear-search').isVisible());assert(await phone.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  await phone.screenshot({path:path.join(dir,'memory-search-mobile.png'),fullPage:true});
  await phone.locator('#clear-search').click();assert(await phone.locator('#memory-search').isVisible());
  await phone.locator('#memory-search').fill('客户');await phone.locator('#cancel-search').click();
  assert(await phone.locator('#memory-search').isHidden());
  await phone.waitForFunction(()=>document.querySelectorAll('#history article').length===3);
  for(const width of [320,360,390,640,768,1100]) {
   await page.setViewportSize({width,height:850});
   await page.locator('#cancel-search').click();
   // Installation and offline labels must not make the search resize the header.
   await page.evaluate(()=>{document.querySelector('#install-button').hidden=false;document.querySelector('#status-text').textContent='服务器未连接';document.querySelector('#service-status').classList.add('offline');});
   const before=await page.locator('.composer').evaluate(node=>node.getBoundingClientRect().top);
   await page.locator('#open-search').click();
   assert.equal(await page.locator('.composer').evaluate(node=>node.getBoundingClientRect().top),before);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
   const bounds=await search.boundingBox();assert(bounds.width>100);
  }
  await page.setViewportSize({width:1100,height:850});
  await phone.setViewportSize({width:320,height:650});
  await phone.clock.setFixedTime(new Date('2026-12-12T16:01:00Z'));
  for(const days of [-1,31,30,8,7,0]) {
   const expires = new Date(Date.UTC(2026,11,13+days)).toISOString().slice(0,10);
   await api('/api/memberships',{name:'卡'+days,expires});
  }
  await phone.fill('#content','保留草稿');
  await phone.click('#open-members');
  await phone.waitForSelector('.member-row');
  assert.deepEqual(await phone.locator('.member-row span').evaluateAll(nodes=>nodes.map(n=>n.className)),
    ['urgent','urgent','soon','soon','valid','expired']);
  assert.equal(await phone.locator('.member-row span').first().textContent(),'今天到期');
  await phone.click('#member-add');
  await phone.fill('#member-name','儿童乐园');
  await phone.fill('#member-expires','2027-01-01');
  for(const selector of ['#members','#member-editor','#member-list']) {
   assert(await phone.locator(selector).evaluate(n=>n.scrollWidth<=n.clientWidth));
  }
  await phone.click('#member-form [type=submit]');
  await phone.getByText('儿童乐园',{exact:true}).waitFor();
  await phone.fill('#member-search','乐园');
  assert.equal(await phone.locator('.member-row').count(),1);
  await phone.click('.member-row button');
  await phone.fill('#member-name','卡丁车');
  await phone.click('#member-form [type=submit]');
  await phone.getByText('卡丁车',{exact:true}).waitFor();
  await phone.click('#members-close');
  assert.match(await phone.locator('#content').innerText(),/保留草稿/);
  await phone.click('#open-members');
  await phone.fill('#member-search','卡丁车');
  await phone.click('.member-row button');
  phone.once('dialog',d=>d.accept());
  await phone.click('#member-delete');
  await phone.getByText('没有匹配的会员卡').waitFor();
  await mobile.close();
  const imageResponse=await fetch(base+'/api/images',{method:'POST',headers:{'Content-Type':'image/png','X-Filename':'sample.png','X-Content':encodeURIComponent('前缀关键词后缀'),'X-Image-Position':'0'},body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')});assert(imageResponse.ok);
  const imageId=(await imageResponse.json()).entry.id;
  await search.fill('关键词');await page.waitForFunction(()=>document.querySelector('#history .image-caption .search-highlight')?.textContent==='关键词');
  await page.locator('#history .image-caption .search-highlight').click();
  await page.locator('#history .mixed-inline-editor').waitFor();
  assert.equal(await page.locator('#history .mixed-inline-editor .search-highlight').count(),0);
  await page.locator('#history .mixed-inline-editor').press('Escape');
  assert.equal((await (await fetch(base+'/api/entries?q='+encodeURIComponent('关键词'))).json()).entries.find(item=>item.id===imageId).content,'前缀关键词后缀');
  // The visible 100 are a window over permanent history; search reaches older entries.
  for(let index=0;index<110;index++) await api('/api/entries',{content:'批量历史 '+index});
  await page.locator('#cancel-search').click();
  await page.waitForFunction(()=>document.querySelectorAll('#history article').length===100);
  assert.equal(await page.locator('#entry-count').innerText(),'显示 100 条');
  await page.locator('#open-search').click();await search.fill('上海');
  await page.waitForFunction(()=>document.querySelector('#entry-count').textContent==='1 条匹配');
  assert.match(await page.locator('#history').innerText(),/上海 MongoDB/);
  await search.fill('批量历史');
  await page.waitForFunction(()=>document.querySelector('#entry-count').textContent==='显示前 100 条匹配');
  assert.equal(await page.locator('#history article').count(),100);
  await page.locator('#cancel-search').click();
  await page.waitForFunction(()=>document.querySelector('#entry-count').textContent==='显示 100 条');
  const oldFirst=(await api('/api/entries')).entries[0].id;
  const deletion=page.waitForResponse(response=>response.request().method()==='DELETE');
  await page.locator('#history article').first().getByRole('button',{name:/^删除 /}).click();await deletion;
  await page.getByText('记录已删除',{exact:true}).waitFor();
  assert.equal(await page.locator('#history article').count(),100);
  assert(!(await api('/api/entries')).entries.some(entry=>entry.id===oldFirst));
  const saved=page.waitForResponse(response=>response.request().method()==='POST' && new URL(response.url()).pathname==='/api/entries');
  await page.locator('#content').fill('永久保存的新记忆');await page.locator('#save-button').click();await saved;
  await page.getByText('记忆已存入 Memory',{exact:true}).waitFor();
  assert.equal(await page.locator('#history article').count(),100);
  let clearMessage='';page.once('dialog',async dialog=>{clearMessage=dialog.message();await dialog.accept();});
  await page.locator('#clear-button').click();await page.getByText('还没有保存内容',{exact:true}).waitFor();
  assert.match(clearMessage,/包括未显示的记录/);
  assert.equal((await api('/api/entries')).entries.length,0);
  assert.equal((await api('/api/memberships')).memberships.length,6);
  assert.deepEqual(errors,[]);
  console.log('PASS: inline search toggle, cancel, focus, IME escape, stable header at 320–1100px, desktop/mobile search, keyword combinations, clear, empty result, complete todo list, stale-response guard, live edits, no horizontal overflow');
 }finally{
  if(browser)await browser.close();server.kill();await new Promise(r=>server.once('exit',r));
  spawnSync('python3',['-c','import os;from pymongo import MongoClient;c=MongoClient(os.environ["MONGO_URI"]);d=c.get_default_database();assert d.name.startswith("memory_test_");c.drop_database(d.name);c.close()'],{env});rmSync(dir,{recursive:true,force:true});
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
