// Builds www/ for the App Store / Google Play edition from the shared app/ folder.
// The store edition leaves out features stores don't allow (see the STORE flag in app/index.html).
const fs = require('fs');
const path = require('path');
const src = path.join(__dirname, '..', 'app'), out = path.join(__dirname, 'www');
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(src, out, { recursive: true, filter: (p) => !/[\\/](sw\.js|manifest\.webmanifest)$/.test(p) });
const html = path.join(out, 'index.html');
let s = fs.readFileSync(html, 'utf8');
const boot = `<script>window.SH_EDITION='store';</script>
<script>
// Phone shell: hide the status bar, and make Android's back button act like Esc (Home / close).
document.addEventListener('DOMContentLoaded',()=>{const C=window.Capacitor;if(!C||!C.Plugins)return;
 const SB=C.Plugins.StatusBar,App=C.Plugins.App;try{SB&&SB.hide()}catch(e){}
 if(App)App.addListener('backButton',()=>{const home=document.getElementById('home'),panel=document.getElementById('panel'),open=panel&&panel.classList.contains('open');
  if(home&&!home.hidden&&!open&&(document.getElementById('player')||{}).hidden!==false){App.minimizeApp&&App.minimizeApp();return}
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true}))});
});
</script>`;
s = s.replace(/<head>/i, '<head>\n' + boot).replace(/<link rel="manifest"[^>]*>\s*/i, '');
fs.writeFileSync(html, s);
console.log('www ready (store edition):', fs.readdirSync(out).length, 'items');
