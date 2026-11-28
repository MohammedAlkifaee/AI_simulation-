async (page) => {
  const context = await page.context().browser().newContext({
    viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1,
    recordVideo: { dir: '/Users/macbookshop/Desktop/AI project/agent/demo_recording', size: { width: 1600, height: 900 } },
  });
  const p = await context.newPage(); await p.bringToFront();
  const video = p.video();
  const chapters = [];
  const started = Date.now();
  const mark = name => { const seconds = Math.round((Date.now() - started) / 100) / 10; chapters.push({ name, seconds }); console.log(JSON.stringify({ chapter: name, seconds })); };
  const wait = milliseconds => p.waitForTimeout(milliseconds);
  const held = new Set();
  async function key(code, down) {
    if (down && !held.has(code)) { await p.keyboard.down(code); held.add(code); }
    if (!down && held.has(code)) { await p.keyboard.up(code); held.delete(code); }
  }
  async function release() { for (const code of [...held]) await key(code, false); }
  const card = (heading, body, footer = '') => `<!doctype html><html lang="en" dir="ltr"><meta charset="utf-8"><style>
    *{box-sizing:border-box}body{margin:0;background:radial-gradient(ellipse at 70% 20%,#244942,#0b1720 65%);color:#f0f7f2;font-family:Tahoma,Arial,sans-serif;height:100vh;display:grid;place-items:center}
    article{width:1250px;text-align:center}small{font-size:21px;letter-spacing:5px;color:#a3eed1}h1{font-size:59px;line-height:1.5;margin:24px 0}p{font-size:29px;line-height:1.8;color:#c4d7d9;margin:14px 0}.algos{display:flex;direction:ltr;justify-content:center;gap:20px;margin:35px 0}.algos span{padding:13px 30px;border:1px solid #597e78;border-radius:12px;font-size:29px;color:#a3eed1;background:#122d2c}pre{direction:ltr;font-family:Menlo,monospace;text-align:center;font-size:34px;border:1px solid #44665f;border-radius:14px;background:#07151c;padding:28px;margin:30px auto;max-width:950px}footer{font-size:23px;color:#91acb3;margin-top:30px}
    </style><article><small dir="ltr">ROUTE LAB · 3D</small><h1>${heading}</h1>${body}<footer>${footer}</footer></article></html>`;
  async function caption(title, body) {
    await p.evaluate(({ title, body }) => {
      document.querySelector('#demo-title').textContent = title;
      document.querySelector('#demo-body').textContent = body;
    }, { title, body });
  }
  async function installOverlay() {
    await p.evaluate(() => {
      const style = document.createElement('style');
      style.textContent = `#demo-caption{position:fixed;z-index:30;left:50%;top:94px;transform:translateX(-50%);width:760px;background:#0a1924ee;border:1px solid #83cbb77a;border-radius:13px;padding:16px 24px 12px;text-align:center;box-shadow:0 10px 30px #0003;font-family:Tahoma,Arial,sans-serif;pointer-events:none}#demo-title{font-size:24px;font-weight:600;color:#baf5dc;margin:0 0 9px;line-height:1.5}#demo-body{font-size:20px;color:#eef6f1;line-height:1.6;margin:0}#demo-keys{display:flex;direction:ltr;justify-content:center;gap:7px;margin-top:12px}#demo-keys span{display:inline-block;padding:5px 10px;border-radius:5px;border:1px solid #496571;color:#9cb4bd;font:14px Menlo,monospace;background:#111f29}#demo-keys span.on{background:#a3eed1;color:#102b24;border-color:#d7ffec;box-shadow:0 0 16px #a3eed166}`;
      document.head.append(style);
      const panel = document.createElement('section'); panel.id = 'demo-caption'; panel.dir = 'ltr';
      panel.innerHTML = '<p id="demo-title"></p><p id="demo-body"></p><div id="demo-keys"><span data-code="KeyW">W</span><span data-code="KeyA">A</span><span data-code="KeyS">S</span><span data-code="KeyD">D</span><span data-code="Space">SPACE</span></div>';
      document.body.append(panel);
      for (const event of ['keydown','keyup']) window.addEventListener(event, e => document.querySelector(`#demo-keys [data-code="${e.code}"]`)?.classList.toggle('on', event === 'keydown'));
      // Observe the real minimap transform to steer using actual keyboard input.
      // This never changes the game's position, physics, graph, or search results.
      const canvas = document.getElementById('minimap'), ctx = canvas.getContext('2d');
      window.__recordingPosition = {};
      const rotate = ctx.rotate.bind(ctx), translate = ctx.translate.bind(ctx);
      ctx.rotate = angle => { window.__recordingPosition.yaw = -angle; return rotate(angle); };
      ctx.translate = (x,z) => {
        window.__recordingPosition.x = ((x-18)/(canvas.width-36)-.5)*1100;
        window.__recordingPosition.z = ((z-18)/(canvas.height-36)-.5)*1100;
        return translate(x,z);
      };
    });
    await wait(200);
  }
  async function driveTo(target, limit = 40000) {
    const data = await p.evaluate(() => fetch('/api/world?env=' + document.getElementById('map-label').textContent.toLowerCase()).then(r=>r.json()));
    const destination = { x: (data.nodes[target][0]-.5)*1100, z: (data.nodes[target][1]-.5)*1100 };
    const startTime = Date.now();
    while (Date.now() - startTime < limit) {
      const state = await p.evaluate(() => ({...window.__recordingPosition,current:document.getElementById('current-city').textContent,speed:Number(document.getElementById('speed').textContent),paused:!document.getElementById('pause-overlay').hidden}));
      if (state.current === target) break;
      if (state.paused) await p.getByRole('button', {name:'Resume drive',exact:true}).click();
      const dx = destination.x-state.x, dz = destination.z-state.z, distance = Math.hypot(dx,dz);
      const desired = Math.atan2(-dx,-dz), difference = Math.atan2(Math.sin(desired-state.yaw),Math.cos(desired-state.yaw));
      const aligning = Math.abs(difference) > .22 && state.speed < 4;
      const targetSpeed = distance < 38 ? 34 : distance < 70 ? 60 : 95;
      await key('a', difference > .035);
      await key('d', difference < -.035);
      await key('w', !aligning && state.speed < targetSpeed);
      await key('Space', !aligning && state.speed > targetSpeed + 10);
      await wait(75);
    }
    await release();
    await key('Space', true); await wait(800); await release();
    const reached = await p.locator('#current-city').innerText();
    if (reached !== target) throw new Error(`Drive failed: expected ${target}, reached ${reached}; ${await p.locator('#road-status').innerText()}`);
    await p.waitForFunction(()=>document.querySelectorAll('#results tr').length===4);
  }
  try {
    mark('Title');
    await p.setContent(card('Drive the Search', '<p>An interactive 3D driving game for comparing pathfinding algorithms</p><div class="algos"><span>A*</span><span>UCS</span><span>BFS</span><span>DFS</span></div>', 'Actual application recording · English walkthrough'));
    await wait(5500);
    mark('Run command');
    await p.setContent(card('Run the project', '<p>Open a terminal in the AI project folder and run:</p><pre>python3 agent/main.py</pre><p>The application opens in your browser on a local address.</p>', 'Python runs the algorithms · Three.js renders the 3D world'));
    await wait(6500);
    mark('Game and algorithms');
    await p.goto('http://127.0.0.1:8765/?recording_demo=1');
    await p.waitForFunction(()=>document.getElementById('loading').hidden);
    await installOverlay();
    await caption('The cockpit and algorithm dashboard', 'Starting in Arad, heading to Bucharest. Compare the next stop, route cost, hops, and expanded nodes for each algorithm.');
    await wait(5500);
    await caption('Preview any available road', 'Every exit is open. The badges identify algorithm recommendations; selecting a road previews its cost without steering the car.');
    await p.getByRole('button', {name:'Preview road to Timisoara',exact:true}).click();
    await wait(4500);
    await p.getByRole('button', {name:'All routes',exact:true}).click();
    await caption('Drive with the keyboard', 'W accelerates, A and D steer, S brakes or reverses, and Space brakes. We are driving to Sibiu.');
    mark('Drive Arad to Sibiu');
    await driveTo('Sibiu');
    mark('Sibiu live update');
    await caption('Automatic update: arrival in Sibiu', 'Four exits are now available. A* recommends Rimnicu Vilcea; BFS recommends Fagaras. The results were recalculated from Sibiu.');
    await wait(6000);
    await p.getByRole('button', {name:'Show BFS route',exact:true}).click();
    await caption('Choose a different route', 'We choose the road to Fagaras suggested by BFS. The highlighted route provides guidance; the driver remains free to choose.');
    await wait(2500);
    mark('Drive Sibiu to Fagaras');
    await driveTo('Fagaras');
    await caption('The comparison follows the car', 'We have reached Fagaras. All four algorithms now search from this city, using its available roads.');
    await wait(4500);
    await p.getByRole('button', {name:'Show A* route',exact:true}).click();
    await caption('Continue to the destination', 'We are driving to Bucharest. The trip meter adds the original map cost whenever a road is completed.');
    mark('Drive Fagaras to Bucharest');
    await driveTo('Bucharest', 60000);
    mark('Destination reached');
    await caption('Destination reached: Bucharest', 'The route through Fagaras cost 450 km. The remaining cost is now zero. The driver can continue exploring.');
    await wait(5500);
    await p.getByRole('button', {name:'Pause',exact:true}).click();
    await p.locator('#live-goal').selectOption('Giurgiu');
    await p.waitForFunction(()=>document.querySelector('#results tr .next-stop')?.textContent.includes('Giurgiu'));
    mark('Change goal without reset');
    await caption('Change the goal without restarting', 'The new goal is Giurgiu. The recommendations change, while the car stays in Bucharest and the trip remains 450 km.');
    await wait(6000);
    await p.getByRole('button', {name:'Route settings',exact:true}).click();
    await p.locator('#environment').selectOption('grid');
    await p.waitForFunction(()=>document.querySelector('#start option')?.value==='(0,0)');
    await caption('Switch to the grid maze', 'Route settings let us change the environment, starting location, and destination.');
    await wait(3500);
    await p.getByRole('button', {name:'Start drive',exact:true}).click();
    await p.waitForFunction(()=>document.getElementById('loading').hidden&&document.querySelectorAll('#results tr').length===4);
    mark('Grid environment');
    await caption('The same algorithms, a different world', 'In the grid maze, costs are measured in steps. Recommendations update at each intersection.');
    await wait(5000);
    await driveTo('(0,1)', 25000);
    await caption('New intersection, new decisions', 'The available exits and algorithm recommendations refresh automatically, including the road back.');
    await wait(4500);
    mark('End card');
    await p.goto('about:blank');
    await p.setContent(card('Drive freely. Compare every decision.', '<p>First-person 3D cockpit with keyboard controls</p><p>Live A*, UCS, BFS, and DFS comparisons at each city</p><p>Road previews and destination changes during the trip</p>', 'Algorithm engine: Python · 3D game interface: Three.js'));
    await wait(5500);
    await context.close();
    return {video:await video.path(),seconds:(Date.now()-started)/1000,chapters};
  } catch (error) {
    await release().catch(()=>{});
    await p.screenshot({path:'/Users/macbookshop/Desktop/AI project/agent/demo_recording/recording-error-en.png'}).catch(()=>{});
    await context.close();
    return {error:error.message,video:await video.path(),seconds:(Date.now()-started)/1000,chapters};
  }
}
