import './style.css';
import { App } from './app';

const stage = document.getElementById('stage')!;
const app = new App(stage);
app.start();

// Phones held upright get a gentle nudge to rotate; the game still works either way.
const rotate = document.getElementById('rotate')!;
const portrait = matchMedia('(orientation: portrait) and (pointer: coarse)');
const check = () => rotate.classList.toggle('hidden', !portrait.matches);
portrait.addEventListener('change', check);
check();
