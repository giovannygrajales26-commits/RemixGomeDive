(() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const overlay = document.getElementById('overlay');
  const startBtn = document.getElementById('start-btn');
  const overlayTitle = document.getElementById('overlay-title');
  const overlayCopy = document.getElementById('overlay-copy');
  const distanceLabel = document.getElementById('distance');
  const bestLabel = document.getElementById('best');
  const levelLabel = document.getElementById('level-label');
  const levelSelect = document.getElementById('level-select');
  const itemsLabel = document.getElementById('items');
  const laserCountLabel = document.getElementById('laser-count');
  const counts = {
    dash: document.getElementById('dash-count'),
    shield: document.getElementById('shield-count'),
    slow: document.getElementById('slow-count')
  };

  const W=canvas.width, H=canvas.height, GROUND=405;
  const keys=new Set();
  const player={x:145,y:GROUND-30,w:30,h:30,vy:0,shift:0,sliding:false,onGround:true,jumps:0};
  const POWERUPS={
    dash:{symbol:'⚡',color:'#ffe66b',duration:1200},
    shield:{symbol:'⬡',color:'#65d9ff',duration:0},
    slow:{symbol:'◷',color:'#c69bff',duration:3000}
  };
  let obstacles=[], drops=[], laserDrops=[];
  let laserAmmo=0, laserFlashUntil=0, worldScroll=0;
  const DOUBLE_JUMP_COOLDOWN=2500;
  let doubleJumpReadyAt=0;
  let inventory={dash:0,shield:0,slow:0};
  let active={dashUntil:0,slowUntil:0};
  let distance=0,speed=7.1,spawnTimer=28,dropTimer=80;
  const MAX_LEVEL=10, LEVEL_DISTANCE=420;
  let selectedLevel=1;
  let unlockedLevel=Math.max(1,Math.min(MAX_LEVEL,Number(localStorage.getItem('neonItemRushUnlocked')||1)));
  let bestByLevel=JSON.parse(localStorage.getItem('neonItemRushBestByLevel')||'{}');
  let running=false,lastTime=0,worldTime=0,best=0;
  let message='',messageUntil=0,laserDropTimer=190;

  function renderLevelSelect(){
    if(!levelSelect)return;
    levelSelect.innerHTML='';
    for(let n=1;n<=MAX_LEVEL;n++){
      const b=document.createElement('button');
      b.type='button'; b.className='level-tile'+(n===selectedLevel?' selected':'')+(n>unlockedLevel?' locked':'');
      b.disabled=n>unlockedLevel;
      const record=Math.floor(Number(bestByLevel[n]||0));
      b.innerHTML=`LEVEL ${n}<small>${n>unlockedLevel?'🔒 LOCKED':(record?'BEST '+record+'m':'READY')}</small>`;
      b.addEventListener('click',()=>{if(n<=unlockedLevel){selectedLevel=n;renderLevelSelect();startBtn.textContent='START LEVEL '+n;}});
      levelSelect.appendChild(b);
    }
    if(levelLabel)levelLabel.textContent=selectedLevel+' / '+MAX_LEVEL;
  }
  function reset(){
    player.x=145;player.y=GROUND-player.h;player.vy=0;player.shift=0;player.sliding=false;player.onGround=true;player.jumps=0;
    obstacles=[];drops=[];laserDrops=[];laserAmmo=0;laserFlashUntil=0;worldScroll=0;doubleJumpReadyAt=0;inventory={dash:0,shield:0,slow:0};active={dashUntil:0,slowUntil:0};
    distance=0;
    const tier=selectedLevel-1;
    speed=6.5+tier*0.16;spawnTimer=34;dropTimer=65;laserDropTimer=190;worldTime=0;message='';
    running=true;overlay.classList.add('hidden');startBtn.textContent='RESTART LEVEL';updateHud();
  }
  function updateHud(){
    distanceLabel.textContent=Math.floor(distance)+' / '+LEVEL_DISTANCE+' m';
    if(levelLabel)levelLabel.textContent=selectedLevel+' / '+MAX_LEVEL;
    bestLabel.textContent=Math.floor(best)+' m';
    itemsLabel.textContent=inventory.dash+inventory.shield+inventory.slow;
    Object.keys(counts).forEach(k=>counts[k].textContent=inventory[k]);
    if(laserCountLabel)laserCountLabel.textContent=laserAmmo+' / 1';
  }
  function say(text){message=text;messageUntil=performance.now()+1100;}
  function jump(){
    if(!running||player.sliding||player.jumps>=2)return;
    const now=performance.now();
    if(player.jumps===1&&now<doubleJumpReadyAt)return;
    if(player.jumps===1)doubleJumpReadyAt=now+DOUBLE_JUMP_COOLDOWN;
    player.vy=player.jumps===0?-14.7:-13.6;
    player.onGround=false;
    player.jumps++;
  }
  function updateDoubleJumpHud(){
    const el=document.getElementById('double-jump-timer');
    const box=document.getElementById('double-jump-box');
    if(!el||!box)return;
    const remaining=Math.max(0,doubleJumpReadyAt-performance.now());
    el.textContent=remaining>0?(remaining/1000).toFixed(1)+'s':'READY';
    box.classList.toggle('cooldown',remaining>0);
  }
  function setSlide(){
    const wants=keys.has('s')||keys.has('ArrowDown');
    if(wants&&player.onGround&&!player.sliding){player.sliding=true;player.h=17;player.y=GROUND-player.h;}
    if(!wants&&player.sliding){player.sliding=false;player.h=30;player.y=GROUND-player.h;}
  }
  function usePower(type){
    if(!running)return;
    if(inventory[type]<=0){say('NO '+type.toUpperCase()+' CHARGES');return;}
    inventory[type]--;
    const now=performance.now();
    if(type==='dash'){active.dashUntil=now+POWERUPS.dash.duration;say('⚡ PHASE DASH!');}
    if(type==='shield'){player.shielded=true;say('⬡ SHIELD READY');}
    if(type==='slow'){active.slowUntil=now+POWERUPS.slow.duration;say('◷ TIME WARP!');}
    updateHud();
  }
  function spawnPattern(){
    const r=Math.random();
    const x=W+35;
    if(r<.22){
      // Two spikes with a tight gap: jump with commitment.
      obstacles.push({type:'spike',x,y:GROUND-28,w:27,h:28});
      obstacles.push({type:'spike',x:x+39,y:GROUND-28,w:27,h:28});
    }else if(r<.43){
      // Low ceiling followed by a floor spike: slide then jump.
      obstacles.push({type:'bar',x,y:GROUND-58,w:62,h:16});
      obstacles.push({type:'spike',x:x+105,y:GROUND-28,w:29,h:28});
    }else if(r<.64){
      // Moving saw has a vertical oscillation.
      obstacles.push({type:'saw',x,y:GROUND-65,w:32,h:32,baseY:GROUND-65,phase:Math.random()*6.28});
    }else if(r<.83){
      // Three laser columns are spaced for a jump + double-jump response.
      // Shorter columns and wider gaps keep this challenging but fair.
      obstacles.push({type:'laser',x,y:GROUND-72,w:16,h:72});
      obstacles.push({type:'laser',x:x+118,y:GROUND-86,w:16,h:86});
      obstacles.push({type:'laser',x:x+236,y:GROUND-72,w:16,h:72});
    }else{
      // Double overhead bars create a sustained slide section.
      obstacles.push({type:'bar',x,y:GROUND-55,w:70,h:16});
      obstacles.push({type:'bar',x:x+90,y:GROUND-55,w:70,h:16});
    }
  }
  function spawnDrop(){
    const types=['dash','shield','slow'];
    const type=types[Math.floor(Math.random()*types.length)];
    drops.push({type,x:W+20,y:GROUND-105-Math.random()*35,size:22,phase:Math.random()*6.28});
  }
  function spawnLaserDrop(){laserDrops.push({x:W+20,y:GROUND-105-Math.random()*35,size:20,phase:Math.random()*6.28});}
  function shootLaser(){
    if(!running||laserAmmo<1){say('NO LASER AMMO');return;}
    laserAmmo=0;laserFlashUntil=performance.now()+170;
    const target=obstacles.filter(o=>o.x+o.w>player.x+player.w).sort((a,b)=>a.x-b.x)[0];
    if(target){obstacles=obstacles.filter(o=>o!==target);say('LASER HIT!');}else say('LASER FIRED!');
    updateHud();
  }
  function overlaps(a,b){return a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;}
  function finish(win){
    running=false;best=Math.max(best,distance);updateHud();
    overlayTitle.textContent=win?'COURSE CLEARED!':'RUN OVER';
    overlayCopy.textContent=win
      ? `LEVEL ${selectedLevel} CLEARED! ${selectedLevel<MAX_LEVEL?'The next level is unlocked.':'You beat all 10 levels!'}`
      : `You reached ${Math.floor(distance)} meters in Level ${selectedLevel}. Try a different timing or save a power-up for the tricky patterns.`;
    if(win){
      bestByLevel[selectedLevel]=Math.max(Number(bestByLevel[selectedLevel]||0),distance);
      localStorage.setItem('neonItemRushBestByLevel',JSON.stringify(bestByLevel));
      if(selectedLevel<MAX_LEVEL)unlockedLevel=Math.max(unlockedLevel,selectedLevel+1);
      localStorage.setItem('neonItemRushUnlocked',String(unlockedLevel));
      if(selectedLevel<MAX_LEVEL)selectedLevel++;
    }
    renderLevelSelect();
    startBtn.textContent=win?(selectedLevel===MAX_LEVEL&&unlockedLevel===MAX_LEVEL?'PLAY LEVEL 10':'START LEVEL '+selectedLevel):'RETRY LEVEL '+selectedLevel;
    overlay.classList.remove('hidden');
  }
  function update(dt){
    if(!running)return;
    const frame=Math.min(dt/16.667,2);
    worldTime+=dt;
    worldScroll+=speed*frame;
    distance+=speed*frame/10;
    const tier=selectedLevel-1;
    speed=Math.min(10.2+tier*0.12,(6.5+tier*0.16)+distance/(185-tier*3));
    if(keys.has('a')||keys.has('ArrowLeft'))player.shift=Math.max(-48,player.shift-2.7*frame);
    if(keys.has('d')||keys.has('ArrowRight'))player.shift=Math.min(48,player.shift+2.7*frame);
    if(!(keys.has('a')||keys.has('ArrowLeft')||keys.has('d')||keys.has('ArrowRight')))player.shift*=Math.pow(.8,frame);
    player.x=145+player.shift;
    setSlide();
    if(!player.onGround){
      player.vy+=.88*frame;player.y+=player.vy*frame;
      if(player.y+player.h>=GROUND){player.y=GROUND-player.h;player.vy=0;player.onGround=true;player.jumps=0;}
    }
    const slow=performance.now()<active.slowUntil;
    const worldSpeed=speed*(slow?.48:1);
    spawnTimer-=frame;
    if(spawnTimer<=0){spawnPattern();spawnTimer=Math.max(58,84-(selectedLevel-1)*2.1-(speed-6.5)*3)+Math.random()*19;}
    dropTimer-=frame;
    if(dropTimer<=0){spawnDrop();dropTimer=135+Math.random()*85;}
    laserDropTimer-=frame;
    if(laserDropTimer<=0){spawnLaserDrop();laserDropTimer=285+Math.random()*100;}
    obstacles.forEach(o=>{
      o.x-=worldSpeed*frame;
      if(o.type==='saw')o.y=o.baseY+Math.sin(worldTime/170+o.phase)*19;
    });
    drops.forEach(d=>d.x-=worldSpeed*frame);
    laserDrops.forEach(d=>d.x-=worldSpeed*frame);
    obstacles=obstacles.filter(o=>o.x+o.w>-40);
    drops=drops.filter(d=>d.x+d.size>-40);
    laserDrops=laserDrops.filter(d=>d.x+d.size>-40);
    const box={x:player.x+3,y:player.y+2,w:player.w-6,h:player.h-3};
    const dash=performance.now()<active.dashUntil;
    for(const o of obstacles){
      if(overlaps(box,o)){
        if(dash){o.x=-200;continue;}
        if(performance.now()<laserFlashUntil){ctx.save();ctx.strokeStyle='#ffe66d';ctx.lineWidth=5;glow('#ffe66d',24);ctx.beginPath();ctx.moveTo(player.x+player.w,player.y+player.h/2);ctx.lineTo(W,player.y+player.h/2);ctx.stroke();ctx.restore();}
    if(player.shielded){player.shielded=false;o.x=-200;say('⬡ SHIELD ABSORBED HIT');continue;}
        finish(false);return;
      }
    }
    drops=drops.filter(d=>{
      if(overlaps(box,{x:d.x-d.size/2,y:d.y-d.size/2,w:d.size,h:d.size})){
        inventory[d.type]=Math.min(5,inventory[d.type]+1);
        say(POWERUPS[d.type].symbol+' '+d.type.toUpperCase()+' COLLECTED');
        updateHud();return false;
      }
      return true;
    });
    laserDrops=laserDrops.filter(d=>{
      if(overlaps(box,{x:d.x-d.size/2,y:d.y-d.size/2,w:d.size,h:d.size})){laserAmmo=1;say('✦ LASER GUN COLLECTED');updateHud();return false;}
      return true;
    });
    if(distance>=LEVEL_DISTANCE){finish(true);return;}
    updateHud();
  }
  function glow(color,blur=16){ctx.shadowColor=color;ctx.shadowBlur=blur;}
  function draw(){
    ctx.fillStyle='#080f20';ctx.fillRect(0,0,W,H);
    const offset=worldScroll%30;
    ctx.strokeStyle='#142541';ctx.lineWidth=1;
    for(let x=-30-offset;x<W;x+=30){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,GROUND);ctx.stroke();}
    for(let y=0;y<GROUND;y+=30){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke();}
    for(let i=0;i<9;i++){const x=i*125-(worldScroll*.18)%125;ctx.fillStyle='#101e36';ctx.fillRect(x,270-(i%3)*25,54,GROUND-(270-(i%3)*25));}
    ctx.fillStyle='#142a45';ctx.fillRect(0,GROUND,W,H-GROUND);
    ctx.fillStyle='#55f6ff';glow('#55f6ff',12);ctx.fillRect(0,GROUND,W,3);ctx.shadowBlur=0;
    for(let x=-(worldScroll%70);x<W;x+=70){ctx.fillStyle='#2a5971';ctx.fillRect(x,GROUND+22,35,3);}
    // Obstacle shapes have distinct silhouettes and colors.
    obstacles.forEach(o=>{
      ctx.save();
      if(o.type==='spike'){
        glow('#ff3cac',18);ctx.fillStyle='#ff3cac';ctx.beginPath();ctx.moveTo(o.x,o.y+o.h);ctx.lineTo(o.x+o.w/2,o.y);ctx.lineTo(o.x+o.w,o.y+o.h);ctx.closePath();ctx.fill();
      }else if(o.type==='bar'){
        glow('#ff9b55',14);ctx.fillStyle='#ff9b55';ctx.fillRect(o.x,o.y,o.w,o.h);
        ctx.fillStyle='#ffe1bd';ctx.fillRect(o.x+5,o.y+5,o.w-10,3);
      }else if(o.type==='saw'){
        glow('#ff557b',18);ctx.translate(o.x+o.w/2,o.y+o.h/2);ctx.rotate(worldTime/120);
        ctx.fillStyle='#ff557b';for(let i=0;i<8;i++){ctx.rotate(Math.PI/4);ctx.fillRect(-4,-o.h/2-5,8,12);}
        ctx.beginPath();ctx.arc(0,0,11,0,Math.PI*2);ctx.fill();ctx.fillStyle='#250c20';ctx.beginPath();ctx.arc(0,0,4,0,Math.PI*2);ctx.fill();
      }else{
        glow('#ff3c75',18);ctx.fillStyle='#ff3c75';ctx.fillRect(o.x,o.y,o.w,o.h);
        ctx.fillStyle='#ffd4e1';ctx.fillRect(o.x+5,o.y+8,3,o.h-16);
      }
      ctx.restore();
    });
    // Each pickup carries its own readable symbol and matching color.
    drops.forEach(d=>{
      const p=POWERUPS[d.type];
      ctx.save();ctx.translate(d.x,d.y+Math.sin(worldTime/130+d.phase)*5);
      glow(p.color,20);ctx.fillStyle='#101b31';ctx.strokeStyle=p.color;ctx.lineWidth=2;
      ctx.beginPath();ctx.arc(0,0,15,0,Math.PI*2);ctx.fill();ctx.stroke();
      ctx.fillStyle=p.color;ctx.font='bold 20px Arial';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(p.symbol,0,1);ctx.restore();
    });
    // Gold laser pickup: grants exactly one left-click shot.
    laserDrops.forEach(d=>{ctx.save();ctx.translate(d.x,d.y+Math.sin(worldTime/130+d.phase)*5);ctx.rotate(Math.PI/4);glow('#ffd45a',20);ctx.fillStyle='#ffd45a';ctx.fillRect(-d.size/2,-d.size/2,d.size,d.size);ctx.restore();ctx.fillStyle='#fff4c2';ctx.font='bold 12px Orbitron';ctx.fillText('L',d.x-4,d.y+4);});
    // Character remains grounded except during a jump.
    ctx.save();glow('#55f6ff',22);ctx.fillStyle='#eaffff';ctx.fillRect(player.x,player.y,player.w,player.h);
    ctx.strokeStyle='#55f6ff';ctx.lineWidth=2;ctx.strokeRect(player.x-2,player.y-2,player.w+4,player.h+4);ctx.restore();
    if(performance.now()<laserFlashUntil){ctx.save();ctx.strokeStyle='#ffe66d';ctx.lineWidth=5;glow('#ffe66d',24);ctx.beginPath();ctx.moveTo(player.x+player.w,player.y+player.h/2);ctx.lineTo(W,player.y+player.h/2);ctx.stroke();ctx.restore();}
    if(player.shielded){ctx.save();ctx.strokeStyle='#65d9ff';ctx.lineWidth=3;glow('#65d9ff',18);ctx.beginPath();ctx.arc(player.x+15,player.y+15,25,0,Math.PI*2);ctx.stroke();ctx.restore();}
    if(performance.now()<active.dashUntil){ctx.save();ctx.strokeStyle='#ffe66b';ctx.lineWidth=3;glow('#ffe66b',18);ctx.beginPath();ctx.arc(player.x+15,player.y+15,34,0,Math.PI*2);ctx.stroke();ctx.restore();}
    ctx.fillStyle='#91a8c9';ctx.font='12px Rajdhani';ctx.fillText('AUTO-RUN // DOUBLE-JUMP // READ THE PATTERN // USE THE RIGHT POWER',18,24);
    updateDoubleJumpHud();
    if(message&&performance.now()<messageUntil){ctx.save();ctx.font='bold 15px Orbitron';ctx.textAlign='center';ctx.fillStyle='#fff';glow('#55f6ff',14);ctx.fillText(message,W/2,66);ctx.restore();}
    if(performance.now()<active.slowUntil){ctx.fillStyle='#c69bff';ctx.font='bold 11px Orbitron';ctx.fillText('TIME WARP',W-112,25);}
  }
  function loop(now){const dt=now-lastTime||16.667;lastTime=now;update(dt);draw();requestAnimationFrame(loop);}
  window.addEventListener('keydown',e=>{
    const k=e.key.length===1?e.key.toLowerCase():e.key;
    if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(k))e.preventDefault();
    if(!keys.has(k)){
      if(['w','ArrowUp',' '].includes(k))jump();
      if(k==='1')usePower('dash');
      if(k==='2')usePower('shield');
      if(k==='3')usePower('slow');
      if(k==='r')reset();
    }
    keys.add(k);
  });
  window.addEventListener('keyup',e=>{const k=e.key.length===1?e.key.toLowerCase():e.key;keys.delete(k);});
  window.addEventListener('blur',()=>keys.clear());
  window.addEventListener('mousedown',e=>{if(e.button===0)shootLaser();});
  startBtn.addEventListener('click',reset);
  renderLevelSelect();
  startBtn.textContent='START LEVEL 1';
  updateHud();requestAnimationFrame(loop);
})();
