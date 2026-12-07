const {_electron}=require('playwright'),path=require('path'),fs=require('fs'),assert=require('node:assert/strict');
(async()=>{const root=path.resolve(process.argv[2]||'.');const profileDir=path.resolve('diagnostics/subgen-mode-tabs-profile-'+Date.now());fs.mkdirSync(profileDir,{recursive:true});const app=await _electron.launch({executablePath:process.env.MLA_TEST_EXECUTABLE||require('electron'),args:[root],env:{...process.env,MLA_USER_DATA_DIR:profileDir}});try{const page=await app.firstWindow();page.setDefaultTimeout(30000);const errors=[];page.on('pageerror',e=>{errors.push(e.message)});await app.evaluate(({app},payload)=>{const req=process.mainModule.require('node:module').createRequire(payload.root+'/package.json');const db=new (req(payload.root+'/dist/database/database.js').DatabaseClient)(req('node:path').join(app.getPath('userData'),'mla-plus.db'));db.upsertMovie({id:'download-test',title:'Download test',videoId:'TEST-001',sourcePath:'C:/synthetic-test.mp4',folderPath:'C:/',libraryMode:'normal',year:2026,resolution:'1080p',posterUrl:null,posterSource:'none',actresses:[],keywords:[]});db.upsertMovie({id:'gentle-tabs',title:'Gentle tab fixture',videoId:'TEST-002',sourcePath:'C:/synthetic-gentle.mp4',folderPath:'C:/',libraryMode:'gentle',year:2026,resolution:'1080p',posterUrl:null,posterSource:'none',actresses:[],keywords:[]});db.setGentlePin('2468');db.close();const fs=req('node:fs');const xxlDir=req('node:path').join(app.getPath('userData'),'subgen-xxl');fs.mkdirSync(xxlDir,{recursive:true});fs.writeFileSync(req('node:path').join(xxlDir,'Faster-Whisper-XXL.exe'),'stub');const helper=req(payload.root+'/dist/services/subgenXxlRuntime.cjs');global.downloadCalls=0;global.downloadReady=false;helper.checkModel=(_,model)=>({model,available:global.downloadReady,modelPath:global.downloadReady?'C:/synthetic-model':null,message:global.downloadReady?null:'Not downloaded'});const downloader=req(payload.root+'/dist/services/subgenModelDownload.cjs');downloader.downloadModel=async()=>{global.downloadCalls++;if(global.downloadCalls===1)throw Error('Synthetic connection failure');global.downloadReady=true;return{modelDir:'C:/synthetic-model',totalBytes:1024}};},{root});
await page.reload();
await page.getByRole('button',{name:'Subtitles',exact:true}).click();
// GenerationCenter mode tabs — group label is "Library mode".
const tabs=page.getByRole('group',{name:'Library mode'});
// Gentle tab is locked when PIN not yet verified.
assert.equal(await tabs.getByRole('button',{name:'Gentle · Locked',exact:true}).isDisabled(),true);
assert.equal(await page.getByRole('button',{name:/Gentle tab fixture/}).count(),0);
assert.equal(await page.locator('.gen-title-list').getByText('Download test',{exact:false}).count()>0,true);
// Unlock Gentle via PIN.
assert.equal((await page.evaluate(()=>window.desktopApi.verifyGentlePin('2468'))).ok,true);
// Wait for the app state to process the unlock push event, then re-enter
// the Subtitles page where the Gentle tab should now be enabled.
await page.waitForTimeout(1500);
await page.getByRole('button',{name:'Subtitles',exact:true}).click();
await tabs.getByRole('button',{name:'Gentle',exact:true}).click();
await page.getByText('Gentle tab fixture',{exact:false}).waitFor();
assert.equal(await page.locator('.gen-title-list').getByText('Download test',{exact:false}).count()>0,false);
// Toggle Gentle off — back to Normal tab.
await page.evaluate(()=>window.desktopApi.toggleGentleMode());
await page.waitForTimeout(1500);
await page.getByRole('button',{name:'Subtitles',exact:true}).click();
await page.locator('.gen-title-list').getByText('Download test',{exact:false}).waitFor();
assert.equal(await page.locator('.gen-title-list').getByText('Gentle tab fixture',{exact:false}).count()>0,false);
assert.equal(await tabs.getByRole('button',{name:'Normal',exact:true}).getAttribute('aria-pressed'),'true');
assert.deepEqual(errors,[]);
await page.screenshot({path:path.resolve('diagnostics/subgen-mode-tabs.png')});
console.log(JSON.stringify({normalTab:true,gentleTab:true,lockedGentleHidden:true,lockReturnsToNormal:true,consoleErrors:0}));}finally{await app.close()}})().catch(e=>{console.error(e);process.exitCode=1});
