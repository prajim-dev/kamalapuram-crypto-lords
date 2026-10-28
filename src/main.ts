import './style.css';
import { App } from './app';

const stage = document.getElementById('stage')!;
const app = new App(stage);
// Lets layout tests jump straight to any screen in development builds only.
if (import.meta.env.DEV) (window as unknown as { app: App }).app = app;

// The QDynamics splash stays about 3 seconds from page start, then fades; a tap skips it.
const splash = document.getElementById('splash');
const splashDone = new Promise<void>((done) => {
  if (!splash) return done();
  const hide = () => { if (splash.classList.contains('gone')) return; splash.classList.add('gone'); setTimeout(() => splash.remove(), 500); done(); };
  splash.addEventListener('click', hide);
  setTimeout(hide, Math.max(0, 3000 - performance.now()));
});

splashDone.then(() => app.start());

// On an upright phone the game plays sideways, so say so once per visit.
const upright = matchMedia('(orientation: portrait) and (pointer: coarse)');
if (upright.matches && !sessionStorage.getItem('kcl.rotateHint')) splashDone.then(() => {
  sessionStorage.setItem('kcl.rotateHint', '1');
  const hint = document.createElement('div');
  hint.className = 'rotate-hint';
  hint.setAttribute('role', 'status');
  hint.innerHTML = '<span aria-hidden="true">📱↻</span> Turn your phone sideways to play';
  const hide = () => { hint.classList.add('gone'); setTimeout(() => hint.remove(), 400); };
  hint.addEventListener('click', hide);
  upright.addEventListener('change', hide, { once: true });
  setTimeout(hide, 5000);
  document.body.append(hint);
});
