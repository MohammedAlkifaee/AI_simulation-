const fs = require('node:fs');
const vm = require('node:vm');
const { chromium } = require('/Users/macbookshop/.npm/_npx/e41f203b7505f1fb/node_modules/playwright');
(async () => {
  const browser = await chromium.launch({
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
    args: ['--autoplay-policy=no-user-gesture-required'],
  });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const record = vm.runInThisContext('(' + fs.readFileSync('demo_recording/record_game_en.js', 'utf8') + ')');
    const result = await record(page);
    fs.writeFileSync('demo_recording/result_en.json', JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
    if (result.error) process.exitCode = 1;
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
